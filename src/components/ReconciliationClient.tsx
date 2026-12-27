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
          msg: `${run.runRef}: ${run.matchedCount} matched, ${run.discrepancyCount} discrepancy(s).`,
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
          msg: `Injected ${anomalyType}. Click Run Reconciliation to audit.`,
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
          resolutionNote: `Marked ${resolutionStatus} (ledger immutable)`,
        }),
      });
      const json = await res.json();
      if (json.ok) {
        setFeedback({ ok: true, msg: `Discrepancy → ${resolutionStatus}` });
        await loadRun(selectedRunId);
      }
    } finally {
      setBusy(false);
    }
  }

  const activeRun = runs.find((r) => r.id === selectedRunId) ?? runs[0];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight text-ink">Reconciliation</h1>
          <span className="text-[11px] font-mono text-muted">LEDGER-SAFE AUDIT</span>
        </div>

        {canRun && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={anomalyType}
              onChange={(e) => setAnomalyType(e.target.value as typeof anomalyType)}
              className="px-2.5 py-1.5 text-xs font-mono bg-surface border border-hairline rounded-sm text-ink"
              aria-label="Anomaly type to inject"
            >
              <option value="AMOUNT_MISMATCH">AMOUNT_MISMATCH</option>
              <option value="MISSING_INTERNAL">MISSING_INTERNAL</option>
              <option value="DUPLICATE_PROVIDER">DUPLICATE_PROVIDER</option>
              <option value="MISSING_PROVIDER">MISSING_PROVIDER</option>
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleInjectAnomaly()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono bg-surface hover:bg-subtle text-ink border border-hairline rounded-sm cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5" style={{ color: 'var(--tone-warn-fg)' }} />
              Inject Anomaly
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRunReconciliation()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-accent hover:bg-accent-hover text-accent-fg rounded-sm cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              Run Reconciliation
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

      {activeRun && (
        <div className="grid grid-cols-2 md:grid-cols-5 bg-surface border border-hairline rounded-sm divide-y md:divide-y-0 md:divide-x divide-hairline">
          <div className="p-4">
            <div className="text-[10px] font-mono uppercase text-muted">Run Ref</div>
            <div className="mt-1 text-xs font-mono font-medium text-ink">{activeRun.runRef}</div>
          </div>
          <div className="p-4">
            <div className="text-[10px] font-mono uppercase text-muted">Matched</div>
            <div
              className="mt-1 text-lg font-mono font-semibold tabular-nums"
              style={{ color: 'var(--tone-ok-fg)' }}
            >
              {activeRun.matchedCount}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[10px] font-mono uppercase text-muted">Discrepancies</div>
            <div
              className="mt-1 text-lg font-mono font-semibold tabular-nums"
              style={{ color: activeRun.discrepancyCount > 0 ? 'var(--tone-err-fg)' : 'var(--tone-ok-fg)' }}
            >
              {activeRun.discrepancyCount}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[10px] font-mono uppercase text-muted">Internal</div>
            <div className="mt-1 text-sm font-mono tabular-nums text-ink font-medium">
              {formatInrFromPaise(activeRun.totalInternalPaise)}
            </div>
          </div>
          <div className="p-4">
            <div className="text-[10px] font-mono uppercase text-muted">Provider</div>
            <div className="mt-1 text-sm font-mono tabular-nums text-ink font-medium">
              {formatInrFromPaise(activeRun.totalProviderPaise)}
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 bg-surface border border-hairline rounded-sm overflow-hidden">
          <div className="px-4 py-2.5 border-b border-hairline bg-subtle/40 flex items-center gap-2">
            <Scale className="w-3.5 h-3.5 text-accent-text" />
            <h2 className="text-xs font-mono uppercase tracking-wider font-semibold text-secondary">
              Runs
            </h2>
          </div>
          <div className="divide-y divide-hairline">
            {runs.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => void loadRun(r.id)}
                className={`w-full text-left p-3.5 text-xs transition-colors cursor-pointer ${
                  r.id === selectedRunId ? 'bg-subtle' : 'hover:bg-subtle/50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-medium text-ink">{r.runRef}</span>
                  <OriginTag isSeeded={r.isSeeded} />
                </div>
                <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-muted">
                  <span>
                    {r.matchedCount} ok · {r.discrepancyCount} issues
                  </span>
                  <span>{new Date(r.startedAt).toISOString().slice(11, 19)}</span>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-8 bg-surface border border-hairline rounded-sm overflow-hidden">
          <div className="px-4 py-2.5 border-b border-hairline bg-subtle/40 flex items-center justify-between">
            <h2 className="text-xs font-mono uppercase tracking-wider font-semibold text-secondary">
              Comparison Records
            </h2>
            <span className="text-[11px] font-mono text-muted">{records.length} rows</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-hairline text-[10px] font-mono uppercase text-muted">
                  <th className="py-2 px-3">Provider Tx</th>
                  <th className="py-2 px-3">Match</th>
                  <th className="py-2 px-3 text-right">Internal</th>
                  <th className="py-2 px-3 text-right">Provider</th>
                  <th className="py-2 px-3">Resolution</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline text-xs">
                {records.map((rec) => (
                  <tr key={rec.id} className="hover:bg-subtle/40">
                    <td className="py-2.5 px-3 font-mono">
                      {rec.paymentId ? (
                        <Link
                          href={`/payments/${rec.paymentId}`}
                          className="text-accent-text hover:underline"
                        >
                          {rec.providerTransactionId}
                        </Link>
                      ) : (
                        <span className="text-ink">{rec.providerTransactionId}</span>
                      )}
                      <div className="text-[10px] text-muted">
                        {rec.internalStatus || '—'} / {rec.providerStatus || '—'}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge status={rec.matchStatus} />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
                      {rec.internalAmountPaise !== null
                        ? formatInrFromPaise(rec.internalAmountPaise)
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-ink">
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
                              className="px-2 py-0.5 text-[10px] font-mono bg-canvas hover:bg-subtle text-accent-text border border-hairline rounded-sm cursor-pointer"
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
