'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  ArrowUpRight,
  Clock,
  Activity,
} from 'lucide-react';
import { formatInrFromPaise, formatCompactInr } from '@/lib/money';
import { StatusBadge, OriginTag } from './StatusBadge';

interface OverviewPayload {
  kpis: {
    totalPayments: number;
    succeededPayments: number;
    failedPayments: number;
    pendingPayments: number;
    successRatePct: number;
    totalSuccessfulVolumePaise: number;
    totalRefundVolumePaise: number;
    netVolumePaise: number;
    authoritativeLedgerBalancePaise: number;
    duplicatesPrevented: number;
    webhookFailures: number;
    openDiscrepancies: number;
  };
  trialBalance: {
    totalDebitsPaise: number;
    totalCreditsPaise: number;
    isBalanced: boolean;
    variancePaise: number;
  };
  recentPayments: Array<{
    id: string;
    paymentRef: string;
    amountPaise: number;
    refundedPaise: number;
    status: string;
    paymentMethod: string;
    providerId: string;
    isSeeded: boolean;
    createdAt: string;
    customerName: string;
  }>;
  recentEvents: Array<{
    id: string;
    actorEmail: string;
    actorRole: string;
    action: string;
    resourceType: string;
    resourceId: string;
    correlationId: string;
    createdAt: string;
  }>;
  providerHealth: Array<{
    id: string;
    name: string;
    code: string;
    defaultOutcome: string;
    simulatedLatencyMs: number;
    isEnabled: boolean;
    txCount: number;
    successCount: number;
  }>;
  volumeSeries: Array<{
    day: string;
    succeededInr: number;
    failedInr: number;
    count: number;
  }>;
}

