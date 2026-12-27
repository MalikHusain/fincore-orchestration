import { eq, and, desc } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import { AppError } from '@/lib/errors';
import { computePayloadFingerprint, generatePrefixedId } from '@/lib/crypto';
import { recordAuditLog } from '@/lib/audit';
import type { SessionUser } from '@/lib/auth';
import { getProviderAdapter } from './provider-adapter';
import { postBalancedLedgerTransaction, SYSTEM_LEDGER_ACCOUNTS } from './ledger';
import { enqueueOutboxEvent, dispatchPendingOutboxEvents } from './outbox-webhooks';
import { assertValidPaymentTransition, type PaymentStatus } from './payments';

export interface CreateRefundInput {
  paymentId: string;
  amountPaise: number;
  reason: string;
  idempotencyKey: string;
  simulationOverride?: 'SUCCEEDED' | 'FAILED' | 'TIMEOUT';
  dispatchOutboxImmediately?: boolean;
}

export async function createRefundWithIdempotency(
  input: CreateRefundInput,
  actor: SessionUser | null,
  correlationId: string,
) {
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new AppError(400, 'INVALID_REFUND_AMOUNT', 'Refund amountPaise must be a positive integer');
  }

  const requestHash = computePayloadFingerprint({
    paymentId: input.paymentId,
    amountPaise: input.amountPaise,
    reason: input.reason,
  });

  const db = getDb();
  const outboxIds: string[] = [];

  const result = await db.transaction(async (tx) => {
    await tx
      .insert(schema.idempotencyKeys)
      .values({
        scope: 'REFUND_CREATE',
        idempotencyKey: input.idempotencyKey,
        requestHash,
        status: 'IN_PROGRESS',
        lockedUntil: new Date(Date.now() + 30_000),
      })
      .onConflictDoNothing();

    const [idemRow] = await tx
      .select()
      .from(schema.idempotencyKeys)
      .where(
        and(
          eq(schema.idempotencyKeys.scope, 'REFUND_CREATE'),
          eq(schema.idempotencyKeys.idempotencyKey, input.idempotencyKey),
        ),
      )
      .for('update')
      .limit(1);

    if (!idemRow) {
      throw new AppError(500, 'IDEMPOTENCY_LOCK_ERROR', 'Unable to lock refund idempotency key');
    }

    if (idemRow.requestHash !== requestHash) {
      throw new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        `Refund idempotency key "${input.idempotencyKey}" already used with a different payload`,
      );
    }

    if (idemRow.status === 'COMPLETED' && idemRow.resourceId) {
      const [existingRefund] = await tx
        .select()
        .from(schema.refunds)
        .where(eq(schema.refunds.id, idemRow.resourceId))
        .limit(1);

      const newHits = idemRow.duplicateHitCount + 1;
      await tx
        .update(schema.idempotencyKeys)
        .set({ duplicateHitCount: newHits, updatedAt: new Date() })
        .where(eq(schema.idempotencyKeys.id, idemRow.id));

      return {
        refund: existingRefund,
        idempotentReplay: true,
        duplicateHitCount: newHits,
      };
    }

    // Lock parent payment row to serialize concurrent refund attempts safely
    const [payment] = await tx
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.id, input.paymentId))
      .for('update')
      .limit(1);

    if (!payment) {
      throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Target payment not found');
    }

    if (payment.status !== 'SUCCEEDED' && payment.status !== 'PARTIALLY_REFUNDED') {
      throw new AppError(
        422,
        'PAYMENT_NOT_REFUNDABLE',
        `Payment ${payment.paymentRef} in status ${payment.status} is not eligible for refund`,
      );
    }

    const remainingRefundablePaise = payment.amountPaise - payment.refundedPaise;
    if (input.amountPaise > remainingRefundablePaise) {
      throw new AppError(
        422,
        'REFUND_LIMIT_EXCEEDED',
        `Requested refund (${input.amountPaise} paise) exceeds remaining refundable amount (${remainingRefundablePaise} paise).`,
        {
          amountPaise: payment.amountPaise,
          alreadyRefundedPaise: payment.refundedPaise,
          remainingRefundablePaise,
          requestedPaise: input.amountPaise,
        },
      );
    }

    const [provider] = await tx
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, payment.providerId))
      .limit(1);

    if (!provider) {
      throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Payment provider not found');
    }

    const refundRef = generatePrefixedId('ref');
    const adapter = getProviderAdapter(provider.id);
    const providerRes = await adapter.refund(provider, {
      paymentId: payment.id,
      providerTransactionId: payment.providerTransactionId,
      refundRef,
      amountPaise: input.amountPaise,
      simulationOverride: input.simulationOverride,
    });

    const refundStatus = providerRes.outcome === 'SUCCEEDED' ? 'SUCCEEDED' : 'FAILED';

    const [createdRefund] = await tx
      .insert(schema.refunds)
      .values({
        refundRef,
        paymentId: payment.id,
        amountPaise: input.amountPaise,
        reason: input.reason,
        status: refundStatus,
        idempotencyKey: input.idempotencyKey,
        providerRefundId: providerRes.providerRefundId,
        failureReason: providerRes.failureReason ?? null,
        retryCount: 0,
        createdByUserId: actor?.id ?? null,
      })
      .returning();

    if (refundStatus === 'SUCCEEDED') {
      const nextRefundedPaise = payment.refundedPaise + input.amountPaise;
      const nextPaymentStatus: PaymentStatus =
        nextRefundedPaise >= payment.amountPaise ? 'REFUNDED' : 'PARTIALLY_REFUNDED';

      assertValidPaymentTransition(payment.status as PaymentStatus, nextPaymentStatus);

      await tx
        .update(schema.payments)
        .set({
          refundedPaise: nextRefundedPaise,
          status: nextPaymentStatus,
          updatedAt: new Date(),
        })
        .where(eq(schema.payments.id, payment.id));

      await postBalancedLedgerTransaction(tx, {
        referenceType: 'REFUND',
        referenceId: payment.id,
        description: `Refund ${refundRef} for ${payment.paymentRef} (${input.reason})`,
        legs: [
          {
            accountCode: SYSTEM_LEDGER_ACCOUNTS.MERCHANT_PAYABLE,
            entryType: 'DEBIT',
            amountPaise: input.amountPaise,
            memo: `Merchant payable reduction for refund ${refundRef}`,
          },
          {
            accountCode: SYSTEM_LEDGER_ACCOUNTS.PROVIDER_CLEARING,
            entryType: 'CREDIT',
            amountPaise: input.amountPaise,
            memo: `Provider clearing credit for refund ${refundRef}`,
          },
        ],
      });

      const evt = await enqueueOutboxEvent(tx, {
        aggregateType: 'REFUND',
        aggregateId: createdRefund.id,
        eventType: 'refund.succeeded',
        payload: {
          refundId: createdRefund.id,
          refundRef: createdRefund.refundRef,
          paymentId: payment.id,
          paymentRef: payment.paymentRef,
          providerId: provider.id,
          amountPaise: createdRefund.amountPaise,
        },
      });
      outboxIds.push(evt.id);
    } else {
      const evt = await enqueueOutboxEvent(tx, {
        aggregateType: 'REFUND',
        aggregateId: createdRefund.id,
        eventType: 'refund.failed',
        payload: {
          refundId: createdRefund.id,
          refundRef: createdRefund.refundRef,
          paymentId: payment.id,
          paymentRef: payment.paymentRef,
          providerId: provider.id,
          amountPaise: createdRefund.amountPaise,
          failureReason: createdRefund.failureReason,
        },
      });
      outboxIds.push(evt.id);
    }

    await tx
      .update(schema.idempotencyKeys)
      .set({
        status: 'COMPLETED',
        responseStatusCode: 201,
        resourceId: createdRefund.id,
        responseBody: createdRefund as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      })
      .where(eq(schema.idempotencyKeys.id, idemRow.id));

    await recordAuditLog(
      {
        actor,
        action: refundStatus === 'SUCCEEDED' ? 'refund.succeeded' : 'refund.failed',
        resourceType: 'refund',
        resourceId: createdRefund.id,
        correlationId,
        details: {
          refundRef,
          paymentRef: payment.paymentRef,
          amountPaise: input.amountPaise,
          status: refundStatus,
        },
      },
      tx,
    );

    return {
      refund: createdRefund,
      idempotentReplay: false,
      duplicateHitCount: 0,
    };
  });

  if (input.dispatchOutboxImmediately !== false && !result.idempotentReplay) {
    for (const id of outboxIds) {
      await dispatchPendingOutboxEvents({ outboxId: id, correlationId });
    }
  }

  return result;
}

