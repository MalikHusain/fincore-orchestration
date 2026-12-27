import { config } from 'dotenv';
config({ path: '.env.local' });
config({ path: '.env' });

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { getDb, getPool, schema } from '@/db';
import { seedDatabase } from '@/db/seed';
import { generatePrefixedId, verifyPassword, signWebhookHmac } from '@/lib/crypto';
import { AppError } from '@/lib/errors';
import { createSessionToken, verifySessionToken } from '@/lib/auth';
import {
  createPaymentWithIdempotency,
  confirmOrRecoverPayment,
  assertValidPaymentTransition,
} from '@/services/payments';
import {
  getLedgerAccountsWithBalances,
  postBalancedLedgerTransaction,
  createCompensatingEntry,
} from '@/services/ledger';
import { createRefundWithIdempotency, retryFailedRefund } from '@/services/refunds';
import {
  processIncomingWebhook,
  triggerSyntheticWebhookForPayment,
} from '@/services/outbox-webhooks';
import { injectReconciliationAnomaly, runReconciliation } from '@/services/reconciliation';

let testCustomerId: string;
let adminUser: { id: string; email: string; name: string; role: 'ADMIN' };

beforeAll(async () => {
  await seedDatabase({ forceIfEmptyOnly: true });
  const db = getDb();
  const [customer] = await db.select().from(schema.customers).limit(1);
  const [user] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.role, 'ADMIN'))
    .limit(1);

  if (!customer || !user) {
    throw new Error('Seed data missing for integration tests');
  }
  testCustomerId = customer.id;
  adminUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: 'ADMIN',
  };
});

afterAll(async () => {
  await getPool().end();
});

