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
              ? `Refund ${json.data.refund.refundRef} settled (${formatInrFromPaise(json.data.refund.amountPaise)}).`
              : `Refund ${json.data.refund.refundRef} recorded as FAILED without altering available balance.`,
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
          msg: `Retried ${json.data.refund.refundRef} -> ${json.data.refund.status}. Ledger updated.`,
        });
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  const selectedPayment = eligible.find((p) => p.id === paymentId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">Refunds</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Partial &amp; full refund orchestration with refundable bound enforcement and safe retry recovery.
          </p>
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

      {feedback && (
        <div
          className={`p-3 rounded border text-xs flex items-center gap-2 ${
            feedback.ok
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-200'
          }`}
        >
          {feedback.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{feedback.msg}</span>
        </div>
      )}

      {canOperate && (
        <form
          onSubmit={handleCreateRefund}
          className="bg-[#151b24] border border-[#242e3d] rounded p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Create Refund</h2>
            {selectedPayment && (
              <span className="text-xs font-mono text-sky-400">
                Remaining Refundable:{' '}
                {formatInrFromPaise(selectedPayment.amountPaise - selectedPayment.refundedPaise)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-400 mb-1">Eligible Payment</label>
              <select
                value={paymentId}
                onChange={(e) => setPaymentId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono bg-[#0f141b] border border-[#242e3d] rounded text-slate-100"
              >
                {eligible.length === 0 ? (
                  <option value="">No refundable payments available</option>
                ) : (
                  eligible.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.paymentRef} · {p.customerName} (Avail:{' '}
                      {formatInrFromPaise(p.amountPaise - p.refundedPaise)})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Amount (INR)</label>
              <input
                type="text"
                required
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono bg-[#0f141b] border border-[#242e3d] rounded text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Provider Simulation</label>
              <select
                value={simOutcome}
                onChange={(e) => setSimOutcome(e.target.value as 'SUCCEEDED' | 'FAILED')}
                className="w-full px-2.5 py-2 text-xs font-mono bg-[#0f141b] border border-[#242e3d] rounded text-slate-100"
              >
                <option value="SUCCEEDED">SUCCEEDED</option>
                <option value="FAILED">Simulate Provider FAILED</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[240px]">
              <label className="block text-xs text-slate-400 mb-1">Refund Reason</label>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-[#0f141b] border border-[#242e3d] rounded text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !paymentId}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {busy ? 'Executing...' : 'Submit Refund'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#242e3d] bg-[#0f141b] text-[10px] font-mono uppercase tracking-wider text-slate-400">
                <th className="py-2.5 px-4">Refund Ref</th>
                <th className="py-2.5 px-4">Payment</th>
                <th className="py-2.5 px-4">Reason</th>
                <th className="py-2.5 px-4 text-right">Refund Amount</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242e3d] text-xs">
              {refunds.map((rf) => (
                <tr key={rf.id} className="hover:bg-[#1b2330]/60">
                  <td className="py-2.5 px-4 font-mono">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-200">{rf.refundRef}</span>
                      <OriginTag isSeeded={rf.isSeeded} />
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      retries: {rf.retryCount}
                    </div>
                  </td>
                  <td className="py-2.5 px-4">
                    <Link
                      href={`/payments/${rf.paymentId}`}
                      className="font-mono text-blue-400 hover:underline"
                    >
                      {rf.paymentRef}
                    </Link>
                    <div className="text-[11px] text-slate-400">{rf.customerName}</div>
                  </td>
                  <td className="py-2.5 px-4 text-slate-300 max-w-xs">
                    <div>{rf.reason}</div>
                    {rf.failureReason && (
                      <div className="text-[10px] font-mono text-red-400 mt-0.5">
                        {rf.failureReason}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-100">
                    <div>{formatInrFromPaise(rf.amountPaise)}</div>
                    <div className="text-[10px] text-slate-500">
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
                        className="px-2.5 py-1 text-[11px] font-mono bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 rounded cursor-pointer"
                      >
                        Retry Refund
                      </button>
                    ) : (
                      <span className="text-[11px] font-mono text-slate-500">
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
