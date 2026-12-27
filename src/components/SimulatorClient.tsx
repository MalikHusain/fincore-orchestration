'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Play, CheckCircle2, AlertCircle, FlaskConical } from 'lucide-react';

interface ScenarioDef {
  id:
    | 'duplicate_payment'
    | 'concurrent_requests'
    | 'provider_timeout'
    | 'duplicate_webhook'
    | 'refund_over_limit'
    | 'failed_refund'
    | 'reconciliation_mismatch';
  code: string;
  title: string;
  trigger: string;
  invariant: string;
}

const SCENARIOS: ScenarioDef[] = [
  {
    id: 'duplicate_payment',
    code: '01',
    title: 'Duplicate Payment Guard',
    trigger: '3x sequential POST /payments (2x identical + 1x tampered amount)',
    invariant: '1 payment · 1 ledger tx · HTTP 409 on payload conflict',
  },
  {
    id: 'concurrent_requests',
    code: '02',
    title: 'Concurrent Race Burst',
    trigger: '6x parallel Promise.all POST /payments sharing 1 Idempotency-Key',
    invariant: 'FOR UPDATE lock serializes race → 1 logical payment',
  },
  {
    id: 'provider_timeout',
    code: '03',
    title: 'Timeout & Status Recovery',
    trigger: 'Gateway timeout → UNCERTAIN → POST /confirm provider poll',
    invariant: 'Zero blind failures · settles once upstream confirmed',
  },
  {
    id: 'duplicate_webhook',
    code: '04',
    title: 'Duplicate & Stale Webhooks',
    trigger: '2x identical eventId + 1x delayed payment.failed after SUCCEEDED',
    invariant: 'DUPLICATE_IGNORED + STALE_STATE_IGNORED',
  },
  {
    id: 'refund_over_limit',
    code: '05',
    title: 'Refund Bound Protection',
    trigger: '₹400 refund on ₹1,000 payment → attempt ₹800 refund',
    invariant: 'HTTP 422 REFUND_LIMIT_EXCEEDED',
  },
  {
    id: 'failed_refund',
    code: '06',
    title: 'Failed Refund & Safe Retry',
    trigger: 'Provider refund fail → POST /refunds/:id/retry',
    invariant: 'Failed attempt leaves balance 0 · retry settles cleanly',
  },
  {
    id: 'reconciliation_mismatch',
    code: '07',
    title: 'Reconciliation Discrepancy',
    trigger: 'Inject orphan provider capture → POST /reconciliation/run',
    invariant: 'Flags MISSING_INTERNAL · ledger remains untouched',
  },
];

interface ScenarioRunResult {
  scenario: string;
  passed: boolean;
  summary: string;
  paymentId?: string;
  paymentRef?: string;
  runId?: string;
  runRef?: string;
  steps: Array<{ step: string; status: string; detail: string }>;
}

