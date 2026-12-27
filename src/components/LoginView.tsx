'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Lock, AlertCircle } from 'lucide-react';
import { ThemeToggle } from './ThemeProvider';

const DEMO_ACCOUNTS = [
  { role: 'ADMIN', email: 'admin@fincore.dev', pass: 'Admin@1234', scope: 'Full orchestration & settings' },
  { role: 'OPERATOR', email: 'operator@fincore.dev', pass: 'Operator@1234', scope: 'Payments, refunds & simulator' },
  { role: 'FINANCE', email: 'finance@fincore.dev', pass: 'Finance@1234', scope: 'Ledger & reconciliation' },
  { role: 'VIEWER', email: 'viewer@fincore.dev', pass: 'Viewer@1234', scope: 'Read-only audit access' },
];

const INVARIANTS = [
  { key: 'Idempotency', spec: 'ON CONFLICT + FOR UPDATE lock · 409 on payload mismatch' },
  { key: 'Ledger', spec: 'Integer paise · Σ Debits ≡ Σ Credits · immutable triggers' },
  { key: 'Webhooks', spec: 'Durable outbox · HMAC-SHA256 · out-of-order guard' },
  { key: 'Reconcile', spec: 'Settlement matching · preserves audit history' },
];

export function LoginView() {
  const router = useRouter();
  const [selectedRole, setSelectedRole] = useState('ADMIN');
  const [email, setEmail] = useState('admin@fincore.dev');
  const [password, setPassword] = useState('Admin@1234');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function selectDemoRole(acc: (typeof DEMO_ACCOUNTS)[number]) {
    setSelectedRole(acc.role);
    setEmail(acc.email);
    setPassword(acc.pass);
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error?.message || 'Sign-in failed');
        setLoading(false);
        return;
      }
      router.push('/');
      router.refresh();
    } catch {
      setError('Network error while authenticating');
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col lg:flex-row">
      {/* Left institutional clearinghouse spec sheet */}
      <div className="lg:w-[55%] bg-shell border-b lg:border-b-0 lg:border-r border-hairline p-8 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-4 mb-12">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-sm bg-accent text-accent-fg flex items-center justify-center font-mono text-xs font-semibold">
                FC
              </div>
              <div>
                <div className="text-sm font-semibold tracking-tight text-ink">FINCORE</div>
                <div className="text-[10px] font-mono text-muted tracking-wider">
                  PAYMENT &amp; REFUND ORCHESTRATION
                </div>
              </div>
            </div>
            <ThemeToggle />
          </div>

          <h1 className="text-2xl lg:text-[32px] font-semibold tracking-[-0.03em] text-ink max-w-xl leading-[1.18]">
            Fault-tolerant payment orchestration with immutable double-entry accounting.
          </h1>

          {/* Architectural pipeline diagram */}
          <div className="mt-8 p-5 bg-surface border border-hairline rounded-sm max-w-xl">
            <div className="text-[10px] font-mono uppercase tracking-widest text-muted mb-3">
              Transaction Execution Path
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
              <div className="p-2.5 bg-canvas border border-hairline rounded-sm">
                <div className="text-muted text-[9px]">01 / GATE</div>
                <div className="text-ink font-medium mt-0.5">Idempotency</div>
              </div>
              <div className="p-2.5 bg-canvas border border-hairline rounded-sm">
                <div className="text-muted text-[9px]">02 / RAIL</div>
                <div className="text-ink font-medium mt-0.5">Adapter</div>
              </div>
              <div className="p-2.5 bg-canvas border border-hairline rounded-sm">
                <div className="text-muted text-[9px]">03 / CORE</div>
                <div className="text-accent-text font-medium mt-0.5">DR = CR</div>
              </div>
              <div className="p-2.5 bg-canvas border border-hairline rounded-sm">
                <div className="text-muted text-[9px]">04 / SYNC</div>
                <div className="text-ink font-medium mt-0.5">Outbox</div>
              </div>
            </div>
          </div>

          {/* Crisp specification table */}
          <div className="mt-8 max-w-xl border-t border-hairline divide-y divide-hairline text-xs">
            {INVARIANTS.map((inv) => (
              <div key={inv.key} className="py-3 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-6">
                <span className="w-28 shrink-0 font-mono text-[11px] uppercase tracking-wider text-accent-text font-medium">
                  {inv.key}
                </span>
                <span className="text-secondary font-mono text-[11px]">{inv.spec}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10 pt-5 border-t border-hairline flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono text-muted">
          <span>SIMULATION SANDBOX · VIRTUAL INR ONLY</span>
          <span>POSTGRESQL ACID + IMMUTABILITY TRIGGERS</span>
        </div>
      </div>

      {/* Right compact operator sign-in */}
      <div className="lg:w-[45%] p-8 lg:p-14 flex items-center justify-center bg-canvas">
        <div className="w-full max-w-md bg-surface border border-hairline rounded-sm p-7">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-muted mb-1.5">
            <Lock className="w-3.5 h-3.5 text-accent-text" />
            Operator Access
          </div>
          <h2 className="text-lg font-semibold tracking-tight text-ink">Sign in to FINCORE</h2>

          {/* Segmented RBAC role quick-fill tabs */}
          <div className="mt-5">
            <div className="text-[10px] font-mono uppercase tracking-wider text-muted mb-2">
              Demo Role Preset
            </div>
            <div className="grid grid-cols-4 border border-hairline rounded-sm overflow-hidden divide-x divide-hairline bg-canvas">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.role}
                  type="button"
                  onClick={() => selectDemoRole(acc)}
                  className={`py-2 text-[11px] font-mono transition-colors cursor-pointer ${
                    selectedRole === acc.role
                      ? 'bg-accent text-accent-fg font-medium'
                      : 'text-secondary hover:bg-subtle'
                  }`}
                >
                  {acc.role}
                </button>
              ))}
            </div>
            <div className="mt-1.5 text-[11px] text-muted font-mono">
              {DEMO_ACCOUNTS.find((a) => a.role === selectedRole)?.scope}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-medium text-secondary mb-1.5">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-canvas border border-hairline rounded-sm text-ink focus:outline-none focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-medium text-secondary mb-1.5">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-canvas border border-hairline rounded-sm text-ink focus:outline-none focus:border-accent"
              />
            </div>

            {error && (
              <div
                className="flex items-start gap-2 p-2.5 text-xs border rounded-sm"
                style={{
                  backgroundColor: 'var(--tone-err-bg)',
                  color: 'var(--tone-err-fg)',
                  borderColor: 'var(--tone-err-border)',
                }}
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-accent hover:bg-accent-hover disabled:opacity-50 text-accent-fg text-xs font-medium rounded-sm transition-colors cursor-pointer"
            >
              {loading ? 'Authenticating...' : 'Enter Operations Console'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
