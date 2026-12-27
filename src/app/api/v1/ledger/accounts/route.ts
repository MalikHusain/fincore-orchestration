import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess } from '@/lib/errors';
import { getLedgerAccountsWithBalances } from '@/services/ledger';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    await requireAuth(req);
    const data = await getLedgerAccountsWithBalances();
    return apiSuccess(data, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
