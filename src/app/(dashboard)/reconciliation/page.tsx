import { getSessionUser } from '@/lib/auth';
import { listReconciliationData } from '@/services/reconciliation';
import { ReconciliationClient } from '@/components/ReconciliationClient';

export const dynamic = 'force-dynamic';

export default async function ReconciliationPage() {
  const [user, data] = await Promise.all([getSessionUser(), listReconciliationData()]);

  const canRun =
    user?.role === 'ADMIN' || user?.role === 'OPERATOR' || user?.role === 'FINANCE';

  return (
    <ReconciliationClient
      initialRuns={JSON.parse(JSON.stringify(data.runs))}
      initialRecords={JSON.parse(JSON.stringify(data.records))}
      canRun={canRun}
    />
  );
}
