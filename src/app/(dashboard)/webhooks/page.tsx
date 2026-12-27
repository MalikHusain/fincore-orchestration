import { getSessionUser } from '@/lib/auth';
import { listWebhookEventsWithAttempts } from '@/services/outbox-webhooks';
import { WebhooksClient } from '@/components/WebhooksClient';

export const dynamic = 'force-dynamic';

export default async function WebhooksPage() {
  const [user, data] = await Promise.all([
    getSessionUser(),
    listWebhookEventsWithAttempts(60),
  ]);

  const canOperate = user?.role === 'ADMIN' || user?.role === 'OPERATOR';

  return (
    <WebhooksClient
      initialEvents={JSON.parse(JSON.stringify(data.events))}
      initialPendingOutbox={data.pendingOutboxCount}
      canOperate={canOperate}
    />
  );
}
