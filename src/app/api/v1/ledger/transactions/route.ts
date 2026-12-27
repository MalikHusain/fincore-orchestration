import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/errors';
import { listLedgerTransactionsWithEntries } from '@/services/ledger';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    await requireAuth(req);
    const { searchParams } = new URL(req.url);
    const limit = Number(searchParams.get('limit') || 50);
    const offset = Number(searchParams.get('offset') || 0);
    const transactions = await listLedgerTransactionsWithEntries(limit, offset);
    return apiSuccess({ transactions }, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