describe('FINCORE PostgreSQL Integration & Invariant Suite', () => {
  it('verifies scrypt password hashing and JWT session tokens', async () => {
    const db = getDb();
    const [admin] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, 'admin@fincore.dev'))
      .limit(1);

    expect(admin).toBeDefined();
    expect(verifyPassword('Admin@1234', admin.passwordHash)).toBe(true);
    expect(verifyPassword('WrongPass', admin.passwordHash)).toBe(false);

    const token = await createSessionToken(adminUser);
    const verified = await verifySessionToken(token);
    expect(verified?.email).toBe('admin@fincore.dev');
    expect(verified?.role).toBe('ADMIN');
  });

  it('enforces idempotency on duplicate requests and rejects mismatched payload with 409', async () => {
    const idemKey = generatePrefixedId('test_dup');
    const first = await createPaymentWithIdempotency(
      {
        customerId: testCustomerId,
        providerId: 'provider_alpha',
        amountPaise: 150000,
        paymentMethod: 'UPI',
        idempotencyKey: idemKey,
        description: 'Vitest duplicate guard',
        simulationOverride: 'SUCCEEDED',
      },
      adminUser,
      'test_corr_dup_1',
    );
    expect(first.idempotentReplay).toBe(false);
    expect(first.payment.status).toBe('SUCCEEDED');

    const replay = await createPaymentWithIdempotency(
      {
        customerId: testCustomerId,
        providerId: 'provider_alpha',
        amountPaise: 150000,
        paymentMethod: 'UPI',
        idempotencyKey: idemKey,
        description: 'Vitest duplicate guard',
        simulationOverride: 'SUCCEEDED',
      },
      adminUser,
      'test_corr_dup_2',
    );
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.payment.id).toBe(first.payment.id);
    expect(replay.duplicateHitCount).toBeGreaterThanOrEqual(1);

    await expect(
      createPaymentWithIdempotency(
        {
          customerId: testCustomerId,
          providerId: 'provider_alpha',
          amountPaise: 250000, // different amount!
          paymentMethod: 'UPI',
          idempotencyKey: idemKey,
          description: 'Vitest duplicate guard',
        },
        adminUser,
        'test_corr_dup_3',
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'IDEMPOTENCY_CONFLICT' });
  });

  it('serializes concurrent bursts with the same idempotency key to 1 logical payment and 1 ledger posting', async () => {
    const idemKey = generatePrefixedId('test_conc');
    const burst = await Promise.all(
      Array.from({ length: 5 }).map((_, idx) =>
        createPaymentWithIdempotency(
          {
            customerId: testCustomerId,
            providerId: 'provider_beta',
            amountPaise: 99000,
            paymentMethod: 'CARD_SIM',
            idempotencyKey: idemKey,
            description: 'Vitest concurrency burst',
            simulationOverride: 'SUCCEEDED',
            dispatchOutboxImmediately: idx === 0,
          },
          adminUser,
          `test_corr_conc_${idx}`,
        ),
      ),
    );

    const uniqueIds = new Set(burst.map((r) => r.payment.id));
    expect(uniqueIds.size).toBe(1);

    const db = getDb();
    const [ledgerCount] = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(schema.ledgerTransactions)
      .where(eq(schema.ledgerTransactions.referenceId, burst[0].payment.id));
    expect(Number(ledgerCount?.count ?? 0)).toBe(1);
  });

  it('rejects invalid payment state transitions and recovers UNCERTAIN timeouts safely', async () => {
    expect(() => assertValidPaymentTransition('FAILED', 'SUCCEEDED')).toThrow(AppError);
    expect(() => assertValidPaymentTransition('REFUNDED', 'PROCESSING')).toThrow(AppError);

    const timedOut = await createPaymentWithIdempotency(
      {
        customerId: testCustomerId,
        providerId: 'provider_gamma',
        amountPaise: 75000,
        paymentMethod: 'WALLET_SIM',
        idempotencyKey: generatePrefixedId('test_to'),
        simulationOverride: 'TIMEOUT',
        timeoutUpstreamSucceeded: true,
      },
      adminUser,
      'test_corr_to_1',
    );
    expect(timedOut.payment.status).toBe('UNCERTAIN');

    const recovered = await confirmOrRecoverPayment(
      timedOut.payment.id,
      {},
      adminUser,
      'test_corr_to_2',
    );
    expect(recovered.status).toBe('SUCCEEDED');
  });

  it('enforces double-entry ledger balance, DB immutability triggers, and compensating entries', async () => {
    const db = getDb();

    // Unbalanced posting must fail
    await expect(
      db.transaction(async (tx) =>
        postBalancedLedgerTransaction(tx, {
          referenceType: 'PAYMENT',
          referenceId: crypto.randomUUID(),
          description: 'Invalid imbalanced test',
          legs: [
            { accountCode: '1000-PROVIDER-CLEARING', entryType: 'DEBIT', amountPaise: 1000, memo: 'dr' },
            { accountCode: '2000-MERCHANT-PAYABLE', entryType: 'CREDIT', amountPaise: 900, memo: 'cr' },
          ],
        }),
      ),
    ).rejects.toMatchObject({ code: 'LEDGER_IMBALANCE' });

    // Trigger must block direct UPDATE/DELETE on ledger_entries
    const [sampleEntry] = await db.select().from(schema.ledgerEntries).limit(1);
    expect(sampleEntry).toBeDefined();

    await expect(
      db.execute(sql`UPDATE ledger_entries SET amount_paise = 1 WHERE id = ${sampleEntry.id}`),
    ).rejects.toThrow(/immutable/i);

    // Compensating reversal works cleanly while preserving balanced trial balance
    const created = await createPaymentWithIdempotency(
      {
        customerId: testCustomerId,
        providerId: 'provider_alpha',
        amountPaise: 50000,
        paymentMethod: 'UPI',
        idempotencyKey: generatePrefixedId('test_comp'),
        simulationOverride: 'SUCCEEDED',
      },
      adminUser,
      'test_corr_comp_1',
    );
    const [txRow] = await db
      .select()
      .from(schema.ledgerTransactions)
      .where(eq(schema.ledgerTransactions.referenceId, created.payment.id))
      .limit(1);

    const comp = await createCompensatingEntry(
      txRow.id,
      'Vitest compensating audit test',
      adminUser,
      'test_corr_comp_2',
    );
    expect(comp.transaction.compensatesTxId).toBe(txRow.id);

    const { trialBalance } = await getLedgerAccountsWithBalances();
    expect(trialBalance.isBalanced).toBe(true);
    expect(trialBalance.variancePaise).toBe(0);
  });

  it('enforces refund amount limits and safely retries failed refunds', async () => {
    const paymentRes = await createPaymentWithIdempotency(
      {
        customerId: testCustomerId,
        providerId: 'provider_alpha',
        amountPaise: 100000,
        paymentMethod: 'UPI',
        idempotencyKey: generatePrefixedId('test_rf'),
        simulationOverride: 'SUCCEEDED',
      },
      adminUser,
      'test_corr_rf_1',
    );

    const partial = await createRefundWithIdempotency(
      {
        paymentId: paymentRes.payment.id,
        amountPaise: 40000,
        reason: 'Partial #1',
        idempotencyKey: generatePrefixedId('rf_p1'),
        simulationOverride: 'SUCCEEDED',
      },
      adminUser,
      'test_corr_rf_2',
    );
    expect(partial.refund.status).toBe('SUCCEEDED');

    await expect(
      createRefundWithIdempotency(
        {
          paymentId: paymentRes.payment.id,
          amountPaise: 70000, // exceeds remaining 60000
          reason: 'Over limit',
          idempotencyKey: generatePrefixedId('rf_over'),
          simulationOverride: 'SUCCEEDED',
        },
        adminUser,
        'test_corr_rf_3',
      ),
    ).rejects.toMatchObject({ statusCode: 422, code: 'REFUND_LIMIT_EXCEEDED' });

    const failedRf = await createRefundWithIdempotency(
      {
        paymentId: paymentRes.payment.id,
        amountPaise: 60000,
        reason: 'Initial failure',
        idempotencyKey: generatePrefixedId('rf_fail'),
        simulationOverride: 'FAILED',
      },
      adminUser,
      'test_corr_rf_4',
    );
    expect(failedRf.refund.status).toBe('FAILED');

    const retried = await retryFailedRefund(
      failedRf.refund.id,
      { simulationOverride: 'SUCCEEDED' },
      adminUser,
      'test_corr_rf_5',
    );
    expect(retried.status).toBe('SUCCEEDED');
  });

  it('verifies HMAC signatures, deduplicates webhooks, and guards stale out-of-order events', async () => {
    const paymentRes = await createPaymentWithIdempotency(
      {
        customerId: testCustomerId,
        providerId: 'provider_alpha',
        amountPaise: 60000,
        paymentMethod: 'UPI',
        idempotencyKey: generatePrefixedId('test_wh'),
        simulationOverride: 'SUCCEEDED',
      },
      adminUser,
      'test_corr_wh_1',
    );

    const db = getDb();
    const [prov] = await db
      .select()
      .from(schema.providers)
      .where(eq(schema.providers.id, 'provider_alpha'))
      .limit(1);

    const badPayload = { paymentId: paymentRes.payment.id };
    const badSig = signWebhookHmac(JSON.stringify(badPayload), 'wrong_secret');
    await expect(
      processIncomingWebhook({
        eventId: generatePrefixedId('evt_bad'),
        eventType: 'payment.succeeded',
        aggregateType: 'PAYMENT',
        aggregateId: paymentRes.payment.id,
        providerId: prov.id,
        payload: badPayload,
        hmacSignature: badSig,
        correlationId: 'test_corr_wh_bad',
      }),
    ).rejects.toMatchObject({ statusCode: 401, code: 'INVALID_WEBHOOK_SIGNATURE' });

    const evtId = generatePrefixedId('evt_dup');
    const first = await triggerSyntheticWebhookForPayment({
      paymentId: paymentRes.payment.id,
      eventType: 'payment.succeeded',
      eventId: evtId,
      correlationId: 'test_corr_wh_2',
    });
    expect(first.duplicateIgnored).toBe(false);

    const second = await triggerSyntheticWebhookForPayment({
      paymentId: paymentRes.payment.id,
      eventType: 'payment.succeeded',
      eventId: evtId,
      correlationId: 'test_corr_wh_3',
    });
    expect(second.duplicateIgnored).toBe(true);

    const stale = await triggerSyntheticWebhookForPayment({
      paymentId: paymentRes.payment.id,
      eventType: 'payment.failed',
      correlationId: 'test_corr_wh_4',
    });
    expect(stale.staleIgnored).toBe(true);
  });

  it('detects reconciliation discrepancies without modifying posted ledger entries', async () => {
    const before = await getLedgerAccountsWithBalances();
    await injectReconciliationAnomaly({
      anomalyType: 'MISSING_INTERNAL',
      actor: adminUser,
      correlationId: 'test_corr_rec_1',
    });
    const runRes = await runReconciliation({
      actor: adminUser,
      correlationId: 'test_corr_rec_2',
    });
    expect(runRes.run.discrepancyCount).toBeGreaterThan(0);

    const after = await getLedgerAccountsWithBalances();
    expect(after.trialBalance.totalDebitsPaise).toBe(before.trialBalance.totalDebitsPaise);
    expect(after.trialBalance.totalCreditsPaise).toBe(before.trialBalance.totalCreditsPaise);
  });
});
