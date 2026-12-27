import { eq, and, desc, ilike, or, sql, inArray } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import { AppError } from '@/lib/errors';
import { computePayloadFingerprint, generatePrefixedId } from '@/lib/crypto';
import { recordAuditLog } from '@/lib/audit';
import type { SessionUser } from '@/lib/auth';
import { getProviderAdapter, type ProviderOutcome } from './provider-adapter';
import { postBalancedLedgerTransaction, SYSTEM_LEDGER_ACCOUNTS } from './ledger';
import { enqueueOutboxEvent, dispatchPendingOutboxEvents } from './outbox-webhooks';

export type PaymentStatus =
  | 'CREATED'
  | 'PROCESSING'
  | 'UNCERTAIN'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED';

const ALLOWED_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> = {
  CREATED: ['PROCESSING'],
  PROCESSING: ['SUCCEEDED', 'FAILED', 'UNCERTAIN'],
  UNCERTAIN: ['SUCCEEDED', 'FAILED'],
  SUCCEEDED: ['PARTIALLY_REFUNDED', 'REFUNDED'],
  PARTIALLY_REFUNDED: ['PARTIALLY_REFUNDED', 'REFUNDED'],
  FAILED: [],
  REFUNDED: [],
};

export function isValidPaymentTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidPaymentTransition(from: PaymentStatus, to: PaymentStatus): void {
  if (!isValidPaymentTransition(from, to)) {
    throw new AppError(
      422,
      'INVALID_STATE_TRANSITION',
      `Invalid payment state transition: ${from} -> ${to}`,
      { from, to, allowed: ALLOWED_TRANSITIONS[from] ?? [] },
    );
  }
}

export interface CreatePaymentInput {
  customerId: string;
  providerId: string;
  amountPaise: number;
  currency?: 'INR';
  paymentMethod: 'UPI' | 'CARD_SIM' | 'NETBANKING_SIM' | 'WALLET_SIM';
  idempotencyKey: string;
  description?: string;
  simulationOverride?: ProviderOutcome;
  timeoutUpstreamSucceeded?: boolean;
  dispatchOutboxImmediately?: boolean;
}

