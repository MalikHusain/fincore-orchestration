import { requireAuth } from '@/lib/auth';
import { apiSuccess, apiError } from '@/lib/errors';
import { getOperationalMetrics } from '@/services/monitoring';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    await requireAuth(req);
    const metrics = await getOperationalMetrics();
    return apiSuccess(metrics, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
