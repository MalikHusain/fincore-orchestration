import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { runReconciliation, injectReconciliationAnomaly } from '@/services/reconciliation';

const reconActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('run'),
    providerId: z.enum(['provider_alpha', 'provider_beta', 'provider_gamma']).optional(),
  }),
  z.object({
    action: z.literal('inject_anomaly'),
    anomalyType: z.enum([
      'AMOUNT_MISMATCH',
      'MISSING_INTERNAL',
      'DUPLICATE_PROVIDER',
      'MISSING_PROVIDER',
    ]),
    paymentId: z.string().uuid().optional(),
  }),
]);

export async function POST(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const user = await requireAuth(req, ['ADMIN', 'OPERATOR', 'FINANCE']);
    let body: unknown = { action: 'run' };
    try {
      body = await req.json();
    } catch {
      body = { action: 'run' };
    }

    const parsed = reconActionSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid reconciliation request', parsed.error.flatten());
    }

    if (parsed.data.action === 'inject_anomaly') {
      const anomaly = await injectReconciliationAnomaly({
        anomalyType: parsed.data.anomalyType,
        paymentId: parsed.data.paymentId,
        actor: user,
        correlationId,
      });
      return apiSuccess({ anomaly }, { status: 201, correlationId });
    }

    const summary = await runReconciliation({
      providerId: parsed.data.providerId,
      actor: user,
      correlationId,
    });
    return apiSuccess(summary, { status: 201, correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
