import { eq, sql, desc } from 'drizzle-orm';
import { getDb, schema, type DbTransaction } from '@/db';
import { AppError } from '@/lib/errors';
import { generatePrefixedId } from '@/lib/crypto';
import { recordAuditLog } from '@/lib/audit';
import type { SessionUser } from '@/lib/auth';

export const SYSTEM_LEDGER_ACCOUNTS = {
  PROVIDER_CLEARING: '1000-PROVIDER-CLEARING',
  MERCHANT_PAYABLE: '2000-MERCHANT-PAYABLE',
  REFUND_RESERVE: '2100-REFUND-RESERVE',
  PLATFORM_FEES: '4000-PLATFORM-FEES',
} as const;

export interface LedgerLegInput {
  accountCode: string;
  entryType: 'DEBIT' | 'CREDIT';
  amountPaise: number;
  memo: string;
}

export interface PostLedgerTxInput {
  referenceType: 'PAYMENT' | 'REFUND' | 'REVERSAL' | 'SETTLEMENT_ADJUSTMENT';
  referenceId: string;
  description: string;
  legs: LedgerLegInput[];
  compensatesTxId?: string;
  isSeeded?: boolean;
  postedAt?: Date;
}

/**
 * Posts a strictly balanced double-entry journal transaction inside an active DB transaction.
 * Rejects any imbalance (sum(DEBIT) !== sum(CREDIT)) or non-positive integer amount.
 */
export async function postBalancedLedgerTransaction(
  tx: DbTransaction,
  input: PostLedgerTxInput,
) {
  if (input.legs.length < 2) {
    throw new AppError(422, 'LEDGER_INVALID', 'A double-entry transaction requires at least 2 legs');
  }

  let totalDebitPaise = 0;
  let totalCreditPaise = 0;

  for (const leg of input.legs) {
    if (!Number.isSafeInteger(leg.amountPaise) || leg.amountPaise <= 0) {
      throw new AppError(
        422,
        'LEDGER_INVALID_AMOUNT',
        'All ledger entry amounts must be positive integer paise',
      );
    }
    if (leg.entryType === 'DEBIT') {
      totalDebitPaise += leg.amountPaise;
    } else {
      totalCreditPaise += leg.amountPaise;
    }
  }

  if (totalDebitPaise !== totalCreditPaise) {
    throw new AppError(
      422,
      'LEDGER_IMBALANCE',
      `Double-entry invariant violated: debits (${totalDebitPaise}) !== credits (${totalCreditPaise})`,
    );
  }

  const accounts = await tx.select().from(schema.ledgerAccounts);
  const byCode = new Map(accounts.map((a) => [a.code, a]));

  const txRef = generatePrefixedId('ltx');
  const [ledgerTx] = await tx
    .insert(schema.ledgerTransactions)
    .values({
      txRef,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      description: input.description,
      totalDebitPaise,
      totalCreditPaise,
      compensatesTxId: input.compensatesTxId ?? null,
      isSeeded: input.isSeeded ?? false,
      postedAt: input.postedAt ?? new Date(),
    })
    .returning();

  const entryValues = input.legs.map((leg) => {
    const account = byCode.get(leg.accountCode);
    if (!account) {
      throw new AppError(500, 'LEDGER_ACCOUNT_MISSING', `Ledger account ${leg.accountCode} not found`);
    }
    return {
      transactionId: ledgerTx.id,
      accountId: account.id,
      entryType: leg.entryType,
      amountPaise: leg.amountPaise,
      currency: 'INR',
      memo: leg.memo,
      createdAt: input.postedAt ?? new Date(),
    };
  });

  const insertedEntries = await tx.insert(schema.ledgerEntries).values(entryValues).returning();

  return {
    transaction: ledgerTx,
    entries: insertedEntries,
  };
}

/**
 * Creates a compensating reversal journal transaction without modifying historical records.
 */
export async function createCompensatingEntry(
  originalTransactionId: string,
  reason: string,
  actor: SessionUser,
  correlationId: string,
) {
  const db = getDb();

  return db.transaction(async (tx) => {
    const [originalTx] = await tx
      .select()
      .from(schema.ledgerTransactions)
      .where(eq(schema.ledgerTransactions.id, originalTransactionId))
      .limit(1);

    if (!originalTx) {
      throw new AppError(404, 'LEDGER_TX_NOT_FOUND', 'Original ledger transaction not found');
    }

    const [existingCompensation] = await tx
      .select()
      .from(schema.ledgerTransactions)
      .where(eq(schema.ledgerTransactions.compensatesTxId, originalTransactionId))
      .limit(1);

    if (existingCompensation) {
      throw new AppError(
        409,
        'ALREADY_COMPENSATED',
        `Transaction ${originalTx.txRef} already has compensating entry ${existingCompensation.txRef}`,
      );
    }

    const originalEntries = await tx
      .select({
        entry: schema.ledgerEntries,
        accountCode: schema.ledgerAccounts.code,
      })
      .from(schema.ledgerEntries)
      .innerJoin(schema.ledgerAccounts, eq(schema.ledgerEntries.accountId, schema.ledgerAccounts.id))
      .where(eq(schema.ledgerEntries.transactionId, originalTransactionId));

    const reversalLegs: LedgerLegInput[] = originalEntries.map(({ entry, accountCode }) => ({
      accountCode,
      entryType: entry.entryType === 'DEBIT' ? 'CREDIT' : 'DEBIT',
      amountPaise: entry.amountPaise,
      memo: `Compensating reversal for ${originalTx.txRef}: ${reason}`,
    }));

    const posted = await postBalancedLedgerTransaction(tx, {
      referenceType: 'REVERSAL',
      referenceId: originalTx.referenceId,
      description: `Compensating reversal of ${originalTx.txRef} — ${reason}`,
      legs: reversalLegs,
      compensatesTxId: originalTx.id,
    });

    await recordAuditLog(
      {
        actor,
        action: 'ledger.compensate',
        resourceType: 'ledger_transaction',
        resourceId: posted.transaction.id,
        correlationId,
        details: {
          originalTxId: originalTx.id,
          originalTxRef: originalTx.txRef,
          reason,
        },
      },
      tx,
    );

    return posted;
  });
}

