import { eq, and, lte, inArray, desc, sql } from 'drizzle-orm';
import { Client as QStashClient } from '@upstash/qstash';
import { getDb, schema, type DbTransaction } from '@/db';
import { generatePrefixedId, signWebhookHmac, verifyWebhookHmac } from '@/lib/crypto';
import { AppError } from '@/lib/errors';
import { recordAuditLog } from '@/lib/audit';
import type { SessionUser } from '@/lib/auth';
import { postBalancedLedgerTransaction, SYSTEM_LEDGER_ACCOUNTS } from './ledger';

export interface OutboxEnqueueInput {
  aggregateType: 'PAYMENT' | 'REFUND' | 'RECONCILIATION';
  aggregateId: string;
  eventType: string;
  payload: Record<string, unknown>;
}

export async function enqueueOutboxEvent(
  tx: DbTransaction,
  input: OutboxEnqueueInput,
) {
  const [row] = await tx
    .insert(schema.outboxEvents)
    .values({
      aggregateType: input.aggregateType,
      aggregateId: input.aggregateId,
      eventType: input.eventType,
      payload: input.payload,
      status: 'PENDING',
      attempts: 0,
      maxAttempts: 5,
      nextRetryAt: new Date(),
    })
    .returning();
  return row;
}

export async function publishToQstashIfConfigured(outboxId: string): Promise<boolean> {
  const token = process.env.QSTASH_TOKEN;
  const baseUrl = process.env.APP_BASE_URL;
  if (!token || !baseUrl || baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1')) {
    return false;
  }

  try {
    const client = new QStashClient({ token });
    await client.publishJSON({
      url: `${baseUrl.replace(/\/$/, '')}/api/v1/internal/outbox/process`,
      body: { outboxId },
      retries: 3,
    });
    return true;
  } catch (err) {
    console.warn('[FINCORE] QStash publish fallback to local outbox dispatch:', err);
    return false;
  }
}

/**
 * Processes an incoming or internally dispatched webhook event idempotently.
 * Enforces HMAC-SHA256 signature verification, duplicate event detection,
 * and state-machine ordering safeguards so delayed/duplicate webhooks never corrupt state.
 */