export async function createPaymentWithIdempotency(
  input: CreatePaymentInput,
  actor: SessionUser | null,
  correlationId: string,
  ipAddress = '127.0.0.1',
) {
  if (!Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new AppError(400, 'INVALID_AMOUNT', 'Payment amountPaise must be a positive integer');
  }

  const currency = input.currency ?? 'INR';
  const requestHash = computePayloadFingerprint({
    customerId: input.customerId,
    providerId: input.providerId,
    amountPaise: input.amountPaise,
    currency,
    paymentMethod: input.paymentMethod,
    description: input.description ?? '',
  });

  const db = getDb();
  const dispatchedOutboxIds: string[] = [];

  const result = await db.transaction(async (tx) => {
    // 1. Atomic idempotency reservation inside PostgreSQL
    await tx
      .insert(schema.idempotencyKeys)
      .values({
        scope: 'PAYMENT_CREATE',
        idempotencyKey: input.idempotencyKey,
        requestHash,
        status: 'IN_PROGRESS',
        lockedUntil: new Date(Date.now() + 30_000),
      })
      .onConflictDoNothing();

    // 2. Lock the idempotency row for update so concurrent bursts serialize cleanly
    const [idemRow] = await tx
      .select()
      .from(schema.idempotencyKeys)
      .where(
        and(
          eq(schema.idempotencyKeys.scope, 'PAYMENT_CREATE'),
          eq(schema.idempotencyKeys.idempotencyKey, input.idempotencyKey),
        ),
      )
      .for('update')
      .limit(1);

    if (!idemRow) {
      throw new AppError(500, 'IDEMPOTENCY_LOCK_ERROR', 'Failed to acquire idempotency lock');
    }

    // 3. Payload fingerprint conflict check
    if (idemRow.requestHash !== requestHash) {
      await recordAuditLog(
        {
          actor,
          action: 'payment.idempotency_conflict',
          resourceType: 'idempotency_key',
          resourceId: idemRow.id,
          correlationId,
          ipAddress,
          details: { idempotencyKey: input.idempotencyKey },
        },
        tx,
      );
      throw new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        `Idempotency key "${input.idempotencyKey}" was already used with a different payment payload.`,
        { idempotencyKey: input.idempotencyKey, existingStatus: idemRow.status },
      );
    }

    // 4. Duplicate replay path
    if (idemRow.status === 'COMPLETED' && idemRow.responseBody && idemRow.resourceId) {
      const [existingPayment] = await tx
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.id, idemRow.resourceId))
        .limit(1);

      const newHitCount = idemRow.duplicateHitCount + 1;
      await tx
        .update(schema.idempotencyKeys)
        .set({ duplicateHitCount: newHitCount, updatedAt: new Date() })
        .where(eq(schema.idempotencyKeys.id, idemRow.id));

      return {
        payment: existingPayment ?? (idemRow.responseBody as unknown as typeof schema.payments.$inferSelect),
        idempotentReplay: true,
        duplicateHitCount: newHitCount,
        httpStatus: 200,
      };
    }

    // 5. Verify customer & provider exist
    const [customer] = await tx
      .select()
      .from(schema.customers)
      .where(eq(schema.customers.id, input.customerId))
      .limit(1);

    if (!customer) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');
    }

    const [provider] = await tx
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, input.providerId))
      .limit(1);

    if (!provider || !provider.isEnabled) {
      throw new AppError(400, 'PROVIDER_UNAVAILABLE', 'Selected payment provider is unavailable');
    }

    // 6. Create payment in CREATED state
    const paymentRef = generatePrefixedId('pay');
    const [createdPayment] = await tx
      .insert(schema.payments)
      .values({
        paymentRef,
        customerId: input.customerId,
        providerId: input.providerId,
        amountPaise: input.amountPaise,
        refundedPaise: 0,
        currency,
        paymentMethod: input.paymentMethod,
        status: 'CREATED',
        idempotencyKey: input.idempotencyKey,
        description: input.description ?? `${input.paymentMethod} payment via ${provider.name}`,
        metadata: {
          customerName: customer.name,
          providerName: provider.name,
        },
        createdByUserId: actor?.id ?? null,
      })
      .returning();

    const outboxCreated = await enqueueOutboxEvent(tx, {
      aggregateType: 'PAYMENT',
      aggregateId: createdPayment.id,
      eventType: 'payment.created',
      payload: {
        paymentId: createdPayment.id,
        paymentRef: createdPayment.paymentRef,
        providerId: createdPayment.providerId,
        amountPaise: createdPayment.amountPaise,
        currency: createdPayment.currency,
      },
    });
    dispatchedOutboxIds.push(outboxCreated.id);

    // 7. Transition CREATED -> PROCESSING
    assertValidPaymentTransition('CREATED', 'PROCESSING');
    await tx
      .update(schema.payments)
      .set({ status: 'PROCESSING', updatedAt: new Date() })
      .where(eq(schema.payments.id, createdPayment.id));

    // 8. Execute simulated provider adapter charge
    const adapter = getProviderAdapter(provider.id);
    const chargeResult = await adapter.charge(provider, {
      paymentId: createdPayment.id,
      paymentRef: createdPayment.paymentRef,
      amountPaise: createdPayment.amountPaise,
      currency: createdPayment.currency,
      paymentMethod: createdPayment.paymentMethod,
      customerId: createdPayment.customerId,
      simulationOverride: input.simulationOverride,
    });

    await tx.insert(schema.paymentAttempts).values({
      paymentId: createdPayment.id,
      attemptNumber: 1,
      providerId: provider.id,
      status: chargeResult.outcome === 'SUCCEEDED'
        ? 'SUCCEEDED'
        : chargeResult.outcome === 'TIMEOUT'
          ? 'TIMEOUT'
          : chargeResult.outcome === 'UNAVAILABLE'
            ? 'UNAVAILABLE'
            : 'FAILED',
      providerTransactionId: chargeResult.providerTransactionId,
      latencyMs: chargeResult.latencyMs,
      requestPayload: {
        paymentRef: createdPayment.paymentRef,
        amountPaise: createdPayment.amountPaise,
        method: createdPayment.paymentMethod,
        idempotencyKey: input.idempotencyKey,
      },
      responsePayload: chargeResult.rawResponse,
      errorMessage: chargeResult.failureReason ?? null,
      correlationId,
    });

    const nextStatus: PaymentStatus =
      chargeResult.outcome === 'SUCCEEDED'
        ? 'SUCCEEDED'
        : chargeResult.outcome === 'TIMEOUT'
          ? 'UNCERTAIN'
          : 'FAILED';

    assertValidPaymentTransition('PROCESSING', nextStatus);

    const [finalPayment] = await tx
      .update(schema.payments)
      .set({
        status: nextStatus,
        providerTransactionId: chargeResult.providerTransactionId,
        failureCode: chargeResult.failureCode ?? null,
        failureReason: chargeResult.failureReason ?? null,
        updatedAt: new Date(),
      })
      .where(eq(schema.payments.id, createdPayment.id))
      .returning();

    // 9. Post double-entry ledger & settlement record only on verified SUCCEEDED
    if (nextStatus === 'SUCCEEDED' && chargeResult.providerTransactionId) {
      await postBalancedLedgerTransaction(tx, {
        referenceType: 'PAYMENT',
        referenceId: finalPayment.id,
        description: `Payment capture ${finalPayment.paymentRef} via ${provider.name}`,
        legs: [
          {
            accountCode: SYSTEM_LEDGER_ACCOUNTS.PROVIDER_CLEARING,
            entryType: 'DEBIT',
            amountPaise: finalPayment.amountPaise,
            memo: `Provider clearing asset debit (${finalPayment.paymentRef})`,
          },
          {
            accountCode: SYSTEM_LEDGER_ACCOUNTS.MERCHANT_PAYABLE,
            entryType: 'CREDIT',
            amountPaise: finalPayment.amountPaise,
            memo: `Merchant payable liability credit (${finalPayment.paymentRef})`,
          },
        ],
      });

      await tx.insert(schema.providerSettlementRecords).values({
        providerId: provider.id,
        providerTransactionId: chargeResult.providerTransactionId,
        paymentRef: finalPayment.paymentRef,
        amountPaise: finalPayment.amountPaise,
        currency: finalPayment.currency,
        providerStatus: 'CAPTURED',
      });

      const evtSucceeded = await enqueueOutboxEvent(tx, {
        aggregateType: 'PAYMENT',
        aggregateId: finalPayment.id,
        eventType: 'payment.succeeded',
        payload: {
          paymentId: finalPayment.id,
          paymentRef: finalPayment.paymentRef,
          providerId: provider.id,
          providerTransactionId: chargeResult.providerTransactionId,
          amountPaise: finalPayment.amountPaise,
          currency: finalPayment.currency,
        },
      });
      dispatchedOutboxIds.push(evtSucceeded.id);
    } else if (nextStatus === 'FAILED') {
      const evtFailed = await enqueueOutboxEvent(tx, {
        aggregateType: 'PAYMENT',
        aggregateId: finalPayment.id,
        eventType: 'payment.failed',
        payload: {
          paymentId: finalPayment.id,
          paymentRef: finalPayment.paymentRef,
          providerId: provider.id,
          failureCode: chargeResult.failureCode,
          failureReason: chargeResult.failureReason,
        },
      });
      dispatchedOutboxIds.push(evtFailed.id);
    } else if (nextStatus === 'UNCERTAIN') {
      // Optionally simulate that the provider actually captured upstream before timing out
      if (input.timeoutUpstreamSucceeded && chargeResult.providerTransactionId) {
        await tx.insert(schema.providerSettlementRecords).values({
          providerId: provider.id,
          providerTransactionId: chargeResult.providerTransactionId,
          paymentRef: finalPayment.paymentRef,
          amountPaise: finalPayment.amountPaise,
          currency: finalPayment.currency,
          providerStatus: 'CAPTURED',
        });
      }

      const evtProcessing = await enqueueOutboxEvent(tx, {
        aggregateType: 'PAYMENT',
        aggregateId: finalPayment.id,
        eventType: 'payment.processing',
        payload: {
          paymentId: finalPayment.id,
          paymentRef: finalPayment.paymentRef,
          providerId: provider.id,
          providerTransactionId: chargeResult.providerTransactionId,
          note: 'Provider timeout recorded; awaiting status reconciliation',
        },
      });
      dispatchedOutboxIds.push(evtProcessing.id);
    }

    // 10. Mark idempotency key COMPLETED with authoritative response
    await tx
      .update(schema.idempotencyKeys)
      .set({
        status: 'COMPLETED',
        responseStatusCode: 201,
        resourceId: finalPayment.id,
        responseBody: finalPayment as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      })
      .where(eq(schema.idempotencyKeys.id, idemRow.id));

    await recordAuditLog(
      {
        actor,
        action: 'payment.created',
        resourceType: 'payment',
        resourceId: finalPayment.id,
        correlationId,
        ipAddress,
        details: {
          paymentRef: finalPayment.paymentRef,
          amountPaise: finalPayment.amountPaise,
          status: finalPayment.status,
          providerId: finalPayment.providerId,
          idempotencyKey: input.idempotencyKey,
        },
      },
      tx,
    );

    return {
      payment: finalPayment,
      idempotentReplay: false,
      duplicateHitCount: 0,
      httpStatus: 201,
    };
  });

  if (input.dispatchOutboxImmediately !== false && !result.idempotentReplay) {
    for (const outboxId of dispatchedOutboxIds) {
      await dispatchPendingOutboxEvents({ outboxId, correlationId });
    }
  }

  return result;
}

