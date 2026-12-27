import { sql } from 'drizzle-orm';
import { getDb } from './index';

/**
 * Installs PostgreSQL triggers that enforce ledger immutability at the database engine level.
 * Posted ledger_transactions and ledger_entries cannot be updated or deleted;
 * corrections must be recorded as compensating journal transactions.
 */
export async function ensureLedgerImmutabilityTriggers(): Promise<void> {
  const db = getDb();

  await db.execute(sql`
    CREATE OR REPLACE FUNCTION prevent_ledger_mutation()
    RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'FINCORE Ledger Invariant Violation: % on % is forbidden; ledger records are immutable', TG_OP, TG_TABLE_NAME
        USING ERRCODE = 'check_violation';
    END;
    $$ LANGUAGE plpgsql;
  `);

  await db.execute(sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgname = 'trg_immutable_ledger_entries'
      ) THEN
        CREATE TRIGGER trg_immutable_ledger_entries
        BEFORE UPDATE OR DELETE ON ledger_entries
        FOR EACH ROW EXECUTE FUNCTION prevent_ledger_mutation();
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgname = 'trg_immutable_ledger_transactions'
      ) THEN
        CREATE TRIGGER trg_immutable_ledger_transactions
        BEFORE UPDATE OR DELETE ON ledger_transactions
        FOR EACH ROW EXECUTE FUNCTION prevent_ledger_mutation();
      END IF;
    END $$;
  `);
}
