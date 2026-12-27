import { sql, desc } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import { getLedgerAccountsWithBalances } from './ledger';

export async function getOperationalMetrics() {
  const db = getDb();

  const [
    paymentStats,
    refundStats,
    duplicateHitsRow,
    webhookFailureRow,
    openDiscrepancyRow,
    recentPayments,
    recentEvents,
    providerHealth,
    volumeSeries,
    ledgerSummary,
  ] = await Promise.all([
    db
      .select({
        totalCount: sql<number>`COUNT(*)::int`,
        succeededCount: sql<number>`COUNT(*) FILTER (WHERE ${schema.payments.status} IN ('SUCCEEDED', 'PARTIALLY_REFUNDED', 'REFUNDED'))::int`,
        failedCount: sql<number>`COUNT(*) FILTER (WHERE ${schema.payments.status} = 'FAILED')::int`,
        pendingCount: sql<number>`COUNT(*) FILTER (WHERE ${schema.payments.status} IN ('CREATED', 'PROCESSING', 'UNCERTAIN'))::int`,
        totalSuccessfulVolumePaise: sql<number>`COALESCE(SUM(${schema.payments.amountPaise}) FILTER (WHERE ${schema.payments.status} IN ('SUCCEEDED', 'PARTIALLY_REFUNDED', 'REFUNDED')), 0)::bigint`,
      })
      .from(schema.payments),

    db
      .select({
        totalRefundsCount: sql<number>`COUNT(*) FILTER (WHERE ${schema.refunds.status} = 'SUCCEEDED')::int`,
        totalRefundVolumePaise: sql<number>`COALESCE(SUM(${schema.refunds.amountPaise}) FILTER (WHERE ${schema.refunds.status} = 'SUCCEEDED'), 0)::bigint`,
        failedRefundsCount: sql<number>`COUNT(*) FILTER (WHERE ${schema.refunds.status} = 'FAILED')::int`,
      })
      .from(schema.refunds),

    db
      .select({
        duplicatesPrevented: sql<number>`COALESCE(SUM(${schema.idempotencyKeys.duplicateHitCount}), 0)::int`,
      })
      .from(schema.idempotencyKeys),

    db
      .select({
        webhookFailures: sql<number>`COUNT(*) FILTER (WHERE ${schema.webhookEvents.deliveryStatus} IN ('FAILED', 'RETRYING', 'DEAD_LETTER'))::int`,
        totalWebhooks: sql<number>`COUNT(*)::int`,
      })
      .from(schema.webhookEvents),

    db
      .select({
        openDiscrepancies: sql<number>`COUNT(*) FILTER (WHERE ${schema.reconciliationRecords.resolutionStatus} IN ('OPEN', 'INVESTIGATING'))::int`,
      })
      .from(schema.reconciliationRecords),

    db
      .select({
        id: schema.payments.id,
        paymentRef: schema.payments.paymentRef,
        amountPaise: schema.payments.amountPaise,
        refundedPaise: schema.payments.refundedPaise,
        status: schema.payments.status,
        paymentMethod: schema.payments.paymentMethod,
        providerId: schema.payments.providerId,
        isSeeded: schema.payments.isSeeded,
        createdAt: schema.payments.createdAt,
        customerName: schema.customers.name,
      })
      .from(schema.payments)
      .innerJoin(schema.customers, sql`${schema.payments.customerId} = ${schema.customers.id}`)
      .orderBy(desc(schema.payments.createdAt))
      .limit(8),

    db
      .select()
      .from(schema.auditLogs)
      .orderBy(desc(schema.auditLogs.createdAt))
      .limit(10),

    db
      .select({
        id: schema.providers.id,
        name: schema.providers.name,
        code: schema.providers.code,
        defaultOutcome: schema.providers.defaultOutcome,
        simulatedLatencyMs: schema.providers.simulatedLatencyMs,
        isEnabled: schema.providers.isEnabled,
        txCount: sql<number>`COUNT(${schema.payments.id})::int`,
        successCount: sql<number>`COUNT(${schema.payments.id}) FILTER (WHERE ${schema.payments.status} IN ('SUCCEEDED', 'PARTIALLY_REFUNDED', 'REFUNDED'))::int`,
      })
      .from(schema.providers)
      .leftJoin(schema.payments, sql`${schema.providers.id} = ${schema.payments.providerId}`)
      .groupBy(schema.providers.id)
      .orderBy(schema.providers.code),

    db
      .select({
        day: sql<string>`TO_CHAR(DATE_TRUNC('day', ${schema.payments.createdAt} AT TIME ZONE 'UTC'), 'Mon DD')`,
        daySort: sql<string>`TO_CHAR(DATE_TRUNC('day', ${schema.payments.createdAt} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`,
        succeededPaise: sql<number>`COALESCE(SUM(${schema.payments.amountPaise}) FILTER (WHERE ${schema.payments.status} IN ('SUCCEEDED', 'PARTIALLY_REFUNDED', 'REFUNDED')), 0)::bigint`,
        failedPaise: sql<number>`COALESCE(SUM(${schema.payments.amountPaise}) FILTER (WHERE ${schema.payments.status} = 'FAILED'), 0)::bigint`,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(schema.payments)
      .groupBy(
        sql`DATE_TRUNC('day', ${schema.payments.createdAt} AT TIME ZONE 'UTC')`,
      )
      .orderBy(sql`DATE_TRUNC('day', ${schema.payments.createdAt} AT TIME ZONE 'UTC')`),

    getLedgerAccountsWithBalances(),
  ]);

  const pStat = paymentStats[0];
  const rStat = refundStats[0];
  const totalPayments = Number(pStat?.totalCount ?? 0);
  const succeededPayments = Number(pStat?.succeededCount ?? 0);
  const totalSuccessfulVolumePaise = Number(pStat?.totalSuccessfulVolumePaise ?? 0);
  const totalRefundVolumePaise = Number(rStat?.totalRefundVolumePaise ?? 0);

  const merchantPayableAccount = ledgerSummary.accounts.find(
    (a) => a.code === '2000-MERCHANT-PAYABLE',
  );

  return {
    kpis: {
      totalPayments,
      succeededPayments,
      failedPayments: Number(pStat?.failedCount ?? 0),
      pendingPayments: Number(pStat?.pendingCount ?? 0),
      successRatePct: totalPayments > 0 ? Math.round((succeededPayments / totalPayments) * 1000) / 10 : 0,
      totalSuccessfulVolumePaise,
      totalRefundVolumePaise,
      netVolumePaise: totalSuccessfulVolumePaise - totalRefundVolumePaise,
      authoritativeLedgerBalancePaise: merchantPayableAccount?.netBalancePaise ?? 0,
      duplicatesPrevented: Number(duplicateHitsRow[0]?.duplicatesPrevented ?? 0),
      webhookFailures: Number(webhookFailureRow[0]?.webhookFailures ?? 0),
      openDiscrepancies: Number(openDiscrepancyRow[0]?.openDiscrepancies ?? 0),
    },
    trialBalance: ledgerSummary.trialBalance,
    recentPayments,
    recentEvents,
    providerHealth,
    volumeSeries: volumeSeries.map((v) => ({
      day: v.day,
      succeededInr: Math.round(Number(v.succeededPaise) / 100),
      failedInr: Math.round(Number(v.failedPaise) / 100),
      count: Number(v.count),
    })),
  };
}
