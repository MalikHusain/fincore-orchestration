import { NextResponse } from 'next/server';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function apiSuccess<T>(
  data: T,
  options?: {
    status?: number;
    correlationId?: string;
    headers?: Record<string, string>;
  },
) {
  const correlationId = options?.correlationId ?? crypto.randomUUID();
  return NextResponse.json(
    {
      ok: true,
      correlationId,
      data,
    },
    {
      status: options?.status ?? 200,
      headers: {
        'x-correlation-id': correlationId,
        ...options?.headers,
      },
    },
  );
}

export function apiError(err: unknown, correlationId?: string) {
  const corrId = correlationId ?? crypto.randomUUID();

  if (err instanceof AppError) {
    return NextResponse.json(
      {
        ok: false,
        correlationId: corrId,
        error: {
          code: err.code,
          message: err.message,
          details: err.details,
        },
      },
      {
        status: err.statusCode,
        headers: { 'x-correlation-id': corrId },
      },
    );
  }

  // Postgres unique violation / check violation mapping
  const pgErr = err as { code?: string; constraint?: string; message?: string } | null;
  if (pgErr?.code === '23505') {
    return NextResponse.json(
      {
        ok: false,
        correlationId: corrId,
        error: {
          code: 'CONFLICT',
          message: 'A record with this unique constraint already exists',
          details: { constraint: pgErr.constraint },
        },
      },
      { status: 409, headers: { 'x-correlation-id': corrId } },
    );
  }
  if (pgErr?.code === '23514') {
    return NextResponse.json(
      {
        ok: false,
        correlationId: corrId,
        error: {
          code: 'INVARIANT_VIOLATION',
          message: pgErr.message || 'Database financial invariant check failed',
        },
      },
      { status: 422, headers: { 'x-correlation-id': corrId } },
    );
  }

  console.error(`[FINCORE ERROR] [${corrId}]`, err);
  return NextResponse.json(
    {
      ok: false,
      correlationId: corrId,
      error: {
        code: 'INTERNAL_ERROR',
        message: err instanceof Error ? err.message : 'Unexpected server error',
      },
    },
    { status: 500, headers: { 'x-correlation-id': corrId } },
  );
}
