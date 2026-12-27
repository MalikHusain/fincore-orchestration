import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { verifyPassword } from '@/lib/crypto';
import { setSessionCookie, ROLE_CAPABILITIES } from '@/lib/auth';
import { enforceRateLimit, getClientIp } from '@/lib/rate-limit';
import { recordAuditLog } from '@/lib/audit';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

export async function POST(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const ip = getClientIp(req);
    await enforceRateLimit(`login:${ip}`, { limit: 30, windowMs: 60_000 });

    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid email or password format', parsed.error.flatten());
    }

    const db = getDb();
    const [user] = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.email, parsed.data.email.toLowerCase().trim()))
      .limit(1);

    if (!user || !user.isActive || !verifyPassword(parsed.data.password, user.passwordHash)) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    const sessionUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    };

    await setSessionCookie(sessionUser);

    await recordAuditLog({
      actor: sessionUser,
      action: 'auth.login',
      resourceType: 'session',
      resourceId: user.id,
      correlationId,
      ipAddress: ip,
    });

    return apiSuccess(
      {
        user: sessionUser,
        capabilities: ROLE_CAPABILITIES[user.role],
      },
      { correlationId },
    );
  } catch (err) {
    return apiError(err, correlationId);
  }
}
