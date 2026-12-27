'use client';

import React from 'react';

type Tone = 'ok' | 'warn' | 'err' | 'info' | 'accent';

const TONE_STYLE: Record<Tone, React.CSSProperties> = {
  ok: {
    backgroundColor: 'var(--tone-ok-bg)',
    color: 'var(--tone-ok-fg)',
    borderColor: 'var(--tone-ok-border)',
  },
  warn: {
    backgroundColor: 'var(--tone-warn-bg)',
    color: 'var(--tone-warn-fg)',
    borderColor: 'var(--tone-warn-border)',
  },
  err: {
    backgroundColor: 'var(--tone-err-bg)',
    color: 'var(--tone-err-fg)',
    borderColor: 'var(--tone-err-border)',
  },
  info: {
    backgroundColor: 'var(--tone-info-bg)',
    color: 'var(--tone-info-fg)',
    borderColor: 'var(--tone-info-border)',
  },
  accent: {
    backgroundColor: 'var(--accent-soft)',
    color: 'var(--accent-text)',
    borderColor: 'var(--tone-ok-border)',
  },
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
      'ACTIVE',
    ].includes(s)
  ) {
    return 'ok';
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
    return 'warn';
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
    return 'err';
  }
  if (['PARTIALLY_REFUNDED', 'REFUNDED', 'REVERSAL', 'ADMIN', 'OPERATOR', 'FINANCE'].includes(s)) {
    return 'accent';
  }
  return 'info';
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
      style={TONE_STYLE[tone]}
      className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono font-medium tracking-tight border rounded-sm whitespace-nowrap"
    >
      {showDot && (
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: 'currentColor' }}
        />
      )}
      {label ?? status}
    </span>
  );
}

export function OriginTag({ isSeeded }: { isSeeded: boolean }) {
  return (
    <span
      title={isSeeded ? 'Seeded demonstration record' : 'Created live in session'}
      className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider border rounded-sm ${
        isSeeded
          ? 'bg-subtle text-muted border-hairline'
          : 'bg-accent-soft text-accent-text border-hairline font-semibold'
      }`}
    >
      {isSeeded ? 'SEED' : 'LIVE'}
    </span>
  );
}