export async function retryFailedRefund(
  refundId: string,
  options: { simulationOverride?: 'SUCCEEDED' | 'FAILED' },
  actor: SessionUser | null,
  correlationId: string,
) {
  const db = getDb();
  const outboxIds: string[] = [];

  const updated = await db.transaction(async (tx) => {
    const [refund] = await tx
      .select()
      .from(schema.refunds)
      .where(eq(schema.refunds.id, refundId))
      .for('update')
      .limit(1);

    if (!refund) {
      throw new AppError(404, 'REFUND_NOT_FOUND', 'Refund not found');
    }
    if (refund.status !== 'FAILED') {
      throw new AppError(422, 'REFUND_NOT_RETRYABLE', `Refund ${refund.refundRef} is already ${refund.status}`);
    }

    const [payment] = await tx
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.id, refund.paymentId))
      .for('update')
      .limit(1);

    if (!payment) {
      throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Parent payment not found');
    }

    const remaining = payment.amountPaise - payment.refundedPaise;
    if (refund.amountPaise > remaining) {
      throw new AppError(422, 'REFUND_LIMIT_EXCEEDED', 'Insufficient refundable balance remaining');
    }

    const [provider] = await tx
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, payment.providerId))
      .limit(1);

    if (!provider) {
      throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider not found');
    }

    const adapter = getProviderAdapter(provider.id);
    const providerRes = await adapter.refund(provider, {
      paymentId: payment.id,
      providerTransactionId: payment.providerTransactionId,
      refundRef: refund.refundRef,
      amountPaise: refund.amountPaise,
      simulationOverride: options.simulationOverride ?? 'SUCCEEDED',
    });

    const newStatus = providerRes.outcome === 'SUCCEEDED' ? 'SUCCEEDED' : 'FAILED';
    const [savedRefund] = await tx
      .update(schema.refunds)
      .set({
        status: newStatus,
        providerRefundId: providerRes.providerRefundId,
        failureReason: providerRes.failureReason ?? null,
        retryCount: refund.retryCount + 1,
        updatedAt: new Date(),
      })
      .where(eq(schema.refunds.id, refund.id))
      .returning();

    if (newStatus === 'SUCCEEDED') {
      const nextRefunded = payment.refundedPaise + refund.amountPaise;
      const nextPaymentStatus: PaymentStatus =
        nextRefunded >= payment.amountPaise ? 'REFUNDED' : 'PARTIALLY_REFUNDED';

      assertValidPaymentTransition(payment.status as PaymentStatus, nextPaymentStatus);

      await tx
        .update(schema.payments)
        .set({
          refundedPaise: nextRefunded,
          status: nextPaymentStatus,
          updatedAt: new Date(),
        })
        .where(eq(schema.payments.id, payment.id));

      await postBalancedLedgerTransaction(tx, {
        referenceType: 'REFUND',
        referenceId: payment.id,
        description: `Retried refund ${refund.refundRef} for ${payment.paymentRef}`,
        legs: [
          {
            accountCode: SYSTEM_LEDGER_ACCOUNTS.MERCHANT_PAYABLE,
            entryType: 'DEBIT',
            amountPaise: refund.amountPaise,
            memo: `Merchant payable reduction for retried refund ${refund.refundRef}`,
          },
          {
            accountCode: SYSTEM_LEDGER_ACCOUNTS.PROVIDER_CLEARING,
            entryType: 'CREDIT',
            amountPaise: refund.amountPaise,
            memo: `Provider clearing credit for retried refund ${refund.refundRef}`,
          },
        ],
      });

      const evt = await enqueueOutboxEvent(tx, {
        aggregateType: 'REFUND',
        aggregateId: savedRefund.id,
        eventType: 'refund.succeeded',
        payload: {
          refundId: savedRefund.id,
          refundRef: savedRefund.refundRef,
          paymentId: payment.id,
          providerId: provider.id,
          amountPaise: savedRefund.amountPaise,
        },
      });
      outboxIds.push(evt.id);
    }

    return savedRefund;
  });

  for (const id of outboxIds) {
    await dispatchPendingOutboxEvents({ outboxId: id, correlationId });
  }

  return updated;
}

export async function listRefundsWithPayments(limit = 50) {
  const db = getDb();
  const rows = await db
    .select({
      refund: schema.refunds,
      paymentRef: schema.payments.paymentRef,
      paymentAmountPaise: schema.payments.amountPaise,
      paymentRefundedPaise: schema.payments.refundedPaise,
      paymentStatus: schema.payments.status,
      providerId: schema.payments.providerId,
      customerName: schema.customers.name,
    })
    .from(schema.refunds)
    .innerJoin(schema.payments, eq(schema.refunds.paymentId, schema.payments.id))
    .innerJoin(schema.customers, eq(schema.payments.customerId, schema.customers.id))
    .orderBy(desc(schema.refunds.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    ...r.refund,
    paymentRef: r.paymentRef,
    paymentAmountPaise: r.paymentAmountPaise,
    paymentRefundedPaise: r.paymentRefundedPaise,
    paymentStatus: r.paymentStatus,
    providerId: r.providerId,
    customerName: r.customerName,
  }));
}
