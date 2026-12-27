import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/errors';
import { replayWebhookEvent } from '@/services/outbox-webhooks';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const user = await requireAuth(req, ['ADMIN', 'OPERATOR']);
    const { id } = await context.params;
    const outcome = await replayWebhookEvent(id, user, correlationId);
    return apiSuccess(outcome, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
