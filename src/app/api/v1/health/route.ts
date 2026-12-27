import { sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { apiSuccess, apiError } from '@/lib/errors';
import { getLedgerAccountsWithBalances } from '@/services/ledger';

export const dynamic = 'force-dynamic';

export async function GET() {
  const correlationId = crypto.randomUUID();
  try {
    const db = getDb();
    const start = Date.now();
    await db.execute(sql`SELECT 1`);
    const dbLatencyMs = Date.now() - start;

    const { trialBalance } = await getLedgerAccountsWithBalances();

    return apiSuccess(
      {
        status: trialBalance.isBalanced ? 'healthy' : 'degraded',
        service: 'fincore',
        timestampUtc: new Date().toISOString(),
        dependencies: {
          postgres: { status: 'connected', latencyMs: dbLatencyMs },
          redis: {
            status:
              process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
                ? 'configured'
                : 'fallback-memory',
          },
          qstash: {
            status: process.env.QSTASH_TOKEN ? 'configured' : 'direct-outbox-mode',
          },
        },
        ledgerInvariant: trialBalance,
      },
      { correlationId },
    );
  } catch (err) {
    return apiError(err, correlationId);
  }
}
