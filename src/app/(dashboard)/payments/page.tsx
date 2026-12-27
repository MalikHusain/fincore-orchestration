import React, { Suspense } from 'react';
import { getDb, schema } from '@/db';
import { getSessionUser } from '@/lib/auth';
import { listPayments } from '@/services/payments';
import { PaymentsClient } from '@/components/PaymentsClient';

export const dynamic = 'force-dynamic';

export default async function PaymentsPage() {
  const db = getDb();
  const [user, initialPayments, customers, providers] = await Promise.all([
    getSessionUser(),
    listPayments({ limit: 50 }),
    db
      .select({
        id: schema.customers.id,
        name: schema.customers.name,
        externalRef: schema.customers.externalRef,
      })
      .from(schema.customers),
    db
      .select({
        id: schema.providers.id,
        name: schema.providers.name,
        code: schema.providers.code,
      })
      .from(schema.providers),
  ]);

  const canWrite = user?.role === 'ADMIN' || user?.role === 'OPERATOR';

  return (
    <Suspense fallback={<div className="text-xs font-mono text-slate-400">Loading payments...</div>}>
      <PaymentsClient
        initialPayments={JSON.parse(JSON.stringify(initialPayments))}
        customers={customers}
        providers={providers}
        canWrite={canWrite}
      />
    </Suspense>
  );
}
