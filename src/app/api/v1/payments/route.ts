import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { enforceRateLimit, getClientIp } from '@/lib/rate-limit';
import { createPaymentWithIdempotency, listPayments } from '@/services/payments';

export const dynamic = 'force-dynamic';

const createPaymentSchema = z.object({
  customerId: z.string().uuid(),
  providerId: z.enum(['provider_alpha', 'provider_beta', 'provider_gamma']),
  amountPaise: z.number().int().positive(),
  currency: z.literal('INR').optional(),
  paymentMethod: z.enum(['UPI', 'CARD_SIM', 'NETBANKING_SIM', 'WALLET_SIM']),
  idempotencyKey: z.string().min(4).max(128).optional(),
  description: z.string().max(240).optional(),
  simulationOverride: z.enum(['SUCCEEDED', 'FAILED', 'TIMEOUT', 'UNAVAILABLE']).optional(),
  timeoutUpstreamSucceeded: z.boolean().optional(),
});

export async function GET(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    await requireAuth(req);
    const { searchParams } = new URL(req.url);
    const payments = await listPayments({
      q: searchParams.get('q') ?? undefined,
      status: searchParams.get('status') ?? undefined,
      method: searchParams.get('method') ?? undefined,
      providerId: searchParams.get('providerId') ?? undefined,
      limit: Number(searchParams.get('limit') || 50),
      offset: Number(searchParams.get('offset') || 0),
    });
    return apiSuccess({ payments }, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}

export async function POST(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const user = await requireAuth(req, ['ADMIN', 'OPERATOR']);
    const ip = getClientIp(req);
    await enforceRateLimit(`payments:create:${user.id}:${ip}`);

    const body = await req.json();
    const parsed = createPaymentSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid payment request payload', parsed.error.flatten());
    }

    const headerKey = req.headers.get('idempotency-key')?.trim();
    const idempotencyKey = headerKey || parsed.data.idempotencyKey?.trim();
    if (!idempotencyKey) {
      throw new AppError(
        400,
        'MISSING_IDEMPOTENCY_KEY',
        'Idempotency key must be provided in Idempotency-Key header or body idempotencyKey',
      );
    }

    const result = await createPaymentWithIdempotency(
      {
        ...parsed.data,
        idempotencyKey,
      },
      user,
      correlationId,
      ip,
    );

    return apiSuccess(
      {
        payment: result.payment,
        idempotentReplay: result.idempotentReplay,
        duplicateHitCount: result.duplicateHitCount,
      },
      {
        status: result.httpStatus,
        correlationId,
        headers: {
          'x-idempotent-replay': String(result.idempotentReplay),
        },
      },
    );
  } catch (err) {
    return apiError(err, correlationId);
  }
}