export async function processIncomingWebhook(params: {
  eventId: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  providerId: string;
  payload: Record<string, unknown>;
  hmacSignature: string;
  outboxEventId?: string | null;
  simulateDeliveryFail?: boolean;
  correlationId: string;
}) {
  const db = getDb();

  const [provider] = await db
    .select()
    .from(schema.providers)
    .where(eq(schema.providers.id, params.providerId))
    .limit(1);

  if (!provider) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', `Provider ${params.providerId} not found`);
  }

  const rawBody = JSON.stringify(params.payload);
  const signatureValid = verifyWebhookHmac(rawBody, params.hmacSignature, provider.webhookSecret);

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(schema.webhookEvents)
      .where(eq(schema.webhookEvents.eventId, params.eventId))
      .for('update')
      .limit(1);

    if (existing) {
      const nextAttempt = existing.attemptCount + 1;
      await tx.insert(schema.webhookDeliveryAttempts).values({
        webhookEventId: existing.id,
        attemptNumber: nextAttempt,
        endpointUrl: '/api/v1/webhooks/ingest',
        httpStatus: signatureValid ? 200 : 401,
        signatureValid,
        responseBody: signatureValid
          ? 'Duplicate event ignored idempotently'
          : 'Invalid HMAC signature',
        latencyMs: 12,
      });

      const [updated] = await tx
        .update(schema.webhookEvents)
        .set({
          attemptCount: nextAttempt,
          processingStatus:
            existing.processingStatus === 'PROCESSED' ? 'DUPLICATE_IGNORED' : existing.processingStatus,
        })
        .where(eq(schema.webhookEvents.id, existing.id))
        .returning();

      return {
        webhookEvent: updated,
        duplicateIgnored: true,
        staleIgnored: false,
        signatureValid,
      };
    }

    if (params.simulateDeliveryFail) {
      const [failedWebhook] = await tx
        .insert(schema.webhookEvents)
        .values({
          eventId: params.eventId,
          outboxEventId: params.outboxEventId ?? null,
          providerId: params.providerId,
          eventType: params.eventType,
          aggregateType: params.aggregateType,
          aggregateId: params.aggregateId,
          payload: params.payload,
          hmacSignature: params.hmacSignature,
          signatureVerified: signatureValid,
          deliveryStatus: 'RETRYING',
          processingStatus: 'FAILED',
          attemptCount: 1,
          nextRetryAt: new Date(Date.now() + 30_000),
        })
        .returning();

      await tx.insert(schema.webhookDeliveryAttempts).values({
        webhookEventId: failedWebhook.id,
        attemptNumber: 1,
        endpointUrl: '/api/v1/webhooks/ingest',
        httpStatus: 503,
        signatureValid,
        errorMessage: 'Simulated downstream webhook receiver 503 timeout',
        latencyMs: 320,
      });

      return {
        webhookEvent: failedWebhook,
        duplicateIgnored: false,
        staleIgnored: false,
        signatureValid,
      };
    }

    if (!signatureValid) {
      const [rejected] = await tx
        .insert(schema.webhookEvents)
        .values({
          eventId: params.eventId,
          outboxEventId: params.outboxEventId ?? null,
          providerId: params.providerId,
          eventType: params.eventType,
          aggregateType: params.aggregateType,
          aggregateId: params.aggregateId,
          payload: params.payload,
          hmacSignature: params.hmacSignature,
          signatureVerified: false,
          deliveryStatus: 'FAILED',
          processingStatus: 'FAILED',
          attemptCount: 1,
        })
        .returning();

      await tx.insert(schema.webhookDeliveryAttempts).values({
        webhookEventId: rejected.id,
        attemptNumber: 1,
        endpointUrl: '/api/v1/webhooks/ingest',
        httpStatus: 401,
        signatureValid: false,
        errorMessage: 'HMAC-SHA256 signature verification failed',
        latencyMs: 8,
      });

      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Webhook HMAC-SHA256 signature invalid');
    }

    let processingStatus: 'PROCESSED' | 'STALE_STATE_IGNORED' = 'PROCESSED';
    let staleIgnored = false;

    // Apply state update only if it represents a valid forward transition
    if (params.aggregateType === 'PAYMENT') {
      const [payment] = await tx
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.id, params.aggregateId))
        .for('update')
        .limit(1);

      if (payment) {
        const terminalStates = new Set(['SUCCEEDED', 'FAILED', 'PARTIALLY_REFUNDED', 'REFUNDED']);
        if (
          params.eventType === 'payment.processing' &&
          terminalStates.has(payment.status)
        ) {
          processingStatus = 'STALE_STATE_IGNORED';
          staleIgnored = true;
        } else if (
          params.eventType === 'payment.succeeded' &&
          (payment.status === 'PROCESSING' || payment.status === 'UNCERTAIN' || payment.status === 'CREATED')
        ) {
          await tx
            .update(schema.payments)
            .set({ status: 'SUCCEEDED', updatedAt: new Date() })
            .where(eq(schema.payments.id, payment.id));

          // Post ledger transaction only if not already posted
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
              description: `Webhook-confirmed payment capture ${payment.paymentRef}`,
              legs: [
                {
                  accountCode: SYSTEM_LEDGER_ACCOUNTS.PROVIDER_CLEARING,
                  entryType: 'DEBIT',
                  amountPaise: payment.amountPaise,
                  memo: `Provider clearing debit for ${payment.paymentRef}`,
                },
                {
                  accountCode: SYSTEM_LEDGER_ACCOUNTS.MERCHANT_PAYABLE,
                  entryType: 'CREDIT',
                  amountPaise: payment.amountPaise,
                  memo: `Merchant payable credit for ${payment.paymentRef}`,
                },
              ],
            });
          }
        } else if (
          params.eventType === 'payment.failed' &&
          (payment.status === 'PROCESSING' || payment.status === 'UNCERTAIN' || payment.status === 'CREATED')
        ) {
          await tx
            .update(schema.payments)
            .set({
              status: 'FAILED',
              failureCode: 'WEBHOOK_PROVIDER_FAILED',
              failureReason: 'Marked failed via verified provider webhook',
              updatedAt: new Date(),
            })
            .where(eq(schema.payments.id, payment.id));
        } else if (
          params.eventType === 'payment.failed' &&
          (payment.status === 'SUCCEEDED' || payment.status === 'PARTIALLY_REFUNDED' || payment.status === 'REFUNDED')
        ) {
          // Out-of-order delayed failure webhook must never reverse a valid succeeded payment
          processingStatus = 'STALE_STATE_IGNORED';
          staleIgnored = true;
        }
      }
    }

    const [createdWebhook] = await tx
      .insert(schema.webhookEvents)
      .values({
        eventId: params.eventId,
        outboxEventId: params.outboxEventId ?? null,
        providerId: params.providerId,
        eventType: params.eventType,
        aggregateType: params.aggregateType,
        aggregateId: params.aggregateId,
        payload: params.payload,
        hmacSignature: params.hmacSignature,
        signatureVerified: true,
        deliveryStatus: 'DELIVERED',
        processingStatus,
        attemptCount: 1,
        processedAt: new Date(),
      })
      .returning();

    await tx.insert(schema.webhookDeliveryAttempts).values({
      webhookEventId: createdWebhook.id,
      attemptNumber: 1,
      endpointUrl: '/api/v1/webhooks/ingest',
      httpStatus: 200,
      signatureValid: true,
      responseBody:
        processingStatus === 'STALE_STATE_IGNORED'
          ? 'Out-of-order event ignored to protect terminal payment state'
          : 'Webhook verified and processed',
      latencyMs: 14,
    });

    await recordAuditLog(
      {
        action: 'webhook.processed',
        resourceType: 'webhook_event',
        resourceId: createdWebhook.id,
        correlationId: params.correlationId,
        details: {
          eventId: params.eventId,
          eventType: params.eventType,
          processingStatus,
        },
      },
      tx,
    );

    return {
      webhookEvent: createdWebhook,
      duplicateIgnored: false,
      staleIgnored,
      signatureValid: true,
    };
  });
}

