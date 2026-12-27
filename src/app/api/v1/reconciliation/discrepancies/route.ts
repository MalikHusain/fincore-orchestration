import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { resolveDiscrepancy } from '@/services/reconciliation';

const resolveSchema = z.object({
  recordId: z.string().uuid(),
  resolutionStatus: z.enum(['INVESTIGATING', 'RESOLVED', 'IGNORED']),
  resolutionNote: z.string().min(3).max(400),
});

export async function PATCH(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const user = await requireAuth(req, ['ADMIN', 'FINANCE', 'OPERATOR']);
    const body = await req.json();
    const parsed = resolveSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid resolution payload', parsed.error.flatten());
    }

    const updated = await resolveDiscrepancy({
      ...parsed.data,
      actor: user,
      correlationId,
    });
    return apiSuccess({ record: updated }, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
