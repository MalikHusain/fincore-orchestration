import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import {
  listWebhookEventsWithAttempts,
  dispatchPendingOutboxEvents,
  triggerSyntheticWebhookForPayment,
} from '@/services/outbox-webhooks';

export const dynamic = 'force-dynamic';

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('dispatch_outbox'),
  }),
  z.object({
    action: z.literal('emit_synthetic'),
    paymentId: z.string().uuid(),
    eventType: z.enum(['payment.succeeded', 'payment.failed', 'payment.processing']),
    eventId: z.string().min(4).optional(),
    corruptSignature: z.boolean().optional(),
    simulateDeliveryFail: z.boolean().optional(),
  }),
]);

export async function GET(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    await requireAuth(req);
    const data = await listWebhookEventsWithAttempts(60);
    return apiSuccess(data, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}

export async function POST(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    await requireAuth(req, ['ADMIN', 'OPERATOR']);
    const body = await req.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid webhook action payload', parsed.error.flatten());
    }

    if (parsed.data.action === 'dispatch_outbox') {
      const results = await dispatchPendingOutboxEvents({ correlationId });
      return apiSuccess({ dispatched: results }, { correlationId });
    }

    const res = await triggerSyntheticWebhookForPayment({
      paymentId: parsed.data.paymentId,
      eventType: parsed.data.eventType,
      eventId: parsed.data.eventId,
      corruptSignature: parsed.data.corruptSignature,
      simulateDeliveryFail: parsed.data.simulateDeliveryFail,
      correlationId,
    });

    return apiSuccess(res, { status: 201, correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