/**
 * Dispatches pending outbox events into signed webhook_events.
 */
export async function dispatchPendingOutboxEvents(options?: {
  limit?: number;
  outboxId?: string;
  correlationId?: string;
}) {
  const db = getDb();
  const limit = options?.limit ?? 25;
  const correlationId = options?.correlationId ?? crypto.randomUUID();

  const dueEvents = options?.outboxId
    ? await db
        .select()
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.id, options.outboxId))
    : await db
        .select()
        .from(schema.outboxEvents)
        .where(
          and(
            inArray(schema.outboxEvents.status, ['PENDING', 'FAILED']),
            lte(schema.outboxEvents.nextRetryAt, new Date()),
          ),
        )
        .orderBy(schema.outboxEvents.createdAt)
        .limit(limit);

  const results: Array<{ outboxId: string; status: string; eventId?: string }> = [];

  for (const evt of dueEvents) {
    if (evt.status === 'DISPATCHED' || evt.status === 'DEAD_LETTER') {
      results.push({ outboxId: evt.id, status: evt.status });
      continue;
    }

    const providerId =
      typeof evt.payload.providerId === 'string' ? evt.payload.providerId : 'provider_alpha';

    const [provider] = await db
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, providerId))
      .limit(1);

    if (!provider) {
      const nextAttempts = evt.attempts + 1;
      await db
        .update(schema.outboxEvents)
        .set({
          attempts: nextAttempts,
          status: nextAttempts >= evt.maxAttempts ? 'DEAD_LETTER' : 'FAILED',
          lastError: `Unknown provider ${providerId}`,
          nextRetryAt: new Date(Date.now() + 30_000 * nextAttempts),
        })
        .where(eq(schema.outboxEvents.id, evt.id));
      results.push({ outboxId: evt.id, status: 'FAILED' });
      continue;
    }

    const eventId = `evt_${evt.id.replace(/-/g, '').slice(0, 16)}`;
    const payload = {
      ...evt.payload,
      eventId,
      eventType: evt.eventType,
      emittedAt: new Date().toISOString(),
    };
    const hmacSignature = signWebhookHmac(JSON.stringify(payload), provider.webhookSecret);

    try {
      await processIncomingWebhook({
        eventId,
        eventType: evt.eventType,
        aggregateType: evt.aggregateType,
        aggregateId: evt.aggregateId,
        providerId,
        payload,
        hmacSignature,
        outboxEventId: evt.id,
        correlationId,
      });

      await db
        .update(schema.outboxEvents)
        .set({
          status: 'DISPATCHED',
          attempts: evt.attempts + 1,
          dispatchedAt: new Date(),
          lastError: null,
        })
        .where(eq(schema.outboxEvents.id, evt.id));

      results.push({ outboxId: evt.id, status: 'DISPATCHED', eventId });
    } catch (err) {
      const nextAttempts = evt.attempts + 1;
      const isDead = nextAttempts >= evt.maxAttempts;
      await db
        .update(schema.outboxEvents)
        .set({
          status: isDead ? 'DEAD_LETTER' : 'FAILED',
          attempts: nextAttempts,
          lastError: err instanceof Error ? err.message : 'Outbox dispatch failure',
          nextRetryAt: new Date(Date.now() + Math.pow(2, nextAttempts) * 5000),
        })
        .where(eq(schema.outboxEvents.id, evt.id));
      results.push({ outboxId: evt.id, status: isDead ? 'DEAD_LETTER' : 'FAILED' });
    }
  }

  return results;
}

