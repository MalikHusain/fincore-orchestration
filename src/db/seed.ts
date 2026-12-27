import { config } from 'dotenv';
config({ path: '.env.local' });
config({ path: '.env' });

import { count } from 'drizzle-orm';
import { getDb, getPool, schema } from './index';
import { ensureLedgerImmutabilityTriggers } from './constraints';
import { computePayloadFingerprint, hashPassword, signWebhookHmac } from '../lib/crypto';
import { postBalancedLedgerTransaction, SYSTEM_LEDGER_ACCOUNTS } from '../services/ledger';

export async function seedDatabase(options?: { forceIfEmptyOnly?: boolean }) {
  const db = getDb();
  await ensureLedgerImmutabilityTriggers();

  if (options?.forceIfEmptyOnly !== false) {
    const [existingUsers] = await db.select({ total: count() }).from(schema.users);
    if (Number(existingUsers?.total ?? 0) > 0) {
      return { seeded: false, reason: 'Database already contains data' };
    }
  }

  // 1. Users (RBAC roles)
  const seededUsers = await db
    .insert(schema.users)
    .values([
      {
        email: 'admin@fincore.dev',
        name: 'Aarav Mehta (Platform Admin)',
        passwordHash: hashPassword('Admin@1234'),
        role: 'ADMIN',
      },
      {
        email: 'operator@fincore.dev',
        name: 'Priya Nair (Payment Ops)',
        passwordHash: hashPassword('Operator@1234'),
        role: 'OPERATOR',
      },
      {
        email: 'finance@fincore.dev',
        name: 'Rohan Kulkarni (Finance & Recon)',
        passwordHash: hashPassword('Finance@1234'),
        role: 'FINANCE',
      },
      {
        email: 'viewer@fincore.dev',
        name: 'Ananya Rao (Audit Viewer)',
        passwordHash: hashPassword('Viewer@1234'),
        role: 'VIEWER',
      },
    ])
    .onConflictDoNothing()
    .returning();

  const adminUser =
    seededUsers[0] ?? (await db.select().from(schema.users).limit(1))[0];

  // 2. Chart of Accounts
  await db
    .insert(schema.ledgerAccounts)
    .values([
      {
        code: SYSTEM_LEDGER_ACCOUNTS.PROVIDER_CLEARING,
        name: 'Provider Clearing Receivable',
        accountType: 'ASSET',
        normalBalance: 'DEBIT',
        description: 'Funds authorized and clearing across simulated payment providers',
      },
      {
        code: '1100-CASH-SETTLEMENT',
        name: 'Bank Settlement Nostro',
        accountType: 'ASSET',
        normalBalance: 'DEBIT',
        description: 'Net settled bank clearing funds',
      },
      {
        code: SYSTEM_LEDGER_ACCOUNTS.MERCHANT_PAYABLE,
        name: 'Merchant Operational Payable',
        accountType: 'LIABILITY',
        normalBalance: 'CREDIT',
        description: 'Authoritative operational balance owed to merchants net of refunds',
      },
      {
        code: SYSTEM_LEDGER_ACCOUNTS.REFUND_RESERVE,
        name: 'Refund Contingency Reserve',
        accountType: 'LIABILITY',
        normalBalance: 'CREDIT',
        description: 'Designated liability reserve for disputed or queued refunds',
      },
      {
        code: SYSTEM_LEDGER_ACCOUNTS.PLATFORM_FEES,
        name: 'Orchestration Fee Revenue',
        accountType: 'REVENUE',
        normalBalance: 'CREDIT',
        description: 'Platform gateway routing and settlement revenue',
      },
    ])
    .onConflictDoNothing();

  // 3. Simulated Payment Providers
  const providerRows = [
    {
      id: 'provider_alpha',
      name: 'Provider Alpha (RazorFlow IN)',
      code: 'ALPHA',
      adapterType: 'SIMULATED_UPI_CARDS',
      defaultOutcome: 'SUCCEEDED' as const,
      simulatedLatencyMs: 120,
      failureRateBps: 0,
      webhookDelayMs: 0,
      duplicateWebhookRateBps: 0,
      webhookSecret: 'whsec_alpha_sim_9f2a8c41b7e0d3a1',
      isEnabled: true,
    },
    {
      id: 'provider_beta',
      name: 'Provider Beta (PayNet Core)',
      code: 'BETA',
      adapterType: 'SIMULATED_BANK_RAILS',
      defaultOutcome: 'SUCCEEDED' as const,
      simulatedLatencyMs: 190,
      failureRateBps: 500,
      webhookDelayMs: 200,
      duplicateWebhookRateBps: 500,
      webhookSecret: 'whsec_beta_sim_4e1c7b92a6d4f802',
      isEnabled: true,
    },
    {
      id: 'provider_gamma',
      name: 'Provider Gamma (SwiftSettle UPI)',
      code: 'GAMMA',
      adapterType: 'SIMULATED_INSTANT_UPI',
      defaultOutcome: 'SUCCEEDED' as const,
      simulatedLatencyMs: 240,
      failureRateBps: 1000,
      webhookDelayMs: 450,
      duplicateWebhookRateBps: 1000,
      webhookSecret: 'whsec_gamma_sim_7c3d9e15b2a8c409',
      isEnabled: true,
    },
  ];

  await db.insert(schema.providers).values(providerRows).onConflictDoNothing();

  // 4. Customers
  const customerRows = await db
    .insert(schema.customers)
    .values([
      {
        externalRef: 'cust_razormart_01',
        name: 'RazorMart Retail Pvt Ltd',
        email: 'treasury@razormart.in',
        phone: '+91-98201-44100',
        tier: 'ENTERPRISE',
        isSeeded: true,
      },
      {
        externalRef: 'cust_nimbus_02',
        name: 'Nimbus SaaS Technologies',
        email: 'billing@nimbuscloud.in',
        phone: '+91-98450-11223',
        tier: 'ENTERPRISE',
        isSeeded: true,
      },
      {
        externalRef: 'cust_quickcart_03',
        name: 'QuickCart Hyperlocal',
        email: 'ops@quickcart.in',
        phone: '+91-98111-77889',
        tier: 'STANDARD',
        isSeeded: true,
      },
      {
        externalRef: 'cust_bharatedu_04',
        name: 'BharatEdu Cloud LLP',
        email: 'finance@bharatedu.org',
        phone: '+91-97654-33210',
        tier: 'STANDARD',
        isSeeded: true,
      },
    ])
    .onConflictDoNothing()
    .returning();

  const customers =
    customerRows.length > 0 ? customerRows : await db.select().from(schema.customers);

  // 5. Historical Seeded Payments (last 6 days)
  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000);

  const paymentSpecs = [
    {
      ref: 'pay_seed_901a01',
      customerIdx: 0,
      providerId: 'provider_alpha',
      amountPaise: 2450000, // ₹24,500.00
      method: 'UPI' as const,
      status: 'SUCCEEDED' as const,
      idemKey: 'idem_seed_901a01',
      dupHits: 2,
      hours: 96,
      desc: 'Enterprise API settlement batch #401',
    },
    {
      ref: 'pay_seed_901a02',
      customerIdx: 1,
      providerId: 'provider_beta',
      amountPaise: 1285000, // ₹12,850.00
      method: 'CARD_SIM' as const,
      status: 'SUCCEEDED' as const,
      idemKey: 'idem_seed_901a02',
      dupHits: 0,
      hours: 82,
      desc: 'Annual workspace license invoice',
    },
    {
      ref: 'pay_seed_901a03',
      customerIdx: 2,
      providerId: 'provider_alpha',
      amountPaise: 850000, // ₹8,500.00
      method: 'UPI' as const,
      status: 'PARTIALLY_REFUNDED' as const,
      refundedPaise: 250000, // ₹2,500.00 refunded
      idemKey: 'idem_seed_901a03',
      dupHits: 1,
      hours: 70,
      desc: 'Fleet dispatch order #QC-8812',
    },
    {
      ref: 'pay_seed_901a04',
      customerIdx: 3,
      providerId: 'provider_gamma',
      amountPaise: 499900, // ₹4,999.00
      method: 'NETBANKING_SIM' as const,
      status: 'REFUNDED' as const,
      refundedPaise: 499900,
      idemKey: 'idem_seed_901a04',
      dupHits: 0,
      hours: 60,
      desc: 'Course cohort enrollment #BE-220',
    },
    {
      ref: 'pay_seed_901a05',
      customerIdx: 0,
      providerId: 'provider_beta',
      amountPaise: 1750000, // ₹17,500.00
      method: 'CARD_SIM' as const,
      status: 'FAILED' as const,
      idemKey: 'idem_seed_901a05',
      dupHits: 0,
      hours: 48,
      desc: 'Inventory replenishment auth',
      failureCode: 'PAYMENT_DECLINED',
      failureReason: 'Simulated issuer risk decline on card instrument',
    },
    {
      ref: 'pay_seed_901a06',
      customerIdx: 1,
      providerId: 'provider_alpha',
      amountPaise: 3200000, // ₹32,000.00
      method: 'UPI' as const,
      status: 'SUCCEEDED' as const,
      idemKey: 'idem_seed_901a06',
      dupHits: 0,
      hours: 34,
      desc: 'Cloud compute cluster top-up',
    },
    {
      ref: 'pay_seed_901a07',
      customerIdx: 2,
      providerId: 'provider_gamma',
      amountPaise: 640000, // ₹6,400.00
      method: 'WALLET_SIM' as const,
      status: 'UNCERTAIN' as const,
      idemKey: 'idem_seed_901a07',
      dupHits: 0,
      hours: 18,
      desc: 'Simulated gateway timeout awaiting status recovery',
      failureCode: 'GATEWAY_TIMEOUT',
      failureReason: 'Provider Gamma timed out; settlement row captured upstream for recovery demo',
    },
    {
      ref: 'pay_seed_901a08',
      customerIdx: 3,
      providerId: 'provider_alpha',
      amountPaise: 925000, // ₹9,250.00
      method: 'UPI' as const,
      status: 'SUCCEEDED' as const,
      idemKey: 'idem_seed_901a08',
      dupHits: 3,
      hours: 8,
      desc: 'Exam portal subscription batch',
    },
    {
      ref: 'pay_seed_901a09',
      customerIdx: 0,
      providerId: 'provider_beta',
      amountPaise: 1540000, // ₹15,400.00
      method: 'NETBANKING_SIM' as const,
      status: 'SUCCEEDED' as const,
      idemKey: 'idem_seed_901a09',
      dupHits: 0,
      hours: 3,
      desc: 'Merchant payout escrow funding',
    },
  ];

  const createdPayments: Array<typeof schema.payments.$inferSelect> = [];

  await db.transaction(async (tx) => {
    for (const spec of paymentSpecs) {
      const cust = customers[spec.customerIdx % customers.length];
      const prov = providerRows.find((p) => p.id === spec.providerId)!;
      const createdAt = hoursAgo(spec.hours);
      const providerTxId =
        spec.status === 'FAILED'
          ? `${prov.code.toLowerCase()}_decl_${spec.ref.slice(-6)}`
          : `${prov.code.toLowerCase()}_${spec.ref.replace('pay_', '')}`;

      const [payment] = await tx
        .insert(schema.payments)
        .values({
          paymentRef: spec.ref,
          customerId: cust.id,
          providerId: spec.providerId,
          amountPaise: spec.amountPaise,
          refundedPaise: spec.refundedPaise ?? 0,
          currency: 'INR',
          paymentMethod: spec.method,
          status: spec.status,
          idempotencyKey: spec.idemKey,
          providerTransactionId: providerTxId,
          description: spec.desc,
          failureCode: spec.failureCode ?? null,
          failureReason: spec.failureReason ?? null,
          isSeeded: true,
          createdByUserId: adminUser?.id ?? null,
          createdAt,
          updatedAt: createdAt,
        })
        .returning();

      createdPayments.push(payment);

      const reqHash = computePayloadFingerprint({
        customerId: cust.id,
        providerId: spec.providerId,
        amountPaise: spec.amountPaise,
        currency: 'INR',
        paymentMethod: spec.method,
        description: spec.desc,
      });

      await tx.insert(schema.idempotencyKeys).values({
        scope: 'PAYMENT_CREATE',
        idempotencyKey: spec.idemKey,
        requestHash: reqHash,
        status: 'COMPLETED',
        responseStatusCode: 201,
        resourceId: payment.id,
        responseBody: payment as unknown as Record<string, unknown>,
        duplicateHitCount: spec.dupHits,
        lockedUntil: createdAt,
        createdAt,
        updatedAt: createdAt,
      });

      await tx.insert(schema.paymentAttempts).values({
        paymentId: payment.id,
        attemptNumber: 1,
        providerId: spec.providerId,
        status:
          spec.status === 'FAILED'
            ? 'FAILED'
            : spec.status === 'UNCERTAIN'
              ? 'TIMEOUT'
              : 'SUCCEEDED',
        providerTransactionId: providerTxId,
        latencyMs: spec.status === 'UNCERTAIN' ? 1420 : prov.simulatedLatencyMs,
        requestPayload: { paymentRef: spec.ref, amountPaise: spec.amountPaise },
        responsePayload: { providerTransactionId: providerTxId, status: spec.status },
        errorMessage: spec.failureReason ?? null,
        correlationId: `seed_${spec.ref}`,
        createdAt,
      });

      // Ledger + settlement for settled payments
      if (
        spec.status === 'SUCCEEDED' ||
        spec.status === 'PARTIALLY_REFUNDED' ||
        spec.status === 'REFUNDED'
      ) {
        await postBalancedLedgerTransaction(tx, {
          referenceType: 'PAYMENT',
          referenceId: payment.id,
          description: `Seeded payment capture ${payment.paymentRef}`,
          isSeeded: true,
          postedAt: createdAt,
          legs: [
            {
              accountCode: SYSTEM_LEDGER_ACCOUNTS.PROVIDER_CLEARING,
              entryType: 'DEBIT',
              amountPaise: payment.amountPaise,
              memo: `Provider clearing debit (${payment.paymentRef})`,
            },
            {
              accountCode: SYSTEM_LEDGER_ACCOUNTS.MERCHANT_PAYABLE,
              entryType: 'CREDIT',
              amountPaise: payment.amountPaise,
              memo: `Merchant payable credit (${payment.paymentRef})`,
            },
          ],
        });

        await tx.insert(schema.providerSettlementRecords).values({
          providerId: spec.providerId,
          providerTransactionId: providerTxId,
          paymentRef: payment.paymentRef,
          // Introduce 1 realistic seeded discrepancy on pay_seed_901a08 (+₹50) to showcase reconciliation!
          amountPaise: spec.ref === 'pay_seed_901a08' ? payment.amountPaise + 5000 : payment.amountPaise,
          currency: 'INR',
          providerStatus: 'CAPTURED',
          settledAt: createdAt,
          isInjectedAnomaly: spec.ref === 'pay_seed_901a08',
          anomalyType: spec.ref === 'pay_seed_901a08' ? 'AMOUNT_MISMATCH' : null,
          isSeeded: true,
        });
      } else if (spec.status === 'UNCERTAIN') {
        // Provider Gamma actually captured upstream despite timeout!
        await tx.insert(schema.providerSettlementRecords).values({
          providerId: spec.providerId,
          providerTransactionId: providerTxId,
          paymentRef: payment.paymentRef,
          amountPaise: payment.amountPaise,
          currency: 'INR',
          providerStatus: 'CAPTURED',
          settledAt: createdAt,
          isInjectedAnomaly: false,
          isSeeded: true,
        });
      }

      // Refunds for PARTIALLY_REFUNDED, REFUNDED, and one FAILED refund for retry demo
      if (spec.refundedPaise && spec.refundedPaise > 0) {
        const refId = `ref_seed_${spec.ref.slice(-6)}`;
        await tx.insert(schema.refunds).values({
          refundRef: refId,
          paymentId: payment.id,
          amountPaise: spec.refundedPaise,
          reason:
            spec.status === 'REFUNDED'
              ? 'Customer cohort cancellation within refund window'
              : 'Partial SKU weight adjustment',
          status: 'SUCCEEDED',
          idempotencyKey: `idem_${refId}`,
          providerRefundId: `${prov.code.toLowerCase()}_rf_${spec.ref.slice(-6)}`,
          isSeeded: true,
          createdByUserId: adminUser?.id ?? null,
          createdAt: hoursAgo(spec.hours - 2),
          updatedAt: hoursAgo(spec.hours - 2),
        });

        await postBalancedLedgerTransaction(tx, {
          referenceType: 'REFUND',
          referenceId: payment.id,
          description: `Seeded refund ${refId} for ${payment.paymentRef}`,
          isSeeded: true,
          postedAt: hoursAgo(spec.hours - 2),
          legs: [
            {
              accountCode: SYSTEM_LEDGER_ACCOUNTS.MERCHANT_PAYABLE,
              entryType: 'DEBIT',
              amountPaise: spec.refundedPaise,
              memo: `Merchant payable debit for ${refId}`,
            },
            {
              accountCode: SYSTEM_LEDGER_ACCOUNTS.PROVIDER_CLEARING,
              entryType: 'CREDIT',
              amountPaise: spec.refundedPaise,
              memo: `Provider clearing credit for ${refId}`,
            },
          ],
        });
      }

      if (spec.ref === 'pay_seed_901a06') {
        await tx.insert(schema.refunds).values({
          refundRef: 'ref_seed_retry01',
          paymentId: payment.id,
          amountPaise: 400000, // ₹4,000.00 failed refund ready to retry
          reason: 'Partial credit note — bank rail returned 502 (ready for retry)',
          status: 'FAILED',
          idempotencyKey: 'idem_ref_seed_retry01',
          failureReason: 'Provider Alpha bank rail returned transient 502 error',
          retryCount: 1,
          isSeeded: true,
          createdByUserId: adminUser?.id ?? null,
          createdAt: hoursAgo(12),
          updatedAt: hoursAgo(12),
        });
      }

      // Seed webhook events
      const evtType =
        spec.status === 'FAILED'
          ? 'payment.failed'
          : spec.status === 'UNCERTAIN'
            ? 'payment.processing'
            : 'payment.succeeded';
      const evtId = `evt_seed_${spec.ref.slice(-6)}`;
      const payload = {
        eventId: evtId,
        eventType: evtType,
        paymentId: payment.id,
        paymentRef: payment.paymentRef,
        providerId: spec.providerId,
        amountPaise: payment.amountPaise,
      };
      const sig = signWebhookHmac(JSON.stringify(payload), prov.webhookSecret);

      const [wh] = await tx
        .insert(schema.webhookEvents)
        .values({
          eventId: evtId,
          providerId: spec.providerId,
          eventType: evtType,
          aggregateType: 'PAYMENT',
          aggregateId: payment.id,
          payload,
          hmacSignature: sig,
          signatureVerified: true,
          deliveryStatus: spec.ref === 'pay_seed_901a07' ? 'RETRYING' : 'DELIVERED',
          processingStatus:
            spec.ref === 'pay_seed_901a07'
              ? 'FAILED'
              : spec.ref === 'pay_seed_901a01'
                ? 'DUPLICATE_IGNORED'
                : 'PROCESSED',
          attemptCount: spec.ref === 'pay_seed_901a01' ? 2 : 1,
          isSeeded: true,
          createdAt,
          processedAt: spec.ref === 'pay_seed_901a07' ? null : createdAt,
        })
        .returning();

      await tx.insert(schema.webhookDeliveryAttempts).values({
        webhookEventId: wh.id,
        attemptNumber: 1,
        endpointUrl: '/api/v1/webhooks/ingest',
        httpStatus: spec.ref === 'pay_seed_901a07' ? 503 : 200,
        signatureValid: true,
        responseBody:
          spec.ref === 'pay_seed_901a07'
            ? 'Downstream receiver timed out; queued for replay'
            : 'Webhook verified and processed',
        latencyMs: spec.ref === 'pay_seed_901a07' ? 1100 : 18,
        createdAt,
      });
    }

    // 6. Seed one baseline Reconciliation Run highlighting the seeded discrepancies
    const [seedRun] = await tx
      .insert(schema.reconciliationRuns)
      .values({
        runRef: 'rec_seed_baseline',
        providerId: null,
        status: 'COMPLETED',
        totalInternalCount: 8,
        totalProviderCount: 8,
        matchedCount: 6,
        discrepancyCount: 2,
        totalInternalPaise: 11189900,
        totalProviderPaise: 11194900,
        isSeeded: true,
        triggeredByUserId: adminUser?.id ?? null,
        startedAt: hoursAgo(2),
        completedAt: hoursAgo(2),
      })
      .returning();

    for (const p of createdPayments) {
      if (p.status === 'FAILED') continue;
      if (p.paymentRef === 'pay_seed_901a08') {
        await tx.insert(schema.reconciliationRecords).values({
          runId: seedRun.id,
          paymentId: p.id,
          providerId: p.providerId,
          providerTransactionId: p.providerTransactionId!,
          internalAmountPaise: p.amountPaise,
          providerAmountPaise: p.amountPaise + 5000,
          internalStatus: p.status,
          providerStatus: 'CAPTURED',
          matchStatus: 'AMOUNT_MISMATCH',
          resolutionStatus: 'OPEN',
          isInjectedMismatch: true,
          createdAt: hoursAgo(2),
        });
      } else if (p.paymentRef === 'pay_seed_901a07') {
        await tx.insert(schema.reconciliationRecords).values({
          runId: seedRun.id,
          paymentId: p.id,
          providerId: p.providerId,
          providerTransactionId: p.providerTransactionId!,
          internalAmountPaise: p.amountPaise,
          providerAmountPaise: p.amountPaise,
          internalStatus: p.status,
          providerStatus: 'CAPTURED',
          matchStatus: 'STATUS_MISMATCH',
          resolutionStatus: 'OPEN',
          isInjectedMismatch: false,
          createdAt: hoursAgo(2),
        });
      } else {
        await tx.insert(schema.reconciliationRecords).values({
          runId: seedRun.id,
          paymentId: p.id,
          providerId: p.providerId,
          providerTransactionId: p.providerTransactionId!,
          internalAmountPaise: p.amountPaise,
          providerAmountPaise: p.amountPaise,
          internalStatus: p.status,
          providerStatus: 'CAPTURED',
          matchStatus: 'MATCHED',
          resolutionStatus: 'NA',
          isInjectedMismatch: false,
          createdAt: hoursAgo(2),
        });
      }
    }

    await tx.insert(schema.auditLogs).values({
      actorUserId: adminUser?.id ?? null,
      actorEmail: adminUser?.email ?? 'system@fincore.internal',
      actorRole: 'ADMIN',
      action: 'system.seeded',
      resourceType: 'platform',
      resourceId: 'fincore_seed_v1',
      correlationId: 'seed_init',
      details: { paymentsSeeded: createdPayments.length },
    });
  });

  return { seeded: true, paymentsSeeded: createdPayments.length };
}

if (require.main === module) {
  seedDatabase({ forceIfEmptyOnly: true })
    .then(async (res) => {
      console.log('[FINCORE] Seed result:', res);
      await getPool().end();
    })
    .catch(async (err) => {
      console.error('[FINCORE] Seed failed:', err);
      await getPool().end();
      process.exit(1);
    });
}
