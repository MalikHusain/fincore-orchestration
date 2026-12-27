'use client';

import React, { useState } from 'react';
import { RefreshCw, Send, ShieldCheck, AlertCircle, CheckCircle2 } from 'lucide-react';
import { StatusBadge, OriginTag } from './StatusBadge';

interface WebhookEventRow {
  id: string;
  eventId: string;
  providerId: string | null;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  hmacSignature: string;
  signatureVerified: boolean;
  deliveryStatus: string;
  processingStatus: string;
  attemptCount: number;
  isSeeded: boolean;
  createdAt: string;
  attempts: Array<{
    id: string;
    attemptNumber: number;
    httpStatus: number | null;
    signatureValid: boolean;
    responseBody: string | null;
    errorMessage: string | null;
    latencyMs: number;
  }>;
}

export function WebhooksClient({
  initialEvents,
  initialPendingOutbox,
  canOperate,
}: {
  initialEvents: WebhookEventRow[];
  initialPendingOutbox: number;
  canOperate: boolean;
}) {
  const [events, setEvents] = useState<WebhookEventRow[]>(initialEvents);
  const [pendingOutbox, setPendingOutbox] = useState(initialPendingOutbox);
  const [filter, setFilter] = useState<'ALL' | 'FAILED' | 'DUPLICATE_IGNORED' | 'STALE_STATE_IGNORED'>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  async function refresh() {
    const res = await fetch('/api/v1/webhooks/events', { cache: 'no-store' });
    const json = await res.json();
    if (json.ok) {
      setEvents(json.data.events);
      setPendingOutbox(json.data.pendingOutboxCount);
    }
  }

  async function handleDispatchOutbox() {
    setBusyId('outbox');
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/webhooks/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'dispatch_outbox' }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ ok: false, msg: json.error?.message || 'Outbox dispatch failed' });
      } else {
        setFeedback({
          ok: true,
          msg: `Dispatched ${json.data.dispatched.length} pending outbox record(s).`,
        });
        await refresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleReplay(webhookId: string) {
    setBusyId(webhookId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/v1/webhooks/${webhookId}/replay`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setFeedback({ ok: false, msg: json.error?.message || 'Replay failed' });
      } else {
        setFeedback({
          ok: true,
          msg:
            json.data.replayOutcome === 'DUPLICATE_GUARDED'
              ? `Replay guarded idempotently for ${json.data.webhookEvent.eventId} (no duplicate state change).`
              : `Replay succeeded for ${json.data.webhookEvent.eventId} with verified HMAC signature.`,
        });
        await refresh();
      }
    } finally {
      setBusyId(null);
    }
  }

  const filtered = events.filter((e) => {
    if (filter === 'ALL') return true;
    if (filter === 'FAILED') {
      return ['FAILED', 'RETRYING', 'DEAD_LETTER'].includes(e.deliveryStatus);
    }
    return e.processingStatus === filter;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-100">Webhook Center</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Transactional outbox delivery, HMAC-SHA256 verification, duplicate filtering, and safe replay controls.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="px-3 py-1.5 rounded border border-[#242e3d] bg-[#151b24] text-xs font-mono text-slate-300">
            OUTBOX QUEUE: <span className="text-amber-400">{pendingOutbox}</span>
          </div>
          {canOperate && (
            <button
              type="button"
              disabled={busyId === 'outbox'}
              onClick={() => void handleDispatchOutbox()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Drain Outbox
            </button>
          )}
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#151b24] hover:bg-[#1b2330] text-slate-200 border border-[#242e3d] rounded cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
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

      <div className="flex flex-wrap items-center gap-2">
        {(['ALL', 'FAILED', 'DUPLICATE_IGNORED', 'STALE_STATE_IGNORED'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`px-3 py-1.5 text-[11px] font-mono rounded border cursor-pointer ${
              filter === tab
                ? 'bg-blue-600/20 text-blue-300 border-blue-500/40'
                : 'bg-[#151b24] text-slate-400 border-[#242e3d] hover:text-slate-200'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="bg-[#151b24] border border-[#242e3d] rounded overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#242e3d] bg-[#0f141b] text-[10px] font-mono uppercase tracking-wider text-slate-400">
                <th className="py-2.5 px-4">Event ID &amp; Type</th>
                <th className="py-2.5 px-4">HMAC Signature</th>
                <th className="py-2.5 px-4">Delivery</th>
                <th className="py-2.5 px-4">Consumer Outcome</th>
                <th className="py-2.5 px-4">Attempts</th>
                <th className="py-2.5 px-4 text-right">Replay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#242e3d] text-xs">
              {filtered.map((evt) => (
                <tr key={evt.id} className="hover:bg-[#1b2330]/50">
                  <td className="py-3 px-4 font-mono">
                    <div className="flex items-center gap-2">
                      <span className="text-slate-100">{evt.eventType}</span>
                      <OriginTag isSeeded={evt.isSeeded} />
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{evt.eventId}</div>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <ShieldCheck
                        className={`w-3.5 h-3.5 ${
                          evt.signatureVerified ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      />
                      <span className="text-slate-400">{evt.hmacSignature.slice(0, 16)}…</span>
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status={evt.deliveryStatus} />
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status={evt.processingStatus} />
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-300">
                    <div>{evt.attemptCount} attempt(s)</div>
                    {evt.attempts[evt.attempts.length - 1] && (
                      <div className="text-[10px] text-slate-500">
                        HTTP {evt.attempts[evt.attempts.length - 1].httpStatus} ·{' '}
                        {evt.attempts[evt.attempts.length - 1].latencyMs}ms
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {canOperate && (
                      <button
                        type="button"
                        disabled={busyId === evt.id}
                        onClick={() => void handleReplay(evt.id)}
                        className="px-2.5 py-1 text-[11px] font-mono bg-[#0f141b] hover:bg-[#1b2330] text-blue-300 border border-[#334155] rounded cursor-pointer"
                      >
                        {busyId === evt.id ? 'Replaying...' : 'Replay'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
