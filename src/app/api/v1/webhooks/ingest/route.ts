import { z } from 'zod';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { processIncomingWebhook } from '@/services/outbox-webhooks';

const ingestSchema = z.object({
  eventId: z.string().min(4),
  eventType: z.string().min(3),
  aggregateType: z.string().min(3),
  aggregateId: z.string().uuid(),
  providerId: z.string().min(3),
  payload: z.record(z.unknown()),
});

export async function POST(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const signature = req.headers.get('x-fincore-signature')?.trim();
    if (!signature) {
      throw new AppError(401, 'MISSING_SIGNATURE', 'x-fincore-signature header is required');
    }

    const body = await req.json();
    const parsed = ingestSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid webhook payload', parsed.error.flatten());
    }

    const result = await processIncomingWebhook({
      ...parsed.data,
      hmacSignature: signature,
      correlationId,
    });

    return apiSuccess(result, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
