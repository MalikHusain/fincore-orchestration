'use client';

import React from 'react';

type Tone = 'emerald' | 'amber' | 'red' | 'sky' | 'neutral' | 'blue';

const TONE_MAP: Record<Tone, string> = {
  emerald: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
  amber: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
  red: 'bg-red-500/10 text-red-400 border-red-500/25',
  sky: 'bg-sky-500/10 text-sky-400 border-sky-500/25',
  blue: 'bg-blue-500/10 text-blue-400 border-blue-500/25',
  neutral: 'bg-slate-800/70 text-slate-300 border-slate-700',
};

const DOT_MAP: Record<Tone, string> = {
  emerald: 'bg-emerald-400',
  amber: 'bg-amber-400',
  red: 'bg-red-400',
  sky: 'bg-sky-400',
  blue: 'bg-blue-400',
  neutral: 'bg-slate-400',
};

export function resolveStatusTone(status: string): Tone {
  const s = status.toUpperCase();
  if (
    [
      'SUCCEEDED',
      'BALANCED',
      'MATCHED',
      'DELIVERED',
      'PROCESSED',
      'RESOLVED',
      'COMPLETED',
      'HEALTHY',
      'CONNECTED',
      'VERIFIED',
    ].includes(s)
  ) {
    return 'emerald';
  }
  if (
    [
      'PROCESSING',
      'UNCERTAIN',
      'PENDING',
      'RETRYING',
      'INVESTIGATING',
      'OPEN',
      'IN_PROGRESS',
      'TIMEOUT',
      'STATUS_MISMATCH',
      'STALE_STATE_IGNORED',
      'DUPLICATE_IGNORED',
    ].includes(s)
  ) {
    return 'amber';
  }
  if (
    [
      'FAILED',
      'DEAD_LETTER',
      'AMOUNT_MISMATCH',
      'MISSING_INTERNAL',
      'MISSING_PROVIDER',
      'DUPLICATE_PROVIDER',
      'UNAVAILABLE',
      'CONFLICT',
    ].includes(s)
  ) {
    return 'red';
  }
  if (['PARTIALLY_REFUNDED', 'REFUNDED', 'REVERSAL'].includes(s)) {
    return 'sky';
  }
  if (['CREATED', 'ADMIN', 'OPERATOR', 'FINANCE'].includes(s)) {
    return 'blue';
  }
  return 'neutral';
}

export function StatusBadge({
  status,
  label,
  showDot = true,
}: {
  status: string;
  label?: string;
  showDot?: boolean;
}) {
  const tone = resolveStatusTone(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono font-medium tracking-tight border rounded ${TONE_MAP[tone]}`}
    >
      {showDot && <span className={`w-1.5 h-1.5 rounded-full ${DOT_MAP[tone]}`} />}
      {label ?? status}
    </span>
  );
}

export function OriginTag({ isSeeded }: { isSeeded: boolean }) {
  return (
    <span
      title={
        isSeeded
          ? 'Seeded historical demonstration record'
          : 'Created dynamically during live operations'
      }
      className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider border rounded ${
        isSeeded
          ? 'bg-slate-900 text-slate-400 border-slate-800'
          : 'bg-blue-500/10 text-blue-300 border-blue-500/25'
      }`}
    >
      {isSeeded ? 'SEED' : 'LIVE'}
    </span>
  );
}
