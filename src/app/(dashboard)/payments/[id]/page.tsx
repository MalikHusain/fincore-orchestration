import { notFound } from 'next/navigation';
import { getSessionUser } from '@/lib/auth';
import { getPaymentDetails } from '@/services/payments';
import { PaymentDetailClient } from '@/components/PaymentDetailClient';

export const dynamic = 'force-dynamic';

export default async function PaymentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [details, user] = await Promise.all([getPaymentDetails(id), getSessionUser()]);

  if (!details) {
    notFound();
  }

  const canOperate =
    user?.role === 'ADMIN' || user?.role === 'OPERATOR' || user?.role === 'FINANCE';

  return (
    <PaymentDetailClient
      initialData={JSON.parse(JSON.stringify(details))}
      canOperate={canOperate}
    />
  );
}
