import { getDb, schema } from '@/db';
import { getSessionUser } from '@/lib/auth';
import { SettingsClient } from '@/components/SettingsClient';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const db = getDb();
  const [user, providers, users] = await Promise.all([
    getSessionUser(),
    db
      .select({
        id: schema.providers.id,
        name: schema.providers.name,
        code: schema.providers.code,
        defaultOutcome: schema.providers.defaultOutcome,
        simulatedLatencyMs: schema.providers.simulatedLatencyMs,
        failureRateBps: schema.providers.failureRateBps,
        isEnabled: schema.providers.isEnabled,
      })
      .from(schema.providers)
      .orderBy(schema.providers.code),
    db
      .select({
        id: schema.users.id,
        email: schema.users.email,
        name: schema.users.name,
        role: schema.users.role,
        isActive: schema.users.isActive,
      })
      .from(schema.users)
      .orderBy(schema.users.role),
  ]);

  return (
    <SettingsClient
      initialProviders={providers}
      users={users}
      isAdmin={user?.role === 'ADMIN'}
    />
  );
}
