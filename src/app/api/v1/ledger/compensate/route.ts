import { z } from 'zod';
import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { createCompensatingEntry } from '@/services/ledger';

const compensateSchema = z.object({
  transactionId: z.string().uuid(),
  reason: z.string().min(4).max(240),
});

export async function POST(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const user = await requireAuth(req, ['ADMIN', 'FINANCE']);
    const body = await req.json();
    const parsed = compensateSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid compensation payload', parsed.error.flatten());
    }

    const posted = await createCompensatingEntry(
      parsed.data.transactionId,
      parsed.data.reason,
      user,
      correlationId,
    );

    return apiSuccess(posted, { status: 201, correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
