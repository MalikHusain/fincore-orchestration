'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Search,
  Plus,
  X,
  Copy,
  Check,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Repeat,
} from 'lucide-react';
import { formatInrFromPaise, rupeesInputToPaise } from '@/lib/money';
import { StatusBadge, OriginTag } from './StatusBadge';

interface PaymentRow {
  id: string;
  paymentRef: string;
  customerId: string;
  customerName: string;
  customerRef: string;
  providerId: string;
  providerName: string;
  amountPaise: number;
  refundedPaise: number;
  currency: string;
  paymentMethod: string;
  status: string;
  idempotencyKey: string;
  providerTransactionId: string | null;
  isSeeded: boolean;
  createdAt: string;
}

interface CustomerOption {
  id: string;
  name: string;
  externalRef: string;
}

interface ProviderOption {
  id: string;
  name: string;
  code: string;
}

const STATUS_TABS = ['ALL', 'SUCCEEDED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'UNCERTAIN', 'FAILED'];

export function PaymentsClient({
  initialPayments,
  customers,
  providers,
  canWrite,
}: {
  initialPayments: PaymentRow[];
  customers: CustomerOption[];
  providers: ProviderOption[];
  canWrite: boolean;
}) {
  const searchParams = useSearchParams();
  const [payments, setPayments] = useState<PaymentRow[]>(initialPayments);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [providerFilter, setProviderFilter] = useState('ALL');
  const [loading, setLoading] = useState(false);

  // Initiate Payment Modal
  const [modalOpen, setModalOpen] = useState(searchParams.get('new') === '1');
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? '');
  const [providerId, setProviderId] = useState(providers[0]?.id ?? 'provider_alpha');
  const [amountRupees, setAmountRupees] = useState('1250.00');
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'CARD_SIM' | 'NETBANKING_SIM' | 'WALLET_SIM'>('UPI');
  const [description, setDescription] = useState('Order settlement simulation');
  const [idempotencyKey, setIdempotencyKey] = useState(() => `idem_${Math.random().toString(36).slice(2, 10)}`);
  const [simulationOverride, setSimulationOverride] = useState<string>('AUTO');
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{
    type: 'success' | 'replay' | 'error';
    message: string;
    paymentId?: string;
    paymentRef?: string;
  } | null>(null);

  const fetchPayments = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (methodFilter !== 'ALL') params.set('method', methodFilter);
      if (providerFilter !== 'ALL') params.set('providerId', providerFilter);

      const res = await fetch(`/api/v1/payments?${params.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (json.ok) {
        setPayments(json.data.payments);
      }
    } finally {
      setLoading(false);
    }
  }, [q, statusFilter, methodFilter, providerFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchPayments();
    }, 180);
    return () => clearTimeout(timer);
  }, [fetchPayments]);

  async function submitPayment(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setSubmitting(true);
    setSubmitResult(null);

    try {
      const amountPaise = rupeesInputToPaise(amountRupees);
      const res = await fetch('/api/v1/payments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          customerId,
          providerId,
          amountPaise,
          paymentMethod,
          idempotencyKey,
          description,
          simulationOverride: simulationOverride === 'AUTO' ? undefined : simulationOverride,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setSubmitResult({
          type: 'error',
          message: `${json.error?.code || res.status}: ${json.error?.message || 'Payment failed'}`,
        });
      } else if (json.data.idempotentReplay) {
        setSubmitResult({
          type: 'replay',
          message: `Idempotent replay intercepted (hits: ${json.data.duplicateHitCount}). Returned existing ${json.data.payment.paymentRef} without creating a duplicate charge.`,
          paymentId: json.data.payment.id,
          paymentRef: json.data.payment.paymentRef,
        });
      } else {
        setSubmitResult({
          type: 'success',
          message: `Created ${json.data.payment.paymentRef} in state ${json.data.payment.status} (${formatInrFromPaise(json.data.payment.amountPaise)}).`,
          paymentId: json.data.payment.id,
          paymentRef: json.data.payment.paymentRef,
        });
        await fetchPayments();
      }
    } catch (err) {
      setSubmitResult({
        type: 'error',
        message: err instanceof Error ? err.message : 'Invalid payment input',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">Payments</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Idempotent payment orchestration with state machine enforcement and integer paise accounting.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchPayments()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#151b24] hover:bg-[#1b2330] text-slate-200 border border-[#242e3d] rounded cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={() => {
                setIdempotencyKey(`idem_${Math.random().toString(36).slice(2, 10)}`);
                setSubmitResult(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Initiate Payment
            </button>
          )}
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="bg-[#151b24] border border-[#242e3d] rounded p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search paymentRef, idempotencyKey, providerTxId, customer..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#0f141b] border border-[#242e3d] rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 font-mono"
            />
          </div>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            aria-label="Filter by payment method"
            className="px-2.5 py-1.5 text-xs bg-[#0f141b] border border-[#242e3d] rounded text-slate-200 focus:outline-none focus:border-blue-500"
          >
            <option value="ALL">All Methods</option>
            <option value="UPI">UPI</option>
            <option value="CARD_SIM">CARD_SIM</option>
            <option value="NETBANKING_SIM">NETBANKING_SIM</option>
            <option value="WALLET_SIM">WALLET_SIM</option>
          </select>

          <select
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            aria-label="Filter by provider"
            className="px-2.5 py-1.5 text-xs bg-[#0f141b] border border-[#242e3d] rounded text-slate-200 focus:outline-none focus:border-blue-500"
          >
            <option value="ALL">All Providers</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#242e3d]">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-2.5 py-1 text-[11px] font-mono rounded transition-colors cursor-pointer ${
                statusFilter === tab
                  ? 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Payments Table */}
      <div className="bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#242e3d] bg-[#0f141b] text-[10px] font-mono uppercase tracking-wider text-slate-400">
                <th className="py-2.5 px-4">Payment Ref</th>
                <th className="py-2.5 px-4">Customer</th>
                <th className="py-2.5 px-4">Provider / Method</th>
                <th className="py-2.5 px-4">Idempotency Key</th>
                <th className="py-2.5 px-4 text-right">Amount (INR)</th>
                <th className="py-2.5 px-4 text-right">Refunded</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Created (UTC)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242e3d] text-xs">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    No payments match your active filter criteria.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="hover:bg-[#1b2330]/60 transition-colors">
                    <td className="py-2.5 px-4 font-mono">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/payments/${p.id}`}
                          className="text-blue-400 hover:text-blue-300 hover:underline font-medium"
                        >
                          {p.paymentRef}
                        </Link>
                        <OriginTag isSeeded={p.isSeeded} />
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="text-slate-200">{p.customerName}</div>
                      <div className="text-[10px] font-mono text-slate-500">{p.customerRef}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="text-slate-300">{p.providerName}</div>
                      <div className="text-[10px] font-mono text-slate-500">{p.paymentMethod}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        {p.idempotencyKey}
                        <CopyButton text={p.idempotencyKey} />
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-100">
                      <div>{formatInrFromPaise(p.amountPaise)}</div>
                      <div className="text-[10px] text-slate-500">{p.amountPaise} p</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-sky-400">
                      {p.refundedPaise > 0 ? formatInrFromPaise(p.refundedPaise) : '—'}
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusBadge status={p.status} />
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                      {new Date(p.createdAt).toISOString().replace('T', ' ').slice(0, 19)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Initiate Payment Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#151b24] border border-[#334155] rounded overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#242e3d] flex items-center justify-between bg-[#0f141b]">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">Initiate Simulated Payment</h2>
                <p className="text-[11px] text-slate-400">
                  Submit again with the same Idempotency Key to observe replay protection.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={submitPayment} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Customer</label>
                  <select
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs bg-[#0f141b] border border-[#242e3d] rounded text-slate-100"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">Provider Adapter</label>
                  <select
                    value={providerId}
                    onChange={(e) => setProviderId(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs bg-[#0f141b] border border-[#242e3d] rounded text-slate-100"
                  >
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Amount (INR)</label>
                  <input
                    type="text"
                    required
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#0f141b] border border-[#242e3d] rounded text-slate-100"
                    placeholder="1250.00"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">Payment Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(
                        e.target.value as 'UPI' | 'CARD_SIM' | 'NETBANKING_SIM' | 'WALLET_SIM',
                      )
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#0f141b] border border-[#242e3d] rounded text-slate-100"
                  >
                    <option value="UPI">UPI</option>
                    <option value="CARD_SIM">CARD_SIM</option>
                    <option value="NETBANKING_SIM">NETBANKING_SIM</option>
                    <option value="WALLET_SIM">WALLET_SIM</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs text-slate-300">Idempotency Key</label>
                    <button
                      type="button"
                      onClick={() =>
                        setIdempotencyKey(`idem_${Math.random().toString(36).slice(2, 10)}`)
                      }
                      className="text-[10px] font-mono text-blue-400 hover:underline cursor-pointer"
                    >
                      Regenerate
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={idempotencyKey}
                    onChange={(e) => setIdempotencyKey(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#0f141b] border border-[#242e3d] rounded text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">Provider Simulation</label>
                  <select
                    value={simulationOverride}
                    onChange={(e) => setSimulationOverride(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#0f141b] border border-[#242e3d] rounded text-slate-100"
                  >
                    <option value="AUTO">Use Provider Profile</option>
                    <option value="SUCCEEDED">Force SUCCEEDED</option>
                    <option value="FAILED">Force FAILED</option>
                    <option value="TIMEOUT">Force TIMEOUT (Uncertain)</option>
                    <option value="UNAVAILABLE">Force 503 UNAVAILABLE</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Description</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-[#0f141b] border border-[#242e3d] rounded text-slate-100"
                />
              </div>

              {submitResult && (
                <div
                  className={`p-3 rounded border text-xs flex items-start gap-2 ${
                    submitResult.type === 'error'
                      ? 'bg-red-500/10 border-red-500/30 text-red-300'
                      : submitResult.type === 'replay'
                        ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                        : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                  }`}
                >
                  {submitResult.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : submitResult.type === 'replay' ? (
                    <Repeat className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <div>{submitResult.message}</div>
                    {submitResult.paymentId && (
                      <Link
                        href={`/payments/${submitResult.paymentId}`}
                        className="inline-block font-mono text-blue-400 hover:underline"
                      >
                        Inspect {submitResult.paymentRef} →
                      </Link>
                    )}
                  </div>
                </div>
              )}

              <div className="pt-2 flex flex-wrap items-center justify-end gap-2 border-t border-[#242e3d]">
                <button
                  type="button"
                  onClick={() => void submitPayment()}
                  disabled={submitting}
                  title="Send the exact same payload and idempotency key again"
                  className="px-3 py-2 text-xs font-mono bg-[#0f141b] hover:bg-[#1b2330] text-amber-300 border border-amber-500/30 rounded cursor-pointer"
                >
                  Submit Duplicate Retry
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded cursor-pointer"
                >
                  {submitting ? 'Processing...' : 'Execute Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
      className="p-0.5 text-slate-500 hover:text-slate-300 cursor-pointer"
      aria-label="Copy idempotency key"
    >
      {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
    </button>
  );
}
