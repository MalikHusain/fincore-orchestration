import { getSessionUser } from '@/lib/auth';
import { listRefundsWithPayments } from '@/services/refunds';
import { listPayments } from '@/services/payments';
import { RefundsClient } from '@/components/RefundsClient';

export const dynamic = 'force-dynamic';

export default async function RefundsPage() {
  const [user, initialRefunds, payments] = await Promise.all([
    getSessionUser(),
    listRefundsWithPayments(50),
    listPayments({ limit: 50 }),
  ]);

  const refundablePayments = payments
    .filter(
      (p) =>
        (p.status === 'SUCCEEDED' || p.status === 'PARTIALLY_REFUNDED') &&
        p.amountPaise - p.refundedPaise > 0,
    )
    .map((p) => ({
      id: p.id,
      paymentRef: p.paymentRef,
      amountPaise: p.amountPaise,
      refundedPaise: p.refundedPaise,
      status: p.status,
      customerName: p.customerName,
    }));

  const canOperate =
    user?.role === 'ADMIN' || user?.role === 'OPERATOR' || user?.role === 'FINANCE';

  return (
    <RefundsClient
      initialRefunds={JSON.parse(JSON.stringify(initialRefunds))}
      refundablePayments={refundablePayments}
      canOperate={canOperate}
    />
  );
}
