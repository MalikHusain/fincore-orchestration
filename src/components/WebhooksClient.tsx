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
  const [filter, setFilter] = useState<
    'ALL' | 'FAILED' | 'DUPLICATE_IGNORED' | 'STALE_STATE_IGNORED'
  >('ALL');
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
          msg: `Dispatched ${json.data.dispatched.length} outbox event(s).`,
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
              ? `Duplicate guarded for ${json.data.webhookEvent.eventId}.`
              : `Replay delivered for ${json.data.webhookEvent.eventId}.`,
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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight text-ink">Webhook Center</h1>
          <span className="px-2 py-0.5 rounded-sm border border-hairline bg-surface text-[11px] font-mono text-secondary">
            OUTBOX: <strong className="text-ink">{pendingOutbox}</strong>
          </span>
        </div>

        <div className="flex items-center gap-2">
          {canOperate && (
            <button
              type="button"
              disabled={busyId === 'outbox'}
              onClick={() => void handleDispatchOutbox()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-accent hover:bg-accent-hover text-accent-fg rounded-sm cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Drain Outbox
            </button>
          )}
          <button
            type="button"
            onClick={() => void refresh()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-surface hover:bg-subtle text-ink border border-hairline rounded-sm cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync
          </button>
        </div>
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

      <div className="inline-flex flex-wrap border border-hairline rounded-sm overflow-hidden divide-x divide-hairline bg-surface">
        {(['ALL', 'FAILED', 'DUPLICATE_IGNORED', 'STALE_STATE_IGNORED'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`px-3 py-1.5 text-[11px] font-mono cursor-pointer ${
              filter === tab ? 'bg-accent text-accent-fg font-medium' : 'text-secondary hover:bg-subtle'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="bg-surface border border-hairline rounded-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-hairline bg-subtle/50 text-[10px] font-mono uppercase tracking-wider text-muted">
                <th className="py-2.5 px-4">Event</th>
                <th className="py-2.5 px-4">HMAC-SHA256</th>
                <th className="py-2.5 px-4">Delivery</th>
                <th className="py-2.5 px-4">Consumer</th>
                <th className="py-2.5 px-4">Attempts</th>
                <th className="py-2.5 px-4 text-right">Replay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-xs">
              {filtered.map((evt) => (
                <tr key={evt.id} className="hover:bg-subtle/40">
                  <td className="py-3 px-4 font-mono">
                    <div className="flex items-center gap-1.5">
                      <span className="text-ink font-medium">{evt.eventType}</span>
                      <OriginTag isSeeded={evt.isSeeded} />
                    </div>
                    <div className="text-[10px] text-muted mt-0.5">{evt.eventId}</div>
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <ShieldCheck
                        className="w-3.5 h-3.5"
                        style={{
                          color: evt.signatureVerified ? 'var(--tone-ok-fg)' : 'var(--tone-err-fg)',
                        }}
                      />
                      <span className="text-secondary">{evt.hmacSignature.slice(0, 14)}…</span>
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status={evt.deliveryStatus} />
                  </td>
                  <td className="py-3 px-4">
                    <StatusBadge status={evt.processingStatus} />
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] text-secondary">
                    <div>{evt.attemptCount}x</div>
                    {evt.attempts[evt.attempts.length - 1] && (
                      <div className="text-[10px] text-muted">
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
                        className="px-2.5 py-1 text-[11px] font-mono bg-canvas hover:bg-subtle text-ink border border-hairline rounded-sm cursor-pointer"
                      >
                        {busyId === evt.id ? 'Running...' : 'Replay'}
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
