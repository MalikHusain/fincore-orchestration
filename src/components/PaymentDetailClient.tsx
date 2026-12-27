'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { formatInrFromPaise, rupeesInputToPaise } from '@/lib/money';
import { StatusBadge, OriginTag } from './StatusBadge';

interface PaymentDetailPayload {
  payment: {
    id: string;
    paymentRef: string;
    amountPaise: number;
    refundedPaise: number;
    currency: string;
    paymentMethod: string;
    status: string;
    idempotencyKey: string;
    providerTransactionId: string | null;
    description: string;
    failureCode: string | null;
    failureReason: string | null;
    isSeeded: boolean;
    createdAt: string;
    updatedAt: string;
  };
  customer: {
    id: string;
    externalRef: string;
    name: string;
    email: string;
    tier: string;
  };
  provider: {
    id: string;
    name: string;
    code: string;
    adapterType: string;
  };
  attempts: Array<{
    id: string;
    attemptNumber: number;
    status: string;
    providerTransactionId: string | null;
    latencyMs: number;
    errorMessage: string | null;
    correlationId: string;
    responsePayload: Record<string, unknown>;
    createdAt: string;
  }>;
  refunds: Array<{
    id: string;
    refundRef: string;
    amountPaise: number;
    reason: string;
    status: string;
    providerRefundId: string | null;
    failureReason: string | null;
    createdAt: string;
  }>;
  idempotencyRecord: {
    id: string;
    requestHash: string;
    status: string;
    duplicateHitCount: number;
    createdAt: string;
  } | null;
  ledgerTransactions: Array<{
    id: string;
    txRef: string;
    referenceType: string;
    description: string;
    totalDebitPaise: number;
    totalCreditPaise: number;
    postedAt: string;
    entries: Array<{
      id: string;
      accountCode: string;
      accountName: string;
      entryType: 'DEBIT' | 'CREDIT';
      amountPaise: number;
      memo: string;
    }>;
  }>;
  webhooks: Array<{
    id: string;
    eventId: string;
    eventType: string;
    deliveryStatus: string;
    processingStatus: string;
    signatureVerified: boolean;
    attemptCount: number;
    createdAt: string;
  }>;
}

const STATE_NODES = ['CREATED', 'PROCESSING', 'SUCCEEDED'];

