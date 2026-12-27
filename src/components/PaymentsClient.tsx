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
          message: `Idempotent replay (${json.data.duplicateHitCount}x): returned existing ${json.data.payment.paymentRef}.`,
          paymentId: json.data.payment.id,
          paymentRef: json.data.payment.paymentRef,
        });
      } else {
        setSubmitResult({
          type: 'success',
          message: `${json.data.payment.paymentRef} → ${json.data.payment.status} (${formatInrFromPaise(json.data.payment.amountPaise)})`,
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight text-ink">Payments</h1>
          <span className="text-[11px] font-mono text-muted">{payments.length} records</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchPayments()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-surface hover:bg-subtle text-ink border border-hairline rounded-sm cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={() => {
                setIdempotencyKey(`idem_${Math.random().toString(36).slice(2, 10)}`);
                setSubmitResult(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-accent hover:bg-accent-hover text-accent-fg rounded-sm cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Initiate Payment
            </button>
          )}
        </div>
      </div>

      {/* Unified Filter Bar */}
      <div className="bg-surface border border-hairline rounded-sm p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search ref, idempotency key, provider tx, customer..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-canvas border border-hairline rounded-sm text-ink placeholder:text-muted focus:outline-none focus:border-accent font-mono"
            />
          </div>

          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            aria-label="Filter by payment method"
            className="px-2.5 py-1.5 text-xs bg-canvas border border-hairline rounded-sm text-ink focus:outline-none focus:border-accent"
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
            className="px-2.5 py-1.5 text-xs bg-canvas border border-hairline rounded-sm text-ink focus:outline-none focus:border-accent"
          >
            <option value="ALL">All Providers</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-hairline">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`px-2.5 py-1 text-[11px] font-mono rounded-sm transition-colors cursor-pointer ${
                statusFilter === tab
                  ? 'bg-accent text-accent-fg font-medium'
                  : 'text-secondary hover:bg-subtle'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="bg-surface border border-hairline rounded-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-hairline bg-subtle/50 text-[10px] font-mono uppercase tracking-wider text-muted">
                <th className="py-2.5 px-3">Ref</th>
                <th className="py-2.5 px-3">Customer</th>
                <th className="py-2.5 px-3">Rail</th>
                <th className="py-2.5 px-3">Idempotency</th>
                <th className="py-2.5 px-3 text-right">Amount</th>
                <th className="py-2.5 px-3 text-right hidden xl:table-cell">Refunded</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right hidden xl:table-cell">UTC</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-xs">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted font-mono">
                    No matching payments.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="hover:bg-subtle/40 transition-colors">
                    <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <Link
                          href={`/payments/${p.id}`}
                          className="text-accent-text hover:underline font-medium"
                        >
                          {p.paymentRef}
                        </Link>
                        <OriginTag isSeeded={p.isSeeded} />
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="text-ink font-medium truncate max-w-[155px]">{p.customerName}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="text-secondary truncate max-w-[115px]">{p.providerId.replace('provider_', '').toUpperCase()}</div>
                      <div className="text-[10px] font-mono text-muted">{p.paymentMethod}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-secondary">
                      <span className="inline-flex items-center gap-1 max-w-[125px]">
                        <span className="truncate">{p.idempotencyKey}</span>
                        <CopyButton text={p.idempotencyKey} />
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink font-medium whitespace-nowrap">
                      <div>{formatInrFromPaise(p.amountPaise)}</div>
                      <div className="text-[10px] text-muted">{p.amountPaise} p</div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-secondary whitespace-nowrap hidden xl:table-cell">
                      {p.refundedPaise > 0 ? formatInrFromPaise(p.refundedPaise) : '—'}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge status={p.status} />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-[11px] text-muted whitespace-nowrap hidden xl:table-cell">
                      {new Date(p.createdAt).toISOString().slice(5, 16).replace('T', ' ')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-surface border border-strong rounded-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-hairline flex items-center justify-between bg-subtle/50">
              <h2 className="text-sm font-semibold text-ink">Initiate Simulated Payment</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-muted hover:text-ink cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={submitPayment} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-secondary mb-1">Customer</label>
                  <select
                    value={customerId}
                    onChange={(e) => setCustomerId(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs bg-canvas border border-hairline rounded-sm text-ink"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-secondary mb-1">Provider Adapter</label>
                  <select
                    value={providerId}
                    onChange={(e) => setProviderId(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs bg-canvas border border-hairline rounded-sm text-ink"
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
                  <label className="block text-xs text-secondary mb-1">Amount (INR)</label>
                  <input
                    type="text"
                    required
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-canvas border border-hairline rounded-sm text-ink"
                  />
                </div>

                <div>
                  <label className="block text-xs text-secondary mb-1">Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(
                        e.target.value as 'UPI' | 'CARD_SIM' | 'NETBANKING_SIM' | 'WALLET_SIM',
                      )
                    }
                    className="w-full px-2.5 py-2 text-xs font-mono bg-canvas border border-hairline rounded-sm text-ink"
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
                    <label className="text-xs text-secondary">Idempotency Key</label>
                    <button
                      type="button"
                      onClick={() =>
                        setIdempotencyKey(`idem_${Math.random().toString(36).slice(2, 10)}`)
                      }
                      className="text-[10px] font-mono text-accent-text hover:underline cursor-pointer"
                    >
                      New Key
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={idempotencyKey}
                    onChange={(e) => setIdempotencyKey(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-canvas border border-hairline rounded-sm text-ink"
                  />
                </div>

                <div>
                  <label className="block text-xs text-secondary mb-1">Outcome Override</label>
                  <select
                    value={simulationOverride}
                    onChange={(e) => setSimulationOverride(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-canvas border border-hairline rounded-sm text-ink"
                  >
                    <option value="AUTO">Provider Default</option>
                    <option value="SUCCEEDED">SUCCEEDED</option>
                    <option value="FAILED">FAILED</option>
                    <option value="TIMEOUT">TIMEOUT (Uncertain)</option>
                    <option value="UNAVAILABLE">503 UNAVAILABLE</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-secondary mb-1">Reference Note</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-2.5 py-2 text-xs bg-canvas border border-hairline rounded-sm text-ink"
                />
              </div>

              {submitResult && (
                <div
                  className="p-3 rounded-sm border text-xs flex items-start gap-2"
                  style={{
                    backgroundColor:
                      submitResult.type === 'error'
                        ? 'var(--tone-err-bg)'
                        : submitResult.type === 'replay'
                          ? 'var(--tone-warn-bg)'
                          : 'var(--tone-ok-bg)',
                    color:
                      submitResult.type === 'error'
                        ? 'var(--tone-err-fg)'
                        : submitResult.type === 'replay'
                          ? 'var(--tone-warn-fg)'
                          : 'var(--tone-ok-fg)',
                    borderColor:
                      submitResult.type === 'error'
                        ? 'var(--tone-err-border)'
                        : submitResult.type === 'replay'
                          ? 'var(--tone-warn-border)'
                          : 'var(--tone-ok-border)',
                  }}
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
                        className="inline-block font-mono underline"
                      >
                        Inspect {submitResult.paymentRef} →
                      </Link>
                    )}
                  </div>
                </div>
              )}

              <div className="pt-3 flex flex-wrap items-center justify-end gap-2 border-t border-hairline">
                <button
                  type="button"
                  onClick={() => void submitPayment()}
                  disabled={submitting}
                  className="px-3 py-2 text-xs font-mono bg-canvas hover:bg-subtle text-ink border border-hairline rounded-sm cursor-pointer"
                >
                  Submit Duplicate Retry
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-fg rounded-sm cursor-pointer"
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
      className="p-0.5 text-muted hover:text-ink cursor-pointer"
      aria-label="Copy idempotency key"
    >
      {copied ? (
        <Check className="w-3 h-3" style={{ color: 'var(--tone-ok-fg)' }} />
      ) : (
        <Copy className="w-3 h-3" />
      )}
    </button>
  );
}
