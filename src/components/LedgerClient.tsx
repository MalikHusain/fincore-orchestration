'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ShieldCheck, Undo2, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
import { formatInrFromPaise } from '@/lib/money';
import { StatusBadge, OriginTag } from './StatusBadge';

interface LedgerAccountRow {
  id: string;
  code: string;
  name: string;
  accountType: string;
  normalBalance: string;
  totalDebitsPaise: number;
  totalCreditsPaise: number;
  netBalancePaise: number;
  entryCount: number;
}

interface TrialBalance {
  totalDebitsPaise: number;
  totalCreditsPaise: number;
  isBalanced: boolean;
  variancePaise: number;
}

interface LedgerTxRow {
  id: string;
  txRef: string;
  referenceType: string;
  referenceId: string;
  description: string;
  totalDebitPaise: number;
  totalCreditPaise: number;
  compensatesTxId: string | null;
  isCompensated: boolean;
  isSeeded: boolean;
  postedAt: string;
  entries: Array<{
    id: string;
    accountCode: string;
    accountName: string;
    entryType: 'DEBIT' | 'CREDIT';
    amountPaise: number;
    memo: string;
  }>;
}

export function LedgerClient({
  initialAccounts,
  initialTrialBalance,
  initialTransactions,
  canCompensate,
}: {
  initialAccounts: LedgerAccountRow[];
  initialTrialBalance: TrialBalance;
  initialTransactions: LedgerTxRow[];
  canCompensate: boolean;
}) {
  const [accounts, setAccounts] = useState(initialAccounts);
  const [trialBalance, setTrialBalance] = useState(initialTrialBalance);
  const [transactions, setTransactions] = useState(initialTransactions);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  async function refresh() {
    const [accRes, txRes] = await Promise.all([
      fetch('/api/v1/ledger/accounts', { cache: 'no-store' }),
      fetch('/api/v1/ledger/transactions?limit=50', { cache: 'no-store' }),
    ]);
    const accJson = await accRes.json();
    const txJson = await txRes.json();
    if (accJson.ok) {
      setAccounts(accJson.data.accounts);
      setTrialBalance(accJson.data.trialBalance);
    }
    if (txJson.ok) {
      setTransactions(txJson.data.transactions);
    }
  }

  async function handleCompensate(tx: LedgerTxRow) {
    setBusyId(tx.id);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/ledger/compensate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionId: tx.id,
          reason: `Compensating reversal for ${tx.txRef}`,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ ok: false, msg: json.error?.message || 'Compensation failed' });
      } else {
        setFeedback({
          ok: true,
          msg: `Posted ${json.data.transaction.txRef} compensating ${tx.txRef}.`,
        });
        await refresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight text-ink">Financial Ledger</h1>
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm border text-[11px] font-mono"
            style={{
              backgroundColor: trialBalance.isBalanced ? 'var(--tone-ok-bg)' : 'var(--tone-err-bg)',
              color: trialBalance.isBalanced ? 'var(--tone-ok-fg)' : 'var(--tone-err-fg)',
              borderColor: trialBalance.isBalanced ? 'var(--tone-ok-border)' : 'var(--tone-err-border)',
            }}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            DR {formatInrFromPaise(trialBalance.totalDebitsPaise)} = CR{' '}
            {formatInrFromPaise(trialBalance.totalCreditsPaise)}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void refresh()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-surface hover:bg-subtle text-ink border border-hairline rounded-sm cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Sync
        </button>
      </div>

      {feedback && (
        <div
          className="p-3 rounded-sm border text-xs flex items-center gap-2"
          style={{
            backgroundColor: feedback.ok ? 'var(--tone-ok-bg)' : 'var(--tone-err-bg)',
            color: feedback.ok ? 'var(--tone-ok-fg)' : 'var(--tone-err-fg)',
            borderColor: feedback.ok ? 'var(--tone-ok-border)' : 'var(--tone-err-border)',
          }}
        >
          {feedback.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{feedback.msg}</span>
        </div>
      )}

      {/* Chart of Accounts */}
      <div className="bg-surface border border-hairline rounded-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-hairline flex items-center justify-between bg-subtle/40">
          <h2 className="text-xs font-semibold uppercase tracking-wider font-mono text-secondary">
            Chart of Accounts
          </h2>
          <span className="text-[10px] font-mono text-muted">IMMUTABLE TRIGGER ACTIVE</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-hairline text-[10px] font-mono uppercase tracking-wider text-muted">
                <th className="py-2 px-4">Code</th>
                <th className="py-2 px-4">Account</th>
                <th className="py-2 px-4">Type</th>
                <th className="py-2 px-4 text-right">Debits</th>
                <th className="py-2 px-4 text-right">Credits</th>
                <th className="py-2 px-4 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-xs">
              {accounts.map((acc) => (
                <tr key={acc.id} className="hover:bg-subtle/40">
                  <td className="py-2.5 px-4 font-mono text-ink font-medium">{acc.code}</td>
                  <td className="py-2.5 px-4 text-secondary">{acc.name}</td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-muted">
                    {acc.accountType} ({acc.normalBalance})
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-secondary">
                    {formatInrFromPaise(acc.totalDebitsPaise)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-secondary">
                    {formatInrFromPaise(acc.totalCreditsPaise)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-accent-text">
                    {formatInrFromPaise(acc.netBalancePaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Journal Transactions */}
      <div className="bg-surface border border-hairline rounded-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-hairline flex items-center justify-between bg-subtle/40">
          <h2 className="text-xs font-semibold uppercase tracking-wider font-mono text-secondary">
            Journal Entries ({transactions.length})
          </h2>
          <span className="text-[10px] font-mono text-muted">APPEND-ONLY</span>
        </div>
        <div className="divide-y divide-hairline">
          {transactions.map((tx) => (
            <div key={tx.id} className="p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono font-semibold text-ink">{tx.txRef}</span>
                  <StatusBadge status={tx.referenceType} />
                  <OriginTag isSeeded={tx.isSeeded} />
                  {tx.isCompensated && <StatusBadge status="REVERSAL" label="COMPENSATED" />}
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-mono text-muted">
                    {new Date(tx.postedAt).toISOString().replace('T', ' ').slice(0, 19)} UTC
                  </span>
                  {canCompensate && !tx.isCompensated && tx.referenceType !== 'REVERSAL' && (
                    <button
                      type="button"
                      disabled={busyId === tx.id}
                      onClick={() => void handleCompensate(tx)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono bg-canvas hover:bg-subtle text-ink border border-hairline rounded-sm cursor-pointer"
                    >
                      <Undo2 className="w-3 h-3" />
                      {busyId === tx.id ? 'Posting...' : 'Compensate'}
                    </button>
                  )}
                </div>
              </div>

              <div className="text-xs text-secondary flex flex-wrap items-center justify-between gap-2">
                <span>{tx.description}</span>
                {(tx.referenceType === 'PAYMENT' || tx.referenceType === 'REFUND') && (
                  <Link
                    href={`/payments/${tx.referenceId}`}
                    className="font-mono text-[11px] text-accent-text hover:underline"
                  >
                    Inspect Payment →
                  </Link>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border border-hairline bg-canvas">
                  <thead>
                    <tr className="border-b border-hairline text-[10px] font-mono text-muted">
                      <th className="py-1.5 px-3 text-left">Account</th>
                      <th className="py-1.5 px-3 text-left">Memo</th>
                      <th className="py-1.5 px-3 text-right">Debit</th>
                      <th className="py-1.5 px-3 text-right">Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline font-mono">
                    {tx.entries.map((e) => (
                      <tr key={e.id}>
                        <td className="py-1.5 px-3 text-ink">{e.accountCode}</td>
                        <td className="py-1.5 px-3 font-sans text-secondary">{e.memo}</td>
                        <td
                          className="py-1.5 px-3 text-right tabular-nums"
                          style={{ color: 'var(--tone-ok-fg)' }}
                        >
                          {e.entryType === 'DEBIT' ? formatInrFromPaise(e.amountPaise) : '—'}
                        </td>
                        <td className="py-1.5 px-3 text-right tabular-nums text-ink">
                          {e.entryType === 'CREDIT' ? formatInrFromPaise(e.amountPaise) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
