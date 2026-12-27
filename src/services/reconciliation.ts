import { eq, desc, inArray } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import { AppError } from '@/lib/errors';
import { generatePrefixedId } from '@/lib/crypto';
import { recordAuditLog } from '@/lib/audit';
import type { SessionUser } from '@/lib/auth';
import { enqueueOutboxEvent, dispatchPendingOutboxEvents } from './outbox-webhooks';

export async function runReconciliation(params: {
  providerId?: string;
  actor: SessionUser | null;
  correlationId: string;
}) {
  const db = getDb();
  const outboxIds: string[] = [];

  const result = await db.transaction(async (tx) => {
    const internalPayments = params.providerId
      ? await tx
          .select()
          .from(schema.payments)
          .where(eq(schema.payments.providerId, params.providerId))
      : await tx.select().from(schema.payments);

    const settlementRows = params.providerId
      ? await tx
          .select()
          .from(schema.providerSettlementRecords)
          .where(eq(schema.providerSettlementRecords.providerId, params.providerId))
      : await tx.select().from(schema.providerSettlementRecords);

    // Consider payments that have a providerTxId or are settled/uncertain
    const relevantInternal = internalPayments.filter(
      (p) =>
        p.status === 'SUCCEEDED' ||
        p.status === 'PARTIALLY_REFUNDED' ||
        p.status === 'REFUNDED' ||
        p.status === 'UNCERTAIN' ||
        (p.providerTransactionId && settlementRows.some((s) => s.providerTransactionId === p.providerTransactionId)),
    );

    const internalByProviderTx = new Map<string, typeof relevantInternal[number]>();
    for (const p of relevantInternal) {
      if (p.providerTransactionId) {
        internalByProviderTx.set(p.providerTransactionId, p);
      }
    }

    const settlementsByProviderTx = new Map<string, Array<typeof settlementRows[number]>>();
    for (const s of settlementRows) {
      const list = settlementsByProviderTx.get(s.providerTransactionId) ?? [];
      list.push(s);
      settlementsByProviderTx.set(s.providerTransactionId, list);
    }

    const runRef = generatePrefixedId('rec');
    const [run] = await tx
      .insert(schema.reconciliationRuns)
      .values({
        runRef,
        providerId: params.providerId ?? null,
        status: 'COMPLETED',
        triggeredByUserId: params.actor?.id ?? null,
      })
      .returning();

    const recordInserts: Array<typeof schema.reconciliationRecords.$inferInsert> = [];
    let matchedCount = 0;
    let discrepancyCount = 0;
    let totalInternalPaise = 0;
    let totalProviderPaise = 0;

    // 1. Inspect all provider settlement records
    for (const [providerTxId, rows] of settlementsByProviderTx.entries()) {
      const internal = internalByProviderTx.get(providerTxId);

      if (rows.length > 1) {
        // Duplicate provider settlement rows
        for (const row of rows) {
          totalProviderPaise += row.amountPaise;
          discrepancyCount += 1;
          recordInserts.push({
            runId: run.id,
            paymentId: internal?.id ?? null,
            providerId: row.providerId,
            providerTransactionId: providerTxId,
            internalAmountPaise: internal?.amountPaise ?? null,
            providerAmountPaise: row.amountPaise,
            internalStatus: internal?.status ?? 'MISSING',
            providerStatus: row.providerStatus,
            matchStatus: 'DUPLICATE_PROVIDER',
            resolutionStatus: 'OPEN',
            isInjectedMismatch: row.isInjectedAnomaly,
          });
        }
        if (internal) {
          totalInternalPaise += internal.amountPaise;
        }
        continue;
      }

      const row = rows[0];
      totalProviderPaise += row.amountPaise;

      if (!internal) {
        discrepancyCount += 1;
        recordInserts.push({
          runId: run.id,
          paymentId: null,
          providerId: row.providerId,
          providerTransactionId: providerTxId,
          internalAmountPaise: null,
          providerAmountPaise: row.amountPaise,
          internalStatus: 'MISSING',
          providerStatus: row.providerStatus,
          matchStatus: 'MISSING_INTERNAL',
          resolutionStatus: 'OPEN',
          isInjectedMismatch: row.isInjectedAnomaly,
        });
        continue;
      }

      totalInternalPaise += internal.amountPaise;

      if (internal.amountPaise !== row.amountPaise) {
        discrepancyCount += 1;
        recordInserts.push({
          runId: run.id,
          paymentId: internal.id,
          providerId: row.providerId,
          providerTransactionId: providerTxId,
          internalAmountPaise: internal.amountPaise,
          providerAmountPaise: row.amountPaise,
          internalStatus: internal.status,
          providerStatus: row.providerStatus,
          matchStatus: 'AMOUNT_MISMATCH',
          resolutionStatus: 'OPEN',
          isInjectedMismatch: row.isInjectedAnomaly,
        });
      } else if (
        row.providerStatus === 'CAPTURED' &&
        internal.status !== 'SUCCEEDED' &&
        internal.status !== 'PARTIALLY_REFUNDED' &&
        internal.status !== 'REFUNDED'
      ) {
        discrepancyCount += 1;
        recordInserts.push({
          runId: run.id,
          paymentId: internal.id,
          providerId: row.providerId,
          providerTransactionId: providerTxId,
          internalAmountPaise: internal.amountPaise,
          providerAmountPaise: row.amountPaise,
          internalStatus: internal.status,
          providerStatus: row.providerStatus,
          matchStatus: 'STATUS_MISMATCH',
          resolutionStatus: 'OPEN',
          isInjectedMismatch: row.isInjectedAnomaly,
        });
      } else {
        matchedCount += 1;
        recordInserts.push({
          runId: run.id,
          paymentId: internal.id,
          providerId: row.providerId,
          providerTransactionId: providerTxId,
          internalAmountPaise: internal.amountPaise,
          providerAmountPaise: row.amountPaise,
          internalStatus: internal.status,
          providerStatus: row.providerStatus,
          matchStatus: 'MATCHED',
          resolutionStatus: 'NA',
          isInjectedMismatch: false,
        });
      }
    }

    // 2. Check internal settled payments missing from provider report
    for (const internal of relevantInternal) {
      const txId = internal.providerTransactionId;
      if (
        (!txId || !settlementsByProviderTx.has(txId)) &&
        (internal.status === 'SUCCEEDED' ||
          internal.status === 'PARTIALLY_REFUNDED' ||
          internal.status === 'REFUNDED')
      ) {
        totalInternalPaise += internal.amountPaise;
        discrepancyCount += 1;
        recordInserts.push({
          runId: run.id,
          paymentId: internal.id,
          providerId: internal.providerId,
          providerTransactionId: txId ?? `missing_${internal.paymentRef}`,
          internalAmountPaise: internal.amountPaise,
          providerAmountPaise: null,
          internalStatus: internal.status,
          providerStatus: 'MISSING',
          matchStatus: 'MISSING_PROVIDER',
          resolutionStatus: 'OPEN',
          isInjectedMismatch: false,
        });
      }
    }

    if (recordInserts.length > 0) {
      await tx.insert(schema.reconciliationRecords).values(recordInserts);
    }

    const [finalRun] = await tx
      .update(schema.reconciliationRuns)
      .set({
        totalInternalCount: relevantInternal.length,
        totalProviderCount: settlementRows.length,
        matchedCount,
        discrepancyCount,
        totalInternalPaise,
        totalProviderPaise,
        completedAt: new Date(),
      })
      .where(eq(schema.reconciliationRuns.id, run.id))
      .returning();

    const evt = await enqueueOutboxEvent(tx, {
      aggregateType: 'RECONCILIATION',
      aggregateId: finalRun.id,
      eventType: 'payment.reconciled',
      payload: {
        runId: finalRun.id,
        runRef: finalRun.runRef,
        matchedCount,
        discrepancyCount,
      },
    });
    outboxIds.push(evt.id);

    await recordAuditLog(
      {
        actor: params.actor,
        action: 'reconciliation.run',
        resourceType: 'reconciliation_run',
        resourceId: finalRun.id,
        correlationId: params.correlationId,
        details: { runRef: finalRun.runRef, matchedCount, discrepancyCount },
      },
      tx,
    );

    return {
      run: finalRun,
      recordsCount: recordInserts.length,
    };
  });

  for (const id of outboxIds) {
    await dispatchPendingOutboxEvents({ outboxId: id, correlationId: params.correlationId });
  }

  return result;
}