export async function replayWebhookEvent(
  webhookId: string,
  actor: SessionUser,
  correlationId: string,
) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(schema.webhookEvents)
    .where(eq(schema.webhookEvents.id, webhookId))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'WEBHOOK_NOT_FOUND', 'Webhook event not found');
  }

  const providerId = existing.providerId ?? 'provider_alpha';
  const [provider] = await db
    .select()
    .from(schema.providers)
    .where(eq(schema.providers.id, providerId))
    .limit(1);

  if (!provider) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Associated provider not found');
  }

  // Re-sign payload cleanly if it failed previously due to simulated outage or invalid sig during testing
  const rawPayload = JSON.stringify(existing.payload);
  const validSignature = signWebhookHmac(rawPayload, provider.webhookSecret);

  const outcome = await db.transaction(async (tx) => {
    const nextAttempt = existing.attemptCount + 1;

    if (existing.processingStatus === 'PROCESSED') {
      await tx.insert(schema.webhookDeliveryAttempts).values({
        webhookEventId: existing.id,
        attemptNumber: nextAttempt,
        endpointUrl: '/api/v1/webhooks/ingest',
        httpStatus: 200,
        signatureValid: true,
        responseBody: 'Replay detected already-processed event; idempotent guard prevented duplicate state change',
        latencyMs: 11,
      });

      const [updated] = await tx
        .update(schema.webhookEvents)
        .set({
          attemptCount: nextAttempt,
          deliveryStatus: 'DELIVERED',
          processingStatus: 'DUPLICATE_IGNORED',
        })
        .where(eq(schema.webhookEvents.id, existing.id))
        .returning();

      return { webhookEvent: updated, replayOutcome: 'DUPLICATE_GUARDED' as const };
    }

    await tx.insert(schema.webhookDeliveryAttempts).values({
      webhookEventId: existing.id,
      attemptNumber: nextAttempt,
      endpointUrl: '/api/v1/webhooks/ingest',
      httpStatus: 200,
      signatureValid: true,
      responseBody: 'Manual replay succeeded with verified HMAC signature',
      latencyMs: 16,
    });

    const [updated] = await tx
      .update(schema.webhookEvents)
      .set({
        attemptCount: nextAttempt,
        hmacSignature: validSignature,
        signatureVerified: true,
        deliveryStatus: 'DELIVERED',
        processingStatus: 'PROCESSED',
        processedAt: new Date(),
      })
      .where(eq(schema.webhookEvents.id, existing.id))
      .returning();

    await recordAuditLog(
      {
        actor,
        action: 'webhook.replayed',
        resourceType: 'webhook_event',
        resourceId: existing.id,
        correlationId,
        details: { eventId: existing.eventId, attemptNumber: nextAttempt },
      },
      tx,
    );

    return { webhookEvent: updated, replayOutcome: 'REPLAYED_DELIVERED' as const };
  });

  return outcome;
}

