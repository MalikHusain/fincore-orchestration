import {
  pgTable,
  pgEnum,
  uuid,
  text,
  bigint,
  integer,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const userRoleEnum = pgEnum('user_role', ['ADMIN', 'OPERATOR', 'FINANCE', 'VIEWER']);

export const paymentStatusEnum = pgEnum('payment_status', [
  'CREATED',
  'PROCESSING',
  'UNCERTAIN',
  'SUCCEEDED',
  'FAILED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
]);

export const paymentMethodEnum = pgEnum('payment_method', [
  'UPI',
  'CARD_SIM',
  'NETBANKING_SIM',
  'WALLET_SIM',
]);

export const attemptStatusEnum = pgEnum('attempt_status', [
  'INITIATED',
  'SUCCEEDED',
  'FAILED',
  'TIMEOUT',
  'UNAVAILABLE',
]);

export const idempotencyScopeEnum = pgEnum('idempotency_scope', [
  'PAYMENT_CREATE',
  'REFUND_CREATE',
]);

export const idempotencyStatusEnum = pgEnum('idempotency_status', [
  'IN_PROGRESS',
  'COMPLETED',
  'FAILED',
]);

export const refundStatusEnum = pgEnum('refund_status', [
  'CREATED',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
]);

export const providerOutcomeEnum = pgEnum('provider_outcome', [
  'SUCCEEDED',
  'FAILED',
  'TIMEOUT',
  'UNAVAILABLE',
]);

export const ledgerAccountTypeEnum = pgEnum('ledger_account_type', [
  'ASSET',
  'LIABILITY',
  'REVENUE',
  'EXPENSE',
]);

export const ledgerEntryTypeEnum = pgEnum('ledger_entry_type', ['DEBIT', 'CREDIT']);

export const ledgerTxRefTypeEnum = pgEnum('ledger_tx_ref_type', [
  'PAYMENT',
  'REFUND',
  'REVERSAL',
  'SETTLEMENT_ADJUSTMENT',
]);

export const outboxStatusEnum = pgEnum('outbox_status', [
  'PENDING',
  'DISPATCHED',
  'FAILED',
  'DEAD_LETTER',
]);

export const webhookDeliveryStatusEnum = pgEnum('webhook_delivery_status', [
  'PENDING',
  'DELIVERED',
  'RETRYING',
  'FAILED',
  'DEAD_LETTER',
]);

export const webhookProcessingStatusEnum = pgEnum('webhook_processing_status', [
  'UNPROCESSED',
  'PROCESSED',
  'DUPLICATE_IGNORED',
  'STALE_STATE_IGNORED',
  'FAILED',
]);

export const reconciliationMatchStatusEnum = pgEnum('reconciliation_match_status', [
  'MATCHED',
  'MISSING_INTERNAL',
  'MISSING_PROVIDER',
  'AMOUNT_MISMATCH',
  'STATUS_MISMATCH',
  'DUPLICATE_PROVIDER',
]);

export const discrepancyResolutionStatusEnum = pgEnum('discrepancy_resolution_status', [
  'NA',
  'OPEN',
  'INVESTIGATING',
  'RESOLVED',
  'IGNORED',
]);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: userRoleEnum('role').notNull().default('VIEWER'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const customers = pgTable('customers', {
  id: uuid('id').defaultRandom().primaryKey(),
  externalRef: text('external_ref').notNull().unique(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  phone: text('phone').notNull(),
  tier: text('tier').notNull().default('STANDARD'),
  isSeeded: boolean('is_seeded').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const providers = pgTable('providers', {
  id: text('id').primaryKey(), // provider_alpha | provider_beta | provider_gamma
  name: text('name').notNull(),
  code: text('code').notNull().unique(),
  adapterType: text('adapter_type').notNull(),
  defaultOutcome: providerOutcomeEnum('default_outcome').notNull().default('SUCCEEDED'),
  simulatedLatencyMs: integer('simulated_latency_ms').notNull().default(180),
  failureRateBps: integer('failure_rate_bps').notNull().default(0),
  webhookDelayMs: integer('webhook_delay_ms').notNull().default(0),
  duplicateWebhookRateBps: integer('duplicate_webhook_rate_bps').notNull().default(0),
  webhookSecret: text('webhook_secret').notNull(),
  isEnabled: boolean('is_enabled').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentRef: text('payment_ref').notNull().unique(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    providerId: text('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'restrict' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    refundedPaise: bigint('refunded_paise', { mode: 'number' }).notNull().default(0),
    currency: text('currency').notNull().default('INR'),
    paymentMethod: paymentMethodEnum('payment_method').notNull(),
    status: paymentStatusEnum('status').notNull().default('CREATED'),
    idempotencyKey: text('idempotency_key').notNull(),
    providerTransactionId: text('provider_transaction_id'),
    description: text('description').notNull().default(''),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    failureCode: text('failure_code'),
    failureReason: text('failure_reason'),
    isSeeded: boolean('is_seeded').notNull().default(false),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_payments_idempotency_key').on(table.idempotencyKey),
    uniqueIndex('uq_payments_provider_tx_id').on(table.providerId, table.providerTransactionId),
    index('idx_payments_status_created').on(table.status, table.createdAt),
    index('idx_payments_customer').on(table.customerId),
    check('chk_payments_amount_positive', sql`${table.amountPaise} > 0`),
    check(
      'chk_payments_refund_bounds',
      sql`${table.refundedPaise} >= 0 AND ${table.refundedPaise} <= ${table.amountPaise}`,
    ),
  ],
);

export const paymentAttempts = pgTable(
  'payment_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    attemptNumber: integer('attempt_number').notNull(),
    providerId: text('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'restrict' }),
    status: attemptStatusEnum('status').notNull(),
    providerTransactionId: text('provider_transaction_id'),
    latencyMs: integer('latency_ms').notNull().default(0),
    requestPayload: jsonb('request_payload').$type<Record<string, unknown>>().notNull().default({}),
    responsePayload: jsonb('response_payload').$type<Record<string, unknown>>().notNull().default({}),
    errorMessage: text('error_message'),
    correlationId: text('correlation_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('idx_payment_attempts_payment').on(table.paymentId, table.attemptNumber)],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    scope: idempotencyScopeEnum('scope').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    requestHash: text('request_hash').notNull(),
    status: idempotencyStatusEnum('status').notNull().default('IN_PROGRESS'),
    responseStatusCode: integer('response_status_code'),
    responseBody: jsonb('response_body').$type<Record<string, unknown> | null>(),
    resourceId: uuid('resource_id'),
    duplicateHitCount: integer('duplicate_hit_count').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true, mode: 'date' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('uq_idempotency_scope_key').on(table.scope, table.idempotencyKey)],
);

export const refunds = pgTable(
  'refunds',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    refundRef: text('refund_ref').notNull().unique(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    reason: text('reason').notNull(),
    status: refundStatusEnum('status').notNull().default('CREATED'),
    idempotencyKey: text('idempotency_key').notNull(),
    providerRefundId: text('provider_refund_id'),
    failureReason: text('failure_reason'),
    retryCount: integer('retry_count').notNull().default(0),
    isSeeded: boolean('is_seeded').notNull().default(false),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_refunds_idempotency_key').on(table.idempotencyKey),
    index('idx_refunds_payment').on(table.paymentId, table.createdAt),
    check('chk_refunds_amount_positive', sql`${table.amountPaise} > 0`),
  ],
);

export const ledgerAccounts = pgTable('ledger_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  accountType: ledgerAccountTypeEnum('account_type').notNull(),
  normalBalance: ledgerEntryTypeEnum('normal_balance').notNull(),
  currency: text('currency').notNull().default('INR'),
  description: text('description').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
});

export const ledgerTransactions = pgTable(
  'ledger_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    txRef: text('tx_ref').notNull().unique(),
    referenceType: ledgerTxRefTypeEnum('reference_type').notNull(),
    referenceId: uuid('reference_id').notNull(),
    description: text('description').notNull(),
    totalDebitPaise: bigint('total_debit_paise', { mode: 'number' }).notNull(),
    totalCreditPaise: bigint('total_credit_paise', { mode: 'number' }).notNull(),
    compensatesTxId: uuid('compensates_tx_id'),
    isSeeded: boolean('is_seeded').notNull().default(false),
    postedAt: timestamp('posted_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_ledger_tx_ref').on(table.referenceType, table.referenceId),
    check(
      'chk_ledger_tx_balanced',
      sql`${table.totalDebitPaise} = ${table.totalCreditPaise} AND ${table.totalDebitPaise} > 0`,
    ),
  ],
);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    transactionId: uuid('transaction_id')
      .notNull()
      .references(() => ledgerTransactions.id, { onDelete: 'restrict' }),
    accountId: uuid('account_id')
      .notNull()
      .references(() => ledgerAccounts.id, { onDelete: 'restrict' }),
    entryType: ledgerEntryTypeEnum('entry_type').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('INR'),
    memo: text('memo').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_ledger_entries_tx').on(table.transactionId),
    index('idx_ledger_entries_account').on(table.accountId, table.createdAt),
    check('chk_ledger_entry_positive', sql`${table.amountPaise} > 0`),
  ],
);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    aggregateType: text('aggregate_type').notNull(),
    aggregateId: uuid('aggregate_id').notNull(),
    eventType: text('event_type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: outboxStatusEnum('status').notNull().default('PENDING'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true, mode: 'date' })
      .notNull()
      .defaultNow(),
    lastError: text('last_error'),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('idx_outbox_status_retry').on(table.status, table.nextRetryAt)],
);

export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: text('event_id').notNull().unique(),
    outboxEventId: uuid('outbox_event_id').references(() => outboxEvents.id, {
      onDelete: 'set null',
    }),
    providerId: text('provider_id').references(() => providers.id, { onDelete: 'set null' }),
    eventType: text('event_type').notNull(),
    aggregateType: text('aggregate_type').notNull(),
    aggregateId: uuid('aggregate_id').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    hmacSignature: text('hmac_signature').notNull(),
    signatureVerified: boolean('signature_verified').notNull().default(false),
    deliveryStatus: webhookDeliveryStatusEnum('delivery_status').notNull().default('PENDING'),
    processingStatus: webhookProcessingStatusEnum('processing_status')
      .notNull()
      .default('UNPROCESSED'),
    attemptCount: integer('attempt_count').notNull().default(0),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true, mode: 'date' }),
    isSeeded: boolean('is_seeded').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [
    index('idx_webhook_events_agg').on(table.aggregateType, table.aggregateId),
    index('idx_webhook_events_status').on(table.deliveryStatus, table.createdAt),
  ],
);