export async function getLedgerAccountsWithBalances() {
  const db = getDb();
  const rows = await db
    .select({
      id: schema.ledgerAccounts.id,
      code: schema.ledgerAccounts.code,
      name: schema.ledgerAccounts.name,
      accountType: schema.ledgerAccounts.accountType,
      normalBalance: schema.ledgerAccounts.normalBalance,
      currency: schema.ledgerAccounts.currency,
      description: schema.ledgerAccounts.description,
      totalDebitsPaise: sql<number>`COALESCE(SUM(CASE WHEN ${schema.ledgerEntries.entryType} = 'DEBIT' THEN ${schema.ledgerEntries.amountPaise} ELSE 0 END), 0)::bigint`,
      totalCreditsPaise: sql<number>`COALESCE(SUM(CASE WHEN ${schema.ledgerEntries.entryType} = 'CREDIT' THEN ${schema.ledgerEntries.amountPaise} ELSE 0 END), 0)::bigint`,
      entryCount: sql<number>`COUNT(${schema.ledgerEntries.id})::int`,
    })
    .from(schema.ledgerAccounts)
    .leftJoin(schema.ledgerEntries, eq(schema.ledgerAccounts.id, schema.ledgerEntries.accountId))
    .groupBy(schema.ledgerAccounts.id)
    .orderBy(schema.ledgerAccounts.code);

  let grandTotalDebitsPaise = 0;
  let grandTotalCreditsPaise = 0;

  const accounts = rows.map((r) => {
    const debits = Number(r.totalDebitsPaise);
    const credits = Number(r.totalCreditsPaise);
    grandTotalDebitsPaise += debits;
    grandTotalCreditsPaise += credits;

    const netBalancePaise = r.normalBalance === 'DEBIT' ? debits - credits : credits - debits;
    return {
      ...r,
      totalDebitsPaise: debits,
      totalCreditsPaise: credits,
      netBalancePaise,
    };
  });

  return {
    accounts,
    trialBalance: {
      totalDebitsPaise: grandTotalDebitsPaise,
      totalCreditsPaise: grandTotalCreditsPaise,
      isBalanced: grandTotalDebitsPaise === grandTotalCreditsPaise,
      variancePaise: grandTotalDebitsPaise - grandTotalCreditsPaise,
    },
  };
}

export async function listLedgerTransactionsWithEntries(limit = 50, offset = 0) {
  const db = getDb();
  const transactions = await db
    .select()
    .from(schema.ledgerTransactions)
    .orderBy(desc(schema.ledgerTransactions.postedAt))
    .limit(limit)
    .offset(offset);

  if (transactions.length === 0) {
    return [];
  }

  const allEntries = await db
    .select({
      id: schema.ledgerEntries.id,
      transactionId: schema.ledgerEntries.transactionId,
      accountId: schema.ledgerEntries.accountId,
      accountCode: schema.ledgerAccounts.code,
      accountName: schema.ledgerAccounts.name,
      entryType: schema.ledgerEntries.entryType,
      amountPaise: schema.ledgerEntries.amountPaise,
      currency: schema.ledgerEntries.currency,
      memo: schema.ledgerEntries.memo,
      createdAt: schema.ledgerEntries.createdAt,
    })
    .from(schema.ledgerEntries)
    .innerJoin(schema.ledgerAccounts, eq(schema.ledgerEntries.accountId, schema.ledgerAccounts.id));

  const entriesByTx = new Map<string, typeof allEntries>();
  for (const e of allEntries) {
    const list = entriesByTx.get(e.transactionId) ?? [];
    list.push(e);
    entriesByTx.set(e.transactionId, list);
  }

  const compensatedIds = new Set(
    transactions.map((t) => t.compensatesTxId).filter((id): id is string => Boolean(id)),
  );

  return transactions.map((t) => ({
    ...t,
    isCompensated: compensatedIds.has(t.id),
    entries: entriesByTx.get(t.id) ?? [],
  }));
}