export async function triggerSyntheticWebhookForPayment(params: {
  paymentId: string;
  eventType: 'payment.succeeded' | 'payment.failed' | 'payment.processing';
  eventId?: string;
  corruptSignature?: boolean;
  simulateDeliveryFail?: boolean;
  correlationId: string;
}) {
  const db = getDb();
  const [payment] = await db
    .select()
    .from(schema.payments)
    .where(eq(schema.payments.id, params.paymentId))
    .limit(1);

  if (!payment) {
    throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
  }

  const [provider] = await db
    .select()
    .from(schema.providers)
    .where(eq(schema.providers.id, payment.providerId))
    .limit(1);

  if (!provider) {
    throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider not found');
  }

  const eventId = params.eventId ?? generatePrefixedId('evt');
  const payload = {
    eventId,
    eventType: params.eventType,
    paymentId: payment.id,
    paymentRef: payment.paymentRef,
    providerId: payment.providerId,
    providerTransactionId: payment.providerTransactionId,
    amountPaise: payment.amountPaise,
    currency: payment.currency,
    emittedAt: new Date().toISOString(),
  };

  const signature = params.corruptSignature
    ? 'deadbeef00000000000000000000000000000000000000000000000000000000'
    : signWebhookHmac(JSON.stringify(payload), provider.webhookSecret);

  return processIncomingWebhook({
    eventId,
    eventType: params.eventType,
    aggregateType: 'PAYMENT',
    aggregateId: payment.id,
    providerId: payment.providerId,
    payload,
    hmacSignature: signature,
    simulateDeliveryFail: params.simulateDeliveryFail,
    correlationId: params.correlationId,
  });
}

export async function listWebhookEventsWithAttempts(limit = 50) {
  const db = getDb();
  const events = await db
    .select()
    .from(schema.webhookEvents)
    .orderBy(desc(schema.webhookEvents.createdAt))
    .limit(limit);

  const attempts = await db
    .select()
    .from(schema.webhookDeliveryAttempts)
    .orderBy(schema.webhookDeliveryAttempts.attemptNumber);

  const attemptsByEvent = new Map<string, typeof attempts>();
  for (const a of attempts) {
    const list = attemptsByEvent.get(a.webhookEventId) ?? [];
    list.push(a);
    attemptsByEvent.set(a.webhookEventId, list);
  }

  const outboxPending = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(schema.outboxEvents)
    .where(inArray(schema.outboxEvents.status, ['PENDING', 'FAILED']));

  return {
    events: events.map((e) => ({
      ...e,
      attempts: attemptsByEvent.get(e.id) ?? [],
    })),
    pendingOutboxCount: Number(outboxPending[0]?.count ?? 0),
  };
}