/**
 * Queries the provider to resolve an UNCERTAIN or PROCESSING payment cleanly.
 */
export async function confirmOrRecoverPayment(
  paymentId: string,
  options: { forceOutcome?: 'SUCCEEDED' | 'FAILED' },
  actor: SessionUser | null,
  correlationId: string,
) {
  const db = getDb();
  const outboxIds: string[] = [];

  const updated = await db.transaction(async (tx) => {
    const [payment] = await tx
      .select()
      .from(schema.payments)
      .where(eq(schema.payments.id, paymentId))
      .for('update')
      .limit(1);

    if (!payment) {
      throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
    }

    if (payment.status !== 'UNCERTAIN' && payment.status !== 'PROCESSING') {
      throw new AppError(
        422,
        'INVALID_STATE_TRANSITION',
        `Cannot confirm payment in status ${payment.status}; only PROCESSING or UNCERTAIN payments can be recovered.`,
      );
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
    const providerTxId =
      payment.providerTransactionId ?? `${provider.code.toLowerCase()}_${payment.paymentRef}`;

    // Check if provider already recorded a settlement row during a simulated timeout
    const [settlementRow] = await tx
      .select()
      .from(schema.providerSettlementRecords)
      .where(eq(schema.providerSettlementRecords.providerTransactionId, providerTxId))
      .limit(1);

    const authoritativeOutcome =
      options.forceOutcome ??
      (settlementRow?.providerStatus === 'CAPTURED' ? 'SUCCEEDED' : undefined);

    const statusRes = await adapter.queryStatus(
      provider,
      providerTxId,
      authoritativeOutcome ?? 'SUCCEEDED',
    );

    const targetStatus: PaymentStatus = statusRes.status === 'SUCCEEDED' ? 'SUCCEEDED' : 'FAILED';
    assertValidPaymentTransition(payment.status as PaymentStatus, targetStatus);

    const attempts = await tx
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(schema.paymentAttempts)
      .where(eq(schema.paymentAttempts.paymentId, payment.id));

    await tx.insert(schema.paymentAttempts).values({
      paymentId: payment.id,
      attemptNumber: Number(attempts[0]?.count ?? 1) + 1,
      providerId: provider.id,
      status: targetStatus === 'SUCCEEDED' ? 'SUCCEEDED' : 'FAILED',
      providerTransactionId: providerTxId,
      latencyMs: 65,
      requestPayload: { action: 'query_status', providerTransactionId: providerTxId },
      responsePayload: statusRes.rawResponse,
      correlationId,
    });

    const [saved] = await tx
      .update(schema.payments)
      .set({
        status: targetStatus,
        providerTransactionId: providerTxId,
        failureCode: targetStatus === 'FAILED' ? 'RECOVERED_AS_FAILED' : null,
        failureReason:
          targetStatus === 'FAILED' ? 'Provider confirmed transaction did not settle' : null,
        updatedAt: new Date(),
      })
      .where(eq(schema.payments.id, payment.id))
      .returning();

    if (targetStatus === 'SUCCEEDED') {
      const [existingLedger] = await tx
        .select()
        .from(schema.ledgerTransactions)
        .where(
          and(
            eq(schema.ledgerTransactions.referenceType, 'PAYMENT'),
            eq(schema.ledgerTransactions.referenceId, payment.id),
          ),
        )
        .limit(1);

      if (!existingLedger) {
        await postBalancedLedgerTransaction(tx, {
          referenceType: 'PAYMENT',
          referenceId: payment.id,
          description: `Recovered payment capture ${payment.paymentRef} via ${provider.name}`,
          legs: [
            {
              accountCode: SYSTEM_LEDGER_ACCOUNTS.PROVIDER_CLEARING,
              entryType: 'DEBIT',
              amountPaise: payment.amountPaise,
              memo: `Provider clearing debit on status recovery (${payment.paymentRef})`,
            },
            {
              accountCode: SYSTEM_LEDGER_ACCOUNTS.MERCHANT_PAYABLE,
              entryType: 'CREDIT',
              amountPaise: payment.amountPaise,
              memo: `Merchant payable credit on status recovery (${payment.paymentRef})`,
            },
          ],
        });
      }

      if (!settlementRow) {
        await tx.insert(schema.providerSettlementRecords).values({
          providerId: provider.id,
          providerTransactionId: providerTxId,
          paymentRef: payment.paymentRef,
          amountPaise: payment.amountPaise,
          currency: payment.currency,
          providerStatus: 'CAPTURED',
        });
      }
    }

    const outbox = await enqueueOutboxEvent(tx, {
      aggregateType: 'PAYMENT',
      aggregateId: saved.id,
      eventType: targetStatus === 'SUCCEEDED' ? 'payment.succeeded' : 'payment.failed',
      payload: {
        paymentId: saved.id,
        paymentRef: saved.paymentRef,
        providerId: provider.id,
        providerTransactionId: providerTxId,
        amountPaise: saved.amountPaise,
        recoveredFromTimeout: true,
      },
    });
    outboxIds.push(outbox.id);

    await recordAuditLog(
      {
        actor,
        action: 'payment.recovered',
        resourceType: 'payment',
        resourceId: saved.id,
        correlationId,
        details: { from: payment.status, to: targetStatus, providerTransactionId: providerTxId },
      },
      tx,
    );

    return saved;
  });

  for (const id of outboxIds) {
    await dispatchPendingOutboxEvents({ outboxId: id, correlationId });
  }

  return updated;
}

export async function listPayments(filters?: {
  q?: string;
  status?: string;
  method?: string;
  providerId?: string;
  limit?: number;
  offset?: number;
}) {
  const db = getDb();
  const conditions = [];

  if (filters?.status && filters.status !== 'ALL') {
    conditions.push(eq(schema.payments.status, filters.status as PaymentStatus));
  }
  if (filters?.method && filters.method !== 'ALL') {
    conditions.push(
      eq(
        schema.payments.paymentMethod,
        filters.method as 'UPI' | 'CARD_SIM' | 'NETBANKING_SIM' | 'WALLET_SIM',
      ),
    );
  }
  if (filters?.providerId && filters.providerId !== 'ALL') {
    conditions.push(eq(schema.payments.providerId, filters.providerId));
  }
  if (filters?.q?.trim()) {
    const term = `%${filters.q.trim()}%`;
    conditions.push(
      or(
        ilike(schema.payments.paymentRef, term),
        ilike(schema.payments.idempotencyKey, term),
        ilike(schema.payments.providerTransactionId, term),
        ilike(schema.customers.name, term),
        ilike(schema.customers.externalRef, term),
      ),
    );
  }

  const rows = await db
    .select({
      payment: schema.payments,
      customerName: schema.customers.name,
      customerRef: schema.customers.externalRef,
      providerName: schema.providers.name,
    })
    .from(schema.payments)
    .innerJoin(schema.customers, eq(schema.payments.customerId, schema.customers.id))
    .innerJoin(schema.providers, eq(schema.payments.providerId, schema.providers.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(schema.payments.createdAt))
    .limit(filters?.limit ?? 50)
    .offset(filters?.offset ?? 0);

  return rows.map((r) => ({
    ...r.payment,
    customerName: r.customerName,
    customerRef: r.customerRef,
    providerName: r.providerName,
  }));
}

export async function getPaymentDetails(paymentIdOrRef: string) {
  const db = getDb();
  const isUuid =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(paymentIdOrRef);

  const [row] = await db
    .select({
      payment: schema.payments,
      customer: schema.customers,
      provider: schema.providers,
    })
    .from(schema.payments)
    .innerJoin(schema.customers, eq(schema.payments.customerId, schema.customers.id))
    .innerJoin(schema.providers, eq(schema.payments.providerId, schema.providers.id))
    .where(
      isUuid
        ? eq(schema.payments.id, paymentIdOrRef)
        : eq(schema.payments.paymentRef, paymentIdOrRef),
    )
    .limit(1);

  if (!row) {
    return null;
  }

  const [attempts, paymentRefunds, idempotencyRecord, ledgerTxs, webhooks] = await Promise.all([
    db
      .select()
      .from(schema.paymentAttempts)
      .where(eq(schema.paymentAttempts.paymentId, row.payment.id))
      .orderBy(schema.paymentAttempts.attemptNumber),
    db
      .select()
      .from(schema.refunds)
      .where(eq(schema.refunds.paymentId, row.payment.id))
      .orderBy(desc(schema.refunds.createdAt)),
    db
      .select()
      .from(schema.idempotencyKeys)
      .where(
        and(
          eq(schema.idempotencyKeys.scope, 'PAYMENT_CREATE'),
          eq(schema.idempotencyKeys.idempotencyKey, row.payment.idempotencyKey),
        ),
      )
      .limit(1),
    db
      .select()
      .from(schema.ledgerTransactions)
      .where(eq(schema.ledgerTransactions.referenceId, row.payment.id))
      .orderBy(schema.ledgerTransactions.postedAt),
    db
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.aggregateId, row.payment.id))
      .orderBy(desc(schema.webhookEvents.createdAt)),
  ]);

  const txIds = ledgerTxs.map((t) => t.id);
  const ledgerEntriesList =
    txIds.length > 0
      ? await db
          .select({
            entry: schema.ledgerEntries,
            accountCode: schema.ledgerAccounts.code,
            accountName: schema.ledgerAccounts.name,
          })
          .from(schema.ledgerEntries)
          .innerJoin(
            schema.ledgerAccounts,
            eq(schema.ledgerEntries.accountId, schema.ledgerAccounts.id),
          )
          .where(inArray(schema.ledgerEntries.transactionId, txIds))
      : [];

  return {
    payment: row.payment,
    customer: row.customer,
    provider: {
      id: row.provider.id,
      name: row.provider.name,
      code: row.provider.code,
      adapterType: row.provider.adapterType,
    },
    attempts,
    refunds: paymentRefunds,
    idempotencyRecord: idempotencyRecord[0] ?? null,
    ledgerTransactions: ledgerTxs.map((t) => ({
      ...t,
      entries: ledgerEntriesList
        .filter((e) => e.entry.transactionId === t.id)
        .map((e) => ({
          ...e.entry,
          accountCode: e.accountCode,
          accountName: e.accountName,
        })),
    })),
    webhooks,
  };
}
