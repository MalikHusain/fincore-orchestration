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
          msg: `Saved ${p.code}: ${p.defaultOutcome}, ${p.simulatedLatencyMs}ms`,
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
    <div className="space-y-5">
      <div className="flex items-center gap-2.5">
        <Settings className="w-4 h-4 text-accent-text" />
        <h1 className="text-lg font-semibold tracking-tight text-ink">Settings</h1>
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

      <div className="bg-surface border border-hairline rounded-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-hairline bg-subtle/40">
          <h2 className="text-xs font-mono uppercase tracking-wider font-semibold text-secondary">
            Provider Adapter Profiles
          </h2>
        </div>
        <div className="divide-y divide-hairline">
          {providers.map((p) => (
            <div
              key={p.id}
              className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center text-xs"
            >
              <div className="lg:col-span-4">
                <div className="font-medium text-ink">{p.name}</div>
                <div className="font-mono text-[11px] text-muted mt-0.5">{p.id}</div>
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[10px] font-mono text-muted mb-1">Outcome</label>
                <select
                  disabled={!isAdmin}
                  value={p.defaultOutcome}
                  onChange={(e) =>
                    updateLocal(p.id, {
                      defaultOutcome: e.target.value as ProviderRow['defaultOutcome'],
                    })
                  }
                  className="w-full px-2 py-1.5 font-mono bg-canvas border border-hairline rounded-sm text-ink"
                >
                  <option value="SUCCEEDED">SUCCEEDED</option>
                  <option value="FAILED">FAILED</option>
                  <option value="TIMEOUT">TIMEOUT</option>
                  <option value="UNAVAILABLE">UNAVAILABLE</option>
                </select>
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[10px] font-mono text-muted mb-1">Latency (ms)</label>
                <input
                  type="number"
                  disabled={!isAdmin}
                  min={0}
                  max={1500}
                  value={p.simulatedLatencyMs}
                  onChange={(e) =>
                    updateLocal(p.id, { simulatedLatencyMs: Number(e.target.value) })
                  }
                  className="w-full px-2 py-1.5 font-mono bg-canvas border border-hairline rounded-sm text-ink"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[10px] font-mono text-muted mb-1">Failure (bps)</label>
                <input
                  type="number"
                  disabled={!isAdmin}
                  min={0}
                  max={10000}
                  value={p.failureRateBps}
                  onChange={(e) => updateLocal(p.id, { failureRateBps: Number(e.target.value) })}
                  className="w-full px-2 py-1.5 font-mono bg-canvas border border-hairline rounded-sm text-ink"
                />
              </div>

              <div className="lg:col-span-2 flex items-center justify-end gap-3">
                <label className="inline-flex items-center gap-1.5 text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={p.isEnabled}
                    onChange={(e) => updateLocal(p.id, { isEnabled: e.target.checked })}
                  />
                  <span>Active</span>
                </label>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={savingId === p.id}
                    onClick={() => void saveProvider(p)}
                    className="px-3 py-1.5 font-medium bg-accent hover:bg-accent-hover text-accent-fg rounded-sm cursor-pointer"
                  >
                    {savingId === p.id ? 'Saving...' : 'Save'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="bg-surface border border-hairline rounded-sm overflow-hidden">
        <div className="px-4 py-2.5 border-b border-hairline bg-subtle/40 flex items-center gap-2">
          <Shield className="w-3.5 h-3.5 text-accent-text" />
          <h2 className="text-xs font-mono uppercase tracking-wider font-semibold text-secondary">
            Operator RBAC Directory
          </h2>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-hairline text-[10px] font-mono uppercase text-muted">
              <th className="py-2 px-4">Operator</th>
              <th className="py-2 px-4">Email</th>
              <th className="py-2 px-4">Role</th>
              <th className="py-2 px-4">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {users.map((u) => (
              <tr key={u.id}>
                <td className="py-2.5 px-4 text-ink font-medium">{u.name}</td>
                <td className="py-2.5 px-4 font-mono text-secondary">{u.email}</td>
                <td className="py-2.5 px-4">
                  <StatusBadge status={u.role} />
                </td>
                <td className="py-2.5 px-4">
                  <StatusBadge
                    status={u.isActive ? 'SUCCEEDED' : 'FAILED'}
                    label={u.isActive ? 'ACTIVE' : 'INACTIVE'}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