export function OverviewClient({ initialData }: { initialData: OverviewPayload }) {
  const [data, setData] = useState<OverviewPayload>(initialData);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch('/api/v1/overview', { cache: 'no-store' });
      const json = await res.json();
      if (json.ok) {
        setData(json.data);
      }
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    setData(initialData);
  }, [initialData]);

  const { kpis, trialBalance } = data;

  return (
    <div className="space-y-6">
      {/* Page header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Operations Overview
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Live PostgreSQL-backed payment throughput, double-entry ledger balance, and reliability telemetry.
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
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>
              LEDGER: {trialBalance.isBalanced ? 'BALANCED (DR = CR)' : 'IMBALANCE DETECTED'}
            </span>
          </div>
          <button
            type="button"
            onClick={refresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#151b24] hover:bg-[#1b2330] text-slate-200 border border-[#242e3d] rounded transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Unified hairline KPI strip — single structured container rather than fragmented cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 bg-[#151b24] border border-[#242e3d] rounded divide-y sm:divide-y-0 sm:divide-x divide-[#242e3d]">
        <div className="p-4">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Gross Captured Volume
          </div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-slate-100">
            {formatCompactInr(kpis.totalSuccessfulVolumePaise)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
            {kpis.succeededPayments} / {kpis.totalPayments} payments ({kpis.successRatePct}%)
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Ledger Merchant Balance
          </div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-emerald-400">
            {formatCompactInr(kpis.authoritativeLedgerBalancePaise)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Authoritative from <code className="font-mono text-slate-300">2000-MERCHANT</code>
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Refunded Volume
          </div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-sky-400">
            {formatCompactInr(kpis.totalRefundVolumePaise)}
          </div>
          <div className="mt-1 text-[11px] text-slate-400 font-mono tabular-nums">
            Net: {formatInrFromPaise(kpis.netVolumePaise)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Duplicates Blocked
          </div>
          <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-slate-100">
            {kpis.duplicatesPrevented}
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            Idempotency replays intercepted
          </div>
        </div>

        <div className="p-4">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
            Ops Attention Queue
          </div>
          <div className="mt-1.5 flex items-baseline gap-3 font-mono tabular-nums">
            <span className="text-xl font-semibold text-amber-400">
              {kpis.pendingPayments + kpis.openDiscrepancies + kpis.webhookFailures}
            </span>
            <span className="text-[11px] text-slate-400">
              {kpis.openDiscrepancies} recon · {kpis.webhookFailures} wh · {kpis.pendingPayments} pend
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-400">
            {kpis.failedPayments} declined payments
          </div>
        </div>
      </section>

      {/* Asymmetric 8/4 split: Volume chart + Provider adapters */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-[#151b24] border border-[#242e3d] rounded p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Daily Payment Settlement Trajectory (INR)
              </h2>
              <p className="text-xs text-slate-400">
                UTC day aggregation of captured vs declined payment attempts
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] font-mono text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" />
                Captured
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-red-500/80" />
                Declined
              </span>
            </div>
          </div>

          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.volumeSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="#242e3d" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="day"
                  stroke="#64748b"
                  fontSize={11}
                  tickLine={false}
                  axisLine={{ stroke: '#242e3d' }}
                />
                <YAxis
                  stroke="#64748b"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `₹${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                />
                <Tooltip
                  cursor={{ fill: '#1b2330' }}
                  contentStyle={{
                    backgroundColor: '#0a0d12',
                    border: '1px solid #334155',
                    borderRadius: '4px',
                    fontSize: '12px',
                    fontFamily: 'var(--font-ibm-plex-mono)',
                  }}
                  formatter={(value: number, name: string) => [
                    `₹${value.toLocaleString('en-IN')}`,
                    name === 'succeededInr' ? 'Captured' : 'Declined',
                  ]}
                />
                <Bar dataKey="succeededInr" fill="#10b981" radius={[2, 2, 0, 0]} maxBarSize={34} />
                <Bar dataKey="failedInr" fill="#ef4444" radius={[2, 2, 0, 0]} maxBarSize={34} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 bg-[#151b24] border border-[#242e3d] rounded p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-100">Simulated Provider Adapters</h2>
              <Link
                href="/settings"
                className="text-[11px] font-mono text-blue-400 hover:text-blue-300"
              >
                Configure →
              </Link>
            </div>
            <div className="divide-y divide-[#242e3d] border-t border-b border-[#242e3d]">
              {data.providerHealth.map((prov) => (
                <div key={prov.id} className="py-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-200 truncate">
                        {prov.name}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] font-mono text-slate-400">
                      <span>{prov.simulatedLatencyMs}ms</span>
                      <span>·</span>
                      <span>
                        {prov.successCount}/{prov.txCount} settled
                      </span>
                    </div>
                  </div>
                  <StatusBadge
                    status={prov.isEnabled ? prov.defaultOutcome : 'UNAVAILABLE'}
                    label={prov.isEnabled ? prov.defaultOutcome : 'DISABLED'}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-[#242e3d] text-[11px] font-mono space-y-1.5">
            <div className="flex items-center justify-between text-slate-400">
              <span>Trial Balance Debits</span>
              <span className="text-slate-200 tabular-nums">
                {formatInrFromPaise(trialBalance.totalDebitsPaise)}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>Trial Balance Credits</span>
              <span className="text-slate-200 tabular-nums">
                {formatInrFromPaise(trialBalance.totalCreditsPaise)}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-400">
              <span>Invariant Variance</span>
              <span
                className={
                  trialBalance.variancePaise === 0 ? 'text-emerald-400' : 'text-red-400'
                }
              >
                {formatInrFromPaise(trialBalance.variancePaise)}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom split: Recent Payments + Audit Stream */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#242e3d] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Recent Payment Activity</h2>
            <Link
              href="/payments"
              className="inline-flex items-center gap-1 text-xs font-mono text-blue-400 hover:text-blue-300"
            >
              All Payments
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#242e3d] bg-[#0f141b] text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-4">Payment Ref</th>
                  <th className="py-2.5 px-4">Customer</th>
                  <th className="py-2.5 px-4">Method</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242e3d] text-xs">
                {data.recentPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-[#1b2330]/60 transition-colors">
                    <td className="py-2.5 px-4 font-mono">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/payments/${p.id}`}
                          className="text-blue-400 hover:text-blue-300 hover:underline"
                        >
                          {p.paymentRef}
                        </Link>
                        <OriginTag isSeeded={p.isSeeded} />
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-300 truncate max-w-[180px]">
                      {p.customerName}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-400">
                      {p.paymentMethod}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-100">
                      {formatInrFromPaise(p.amountPaise)}
                    </td>
                    <td className="py-2.5 px-4">
                      <StatusBadge status={p.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-5 bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#242e3d] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-400" />
              <h2 className="text-sm font-semibold text-slate-100">System Audit Stream</h2>
            </div>
            <span className="text-[11px] font-mono text-slate-500">UTC</span>
          </div>
          <div className="divide-y divide-[#242e3d] max-h-[340px] overflow-y-auto">
            {data.recentEvents.map((evt) => (
              <div key={evt.id} className="px-4 py-2.5 text-xs flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    {evt.action.includes('conflict') || evt.action.includes('failed') ? (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    )}
                    <span className="font-mono text-slate-200">{evt.action}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                    {evt.actorEmail} · {evt.resourceType} ·{' '}
                    <span className="font-mono text-slate-500">{evt.correlationId.slice(0, 12)}</span>
                  </div>
                </div>
                <div className="shrink-0 flex items-center gap-1 text-[10px] font-mono text-slate-500">
                  <Clock className="w-3 h-3" />
                  {new Date(evt.createdAt).toISOString().slice(11, 19)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