export const webhookDeliveryAttempts = pgTable(
  'webhook_delivery_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    webhookEventId: uuid('webhook_event_id')
      .notNull()
      .references(() => webhookEvents.id, { onDelete: 'cascade' }),
    attemptNumber: integer('attempt_number').notNull(),
    endpointUrl: text('endpoint_url').notNull(),
    httpStatus: integer('http_status'),
    signatureValid: boolean('signature_valid').notNull(),
    responseBody: text('response_body'),
    errorMessage: text('error_message'),
    latencyMs: integer('latency_ms').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('idx_webhook_attempts_event').on(table.webhookEventId, table.attemptNumber)],
);

export const providerSettlementRecords = pgTable(
  'provider_settlement_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    providerId: text('provider_id')
      .notNull()
      .references(() => providers.id, { onDelete: 'restrict' }),
    providerTransactionId: text('provider_transaction_id').notNull(),
    paymentRef: text('payment_ref'),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('INR'),
    providerStatus: text('provider_status').notNull(),
    settledAt: timestamp('settled_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    isInjectedAnomaly: boolean('is_injected_anomaly').notNull().default(false),
    anomalyType: text('anomaly_type'),
    isSeeded: boolean('is_seeded').notNull().default(false),
  },
  (table) => [index('idx_provider_settlement_tx').on(table.providerId, table.providerTransactionId)],
);

