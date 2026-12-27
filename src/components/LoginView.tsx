'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, ArrowRight, Lock, AlertCircle, Layers } from 'lucide-react';

const DEMO_ACCOUNTS = [
  {
    role: 'ADMIN',
    email: 'admin@fincore.dev',
    pass: 'Admin@1234',
    desc: 'Full orchestration, ledger compensation & provider settings',
  },
  {
    role: 'OPERATOR',
    email: 'operator@fincore.dev',
    pass: 'Operator@1234',
    desc: 'Payments, refunds, webhook replay & failure simulator',
  },
  {
    role: 'FINANCE',
    email: 'finance@fincore.dev',
    pass: 'Finance@1234',
    desc: 'Double-entry ledger, reconciliation & discrepancy resolution',
  },
  {
    role: 'VIEWER',
    email: 'viewer@fincore.dev',
    pass: 'Viewer@1234',
    desc: 'Read-only operations monitoring & audit inspection',
  },
];

export function LoginView() {
  const router = useRouter();
  const [email, setEmail] = useState('admin@fincore.dev');
  const [password, setPassword] = useState('Admin@1234');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <div className="min-h-screen bg-[#0a0d12] flex flex-col lg:flex-row">
      {/* Left architectural overview panel */}
      <div className="lg:w-[54%] border-b lg:border-b-0 lg:border-r border-[#242e3d] p-8 lg:p-14 flex flex-col justify-between bg-[#0f141b]">
        <div>
          <div className="flex items-center gap-3 mb-10">
            <div className="w-9 h-9 bg-blue-600/15 border border-blue-500/40 rounded flex items-center justify-center">
              <Layers className="w-5 h-5 text-blue-400" />
            </div>
            <div>
              <div className="text-sm font-semibold tracking-wide text-slate-100">FINCORE</div>
              <div className="text-[11px] font-mono text-slate-400">
                PAYMENT &amp; REFUND ORCHESTRATION ENGINE
              </div>
            </div>
          </div>

          <h1 className="text-2xl lg:text-3xl font-semibold tracking-tight text-slate-100 max-w-xl leading-snug">
            Deterministic payment state machines, double-entry ledger invariants, and failure recovery.
          </h1>
          <p className="mt-4 text-sm text-slate-400 max-w-lg leading-relaxed">
            Simulated internal fintech infrastructure console built on PostgreSQL ACID transactions,
            atomic idempotency locking, HMAC-signed webhook outbox delivery, and settlement reconciliation.
          </p>

          <div className="mt-10 border-t border-[#242e3d] pt-8 grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-xl">
            <div>
              <div className="text-xs font-mono text-blue-400 uppercase tracking-wider">01 / Idempotency</div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                Payload SHA-256 fingerprinting and <code className="text-slate-300 font-mono">FOR UPDATE</code> row locks prevent duplicate charges under concurrent bursts.
              </p>
            </div>
            <div>
              <div className="text-xs font-mono text-emerald-400 uppercase tracking-wider">02 / Immutable Ledger</div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                Integer paise (INR) accounting protected by PostgreSQL balanced-entry constraints and update/delete triggers.
              </p>
            </div>
            <div>
              <div className="text-xs font-mono text-amber-400 uppercase tracking-wider">03 / Outbox &amp; Webhooks</div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                Durable outbox persistence with HMAC-SHA256 verification, duplicate filtering, and out-of-order guards.
              </p>
            </div>
            <div>
              <div className="text-xs font-mono text-sky-400 uppercase tracking-wider">04 / Reconciliation</div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                Detects provider settlement mismatches and orphan records without mutating historical ledger postings.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-[#242e3d] flex flex-wrap items-center justify-between gap-4 text-xs font-mono text-slate-500">
          <span>SIMULATION ENVIRONMENT · NO REAL FUNDS PROCESSED</span>
          <span>CURRENCY: INR (PAISE)</span>
        </div>
      </div>

      {/* Right authentication panel */}
      <div className="lg:w-[46%] p-8 lg:p-14 flex items-center justify-center bg-[#0a0d12]">
        <div className="w-full max-w-md">
          <div className="flex items-center gap-2 text-xs font-mono text-slate-400 mb-2">
            <Lock className="w-3.5 h-3.5 text-blue-400" />
            OPERATOR AUTHENTICATION
          </div>
          <h2 className="text-xl font-semibold text-slate-100">Sign in to Console</h2>
          <p className="mt-1 text-xs text-slate-400">
            Select a seeded RBAC operator profile or enter credentials below.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-medium text-slate-300 mb-1.5">
                Operator Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#151b24] border border-[#242e3d] rounded text-slate-100 focus:outline-none focus:border-blue-500 font-mono"
                placeholder="admin@fincore.dev"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-medium text-slate-300 mb-1.5">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#151b24] border border-[#242e3d] rounded text-slate-100 focus:outline-none focus:border-blue-500 font-mono"
                placeholder="••••••••"
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 p-3 text-xs bg-red-500/10 border border-red-500/30 text-red-300 rounded">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium rounded transition-colors cursor-pointer"
            >
              {loading ? 'Verifying session...' : 'Sign In to FINCORE'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <div className="mt-8 pt-6 border-t border-[#242e3d]">
            <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-slate-400 mb-3">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              RBAC Demo Credentials (Click to Fill)
            </div>
            <div className="grid grid-cols-1 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.role}
                  type="button"
                  onClick={() => {
                    setEmail(acc.email);
                    setPassword(acc.pass);
                    setError(null);
                  }}
                  className={`text-left p-2.5 rounded border transition-colors cursor-pointer ${
                    email === acc.email
                      ? 'bg-[#1b2330] border-blue-500/50'
                      : 'bg-[#151b24] border-[#242e3d] hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono text-slate-200">{acc.email}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-blue-300 border border-slate-700">
                      {acc.role}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">{acc.desc}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
