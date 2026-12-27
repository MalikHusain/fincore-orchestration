import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { eq } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import { AppError } from './errors';

export type UserRole = 'ADMIN' | 'OPERATOR' | 'FINANCE' | 'VIEWER';

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export const SESSION_COOKIE_NAME = 'fincore_session';

function getJwtSecret(): Uint8Array {
  const secret = (
    process.env.AUTH_SECRET || 'fincore-dev-fallback-secret-change-in-prod-32chars'
  ).trim();
  return new TextEncoder().encode(secret);
}

export async function createSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('24h')
    .sign(getJwtSecret());
}

export async function verifySessionToken(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (!payload.sub || typeof payload.email !== 'string' || typeof payload.role !== 'string') {
      return null;
    }
    return {
      id: payload.sub,
      email: payload.email,
      name: typeof payload.name === 'string' ? payload.name : payload.email,
      role: payload.role as UserRole,
    };
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export async function setSessionCookie(user: SessionUser): Promise<void> {
  const token = await createSessionToken(user);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

/**
 * Authenticates the request using the session cookie (or optional Bearer token in API tests),
 * verifies the user is still active in Postgres, and enforces RBAC role requirements.
 */
export async function requireAuth(
  req?: Request,
  allowedRoles?: UserRole[],
): Promise<SessionUser> {
  let sessionUser: SessionUser | null = null;

  if (req) {
    const authHeader = req.headers.get('authorization');
    if (authHeader?.startsWith('Bearer ')) {
      sessionUser = await verifySessionToken(authHeader.slice(7).trim());
    }
  }

  if (!sessionUser) {
    sessionUser = await getSessionUser();
  }

  if (!sessionUser) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required. Please sign in.');
  }

  // Re-verify active status and current role against DB
  const db = getDb();
  const [dbUser] = await db
    .select({
      id: schema.users.id,
      email: schema.users.email,
      name: schema.users.name,
      role: schema.users.role,
      isActive: schema.users.isActive,
    })
    .from(schema.users)
    .where(eq(schema.users.id, sessionUser.id))
    .limit(1);

  if (!dbUser || !dbUser.isActive) {
    throw new AppError(401, 'UNAUTHORIZED', 'Account is inactive or no longer exists');
  }

  const verifiedUser: SessionUser = {
    id: dbUser.id,
    email: dbUser.email,
    name: dbUser.name,
    role: dbUser.role,
  };

  if (allowedRoles && !allowedRoles.includes(verifiedUser.role)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      `Role ${verifiedUser.role} does not have permission for this operation. Required: ${allowedRoles.join(', ')}`,
    );
  }

  return verifiedUser;
}

export const ROLE_CAPABILITIES: Record<UserRole, string[]> = {
  ADMIN: [
    'payments:read',
    'payments:write',
    'refunds:write',
    'ledger:read',
    'ledger:compensate',
    'webhooks:replay',
    'reconciliation:run',
    'reconciliation:resolve',
    'simulator:run',
    'settings:write',
  ],
  OPERATOR: [
    'payments:read',
    'payments:write',
    'refunds:write',
    'ledger:read',
    'webhooks:replay',
    'reconciliation:run',
    'simulator:run',
  ],
  FINANCE: [
    'payments:read',
    'refunds:write',
    'ledger:read',
    'ledger:compensate',
    'reconciliation:run',
    'reconciliation:resolve',
  ],
  VIEWER: ['payments:read', 'ledger:read'],
};
