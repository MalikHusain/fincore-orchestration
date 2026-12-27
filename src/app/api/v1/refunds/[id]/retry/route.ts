import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { retryFailedRefund } from '@/services/refunds';

const retrySchema = z
  .object({
    simulationOverride: z.enum(['SUCCEEDED', 'FAILED']).optional(),
  })
  .optional();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const user = await requireAuth(req, ['ADMIN', 'OPERATOR', 'FINANCE']);
    const { id } = await context.params;

    let body: unknown = undefined;
    try {
      body = await req.json();
    } catch {
      body = undefined;
    }
    const parsed = retrySchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid retry payload');
    }

    const refund = await retryFailedRefund(
      id,
      { simulationOverride: parsed.data?.simulationOverride },
      user,
      correlationId,
    );
    return apiSuccess({ refund }, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
