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
  problem: string;
  guarantee: string;
}

const SCENARIOS: ScenarioDef[] = [
  {
    id: 'duplicate_payment',
    code: 'SCENARIO 01',
    title: 'Duplicate Payment Guard',
    problem: 'Client double-clicks Pay or retries after timeout with the same Idempotency-Key.',
    guarantee:
      'Returns HTTP 200 replay with original payment, posts only 1 ledger entry, and rejects payload tampering with HTTP 409.',
  },
  {
    id: 'concurrent_requests',
    code: 'SCENARIO 02',
    title: 'Concurrent Race Burst (6x Parallel)',
    problem: 'Six simultaneous requests arrive concurrently with the identical Idempotency-Key.',
    guarantee:
      'PostgreSQL ON CONFLICT DO NOTHING + SELECT ... FOR UPDATE serializes the burst into 1 logical payment & 1 ledger entry.',
  },
  {
    id: 'provider_timeout',
    code: 'SCENARIO 03',
    title: 'Provider Timeout & Status Recovery',
    problem: 'Provider times out after capture; outcome is unknown to the caller.',
    guarantee:
      'Payment enters UNCERTAIN (not blindly FAILED), then /confirm queries the provider and settles safely without duplicate charges.',
  },
  {
    id: 'duplicate_webhook',
    code: 'SCENARIO 04',
    title: 'Duplicate & Out-of-Order Webhooks',
    problem: 'Provider delivers identical webhook twice, followed by a delayed failure event.',
    guarantee:
      'HMAC-verified consumer records DUPLICATE_IGNORED for replay and STALE_STATE_IGNORED for delayed failure.',
  },
  {
    id: 'refund_over_limit',
    code: 'SCENARIO 05',
    title: 'Refund Over-Limit Protection',
    problem: 'Partial refund of ₹400 on ₹1,000 succeeds; second attempt requests ₹800.',
    guarantee:
      'Backend row-lock check rejects excess refund with HTTP 422 REFUND_LIMIT_EXCEEDED.',
  },
  {
    id: 'failed_refund',
    code: 'SCENARIO 06',
    title: 'Failed Refund & Safe Retry',
    problem: 'Initial refund request fails at provider rail; operator retries after recovery.',
    guarantee:
      'Failed refund keeps refundedPaise at 0; retry settles cleanly and transitions payment to REFUNDED.',
  },
  {
    id: 'reconciliation_mismatch',
    code: 'SCENARIO 07',
    title: 'Reconciliation Settlement Mismatch',
    problem: 'Simulated provider report contains an orphan capture absent from internal records.',
    guarantee:
      'Reconciliation flags MISSING_INTERNAL discrepancy for investigation without mutating posted ledger entries.',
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
  const [runningId, setRunningId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, ScenarioRunResult>>({});
  const [error, setError] = useState<string | null>(null);

  async function executeScenario(id: ScenarioDef['id']) {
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

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <FlaskConical className="w-5 h-5 text-amber-400" />
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Failure &amp; Concurrency Simulator
          </h1>
        </div>
        <p className="text-xs text-slate-400 mt-1">
          Execute real PostgreSQL-backed failure scenarios to observe idempotency locks, state-machine guards, and ledger invariants live.
        </p>
      </div>

      {!canSimulate && (
        <div className="p-3 rounded border border-amber-500/30 bg-amber-500/10 text-xs text-amber-200">
          Your current role is read-only. Sign in as ADMIN or OPERATOR to execute live scenarios.
        </div>
      )}

      {error && (
        <div className="p-3 rounded border border-red-500/30 bg-red-500/10 text-xs text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4" />
          <span>{error}</span>
        </div>
      )}

      <div className="divide-y divide-[#242e3d] border border-[#242e3d] rounded bg-[#151b24]">
        {SCENARIOS.map((sc) => {
          const result = results[sc.id];
          const isRunning = runningId === sc.id;
          return (
            <div key={sc.id} className="p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="max-w-2xl space-y-1">
                  <div className="flex items-center gap-2.5">
                    <span className="text-[11px] font-mono text-blue-400">{sc.code}</span>
                    <h2 className="text-sm font-semibold text-slate-100">{sc.title}</h2>
                  </div>
                  <p className="text-xs text-slate-400">
                    <strong className="text-slate-300 font-medium">Failure mode:</strong> {sc.problem}
                  </p>
                  <p className="text-xs text-slate-400">
                    <strong className="text-slate-300 font-medium">Expected invariant:</strong> {sc.guarantee}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!canSimulate || runningId !== null}
                  onClick={() => void executeScenario(sc.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded cursor-pointer shrink-0"
                >
                  <Play className="w-3.5 h-3.5" />
                  {isRunning ? 'Executing...' : 'Run Scenario'}
                </button>
              </div>

              {result && (
                <div className="rounded border border-[#242e3d] bg-[#0f141b] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs">
                      {result.passed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-red-400" />
                      )}
                      <span
                        className={`font-mono font-medium ${
                          result.passed ? 'text-emerald-300' : 'text-red-300'
                        }`}
                      >
                        {result.passed ? 'INVARIANT VERIFIED' : 'INVARIANT FAILED'}
                      </span>
                      <span className="text-slate-300">— {result.summary}</span>
                    </div>

                    {result.paymentId && (
                      <Link
                        href={`/payments/${result.paymentId}`}
                        className="text-xs font-mono text-blue-400 hover:underline"
                      >
                        Inspect {result.paymentRef} →
                      </Link>
                    )}
                    {result.runId && (
                      <Link
                        href="/reconciliation"
                        className="text-xs font-mono text-blue-400 hover:underline"
                      >
                        Inspect {result.runRef} →
                      </Link>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {result.steps.map((s, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded bg-[#151b24] border border-[#242e3d] text-xs space-y-1"
                      >
                        <div className="font-mono text-[10px] text-amber-400">{s.status}</div>
                        <div className="font-medium text-slate-200">{s.step}</div>
                        <div className="text-[11px] text-slate-400">{s.detail}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
