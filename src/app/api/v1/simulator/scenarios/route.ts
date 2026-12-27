import { z } from 'zod';
import { eq, sql } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { generatePrefixedId } from '@/lib/crypto';
import { createPaymentWithIdempotency, confirmOrRecoverPayment } from '@/services/payments';
import { createRefundWithIdempotency, retryFailedRefund } from '@/services/refunds';
import { triggerSyntheticWebhookForPayment } from '@/services/outbox-webhooks';
import { injectReconciliationAnomaly, runReconciliation } from '@/services/reconciliation';

const scenarioSchema = z.object({
  scenario: z.enum([
    'duplicate_payment',
    'concurrent_requests',
    'provider_timeout',
    'duplicate_webhook',
    'refund_over_limit',
    'failed_refund',
    'reconciliation_mismatch',
  ]),
  amountPaise: z.number().int().positive().max(10_000_000).optional(),
});

export async function POST(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const user = await requireAuth(req, ['ADMIN', 'OPERATOR']);
    const body = await req.json();
    const parsed = scenarioSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid simulator scenario', parsed.error.flatten());
    }

    const db = getDb();
    const [customer] = await db.select().from(schema.customers).limit(1);
    if (!customer) {
      throw new AppError(400, 'SEED_REQUIRED', 'No customers found; seed database first');
    }

    const amountPaise = parsed.data.amountPaise ?? 125000; // ₹1,250.00 default
    const steps: Array<{ step: string; status: string; detail: string; data?: unknown }> = [];

    if (parsed.data.scenario === 'duplicate_payment') {
      const idemKey = generatePrefixedId('sim_dup');
      const r1 = await createPaymentWithIdempotency(
        {
          customerId: customer.id,
          providerId: 'provider_alpha',
          amountPaise,
          paymentMethod: 'UPI',
          idempotencyKey: idemKey,
          description: 'Simulator Scenario 1 — Duplicate Payment Guard',
          simulationOverride: 'SUCCEEDED',
        },
        user,
        correlationId,
      );
      steps.push({
        step: 'Request #1 (Initial)',
        status: `HTTP ${r1.httpStatus}`,
        detail: `Created payment ${r1.payment.paymentRef} (idempotentReplay=${r1.idempotentReplay})`,
      });

      const r2 = await createPaymentWithIdempotency(
        {
          customerId: customer.id,
          providerId: 'provider_alpha',
          amountPaise,
          paymentMethod: 'UPI',
          idempotencyKey: idemKey,
          description: 'Simulator Scenario 1 — Duplicate Payment Guard',
          simulationOverride: 'SUCCEEDED',
        },
        user,
        correlationId,
      );
      steps.push({
        step: 'Request #2 (Exact Retry)',
        status: `HTTP ${r2.httpStatus}`,
        detail: `Returned original ${r2.payment.paymentRef} (idempotentReplay=${r2.idempotentReplay}, hits=${r2.duplicateHitCount})`,
      });

      let conflictCaught = false;
      try {
        await createPaymentWithIdempotency(
          {
            customerId: customer.id,
            providerId: 'provider_alpha',
            amountPaise: amountPaise + 5000,
            paymentMethod: 'UPI',
            idempotencyKey: idemKey,
            description: 'Simulator Scenario 1 — Mismatched Amount',
          },
          user,
          correlationId,
        );
      } catch (err) {
        if (err instanceof AppError && err.statusCode === 409) {
          conflictCaught = true;
          steps.push({
            step: 'Request #3 (Same Key, Different Amount)',
            status: 'HTTP 409 CONFLICT',
            detail: err.message,
          });
        }
      }

      const [ledgerCount] = await db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(schema.ledgerTransactions)
        .where(eq(schema.ledgerTransactions.referenceId, r1.payment.id));

      return apiSuccess(
        {
          scenario: parsed.data.scenario,
          passed: r2.idempotentReplay && conflictCaught && Number(ledgerCount?.count ?? 0) === 1,
          summary: `3 attempts yielded 1 logical payment (${r1.payment.paymentRef}), 1 ledger transaction, and 1 409 conflict rejection.`,
          paymentId: r1.payment.id,
          paymentRef: r1.payment.paymentRef,
          ledgerPostingsCount: Number(ledgerCount?.count ?? 0),
          steps,
        },
        { correlationId },
      );
    }

    if (parsed.data.scenario === 'concurrent_requests') {
      const idemKey = generatePrefixedId('sim_race');
      const burstCount = 6;
      const results = await Promise.all(
        Array.from({ length: burstCount }).map((_, idx) =>
          createPaymentWithIdempotency(
            {
              customerId: customer.id,
              providerId: 'provider_beta',
              amountPaise,
              paymentMethod: 'CARD_SIM',
              idempotencyKey: idemKey,
              description: 'Simulator Scenario 2 — Concurrent Burst Guard',
              simulationOverride: 'SUCCEEDED',
              dispatchOutboxImmediately: idx === 0,
            },
            user,
            `${correlationId}-w${idx}`,
          ),
        ),
      );

      const uniquePaymentIds = new Set(results.map((r) => r.payment.id));
      const primaryPayment = results[0].payment;

      const [ledgerCount] = await db
        .select({ count: sql<number>`COUNT(*)::int` })
        .from(schema.ledgerTransactions)
        .where(eq(schema.ledgerTransactions.referenceId, primaryPayment.id));

      steps.push({
        step: `Fired ${burstCount} parallel requests via Promise.all`,
        status: 'HTTP 200/201',
        detail: `Distinct payment rows created: ${uniquePaymentIds.size}; Replays served: ${results.filter((r) => r.idempotentReplay).length}`,
      });
      steps.push({
        step: 'Ledger Integrity Check',
        status: 'VERIFIED',
        detail: `Ledger journal postings for ${primaryPayment.paymentRef}: ${Number(ledgerCount?.count ?? 0)}`,
      });

      return apiSuccess(
        {
          scenario: parsed.data.scenario,
          passed: uniquePaymentIds.size === 1 && Number(ledgerCount?.count ?? 0) === 1,
          summary: `${burstCount} simultaneous requests serialized via PostgreSQL FOR UPDATE lock -> 1 payment (${primaryPayment.paymentRef}) and 1 ledger posting.`,
          paymentId: primaryPayment.id,
          paymentRef: primaryPayment.paymentRef,
          steps,
        },
        { correlationId },
      );
    }

    if (parsed.data.scenario === 'provider_timeout') {
      const idemKey = generatePrefixedId('sim_to');
      const created = await createPaymentWithIdempotency(
        {
          customerId: customer.id,
          providerId: 'provider_gamma',
          amountPaise,
          paymentMethod: 'WALLET_SIM',
          idempotencyKey: idemKey,
          description: 'Simulator Scenario 3 — Timeout & Provider Recovery',
          simulationOverride: 'TIMEOUT',
          timeoutUpstreamSucceeded: true,
        },
        user,
        correlationId,
      );

      steps.push({
        step: 'Initial Payment Attempt (Timeout)',
        status: `STATE: ${created.payment.status}`,
        detail: `Payment ${created.payment.paymentRef} placed in UNCERTAIN state (not blindly failed) with 0 ledger postings.`,
      });

      const recovered = await confirmOrRecoverPayment(
        created.payment.id,
        {},
        user,
        correlationId,
      );

      steps.push({
        step: 'Provider Status Recovery (/confirm)',
        status: `STATE: ${recovered.status}`,
        detail: `Queried Provider Gamma (${recovered.providerTransactionId}); settled cleanly to ${recovered.status} and posted balanced ledger entry.`,
      });

      return apiSuccess(
        {
          scenario: parsed.data.scenario,
          passed: created.payment.status === 'UNCERTAIN' && recovered.status === 'SUCCEEDED',
          summary: `Timeout preserved UNCERTAIN state safely, then recovered authoritative settlement (${recovered.paymentRef} -> SUCCEEDED).`,
          paymentId: recovered.id,
          paymentRef: recovered.paymentRef,
          steps,
        },
        { correlationId },
      );
    }

    if (parsed.data.scenario === 'duplicate_webhook') {
      const created = await createPaymentWithIdempotency(
        {
          customerId: customer.id,
          providerId: 'provider_alpha',
          amountPaise,
          paymentMethod: 'UPI',
          idempotencyKey: generatePrefixedId('sim_wh'),
          description: 'Simulator Scenario 4 — Duplicate & Out-of-Order Webhooks',
          simulationOverride: 'SUCCEEDED',
        },
        user,
        correlationId,
      );

      const eventId = generatePrefixedId('evt_dup');
      const w1 = await triggerSyntheticWebhookForPayment({
        paymentId: created.payment.id,
        eventType: 'payment.succeeded',
        eventId,
        correlationId,
      });
      steps.push({
        step: 'Webhook Delivery #1 (Valid HMAC)',
        status: w1.webhookEvent.processingStatus,
        detail: `Event ${eventId} accepted and processed`,
      });

      const w2 = await triggerSyntheticWebhookForPayment({
        paymentId: created.payment.id,
        eventType: 'payment.succeeded',
        eventId,
        correlationId,
      });
      steps.push({
        step: 'Webhook Delivery #2 (Duplicate Event ID)',
        status: w2.webhookEvent.processingStatus,
        detail: `Duplicate ignored idempotently (attempts=${w2.webhookEvent.attemptCount})`,
      });

      const w3 = await triggerSyntheticWebhookForPayment({
        paymentId: created.payment.id,
        eventType: 'payment.failed',
        correlationId,
      });
      steps.push({
        step: 'Out-of-Order Delayed payment.failed',
        status: w3.webhookEvent.processingStatus,
        detail: 'Delayed failure webhook blocked from reversing terminal SUCCEEDED payment',
      });

      return apiSuccess(
        {
          scenario: parsed.data.scenario,
          passed: w2.duplicateIgnored && w3.staleIgnored,
          summary: `Duplicate webhook ignored (${w2.webhookEvent.processingStatus}) and out-of-order failure blocked (${w3.webhookEvent.processingStatus}).`,
          paymentId: created.payment.id,
          paymentRef: created.payment.paymentRef,
          steps,
        },
        { correlationId },
      );
    }

    if (parsed.data.scenario === 'refund_over_limit') {
      const created = await createPaymentWithIdempotency(
        {
          customerId: customer.id,
          providerId: 'provider_alpha',
          amountPaise: 100000, // ₹1,000.00
          paymentMethod: 'UPI',
          idempotencyKey: generatePrefixedId('sim_rflim'),
          description: 'Simulator Scenario 5 — Refund Over-Limit Protection',
          simulationOverride: 'SUCCEEDED',
        },
        user,
        correlationId,
      );

      const rf1 = await createRefundWithIdempotency(
        {
          paymentId: created.payment.id,
          amountPaise: 40000, // ₹400.00
          reason: 'Partial refund #1 within limit',
          idempotencyKey: generatePrefixedId('rf_ok'),
          simulationOverride: 'SUCCEEDED',
        },
        user,
        correlationId,
      );
      steps.push({
        step: 'Partial Refund ₹400.00 of ₹1,000.00',
        status: `REFUND ${rf1.refund.status}`,
        detail: `Remaining refundable balance: ₹600.00`,
      });

      let rejected = false;
      try {
        await createRefundWithIdempotency(
          {
            paymentId: created.payment.id,
            amountPaise: 80000, // ₹800.00 > ₹600.00 remaining
            reason: 'Excessive refund attempt',
            idempotencyKey: generatePrefixedId('rf_over'),
            simulationOverride: 'SUCCEEDED',
          },
          user,
          correlationId,
        );
      } catch (err) {
        if (err instanceof AppError && err.statusCode === 422) {
          rejected = true;
          steps.push({
            step: 'Attempt Excess Refund ₹800.00',
            status: 'HTTP 422 REJECTED',
            detail: err.message,
          });
        }
      }

      return apiSuccess(
        {
          scenario: parsed.data.scenario,
          passed: rejected,
          summary: `Partial refund ₹400.00 succeeded; excess ₹800.00 refund rejected (422 REFUND_LIMIT_EXCEEDED).`,
          paymentId: created.payment.id,
          paymentRef: created.payment.paymentRef,
          steps,
        },
        { correlationId },
      );
    }

    if (parsed.data.scenario === 'failed_refund') {
      const created = await createPaymentWithIdempotency(
        {
          customerId: customer.id,
          providerId: 'provider_beta',
          amountPaise: 50000, // ₹500.00
          paymentMethod: 'CARD_SIM',
          idempotencyKey: generatePrefixedId('sim_rffail'),
          description: 'Simulator Scenario 6 — Failed Refund & Safe Retry',
          simulationOverride: 'SUCCEEDED',
        },
        user,
        correlationId,
      );

      const rfFailed = await createRefundWithIdempotency(
        {
          paymentId: created.payment.id,
          amountPaise: 50000,
          reason: 'Simulated rail failure on initial refund',
          idempotencyKey: generatePrefixedId('rf_fail'),
          simulationOverride: 'FAILED',
        },
        user,
        correlationId,
      );

      const [paymentAfterFail] = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.id, created.payment.id))
        .limit(1);

      steps.push({
        step: 'Initial Refund (Provider Failed)',
        status: `REFUND ${rfFailed.refund.status}`,
        detail: `Payment refundedPaise stayed ${paymentAfterFail.refundedPaise} (balance untouched)`,
      });

      const retried = await retryFailedRefund(
        rfFailed.refund.id,
        { simulationOverride: 'SUCCEEDED' },
        user,
        correlationId,
      );

      const [paymentAfterRetry] = await db
        .select()
        .from(schema.payments)
        .where(eq(schema.payments.id, created.payment.id))
        .limit(1);

      steps.push({
        step: 'Safe Retry (/refunds/:id/retry)',
        status: `REFUND ${retried.status}`,
        detail: `Payment updated to ${paymentAfterRetry.status} (refundedPaise=${paymentAfterRetry.refundedPaise}) with balanced ledger reversal`,
      });

      return apiSuccess(
        {
          scenario: parsed.data.scenario,
          passed:
            rfFailed.refund.status === 'FAILED' &&
            paymentAfterFail.refundedPaise === 0 &&
            retried.status === 'SUCCEEDED' &&
            paymentAfterRetry.status === 'REFUNDED',
          summary: `Failed refund did not corrupt balance; safe retry settled refund (${retried.refundRef}) and transitioned payment to REFUNDED.`,
          paymentId: created.payment.id,
          paymentRef: created.payment.paymentRef,
          steps,
        },
        { correlationId },
      );
    }

    // Scenario 7: reconciliation_mismatch
    const anomaly = await injectReconciliationAnomaly({
      anomalyType: 'MISSING_INTERNAL',
      actor: user,
      correlationId,
    });
    steps.push({
      step: 'Inject Provider Settlement Anomaly',
      status: 'INJECTED',
      detail: 'Added orphan provider settlement record (₹4,250.00) with no matching internal payment',
      data: anomaly,
    });

    const reconSummary = await runReconciliation({ actor: user, correlationId });
    steps.push({
      step: 'Execute Reconciliation Engine',
      status: `RUN ${reconSummary.run.runRef}`,
      detail: `Matched: ${reconSummary.run.matchedCount}, Discrepancies flagged: ${reconSummary.run.discrepancyCount} (ledger untouched)`,
    });

    return apiSuccess(
      {
        scenario: parsed.data.scenario,
        passed: reconSummary.run.discrepancyCount > 0,
        summary: `Reconciliation run ${reconSummary.run.runRef} detected ${reconSummary.run.discrepancyCount} discrepancy(s) and recorded them for investigation without modifying posted ledger entries.`,
        runId: reconSummary.run.id,
        runRef: reconSummary.run.runRef,
        steps,
      },
      { correlationId },
    );
  } catch (err) {
    return apiError(err, correlationId);
  }
}
