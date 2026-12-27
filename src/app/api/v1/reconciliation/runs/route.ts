import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/errors';
import { listReconciliationData } from '@/services/reconciliation';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    await requireAuth(req);
    const { searchParams } = new URL(req.url);
    const runId = searchParams.get('runId') ?? undefined;
    const data = await listReconciliationData(runId);
    return apiSuccess(data, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
