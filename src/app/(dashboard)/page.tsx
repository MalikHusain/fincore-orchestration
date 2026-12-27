import { getOperationalMetrics } from '@/services/monitoring';
import { OverviewClient } from '@/components/OverviewClient';

export const dynamic = 'force-dynamic';

export default async function OverviewPage() {
  const data = await getOperationalMetrics();
  return <OverviewClient initialData={JSON.parse(JSON.stringify(data))} />;
}
