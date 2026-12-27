import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { enforceRateLimit, getClientIp } from '@/lib/rate-limit';
import { createRefundWithIdempotency, listRefundsWithPayments } from '@/services/refunds';

export const dynamic = 'force-dynamic';

const createRefundSchema = z.object({
  paymentId: z.string().uuid(),
  amountPaise: z.number().int().positive(),
  reason: z.string().min(3).max(240),
  idempotencyKey: z.string().min(4).max(128).optional(),
  simulationOverride: z.enum(['SUCCEEDED', 'FAILED', 'TIMEOUT']).optional(),
});

export async function GET(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    await requireAuth(req);
    const refunds = await listRefundsWithPayments(50);
    return apiSuccess({ refunds }, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}

export async function POST(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const user = await requireAuth(req, ['ADMIN', 'OPERATOR', 'FINANCE']);
    const ip = getClientIp(req);
    await enforceRateLimit(`refunds:create:${user.id}:${ip}`);

    const body = await req.json();
    const parsed = createRefundSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid refund payload', parsed.error.flatten());
    }

    const headerKey = req.headers.get('idempotency-key')?.trim();
    const idempotencyKey = headerKey || parsed.data.idempotencyKey?.trim();
    if (!idempotencyKey) {
      throw new AppError(400, 'MISSING_IDEMPOTENCY_KEY', 'Refund idempotency key is required');
    }

    const result = await createRefundWithIdempotency(
      {
        ...parsed.data,
        idempotencyKey,
      },
      user,
      correlationId,
    );

    return apiSuccess(
      {
        refund: result.refund,
        idempotentReplay: result.idempotentReplay,
        duplicateHitCount: result.duplicateHitCount,
      },
      {
        status: result.idempotentReplay ? 200 : 201,
        correlationId,
        headers: { 'x-idempotent-replay': String(result.idempotentReplay) },
      },
    );
  } catch (err) {
    return apiError(err, correlationId);
  }
}
