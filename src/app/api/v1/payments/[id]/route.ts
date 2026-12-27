import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { getPaymentDetails } from '@/services/payments';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    await requireAuth(req);
    const { id } = await context.params;
    const details = await getPaymentDetails(id);
    if (!details) {
      throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
    }
    return apiSuccess(details, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