export function SimulatorClient({ canSimulate }: { canSimulate: boolean }) {
  const [selectedId, setSelectedId] = useState<ScenarioDef['id']>('duplicate_payment');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, ScenarioRunResult>>({});
  const [error, setError] = useState<string | null>(null);

  async function executeScenario(id: ScenarioDef['id']) {
    setSelectedId(id);
    setRunningId(id);
    setError(null);
    try {
      const res = await fetch('/api/v1/simulator/scenarios', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenario: id }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setError(json.error?.message || 'Scenario execution failed');
      } else {
        setResults((prev) => ({ ...prev, [id]: json.data }));
      }
    } finally {
      setRunningId(null);
    }
  }

  const active = SCENARIOS.find((s) => s.id === selectedId) ?? SCENARIOS[0];
  const activeResult = results[active.id];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <FlaskConical className="w-4 h-4 text-accent-text" />
          <h1 className="text-lg font-semibold tracking-tight text-ink">Failure Lab</h1>
          <span className="text-[11px] font-mono text-muted">LIVE POSTGRESQL BENCH</span>
        </div>
        {!canSimulate && (
          <span className="text-xs font-mono" style={{ color: 'var(--tone-warn-fg)' }}>
            READ-ONLY ROLE (ADMIN/OPERATOR REQUIRED)
          </span>
        )}
      </div>

      {error && (
        <div
          className="p-3 rounded-sm border text-xs flex items-center gap-2"
          style={{
            backgroundColor: 'var(--tone-err-bg)',
            color: 'var(--tone-err-fg)',
            borderColor: 'var(--tone-err-border)',
          }}
        >
          <AlertCircle className="w-4 h-4" />
          <span>{error}</span>
        </div>
      )}

      {/* Master-detail workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 bg-surface border border-hairline rounded-sm overflow-hidden">
        {/* Scenario Index Rail */}
        <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-hairline divide-y divide-hairline">
          {SCENARIOS.map((sc) => {
            const done = results[sc.id];
            const isSelected = sc.id === selectedId;
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => setSelectedId(sc.id)}
                className={`w-full text-left px-4 py-3 flex items-center justify-between gap-2 transition-colors cursor-pointer border-l-2 ${
                  isSelected
                    ? 'bg-subtle border-accent'
                    : 'hover:bg-subtle/50 border-transparent'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-muted">{sc.code}</span>
                    <span className="text-xs font-medium text-ink truncate">{sc.title}</span>
                  </div>
                </div>
                {done && (
                  <CheckCircle2
                    className="w-3.5 h-3.5 shrink-0"
                    style={{ color: done.passed ? 'var(--tone-ok-fg)' : 'var(--tone-err-fg)' }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Scenario Detail & Trace Runner */}
        <div className="lg:col-span-8 p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-hairline">
            <div className="space-y-1.5">
              <div className="text-[10px] font-mono uppercase tracking-widest text-muted">
                SCENARIO {active.code}
              </div>
              <h2 className="text-base font-semibold text-ink">{active.title}</h2>
            </div>

            <button
              type="button"
              disabled={!canSimulate || runningId !== null}
              onClick={() => void executeScenario(active.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-fg rounded-sm cursor-pointer shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {runningId === active.id ? 'Executing...' : 'Run Scenario'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-canvas border border-hairline rounded-sm">
              <div className="text-[10px] font-mono uppercase text-muted mb-1">Execution Trigger</div>
              <div className="font-mono text-[11px] text-ink">{active.trigger}</div>
            </div>
            <div className="p-3 bg-canvas border border-hairline rounded-sm">
              <div className="text-[10px] font-mono uppercase text-muted mb-1">Expected Invariant</div>
              <div className="font-mono text-[11px] text-accent-text">{active.invariant}</div>
            </div>
          </div>

          {activeResult ? (
            <div className="space-y-3">
              <div
                className="p-3 rounded-sm border text-xs flex flex-wrap items-center justify-between gap-2"
                style={{
                  backgroundColor: activeResult.passed ? 'var(--tone-ok-bg)' : 'var(--tone-err-bg)',
                  color: activeResult.passed ? 'var(--tone-ok-fg)' : 'var(--tone-err-fg)',
                  borderColor: activeResult.passed
                    ? 'var(--tone-ok-border)'
                    : 'var(--tone-err-border)',
                }}
              >
                <div className="flex items-center gap-2 font-mono font-medium">
                  {activeResult.passed ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{activeResult.passed ? 'INVARIANT VERIFIED' : 'INVARIANT FAILED'}</span>
                </div>
                {activeResult.paymentId && (
                  <Link
                    href={`/payments/${activeResult.paymentId}`}
                    className="font-mono underline"
                  >
                    Inspect {activeResult.paymentRef} →
                  </Link>
                )}
                {activeResult.runId && (
                  <Link href="/reconciliation" className="font-mono underline">
                    Inspect {activeResult.runRef} →
                  </Link>
                )}
              </div>

              <div className="border border-hairline rounded-sm overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-hairline bg-subtle/50 text-[10px] font-mono uppercase text-muted">
                      <th className="py-2 px-3">Step</th>
                      <th className="py-2 px-3">Outcome</th>
                      <th className="py-2 px-3">Observed DB Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {activeResult.steps.map((s, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 px-3 font-medium text-ink">{s.step}</td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-accent-text whitespace-nowrap">
                          {s.status}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-secondary">
                          {s.detail}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="p-8 border border-dashed border-hairline rounded-sm text-center text-xs font-mono text-muted">
              Click Run Scenario to execute real transactions against Neon PostgreSQL.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
