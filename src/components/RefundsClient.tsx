'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { RotateCcw, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
import { formatInrFromPaise, rupeesInputToPaise } from '@/lib/money';
import { StatusBadge, OriginTag } from './StatusBadge';

interface RefundRow {
  id: string;
  refundRef: string;
  paymentId: string;
  paymentRef: string;
  paymentAmountPaise: number;
  paymentRefundedPaise: number;
  paymentStatus: string;
  providerId: string;
  customerName: string;
  amountPaise: number;
  reason: string;
  status: string;
  idempotencyKey: string;
  providerRefundId: string | null;
  failureReason: string | null;
  retryCount: number;
  isSeeded: boolean;
  createdAt: string;
}

interface RefundablePayment {
  id: string;
  paymentRef: string;
  amountPaise: number;
  refundedPaise: number;
  status: string;
  customerName: string;
}

export function RefundsClient({
  initialRefunds,
  refundablePayments,
  canOperate,
}: {
  initialRefunds: RefundRow[];
  refundablePayments: RefundablePayment[];
  canOperate: boolean;
}) {
  const [refunds, setRefunds] = useState<RefundRow[]>(initialRefunds);
  const [eligible, setEligible] = useState<RefundablePayment[]>(refundablePayments);
  const [paymentId, setPaymentId] = useState(refundablePayments[0]?.id ?? '');
  const [amountRupees, setAmountRupees] = useState('250.00');
  const [reason, setReason] = useState('Partial order adjustment');
  const [simOutcome, setSimOutcome] = useState<'SUCCEEDED' | 'FAILED'>('SUCCEEDED');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  async function refresh() {
    const [rfRes, payRes] = await Promise.all([
      fetch('/api/v1/refunds', { cache: 'no-store' }),
      fetch('/api/v1/payments?limit=50', { cache: 'no-store' }),
    ]);
    const rfJson = await rfRes.json();
    const payJson = await payRes.json();
    if (rfJson.ok) setRefunds(rfJson.data.refunds);
    if (payJson.ok) {
      const nextEligible = payJson.data.payments.filter(
        (p: RefundablePayment) =>
          (p.status === 'SUCCEEDED' || p.status === 'PARTIALLY_REFUNDED') &&
          p.amountPaise - p.refundedPaise > 0,
      );
      setEligible(nextEligible);
    }
  }

  async function handleCreateRefund(e: React.FormEvent) {
    e.preventDefault();
    if (!paymentId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const amountPaise = rupeesInputToPaise(amountRupees);
      const res = await fetch('/api/v1/refunds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentId,
          amountPaise,
          reason,
          idempotencyKey: `rf_ui_${Date.now()}`,
          simulationOverride: simOutcome,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ ok: false, msg: json.error?.message || 'Refund failed' });
      } else {
        setFeedback({
          ok: json.data.refund.status === 'SUCCEEDED',
          msg:
            json.data.refund.status === 'SUCCEEDED'
              ? `${json.data.refund.refundRef} settled (${formatInrFromPaise(json.data.refund.amountPaise)}).`
              : `${json.data.refund.refundRef} FAILED; available balance untouched.`,
        });
        await refresh();
      }
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof Error ? err.message : 'Invalid input' });
    } finally {
      setBusy(false);
    }
  }

  async function handleRetry(refundId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/refunds/${refundId}/retry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ simulationOverride: 'SUCCEEDED' }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ ok: false, msg: json.error?.message || 'Retry failed' });
      } else {
        setFeedback({
          ok: true,
          msg: `Retried ${json.data.refund.refundRef} → ${json.data.refund.status}`,
        });
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  const selectedPayment = eligible.find((p) => p.id === paymentId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight text-ink">Refunds</h1>
          <span className="text-[11px] font-mono text-muted">{refunds.length} records</span>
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
            backgroundColor: feedback.ok ? 'var(--tone-ok-bg)' : 'var(--tone-warn-bg)',
            color: feedback.ok ? 'var(--tone-ok-fg)' : 'var(--tone-warn-fg)',
            borderColor: feedback.ok ? 'var(--tone-ok-border)' : 'var(--tone-warn-border)',
          }}
        >
          {feedback.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{feedback.msg}</span>
        </div>
      )}

      {canOperate && (
        <form
          onSubmit={handleCreateRefund}
          className="bg-surface border border-hairline rounded-sm p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-ink">Issue Partial / Full Refund</span>
            {selectedPayment && (
              <span className="text-xs font-mono text-accent-text">
                Avail: {formatInrFromPaise(selectedPayment.amountPaise - selectedPayment.refundedPaise)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4">
              <label className="block text-[11px] text-secondary mb-1">Payment</label>
              <select
                value={paymentId}
                onChange={(e) => setPaymentId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-canvas border border-hairline rounded-sm text-ink"
              >
                {eligible.length === 0 ? (
                  <option value="">No refundable payments</option>
                ) : (
                  eligible.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.paymentRef} ({formatInrFromPaise(p.amountPaise - p.refundedPaise)})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] text-secondary mb-1">Amount (INR)</label>
              <input
                type="text"
                required
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-canvas border border-hairline rounded-sm text-ink"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] text-secondary mb-1">Outcome</label>
              <select
                value={simOutcome}
                onChange={(e) => setSimOutcome(e.target.value as 'SUCCEEDED' | 'FAILED')}
                className="w-full px-2.5 py-1.5 text-xs font-mono bg-canvas border border-hairline rounded-sm text-ink"
              >
                <option value="SUCCEEDED">SUCCEEDED</option>
                <option value="FAILED">Simulate FAILED</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] text-secondary mb-1">Reason</label>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs bg-canvas border border-hairline rounded-sm text-ink"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={busy || !paymentId}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-fg rounded-sm cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Submit
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="bg-surface border border-hairline rounded-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-hairline bg-subtle/50 text-[10px] font-mono uppercase tracking-wider text-muted">
                <th className="py-2.5 px-4">Refund Ref</th>
                <th className="py-2.5 px-4">Payment</th>
                <th className="py-2.5 px-4">Reason</th>
                <th className="py-2.5 px-4 text-right">Amount</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-xs">
              {refunds.map((rf) => (
                <tr key={rf.id} className="hover:bg-subtle/40">
                  <td className="py-2.5 px-4 font-mono">
                    <div className="flex items-center gap-1.5">
                      <span className="text-ink font-medium">{rf.refundRef}</span>
                      <OriginTag isSeeded={rf.isSeeded} />
                    </div>
                    <div className="text-[10px] text-muted mt-0.5">retries: {rf.retryCount}</div>
                  </td>
                  <td className="py-2.5 px-4">
                    <Link
                      href={`/payments/${rf.paymentId}`}
                      className="font-mono text-accent-text hover:underline"
                    >
                      {rf.paymentRef}
                    </Link>
                    <div className="text-[11px] text-muted">{rf.customerName}</div>
                  </td>
                  <td className="py-2.5 px-4 text-secondary max-w-xs">
                    <div>{rf.reason}</div>
                    {rf.failureReason && (
                      <div className="text-[10px] font-mono mt-0.5" style={{ color: 'var(--tone-err-fg)' }}>
                        {rf.failureReason}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-ink font-medium">
                    <div>{formatInrFromPaise(rf.amountPaise)}</div>
                    <div className="text-[10px] text-muted">
                      of {formatInrFromPaise(rf.paymentAmountPaise)}
                    </div>
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusBadge status={rf.status} />
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    {canOperate && rf.status === 'FAILED' ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRetry(rf.id)}
                        className="px-2.5 py-1 text-[11px] font-mono bg-canvas hover:bg-subtle text-ink border border-hairline rounded-sm cursor-pointer"
                      >
                        Retry
                      </button>
                    ) : (
                      <span className="text-[11px] font-mono text-muted">
                        {rf.providerRefundId || '—'}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