export async function injectReconciliationAnomaly(params: {
  anomalyType: 'AMOUNT_MISMATCH' | 'MISSING_INTERNAL' | 'DUPLICATE_PROVIDER' | 'MISSING_PROVIDER';
  paymentId?: string;
  actor: SessionUser | null;
  correlationId: string;
}) {
  const db = getDb();

  if (params.anomalyType === 'MISSING_INTERNAL') {
    const providerTxId = generatePrefixedId('alp_ghost');
    const [inserted] = await db
      .insert(schema.providerSettlementRecords)
      .values({
        providerId: 'provider_alpha',
        providerTransactionId: providerTxId,
        paymentRef: null,
        amountPaise: 425000, // ₹4,250.00 orphan provider capture
        currency: 'INR',
        providerStatus: 'CAPTURED',
        isInjectedAnomaly: true,
        anomalyType: 'MISSING_INTERNAL',
      })
      .returning();

    await recordAuditLog({
      actor: params.actor,
      action: 'reconciliation.inject_anomaly',
      resourceType: 'provider_settlement',
      resourceId: inserted.id,
      correlationId: params.correlationId,
      details: { anomalyType: params.anomalyType, providerTransactionId: providerTxId },
    });

    return inserted;
  }

  // Pick target payment (provided or latest SUCCEEDED payment)
  const [targetPayment] = params.paymentId
    ? await db.select().from(schema.payments).where(eq(schema.payments.id, params.paymentId)).limit(1)
    : await db
        .select()
        .from(schema.payments)
        .where(inArray(schema.payments.status, ['SUCCEEDED', 'PARTIALLY_REFUNDED']))
        .orderBy(desc(schema.payments.createdAt))
        .limit(1);

  if (!targetPayment || !targetPayment.providerTransactionId) {
    throw new AppError(404, 'PAYMENT_NOT_FOUND', 'No eligible settled payment found for anomaly injection');
  }

  if (params.anomalyType === 'AMOUNT_MISMATCH') {
    const [updated] = await db
      .update(schema.providerSettlementRecords)
      .set({
        amountPaise: targetPayment.amountPaise + 15000, // +₹150.00 discrepancy
        isInjectedAnomaly: true,
        anomalyType: 'AMOUNT_MISMATCH',
      })
      .where(eq(schema.providerSettlementRecords.providerTransactionId, targetPayment.providerTransactionId))
      .returning();

    return updated;
  }

  if (params.anomalyType === 'DUPLICATE_PROVIDER') {
    const [inserted] = await db
      .insert(schema.providerSettlementRecords)
      .values({
        providerId: targetPayment.providerId,
        providerTransactionId: targetPayment.providerTransactionId,
        paymentRef: targetPayment.paymentRef,
        amountPaise: targetPayment.amountPaise,
        currency: targetPayment.currency,
        providerStatus: 'CAPTURED',
        isInjectedAnomaly: true,
        anomalyType: 'DUPLICATE_PROVIDER',
      })
      .returning();

    return inserted;
  }

  // MISSING_PROVIDER
  const deleted = await db
    .delete(schema.providerSettlementRecords)
    .where(eq(schema.providerSettlementRecords.providerTransactionId, targetPayment.providerTransactionId))
    .returning();

  return { removedSettlementCount: deleted.length, paymentRef: targetPayment.paymentRef };
}

