import { getSessionUser } from '@/lib/auth';
import { SimulatorClient } from '@/components/SimulatorClient';

export const dynamic = 'force-dynamic';

export default async function SimulatorPage() {
  const user = await getSessionUser();
  const canSimulate = user?.role === 'ADMIN' || user?.role === 'OPERATOR';
  return <SimulatorClient canSimulate={canSimulate} />;
}
