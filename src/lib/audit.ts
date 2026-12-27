import { getDb, schema, type DbTransaction } from '@/db';
import type { SessionUser } from './auth';

export interface AuditEntryInput {
  actor?: SessionUser | null;
  action: string;
  resourceType: string;
  resourceId: string;
  correlationId: string;
  ipAddress?: string;
  details?: Record<string, unknown>;
}

export async function recordAuditLog(
  input: AuditEntryInput,
  tx?: DbTransaction,
): Promise<void> {
  const executor = tx ?? getDb();
  await executor.insert(schema.auditLogs).values({
    actorUserId: input.actor?.id ?? null,
    actorEmail: input.actor?.email ?? 'system@fincore.internal',
    actorRole: input.actor?.role ?? 'SYSTEM',
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    correlationId: input.correlationId,
    ipAddress: input.ipAddress ?? '127.0.0.1',
    details: input.details ?? {},
  });
}
