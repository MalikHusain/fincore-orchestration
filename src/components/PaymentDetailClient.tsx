'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ShieldCheck,
  RotateCcw,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  Webhook,
  BookOpen,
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
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Refund inline form
  const remainingPaise = data.payment.amountPaise - data.payment.refundedPaise;
  const [refundInr, setRefundInr] = useState((remainingPaise / 100).toFixed(2));
  const [refundReason, setRefundReason] = useState('Customer requested partial/full refund');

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
        setFeedback({
          ok: true,
          msg: `Provider queried. Payment transitioned to ${json.data.payment.status}.`,
        });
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
          msg: `Refund ${json.data.refund.refundRef} processed with status ${json.data.refund.status}.`,
        });
        await reloadDetails();
      }
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof Error ? err.message : 'Invalid refund amount' });
    } finally {
      setActionBusy(false);
    }
  }

  const p = data.payment;
  const canRecover = p.status === 'UNCERTAIN' || p.status === 'PROCESSING';
  const canRefund = (p.status === 'SUCCEEDED' || p.status === 'PARTIALLY_REFUNDED') && remainingPaise > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            href="/payments"
            className="p-2 rounded bg-[#151b24] border border-[#242e3d] text-slate-300 hover:text-white"
            aria-label="Back to payments"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-semibold font-mono text-slate-100">{p.paymentRef}</h1>
              <StatusBadge status={p.status} />
              <OriginTag isSeeded={p.isSeeded} />
            </div>
            <p className="text-xs text-slate-400 mt-0.5">{p.description}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canOperate && canRecover && (
            <>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleRecover('SUCCEEDED')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white rounded cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Query Provider &amp; Settle
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleRecover('FAILED')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#151b24] hover:bg-[#1b2330] text-red-300 border border-red-500/30 rounded cursor-pointer"
              >
                Confirm Failed
              </button>
            </>
          )}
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

      {/* Key summary strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 bg-[#151b24] border border-[#242e3d] rounded divide-y md:divide-y-0 md:divide-x divide-[#242e3d]">
        <div className="p-4">
          <div className="text-[10px] font-mono uppercase text-slate-400">Authorized Amount</div>
          <div className="mt-1 text-base font-mono font-semibold tabular-nums text-slate-100">
            {formatInrFromPaise(p.amountPaise)}
          </div>
          <div className="text-[10px] font-mono text-slate-500">{p.amountPaise} paise</div>
        </div>
        <div className="p-4">
          <div className="text-[10px] font-mono uppercase text-slate-400">Refunded / Remaining</div>
          <div className="mt-1 text-base font-mono font-semibold tabular-nums text-sky-400">
            {formatInrFromPaise(p.refundedPaise)}
          </div>
          <div className="text-[10px] font-mono text-slate-500">
            Avail: {formatInrFromPaise(remainingPaise)}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[10px] font-mono uppercase text-slate-400">Customer</div>
          <div className="mt-1 text-xs font-medium text-slate-200 truncate">{data.customer.name}</div>
          <div className="text-[10px] font-mono text-slate-500">{data.customer.externalRef}</div>
        </div>
        <div className="p-4">
          <div className="text-[10px] font-mono uppercase text-slate-400">Provider Tx ID</div>
          <div className="mt-1 text-xs font-mono text-slate-200 truncate">
            {p.providerTransactionId || '—'}
          </div>
          <div className="text-[10px] font-mono text-slate-500">
            {data.provider.name} · {p.paymentMethod}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[10px] font-mono uppercase text-slate-400">Created (UTC)</div>
          <div className="mt-1 text-xs font-mono text-slate-200">
            {new Date(p.createdAt).toISOString().slice(0, 19).replace('T', ' ')}
          </div>
          <div className="text-[10px] font-mono text-slate-500">
            Updated {new Date(p.updatedAt).toISOString().slice(11, 19)}
          </div>
        </div>
      </div>

      {/* Main 2-column inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left column: State Machine, Attempts, Idempotency */}
        <div className="lg:col-span-6 space-y-5">
          {/* State machine progression */}
          <div className="bg-[#151b24] border border-[#242e3d] rounded p-5">
            <h2 className="text-sm font-semibold text-slate-100 mb-3">State Machine Lifecycle</h2>
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              {STATE_NODES.map((node, i) => (
                <React.Fragment key={node}>
                  <span
                    className={`px-2.5 py-1 rounded border ${
                      node === p.status ||
                      (node === 'SUCCEEDED' &&
                        ['PARTIALLY_REFUNDED', 'REFUNDED'].includes(p.status))
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-[#0f141b] border-[#242e3d] text-slate-400'
                    }`}
                  >
                    {node}
                  </span>
                  {i < STATE_NODES.length - 1 && <span className="text-slate-600">→</span>}
                </React.Fragment>
              ))}
              {['FAILED', 'UNCERTAIN', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(p.status) && (
                <>
                  <span className="text-slate-600">→</span>
                  <StatusBadge status={p.status} />
                </>
              )}
            </div>
            {p.failureReason && (
              <div className="mt-3 p-2.5 rounded bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 font-mono">
                {p.failureCode}: {p.failureReason}
              </div>
            )}
          </div>

          {/* Idempotency Record */}
          <div className="bg-[#151b24] border border-[#242e3d] rounded p-5">
            <div className="flex items-center gap-2 mb-3">
              <KeyRound className="w-4 h-4 text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-100">Idempotency Guard</h2>
            </div>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-400">Idempotency Key</dt>
                <dd className="font-mono text-slate-200">{p.idempotencyKey}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-400">Payload SHA-256</dt>
                <dd className="font-mono text-slate-400 truncate max-w-[260px]">
                  {data.idempotencyRecord?.requestHash ?? '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-400">Duplicate Replays Blocked</dt>
                <dd className="font-mono text-emerald-400">
                  {data.idempotencyRecord?.duplicateHitCount ?? 0}
                </dd>
              </div>
            </dl>
          </div>

          {/* Provider Attempts */}
          <div className="bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#242e3d]">
              <h2 className="text-sm font-semibold text-slate-100">Provider Execution Attempts</h2>
            </div>
            <div className="divide-y divide-[#242e3d]">
              {data.attempts.map((att) => (
                <div key={att.id} className="p-4 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-mono">
                      <span className="text-slate-300">Attempt #{att.attemptNumber}</span>
                      <StatusBadge status={att.status} />
                    </div>
                    <span className="font-mono text-slate-400">{att.latencyMs} ms</span>
                  </div>
                  {att.errorMessage && (
                    <div className="text-[11px] text-amber-300 font-mono">{att.errorMessage}</div>
                  )}
                  <pre className="p-2.5 rounded bg-[#0a0d12] border border-[#242e3d] text-[11px] font-mono text-slate-300 overflow-x-auto">
                    {JSON.stringify(att.responsePayload, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right column: Ledger Postings, Refunds, Webhooks */}
        <div className="lg:col-span-6 space-y-5">
          {/* Double-Entry Ledger Postings */}
          <div className="bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#242e3d] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-slate-100">Double-Entry Ledger Postings</h2>
              </div>
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            </div>
            {data.ledgerTransactions.length === 0 ? (
              <div className="p-5 text-xs text-slate-400">
                No ledger postings recorded (only verified settled payments/refunds post to the ledger).
              </div>
            ) : (
              <div className="divide-y divide-[#242e3d]">
                {data.ledgerTransactions.map((tx) => (
                  <div key={tx.id} className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-slate-200">{tx.txRef}</span>
                      <StatusBadge status={tx.referenceType} />
                    </div>
                    <div className="text-[11px] text-slate-400">{tx.description}</div>
                    <table className="w-full text-xs border border-[#242e3d] bg-[#0f141b]">
                      <thead>
                        <tr className="border-b border-[#242e3d] text-[10px] font-mono text-slate-400">
                          <th className="py-1.5 px-2.5 text-left">Account</th>
                          <th className="py-1.5 px-2.5 text-right">Debit</th>
                          <th className="py-1.5 px-2.5 text-right">Credit</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#242e3d] font-mono">
                        {tx.entries.map((entry) => (
                          <tr key={entry.id}>
                            <td className="py-1.5 px-2.5 text-slate-300">{entry.accountCode}</td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums text-emerald-400">
                              {entry.entryType === 'DEBIT'
                                ? formatInrFromPaise(entry.amountPaise)
                                : '—'}
                            </td>
                            <td className="py-1.5 px-2.5 text-right tabular-nums text-sky-400">
                              {entry.entryType === 'CREDIT'
                                ? formatInrFromPaise(entry.amountPaise)
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Issue Refund + Refund History */}
          <div className="bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#242e3d] flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-100">Refund Orchestration</h2>
            </div>

            {canOperate && canRefund && (
              <form onSubmit={handleRefund} className="p-4 border-b border-[#242e3d] bg-[#0f141b] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Refund Amount (INR) — Max {formatInrFromPaise(remainingPaise)}
                    </label>
                    <input
                      type="text"
                      required
                      value={refundInr}
                      onChange={(e) => setRefundInr(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#151b24] border border-[#242e3d] rounded text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Reason</label>
                    <input
                      type="text"
                      required
                      value={refundReason}
                      onChange={(e) => setRefundReason(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-[#151b24] border border-[#242e3d] rounded text-slate-100"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="px-3 py-1.5 text-xs font-medium bg-sky-600 hover:bg-sky-500 text-white rounded cursor-pointer"
                >
                  {actionBusy ? 'Processing Refund...' : 'Issue Refund'}
                </button>
              </form>
            )}

            <div className="divide-y divide-[#242e3d]">
              {data.refunds.length === 0 ? (
                <div className="p-4 text-xs text-slate-400">No refunds issued for this payment.</div>
              ) : (
                data.refunds.map((rf) => (
                  <div key={rf.id} className="p-4 text-xs flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 font-mono">
                        <span className="text-slate-200">{rf.refundRef}</span>
                        <StatusBadge status={rf.status} />
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">{rf.reason}</div>
                    </div>
                    <div className="font-mono tabular-nums text-slate-100">
                      {formatInrFromPaise(rf.amountPaise)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Webhook Events */}
          <div className="bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#242e3d] flex items-center gap-2">
              <Webhook className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-slate-100">Associated Webhook Events</h2>
            </div>
            <div className="divide-y divide-[#242e3d]">
              {data.webhooks.length === 0 ? (
                <div className="p-4 text-xs text-slate-400">No webhook events recorded yet.</div>
              ) : (
                data.webhooks.map((wh) => (
                  <div key={wh.id} className="p-4 text-xs flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 font-mono">
                        <span className="text-slate-200">{wh.eventType}</span>
                        <StatusBadge status={wh.processingStatus} />
                      </div>
                      <div className="mt-0.5 text-[11px] font-mono text-slate-500">
                        {wh.eventId} · HMAC {wh.signatureVerified ? 'VERIFIED' : 'INVALID'}
                      </div>
                    </div>
                    <StatusBadge status={wh.deliveryStatus} />
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
