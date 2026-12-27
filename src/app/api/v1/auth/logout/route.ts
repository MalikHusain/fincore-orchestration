import { clearSessionCookie, getSessionUser } from '@/lib/auth';
import { apiSuccess, apiError } from '@/lib/errors';
import { recordAuditLog } from '@/lib/audit';

export async function POST(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const user = await getSessionUser();
    await clearSessionCookie();

    if (user) {
      await recordAuditLog({
        actor: user,
        action: 'auth.logout',
        resourceType: 'session',
        resourceId: user.id,
        correlationId,
      });
    }

    return apiSuccess({ signedOut: true }, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
