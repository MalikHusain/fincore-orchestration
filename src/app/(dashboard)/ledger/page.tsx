import { getSessionUser } from '@/lib/auth';
import {
  getLedgerAccountsWithBalances,
  listLedgerTransactionsWithEntries,
} from '@/services/ledger';
import { LedgerClient } from '@/components/LedgerClient';

export const dynamic = 'force-dynamic';

export default async function LedgerPage() {
  const [user, accountData, transactions] = await Promise.all([
    getSessionUser(),
    getLedgerAccountsWithBalances(),
    listLedgerTransactionsWithEntries(50, 0),
  ]);

  const canCompensate = user?.role === 'ADMIN' || user?.role === 'FINANCE';

  return (
    <LedgerClient
      initialAccounts={JSON.parse(JSON.stringify(accountData.accounts))}
      initialTrialBalance={accountData.trialBalance}
      initialTransactions={JSON.parse(JSON.stringify(transactions))}
      canCompensate={canCompensate}
    />
  );
}