export async function resolveDiscrepancy(params: {
  recordId: string;
  resolutionStatus: 'INVESTIGATING' | 'RESOLVED' | 'IGNORED';
  resolutionNote: string;
  actor: SessionUser;
  correlationId: string;
}) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(schema.reconciliationRecords)
    .where(eq(schema.reconciliationRecords.id, params.recordId))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'DISCREPANCY_NOT_FOUND', 'Reconciliation record not found');
  }

  const [updated] = await db
    .update(schema.reconciliationRecords)
    .set({
      resolutionStatus: params.resolutionStatus,
      resolutionNote: params.resolutionNote,
      resolvedByUserId: params.actor.id,
      resolvedAt: new Date(),
    })
    .where(eq(schema.reconciliationRecords.id, params.recordId))
    .returning();

  await recordAuditLog({
    actor: params.actor,
    action: 'reconciliation.resolve_discrepancy',
    resourceType: 'reconciliation_record',
    resourceId: updated.id,
    correlationId: params.correlationId,
    details: {
      resolutionStatus: params.resolutionStatus,
      note: params.resolutionNote,
    },
  });

  return updated;
}

export async function listReconciliationData(runId?: string) {
  const db = getDb();
  const runs = await db
    .select()
    .from(schema.reconciliationRuns)
    .orderBy(desc(schema.reconciliationRuns.startedAt))
    .limit(20);

  const selectedRunId = runId ?? runs[0]?.id;
  const records = selectedRunId
    ? await db
        .select()
        .from(schema.reconciliationRecords)
        .where(eq(schema.reconciliationRecords.runId, selectedRunId))
        .orderBy(schema.reconciliationRecords.matchStatus)
    : [];

  const providerReports = await db
    .select()
    .from(schema.providerSettlementRecords)
    .orderBy(desc(schema.providerSettlementRecords.settledAt))
    .limit(50);

  return {
    runs,
    selectedRunId: selectedRunId ?? null,
    records,
    providerReports,
  };
}
