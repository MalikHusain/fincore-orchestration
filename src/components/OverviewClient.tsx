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
} from 'lucide-react';
import { formatInrFromPaise, formatCompactInr } from '@/lib/money';
import { StatusBadge, OriginTag } from './StatusBadge';
import { useTheme } from './ThemeProvider';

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
  const { theme } = useTheme();
  const [data, setData] = useState<OverviewPayload>(initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [chartTab, setChartTab] = useState<'volume' | 'count'>('volume');

  const chartOk = theme === 'dark' ? '#26a27a' : '#0b5d47';
  const chartErr = theme === 'dark' ? '#ea580c' : '#c2410c';
  const chartGrid = theme === 'dark' ? '#272923' : '#e3dfd6';
  const chartAxis = theme === 'dark' ? '#757268' : '#7b776e';
  const chartBorder = theme === 'dark' ? '#2c2e28' : '#dcd8ce';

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
  const attentionTotal = kpis.pendingPayments + kpis.openDiscrepancies + kpis.webhookFailures;

  return (
    <div className="space-y-5">
      {/* Crisp single-line header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight text-ink">Operations Overview</h1>
          <StatusBadge
            status={trialBalance.isBalanced ? 'BALANCED' : 'FAILED'}
            label={trialBalance.isBalanced ? 'LEDGER BALANCED (DR = CR)' : 'LEDGER IMBALANCE'}
          />
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-surface hover:bg-subtle text-ink border border-hairline rounded-sm transition-colors cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Sync
        </button>
      </div>

      {/* Asymmetric Ledger Anchor + 4-Cell Telemetry Strip */}
      <section className="grid grid-cols-1 xl:grid-cols-12 bg-surface border border-hairline rounded-sm divide-y xl:divide-y-0 xl:divide-x divide-hairline">
        <div className="xl:col-span-4 p-5 flex flex-col justify-between bg-subtle/40">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-widest text-muted">
                Authoritative Merchant Payable
              </span>
              <ShieldCheck className="w-4 h-4 text-accent-text" />
            </div>
            <div className="mt-2 text-3xl font-semibold font-mono tabular-nums tracking-tight text-ink">
              {formatInrFromPaise(kpis.authoritativeLedgerBalancePaise)}
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-hairline flex items-center justify-between text-[11px] font-mono text-secondary">
            <span>2000-MERCHANT-PAYABLE</span>
            <span>DR = CR · {formatCompactInr(trialBalance.totalDebitsPaise)}</span>
          </div>
        </div>

        <div className="xl:col-span-8 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-hairline">
          <div className="p-4 flex flex-col justify-between">
            <span className="text-[10px] font-mono uppercase tracking-wider text-muted">
              Captured Gross
            </span>
            <div className="mt-2 text-lg font-semibold font-mono tabular-nums text-ink">
              {formatCompactInr(kpis.totalSuccessfulVolumePaise)}
            </div>
            <span className="mt-1 text-[11px] font-mono text-secondary tabular-nums">
              {kpis.succeededPayments}/{kpis.totalPayments} ({kpis.successRatePct}%)
            </span>
          </div>

          <div className="p-4 flex flex-col justify-between">
            <span className="text-[10px] font-mono uppercase tracking-wider text-muted">
              Refunded
            </span>
            <div className="mt-2 text-lg font-semibold font-mono tabular-nums text-ink">
              {formatCompactInr(kpis.totalRefundVolumePaise)}
            </div>
            <span className="mt-1 text-[11px] font-mono text-secondary tabular-nums">
              Net {formatCompactInr(kpis.netVolumePaise)}
            </span>
          </div>

          <div className="p-4 flex flex-col justify-between">
            <span className="text-[10px] font-mono uppercase tracking-wider text-muted">
              Replays Blocked
            </span>
            <div className="mt-2 text-lg font-semibold font-mono tabular-nums text-accent-text">
              {kpis.duplicatesPrevented}
            </div>
            <span className="mt-1 text-[11px] font-mono text-secondary">Idempotency hits</span>
          </div>

          <div className="p-4 flex flex-col justify-between">
            <span className="text-[10px] font-mono uppercase tracking-wider text-muted">
              Attention Queue
            </span>
            <div
              className="mt-2 text-lg font-semibold font-mono tabular-nums"
              style={{ color: attentionTotal > 0 ? 'var(--tone-warn-fg)' : 'var(--tone-ok-fg)' }}
            >
              {attentionTotal}
            </div>
            <span className="mt-1 text-[11px] font-mono text-secondary">
              {kpis.openDiscrepancies} rec · {kpis.webhookFailures} wh · {kpis.pendingPayments} pend
            </span>
          </div>
        </div>
      </section>

      {/* Middle split: Chart (6) + Provider Matrix (6) */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-6 bg-surface border border-hairline rounded-sm p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-3">
              <h2 className="text-sm font-semibold text-ink">Settlement Trajectory</h2>
              <span className="text-[11px] font-mono text-muted">UTC</span>
            </div>
            <div className="inline-flex border border-hairline rounded-sm overflow-hidden text-[11px] font-mono bg-canvas">
              <button
                type="button"
                onClick={() => setChartTab('volume')}
                className={`px-2.5 py-1 cursor-pointer ${
                  chartTab === 'volume' ? 'bg-accent text-accent-fg' : 'text-secondary hover:bg-subtle'
                }`}
              >
                INR Volume
              </button>
              <button
                type="button"
                onClick={() => setChartTab('count')}
                className={`px-2.5 py-1 cursor-pointer ${
                  chartTab === 'count' ? 'bg-accent text-accent-fg' : 'text-secondary hover:bg-subtle'
                }`}
              >
                Tx Count
              </button>
            </div>
          </div>

          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              {chartTab === 'volume' ? (
                <BarChart data={data.volumeSeries} margin={{ top: 6, right: 6, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke={chartGrid} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="day"
                    stroke={chartAxis}
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: chartBorder }}
                  />
                  <YAxis
                    stroke={chartAxis}
                    fontSize={11}
                    width={52}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `₹${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                  />
                  <Tooltip
                    cursor={{ fill: theme === 'dark' ? '#21231e' : '#ebe8e0' }}
                    contentStyle={{
                      backgroundColor: theme === 'dark' ? '#191b17' : '#ffffff',
                      border: `1px solid ${chartBorder}`,
                      borderRadius: '2px',
                      fontSize: '12px',
                      color: theme === 'dark' ? '#f2f0ea' : '#141413',
                      fontFamily: 'var(--font-ibm-plex-mono)',
                    }}
                  />
                  <Bar
                    dataKey="succeededInr"
                    name="Captured (₹)"
                    fill={chartOk}
                    isAnimationActive={false}
                    radius={[2, 2, 0, 0]}
                    maxBarSize={28}
                  />
                  <Bar
                    dataKey="failedInr"
                    name="Declined (₹)"
                    fill={chartErr}
                    isAnimationActive={false}
                    radius={[2, 2, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              ) : (
                <BarChart data={data.volumeSeries} margin={{ top: 6, right: 6, left: 4, bottom: 0 }}>
                  <CartesianGrid stroke={chartGrid} strokeDasharray="3 3" vertical={false} />
                  <XAxis
                    dataKey="day"
                    stroke={chartAxis}
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: chartBorder }}
                  />
                  <YAxis
                    stroke={chartAxis}
                    fontSize={11}
                    width={36}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: theme === 'dark' ? '#21231e' : '#ebe8e0' }}
                    contentStyle={{
                      backgroundColor: theme === 'dark' ? '#191b17' : '#ffffff',
                      border: `1px solid ${chartBorder}`,
                      borderRadius: '2px',
                      fontSize: '12px',
                      color: theme === 'dark' ? '#f2f0ea' : '#141413',
                      fontFamily: 'var(--font-ibm-plex-mono)',
                    }}
                  />
                  <Bar
                    dataKey="count"
                    name="Transactions"
                    fill={chartOk}
                    isAnimationActive={false}
                    radius={[2, 2, 0, 0]}
                    maxBarSize={28}
                  />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-6 bg-surface border border-hairline rounded-sm overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-hairline flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Provider Adapters</h2>
            <Link
              href="/settings"
              className="text-[11px] font-mono text-accent-text hover:underline"
            >
              Configure →
            </Link>
          </div>
          <div className="flex-1 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-hairline bg-subtle/50 text-[10px] font-mono uppercase tracking-wider text-muted">
                  <th className="py-2 px-3">Adapter</th>
                  <th className="py-2 px-2.5 text-right">Latency</th>
                  <th className="py-2 px-2.5 text-right">Settled</th>
                  <th className="py-2 px-3 text-right">Mode</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {data.providerHealth.map((prov) => (
                  <tr key={prov.id} className="hover:bg-subtle/40">
                    <td className="py-3 px-3">
                      <div className="font-medium text-ink">{prov.code}</div>
                      <div className="text-[11px] text-muted truncate max-w-[160px]">{prov.name}</div>
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums text-secondary">
                      {prov.simulatedLatencyMs}ms
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums text-ink">
                      {prov.successCount}/{prov.txCount}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <StatusBadge
                        status={prov.isEnabled ? prov.defaultOutcome : 'UNAVAILABLE'}
                        label={prov.isEnabled ? prov.defaultOutcome : 'OFF'}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Bottom split: Recent Payments + Audit Stream */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7 bg-surface border border-hairline rounded-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-hairline flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Recent Payments</h2>
            <Link
              href="/payments"
              className="inline-flex items-center gap-1 text-[11px] font-mono text-accent-text hover:underline"
            >
              View all <ArrowUpRight className="w-3 h-3" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-hairline bg-subtle/50 text-[10px] font-mono uppercase tracking-wider text-muted">
                  <th className="py-2 px-4">Ref</th>
                  <th className="py-2 px-4">Customer</th>
                  <th className="py-2 px-4">Method</th>
                  <th className="py-2 px-4 text-right">Amount</th>
                  <th className="py-2 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline text-xs">
                {data.recentPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-subtle/40">
                    <td className="py-2.5 px-4 font-mono">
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
                    <td className="py-2.5 px-4 text-secondary truncate max-w-[160px]">
                      {p.customerName}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-muted">
                      {p.paymentMethod}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-ink font-medium">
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

        <div className="xl:col-span-5 bg-surface border border-hairline rounded-sm overflow-hidden">
          <div className="px-4 py-3 border-b border-hairline flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">Audit Log</h2>
            <span className="text-[10px] font-mono text-muted">UTC STREAM</span>
          </div>
          <div className="divide-y divide-hairline max-h-[320px] overflow-y-auto">
            {data.recentEvents.map((evt) => (
              <div key={evt.id} className="px-4 py-2.5 text-xs flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  {evt.action.includes('conflict') || evt.action.includes('failed') ? (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--tone-warn-fg)' }} />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--tone-ok-fg)' }} />
                  )}
                  <div className="min-w-0">
                    <div className="font-mono text-ink truncate">{evt.action}</div>
                    <div className="text-[10px] font-mono text-muted truncate">
                      {evt.actorRole} · {evt.resourceType}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-muted">
                  {new Date(evt.createdAt).toISOString().slice(11, 19)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
