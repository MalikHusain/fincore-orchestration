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
          reason: `Operator compensating reversal for ${tx.txRef}`,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ ok: false, msg: json.error?.message || 'Compensation failed' });
      } else {
        setFeedback({
          ok: true,
          msg: `Posted compensating entry ${json.data.transaction.txRef} without mutating ${tx.txRef}.`,
        });
        await refresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Double-Entry Financial Ledger
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Append-only journal protected by PostgreSQL immutability triggers and debit/credit balance constraints.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded border text-xs font-mono ${
              trialBalance.isBalanced
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                : 'bg-red-500/10 border-red-500/25 text-red-300'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            <span>
              DEBITS {formatInrFromPaise(trialBalance.totalDebitsPaise)} = CREDITS{' '}
              {formatInrFromPaise(trialBalance.totalCreditsPaise)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#151b24] hover:bg-[#1b2330] text-slate-200 border border-[#242e3d] rounded cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded border text-xs flex items-center gap-2 ${
            feedback.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-red-500/10 border-red-500/30 text-red-200'
          }`}
        >
          {feedback.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{feedback.msg}</span>
        </div>
      )}

      {/* Chart of Accounts summary table */}
      <div className="bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
        <div className="px-5 py-3 border-b border-[#242e3d] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Chart of Accounts (Authoritative Balances)</h2>
          <span className="text-[11px] font-mono text-slate-400">COMPUTED FROM POSTED ENTRIES</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#242e3d] bg-[#0f141b] text-[10px] font-mono uppercase tracking-wider text-slate-400">
                <th className="py-2.5 px-4">Code</th>
                <th className="py-2.5 px-4">Account Name</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4 text-right">Total Debits</th>
                <th className="py-2.5 px-4 text-right">Total Credits</th>
                <th className="py-2.5 px-4 text-right">Net Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242e3d] text-xs">
              {accounts.map((acc) => (
                <tr key={acc.id} className="hover:bg-[#1b2330]/50">
                  <td className="py-2.5 px-4 font-mono text-slate-200">{acc.code}</td>
                  <td className="py-2.5 px-4 text-slate-300">{acc.name}</td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-slate-400">
                    {acc.accountType} ({acc.normalBalance})
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-300">
                    {formatInrFromPaise(acc.totalDebitsPaise)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-300">
                    {formatInrFromPaise(acc.totalCreditsPaise)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-emerald-400">
                    {formatInrFromPaise(acc.netBalancePaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Immutable Journal Transactions */}
      <div className="bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
        <div className="px-5 py-3 border-b border-[#242e3d] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-100">Journal Transactions</h2>
          <span className="text-[11px] font-mono text-slate-400">
            IMMUTABLE · COMPENSATE TO REVERSE
          </span>
        </div>
        <div className="divide-y divide-[#242e3d]">
          {transactions.map((tx) => (
            <div key={tx.id} className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-mono font-medium text-slate-100">{tx.txRef}</span>
                  <StatusBadge status={tx.referenceType} />
                  <OriginTag isSeeded={tx.isSeeded} />
                  {tx.isCompensated && <StatusBadge status="REVERSAL" label="COMPENSATED" />}
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-mono text-slate-400">
                    {new Date(tx.postedAt).toISOString().replace('T', ' ').slice(0, 19)} UTC
                  </span>
                  {canCompensate &&
                    !tx.isCompensated &&
                    tx.referenceType !== 'REVERSAL' && (
                      <button
                        type="button"
                        disabled={busyId === tx.id}
                        onClick={() => void handleCompensate(tx)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono bg-[#0f141b] hover:bg-[#1b2330] text-sky-300 border border-sky-500/30 rounded cursor-pointer"
                      >
                        <Undo2 className="w-3 h-3" />
                        {busyId === tx.id ? 'Posting...' : 'Compensate'}
                      </button>
                    )}
                </div>
              </div>

              <div className="text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
                <span>{tx.description}</span>
                {tx.referenceType === 'PAYMENT' || tx.referenceType === 'REFUND' ? (
                  <Link
                    href={`/payments/${tx.referenceId}`}
                    className="font-mono text-[11px] text-blue-400 hover:underline"
                  >
                    Inspect Payment →
                  </Link>
                ) : null}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border border-[#242e3d] bg-[#0f141b]">
                  <thead>
                    <tr className="border-b border-[#242e3d] text-[10px] font-mono text-slate-500">
                      <th className="py-1.5 px-3 text-left">Account</th>
                      <th className="py-1.5 px-3 text-left">Memo</th>
                      <th className="py-1.5 px-3 text-right">Debit</th>
                      <th className="py-1.5 px-3 text-right">Credit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#242e3d] font-mono">
                    {tx.entries.map((e) => (
                      <tr key={e.id}>
                        <td className="py-1.5 px-3 text-slate-200">{e.accountCode}</td>
                        <td className="py-1.5 px-3 font-sans text-slate-400">{e.memo}</td>
                        <td className="py-1.5 px-3 text-right tabular-nums text-emerald-400">
                          {e.entryType === 'DEBIT' ? formatInrFromPaise(e.amountPaise) : '—'}
                        </td>
                        <td className="py-1.5 px-3 text-right tabular-nums text-sky-400">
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
