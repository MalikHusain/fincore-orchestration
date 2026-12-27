'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Scale, Play, AlertTriangle, CheckCircle2, AlertCircle } from 'lucide-react';
import { formatInrFromPaise } from '@/lib/money';
import { StatusBadge, OriginTag } from './StatusBadge';

interface ReconRun {
  id: string;
  runRef: string;
  providerId: string | null;
  status: string;
  totalInternalCount: number;
  totalProviderCount: number;
  matchedCount: number;
  discrepancyCount: number;
  totalInternalPaise: number;
  totalProviderPaise: number;
  isSeeded: boolean;
  startedAt: string;
}

interface ReconRecord {
  id: string;
  runId: string;
  paymentId: string | null;
  providerId: string | null;
  providerTransactionId: string;
  internalAmountPaise: number | null;
  providerAmountPaise: number | null;
  internalStatus: string | null;
  providerStatus: string | null;
  matchStatus: string;
  resolutionStatus: string;
  resolutionNote: string | null;
  isInjectedMismatch: boolean;
}

export function ReconciliationClient({
  initialRuns,
  initialRecords,
  canRun,
}: {
  initialRuns: ReconRun[];
  initialRecords: ReconRecord[];
  canRun: boolean;
}) {
  const [runs, setRuns] = useState<ReconRun[]>(initialRuns);
  const [records, setRecords] = useState<ReconRecord[]>(initialRecords);
  const [selectedRunId, setSelectedRunId] = useState<string>(initialRuns[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [anomalyType, setAnomalyType] = useState<
    'AMOUNT_MISMATCH' | 'MISSING_INTERNAL' | 'DUPLICATE_PROVIDER' | 'MISSING_PROVIDER'
  >('AMOUNT_MISMATCH');

  async function loadRun(runId?: string) {
    const url = runId ? `/api/v1/reconciliation/runs?runId=${runId}` : '/api/v1/reconciliation/runs';
    const res = await fetch(url, { cache: 'no-store' });
    const json = await res.json();
    if (json.ok) {
      setRuns(json.data.runs);
      setRecords(json.data.records);
      if (json.data.selectedRunId) setSelectedRunId(json.data.selectedRunId);
    }
  }

  async function handleRunReconciliation() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/reconciliation/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run' }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ ok: false, msg: json.error?.message || 'Reconciliation failed' });
      } else {
        const run = json.data.run;
        setFeedback({
          ok: true,
          msg: `Run ${run.runRef} completed: ${run.matchedCount} matched, ${run.discrepancyCount} discrepancy(s) flagged.`,
        });
        await loadRun(run.id);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleInjectAnomaly() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/reconciliation/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'inject_anomaly', anomalyType }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ ok: false, msg: json.error?.message || 'Anomaly injection failed' });
      } else {
        setFeedback({
          ok: true,
          msg: `Injected ${anomalyType} in simulated provider settlement report. Run Reconciliation to detect it.`,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleResolve(
    recordId: string,
    resolutionStatus: 'INVESTIGATING' | 'RESOLVED' | 'IGNORED',
  ) {
    setBusy(true);
    try {
      const res = await fetch('/api/v1/reconciliation/discrepancies', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recordId,
          resolutionStatus,
          resolutionNote: `Marked ${resolutionStatus} after finance audit (ledger untouched)`,
        }),
      });
      const json = await res.json();
      if (json.ok) {
        setFeedback({
          ok: true,
          msg: `Discrepancy updated to ${resolutionStatus}. Posted ledger entries remain immutable.`,
        });
        await loadRun(selectedRunId);
      }
    } finally {
      setBusy(false);
    }
  }

  const activeRun = runs.find((r) => r.id === selectedRunId) ?? runs[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Reconciliation Engine
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Compares internal payments against simulated provider settlement reports without silently altering ledger history.
          </p>
        </div>

        {canRun && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={anomalyType}
              onChange={(e) => setAnomalyType(e.target.value as typeof anomalyType)}
              className="px-2.5 py-1.5 text-xs font-mono bg-[#151b24] border border-[#242e3d] rounded text-slate-200"
              aria-label="Anomaly type to inject"
            >
              <option value="AMOUNT_MISMATCH">Inject AMOUNT_MISMATCH</option>
              <option value="MISSING_INTERNAL">Inject MISSING_INTERNAL</option>
              <option value="DUPLICATE_PROVIDER">Inject DUPLICATE_PROVIDER</option>
              <option value="MISSING_PROVIDER">Inject MISSING_PROVIDER</option>
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleInjectAnomaly()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono bg-[#151b24] hover:bg-[#1b2330] text-amber-300 border border-amber-500/30 rounded cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Inject Mismatch
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunReconciliation()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Run Reconciliation
            </button>
          </div>
        )}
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

      {/* Run summary strip */}
      {activeRun && (
        <div className="grid grid-cols-2 md:grid-cols-5 bg-[#151b24] border border-[#242e3d] rounded divide-y md:divide-y-0 md:divide-x divide-[#242e3d]">
          <div className="p-4">
            <div className="text-[10px] font-mono uppercase text-slate-400">Active Run</div>
            <div className="mt-1 text-xs font-mono text-slate-100">{activeRun.runRef}</div>
          </div>
          <div className="p-4">
            <div className="text-[10px] font-mono uppercase text-slate-400">Matched</div>
            <div className="mt-1 text-lg font-mono font-semibold text-emerald-400">
              {activeRun.matchedCount}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[10px] font-mono uppercase text-slate-400">Discrepancies</div>
            <div className="mt-1 text-lg font-mono font-semibold text-red-400">
              {activeRun.discrepancyCount}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[10px] font-mono uppercase text-slate-400">Internal Total</div>
            <div className="mt-1 text-sm font-mono tabular-nums text-slate-100">
              {formatInrFromPaise(activeRun.totalInternalPaise)}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[10px] font-mono uppercase text-slate-400">Provider Total</div>
            <div className="mt-1 text-sm font-mono tabular-nums text-slate-100">
              {formatInrFromPaise(activeRun.totalProviderPaise)}
            </div>
          </div>
        </div>
      )}

      {/* Past Runs Selector + Discrepancies Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
          <div className="px-4 py-3 border-b border-[#242e3d] flex items-center gap-2">
            <Scale className="w-4 h-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-100">Reconciliation Runs</h2>
          </div>
          <div className="divide-y divide-[#242e3d]">
            {runs.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => void loadRun(r.id)}
                className={`w-full text-left p-3.5 text-xs transition-colors cursor-pointer ${
                  r.id === selectedRunId ? 'bg-[#1b2330]' : 'hover:bg-[#1b2330]/50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-slate-100">{r.runRef}</span>
                  <OriginTag isSeeded={r.isSeeded} />
                </div>
                <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-slate-400">
                  <span>
                    {r.matchedCount} matched · {r.discrepancyCount} issues
                  </span>
                  <span>{new Date(r.startedAt).toISOString().slice(11, 19)}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-8 bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
          <div className="px-4 py-3 border-b border-[#242e3d] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-100">Settlement Comparison Records</h2>
            <span className="text-[11px] font-mono text-slate-400">{records.length} records</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#242e3d] bg-[#0f141b] text-[10px] font-mono uppercase text-slate-400">
                  <th className="py-2.5 px-3">Provider Tx</th>
                  <th className="py-2.5 px-3">Match Status</th>
                  <th className="py-2.5 px-3 text-right">Internal</th>
                  <th className="py-2.5 px-3 text-right">Provider</th>
                  <th className="py-2.5 px-3">Resolution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#242e3d] text-xs">
                {records.map((rec) => (
                  <tr key={rec.id} className="hover:bg-[#1b2330]/40">
                    <td className="py-2.5 px-3 font-mono">
                      {rec.paymentId ? (
                        <Link
                          href={`/payments/${rec.paymentId}`}
                          className="text-blue-400 hover:underline"
                        >
                          {rec.providerTransactionId}
                        </Link>
                      ) : (
                        <span className="text-slate-300">{rec.providerTransactionId}</span>
                      )}
                      <div className="text-[10px] text-slate-500">
                        {rec.internalStatus || '—'} vs {rec.providerStatus || '—'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge status={rec.matchStatus} />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                      {rec.internalAmountPaise !== null
                        ? formatInrFromPaise(rec.internalAmountPaise)
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                      {rec.providerAmountPaise !== null
                        ? formatInrFromPaise(rec.providerAmountPaise)
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center justify-between gap-2">
                        <StatusBadge status={rec.resolutionStatus} />
                        {canRun &&
                          rec.matchStatus !== 'MATCHED' &&
                          rec.resolutionStatus !== 'RESOLVED' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleResolve(rec.id, 'RESOLVED')}
                              className="px-2 py-0.5 text-[10px] font-mono bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 rounded cursor-pointer"
                            >
                              Resolve
                            </button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
