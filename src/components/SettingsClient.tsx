'use client';

import React, { useState } from 'react';
import { Settings, CheckCircle2, AlertCircle, Shield } from 'lucide-react';
import { StatusBadge } from './StatusBadge';

interface ProviderRow {
  id: string;
  name: string;
  code: string;
  defaultOutcome: 'SUCCEEDED' | 'FAILED' | 'TIMEOUT' | 'UNAVAILABLE';
  simulatedLatencyMs: number;
  failureRateBps: number;
  isEnabled: boolean;
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  isActive: boolean;
}

export function SettingsClient({
  initialProviders,
  users,
  isAdmin,
}: {
  initialProviders: ProviderRow[];
  users: UserRow[];
  isAdmin: boolean;
}) {
  const [providers, setProviders] = useState<ProviderRow[]>(initialProviders);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  async function saveProvider(p: ProviderRow) {
    setSavingId(p.id);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerId: p.id,
          defaultOutcome: p.defaultOutcome,
          simulatedLatencyMs: Number(p.simulatedLatencyMs),
          failureRateBps: Number(p.failureRateBps),
          isEnabled: p.isEnabled,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ ok: false, msg: json.error?.message || 'Save failed' });
      } else {
        setFeedback({
          ok: true,
          msg: `Updated ${p.name} simulation profile (${p.defaultOutcome}, ${p.simulatedLatencyMs}ms).`,
        });
      }
    } finally {
      setSavingId(null);
    }
  }

  function updateLocal(id: string, patch: Partial<ProviderRow>) {
    setProviders((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <Settings className="w-5 h-5 text-blue-400" />
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">
            Platform Settings &amp; Providers
          </h1>
        </div>
        <p className="text-xs text-slate-400 mt-1">
          Configure simulated payment provider profiles and inspect RBAC operator permissions.
        </p>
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

      <div className="bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#242e3d]">
          <h2 className="text-sm font-semibold text-slate-100">Simulated Payment Providers</h2>
        </div>
        <div className="divide-y divide-[#242e3d]">
          {providers.map((p) => (
            <div
              key={p.id}
              className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center text-xs"
            >
              <div className="lg:col-span-4">
                <div className="font-medium text-slate-100">{p.name}</div>
                <div className="font-mono text-[11px] text-slate-500 mt-0.5">{p.id}</div>
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[10px] font-mono text-slate-400 mb-1">
                  Default Outcome
                </label>
                <select
                  disabled={!isAdmin}
                  value={p.defaultOutcome}
                  onChange={(e) =>
                    updateLocal(p.id, {
                      defaultOutcome: e.target.value as ProviderRow['defaultOutcome'],
                    })
                  }
                  className="w-full px-2 py-1.5 font-mono bg-[#0f141b] border border-[#242e3d] rounded text-slate-200"
                >
                  <option value="SUCCEEDED">SUCCEEDED</option>
                  <option value="FAILED">FAILED</option>
                  <option value="TIMEOUT">TIMEOUT</option>
                  <option value="UNAVAILABLE">UNAVAILABLE</option>
                </select>
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[10px] font-mono text-slate-400 mb-1">
                  Latency (ms)
                </label>
                <input
                  type="number"
                  disabled={!isAdmin}
                  min={0}
                  max={1500}
                  value={p.simulatedLatencyMs}
                  onChange={(e) =>
                    updateLocal(p.id, { simulatedLatencyMs: Number(e.target.value) })
                  }
                  className="w-full px-2 py-1.5 font-mono bg-[#0f141b] border border-[#242e3d] rounded text-slate-200"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[10px] font-mono text-slate-400 mb-1">
                  Failure Rate (bps)
                </label>
                <input
                  type="number"
                  disabled={!isAdmin}
                  min={0}
                  max={10000}
                  value={p.failureRateBps}
                  onChange={(e) => updateLocal(p.id, { failureRateBps: Number(e.target.value) })}
                  className="w-full px-2 py-1.5 font-mono bg-[#0f141b] border border-[#242e3d] rounded text-slate-200"
                />
              </div>

              <div className="lg:col-span-2 flex items-center justify-end gap-3">
                <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={p.isEnabled}
                    onChange={(e) => updateLocal(p.id, { isEnabled: e.target.checked })}
                  />
                  <span>Enabled</span>
                </label>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={savingId === p.id}
                    onClick={() => void saveProvider(p)}
                    className="px-3 py-1.5 font-medium bg-blue-600 hover:bg-blue-500 text-white rounded cursor-pointer"
                  >
                    {savingId === p.id ? 'Saving...' : 'Save'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#242e3d] flex items-center gap-2">
          <Shield className="w-4 h-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-slate-100">Operator RBAC Directory</h2>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#242e3d] bg-[#0f141b] text-[10px] font-mono uppercase text-slate-400">
              <th className="py-2.5 px-4">Operator</th>
              <th className="py-2.5 px-4">Email</th>
              <th className="py-2.5 px-4">Role</th>
              <th className="py-2.5 px-4">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#242e3d]">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="py-2.5 px-4 text-slate-200">{u.name}</td>
                <td className="py-2.5 px-4 font-mono text-slate-400">{u.email}</td>
                <td className="py-2.5 px-4">
                  <StatusBadge status={u.role} />
                </td>
                <td className="py-2.5 px-4">
                  <StatusBadge status={u.isActive ? 'SUCCEEDED' : 'FAILED'} label={u.isActive ? 'ACTIVE' : 'INACTIVE'} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
