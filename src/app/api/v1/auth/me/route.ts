import { requireAuth, ROLE_CAPABILITIES } from '@/lib/auth';
import { apiSuccess, apiError } from '@/lib/errors';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const user = await requireAuth(req);
    return apiSuccess(
      {
        user,
        capabilities: ROLE_CAPABILITIES[user.role],
      },
      { correlationId },
    );
  } catch (err) {
    return apiError(err, correlationId);
  }
}