export function PaymentDetailClient({
  initialData,
  canOperate,
}: {
  initialData: PaymentDetailPayload;
  canOperate: boolean;
}) {
  const router = useRouter();
  const [data, setData] = useState<PaymentDetailPayload>(initialData);
  const [tab, setTab] = useState<'ledger' | 'attempts' | 'refunds' | 'webhooks'>('ledger');
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const remainingPaise = data.payment.amountPaise - data.payment.refundedPaise;
  const [refundInr, setRefundInr] = useState((remainingPaise / 100).toFixed(2));
  const [refundReason, setRefundReason] = useState('Customer requested refund');

  async function reloadDetails() {
    const res = await fetch(`/api/v1/payments/${data.payment.id}`, { cache: 'no-store' });
    const json = await res.json();
    if (json.ok) {
      setData(json.data);
      const nextRem = json.data.payment.amountPaise - json.data.payment.refundedPaise;
      setRefundInr((nextRem / 100).toFixed(2));
    }
    router.refresh();
  }

  async function handleRecover(forceOutcome?: 'SUCCEEDED' | 'FAILED') {
    setActionBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/payments/${data.payment.id}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forceOutcome }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ ok: false, msg: json.error?.message || 'Recovery failed' });
      } else {
        setFeedback({ ok: true, msg: `Recovered → ${json.data.payment.status}` });
        await reloadDetails();
      }
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRefund(e: React.FormEvent) {
    e.preventDefault();
    setActionBusy(true);
    setFeedback(null);
    try {
      const amountPaise = rupeesInputToPaise(refundInr);
      const res = await fetch('/api/v1/refunds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentId: data.payment.id,
          amountPaise,
          reason: refundReason,
          idempotencyKey: `rf_${data.payment.paymentRef}_${Date.now()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ ok: false, msg: json.error?.message || 'Refund rejected' });
      } else {
        setFeedback({
          ok: true,
          msg: `Refund ${json.data.refund.refundRef} → ${json.data.refund.status}`,
        });
        await reloadDetails();
      }
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof Error ? err.message : 'Invalid amount' });
    } finally {
      setActionBusy(false);
    }
  }

  const p = data.payment;
  const canRecover = p.status === 'UNCERTAIN' || p.status === 'PROCESSING';
  const canRefund =
    (p.status === 'SUCCEEDED' || p.status === 'PARTIALLY_REFUNDED') && remainingPaise > 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/payments"
            className="p-2 rounded-sm bg-surface border border-hairline text-secondary hover:text-ink"
            aria-label="Back to payments"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-semibold font-mono text-ink">{p.paymentRef}</h1>
              <StatusBadge status={p.status} />
              <OriginTag isSeeded={p.isSeeded} />
            </div>
            <div className="text-xs text-muted mt-0.5">{p.description}</div>
          </div>
        </div>

        {canOperate && canRecover && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleRecover('SUCCEEDED')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-accent hover:bg-accent-hover text-accent-fg rounded-sm cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Query Provider &amp; Settle
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleRecover('FAILED')}
              className="px-3 py-1.5 text-xs font-mono bg-surface border border-hairline text-secondary hover:text-ink rounded-sm cursor-pointer"
            >
              Confirm Failed
            </button>
          </div>
        )}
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

      {/* Compact Specification Sheet */}
      <div className="grid grid-cols-2 md:grid-cols-5 bg-surface border border-hairline rounded-sm divide-y md:divide-y-0 md:divide-x divide-hairline">
        <div className="p-4">
          <div className="text-[10px] font-mono uppercase text-muted">Amount</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-ink">
            {formatInrFromPaise(p.amountPaise)}
          </div>
          <div className="text-[10px] font-mono text-muted">{p.amountPaise} paise</div>
        </div>
        <div className="p-4">
          <div className="text-[10px] font-mono uppercase text-muted">Refunded</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-ink">
            {formatInrFromPaise(p.refundedPaise)}
          </div>
          <div className="text-[10px] font-mono text-muted">
            Avail {formatInrFromPaise(remainingPaise)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[10px] font-mono uppercase text-muted">Customer</div>
          <div className="mt-1 text-xs font-medium text-ink truncate">{data.customer.name}</div>
          <div className="text-[10px] font-mono text-muted">{data.customer.externalRef}</div>
        </div>
        <div className="p-4">
          <div className="text-[10px] font-mono uppercase text-muted">Provider Tx</div>
          <div className="mt-1 text-xs font-mono text-ink truncate">
            {p.providerTransactionId || '—'}
          </div>
          <div className="text-[10px] font-mono text-muted">
            {data.provider.code} · {p.paymentMethod}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[10px] font-mono uppercase text-muted">Idempotency</div>
          <div className="mt-1 text-xs font-mono text-ink truncate">{p.idempotencyKey}</div>
          <div className="text-[10px] font-mono text-accent-text">
            {data.idempotencyRecord?.duplicateHitCount ?? 0} replay(s) blocked
          </div>
        </div>
      </div>

      {/* State Machine Strip */}
      <div className="bg-surface border border-hairline rounded-sm px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
          <span className="text-[10px] uppercase tracking-wider text-muted mr-1">STATE:</span>
          {STATE_NODES.map((node, i) => (
            <React.Fragment key={node}>
              <span
                className={`px-2 py-0.5 rounded-sm border ${
                  node === p.status ||
                  (node === 'SUCCEEDED' && ['PARTIALLY_REFUNDED', 'REFUNDED'].includes(p.status))
                    ? 'bg-accent-soft border-hairline text-accent-text font-medium'
                    : 'bg-canvas border-hairline text-muted'
                }`}
              >
                {node}
              </span>
              {i < STATE_NODES.length - 1 && <span className="text-muted">→</span>}
            </React.Fragment>
          ))}
          {['FAILED', 'UNCERTAIN', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(p.status) && (
            <>
              <span className="text-muted">→</span>
              <StatusBadge status={p.status} />
            </>
          )}
        </div>
        {p.failureReason && (
          <span className="text-[11px] font-mono" style={{ color: 'var(--tone-warn-fg)' }}>
            {p.failureCode}: {p.failureReason}
          </span>
        )}
      </div>

      {/* Tabbed Operational Inspector */}
      <div className="bg-surface border border-hairline rounded-sm overflow-hidden">
        <div className="border-b border-hairline bg-subtle/40 px-4 flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'ledger', label: `Ledger (${data.ledgerTransactions.length})` },
              { id: 'attempts', label: `Attempts (${data.attempts.length})` },
              { id: 'refunds', label: `Refunds (${data.refunds.length})` },
              { id: 'webhooks', label: `Webhooks (${data.webhooks.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2.5 text-xs font-mono border-b-2 transition-colors cursor-pointer ${
                tab === t.id
                  ? 'border-accent text-ink font-medium'
                  : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'ledger' && (
          <div className="divide-y divide-hairline">
            {data.ledgerTransactions.length === 0 ? (
              <div className="p-6 text-xs font-mono text-muted">
                No ledger postings yet (only settled payments/refunds post to ledger).
              </div>
            ) : (
              data.ledgerTransactions.map((tx) => (
                <div key={tx.id} className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2 font-mono">
                      <ShieldCheck className="w-4 h-4 text-accent-text" />
                      <span className="text-ink font-medium">{tx.txRef}</span>
                      <StatusBadge status={tx.referenceType} />
                    </div>
                    <span className="font-mono text-[11px] text-muted">
                      {new Date(tx.postedAt).toISOString().slice(0, 19)} UTC
                    </span>
                  </div>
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
                      {tx.entries.map((entry) => (
                        <tr key={entry.id}>
                          <td className="py-1.5 px-3 text-ink">{entry.accountCode}</td>
                          <td className="py-1.5 px-3 font-sans text-secondary">{entry.memo}</td>
                          <td
                            className="py-1.5 px-3 text-right tabular-nums"
                            style={{ color: 'var(--tone-ok-fg)' }}
                          >
                            {entry.entryType === 'DEBIT'
                              ? formatInrFromPaise(entry.amountPaise)
                              : '—'}
                          </td>
                          <td className="py-1.5 px-3 text-right tabular-nums text-ink">
                            {entry.entryType === 'CREDIT'
                              ? formatInrFromPaise(entry.amountPaise)
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'attempts' && (
          <div className="divide-y divide-hairline">
            {data.attempts.map((att) => (
              <div key={att.id} className="p-4 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-mono">
                    <span className="text-ink font-medium">Attempt #{att.attemptNumber}</span>
                    <StatusBadge status={att.status} />
                  </div>
                  <span className="font-mono text-muted">{att.latencyMs} ms</span>
                </div>
                {att.errorMessage && (
                  <div className="font-mono text-[11px]" style={{ color: 'var(--tone-warn-fg)' }}>
                    {att.errorMessage}
                  </div>
                )}
                <pre className="p-3 rounded-sm bg-canvas border border-hairline text-[11px] font-mono text-secondary overflow-x-auto">
                  {JSON.stringify(att.responsePayload, null, 2)}
                </pre>
              </div>
            ))}
          </div>
        )}

        {tab === 'refunds' && (
          <div>
            {canOperate && canRefund && (
              <form
                onSubmit={handleRefund}
                className="p-4 border-b border-hairline bg-subtle/30 flex flex-wrap items-end gap-3"
              >
                <div>
                  <label className="block text-[11px] font-mono text-muted mb-1">
                    Amount INR (Max {formatInrFromPaise(remainingPaise)})
                  </label>
                  <input
                    type="text"
                    required
                    value={refundInr}
                    onChange={(e) => setRefundInr(e.target.value)}
                    className="w-40 px-2.5 py-1.5 text-xs font-mono bg-canvas border border-hairline rounded-sm text-ink"
                  />
                </div>
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-[11px] font-mono text-muted mb-1">Reason</label>
                  <input
                    type="text"
                    required
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-canvas border border-hairline rounded-sm text-ink"
                  />
                </div>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="px-3.5 py-1.5 text-xs font-medium bg-accent hover:bg-accent-hover text-accent-fg rounded-sm cursor-pointer"
                >
                  {actionBusy ? 'Processing...' : 'Issue Refund'}
                </button>
              </form>
            )}
            <div className="divide-y divide-hairline">
              {data.refunds.length === 0 ? (
                <div className="p-6 text-xs font-mono text-muted">No refunds issued.</div>
              ) : (
                data.refunds.map((rf) => (
                  <div key={rf.id} className="p-4 text-xs flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 font-mono">
                        <span className="text-ink font-medium">{rf.refundRef}</span>
                        <StatusBadge status={rf.status} />
                      </div>
                      <div className="mt-1 text-secondary">{rf.reason}</div>
                    </div>
                    <div className="font-mono tabular-nums text-ink font-medium">
                      {formatInrFromPaise(rf.amountPaise)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'webhooks' && (
          <div className="divide-y divide-hairline">
            {data.webhooks.length === 0 ? (
              <div className="p-6 text-xs font-mono text-muted">No webhooks delivered yet.</div>
            ) : (
              data.webhooks.map((wh) => (
                <div key={wh.id} className="p-4 text-xs flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 font-mono">
                      <span className="text-ink font-medium">{wh.eventType}</span>
                      <StatusBadge status={wh.processingStatus} />
                    </div>
                    <div className="mt-0.5 text-[11px] font-mono text-muted">
                      {wh.eventId} · HMAC {wh.signatureVerified ? 'VERIFIED' : 'INVALID'}
                    </div>
                  </div>
                  <StatusBadge status={wh.deliveryStatus} />
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
