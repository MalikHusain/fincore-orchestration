import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { confirmOrRecoverPayment } from '@/services/payments';

const confirmSchema = z
  .object({
    forceOutcome: z.enum(['SUCCEEDED', 'FAILED']).optional(),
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
    const parsed = confirmSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid confirm payload');
    }

    const payment = await confirmOrRecoverPayment(
      id,
      { forceOutcome: parsed.data?.forceOutcome },
      user,
      correlationId,
    );
    return apiSuccess({ payment }, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