export const reconciliationRuns = pgTable('reconciliation_runs', {
  id: uuid('id').defaultRandom().primaryKey(),
  runRef: text('run_ref').notNull().unique(),
  providerId: text('provider_id').references(() => providers.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('COMPLETED'),
  totalInternalCount: integer('total_internal_count').notNull().default(0),
  totalProviderCount: integer('total_provider_count').notNull().default(0),
  matchedCount: integer('matched_count').notNull().default(0),
  discrepancyCount: integer('discrepancy_count').notNull().default(0),
  totalInternalPaise: bigint('total_internal_paise', { mode: 'number' }).notNull().default(0),
  totalProviderPaise: bigint('total_provider_paise', { mode: 'number' }).notNull().default(0),
  isSeeded: boolean('is_seeded').notNull().default(false),
  triggeredByUserId: uuid('triggered_by_user_id').references(() => users.id, {
    onDelete: 'set null',
  }),
  startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow(),
});

export const reconciliationRecords = pgTable(
  'reconciliation_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    runId: uuid('run_id')
      .notNull()
      .references(() => reconciliationRuns.id, { onDelete: 'cascade' }),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    providerId: text('provider_id').references(() => providers.id, { onDelete: 'set null' }),
    providerTransactionId: text('provider_transaction_id').notNull(),
    internalAmountPaise: bigint('internal_amount_paise', { mode: 'number' }),
    providerAmountPaise: bigint('provider_amount_paise', { mode: 'number' }),
    internalStatus: text('internal_status'),
    providerStatus: text('provider_status'),
    matchStatus: reconciliationMatchStatusEnum('match_status').notNull(),
    resolutionStatus: discrepancyResolutionStatusEnum('resolution_status').notNull().default('NA'),
    resolutionNote: text('resolution_note'),
    resolvedByUserId: uuid('resolved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true, mode: 'date' }),
    isInjectedMismatch: boolean('is_injected_mismatch').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('idx_recon_records_run').on(table.runId, table.matchStatus)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').notNull().default('system@fincore.internal'),
    actorRole: text('actor_role').notNull().default('SYSTEM'),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id').notNull(),
    correlationId: text('correlation_id').notNull(),
    ipAddress: text('ip_address').notNull().default('127.0.0.1'),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('idx_audit_logs_created').on(table.createdAt)],
);
