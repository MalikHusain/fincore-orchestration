import { z } from 'zod';
import { eq, desc } from 'drizzle-orm';
import { getDb, schema } from '@/db';
import { requireAuth } from '@/lib/auth';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { recordAuditLog } from '@/lib/audit';

export const dynamic = 'force-dynamic';

const updateProviderSchema = z.object({
  providerId: z.enum(['provider_alpha', 'provider_beta', 'provider_gamma']),
  defaultOutcome: z.enum(['SUCCEEDED', 'FAILED', 'TIMEOUT', 'UNAVAILABLE']),
  simulatedLatencyMs: z.number().int().min(0).max(1500),
  failureRateBps: z.number().int().min(0).max(10000),
  isEnabled: z.boolean(),
});

export async function GET(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    await requireAuth(req);
    const db = getDb();

    const [providers, customers, users] = await Promise.all([
      db
        .select({
          id: schema.providers.id,
          name: schema.providers.name,
          code: schema.providers.code,
          adapterType: schema.providers.adapterType,
          defaultOutcome: schema.providers.defaultOutcome,
          simulatedLatencyMs: schema.providers.simulatedLatencyMs,
          failureRateBps: schema.providers.failureRateBps,
          webhookDelayMs: schema.providers.webhookDelayMs,
          duplicateWebhookRateBps: schema.providers.duplicateWebhookRateBps,
          isEnabled: schema.providers.isEnabled,
          updatedAt: schema.providers.updatedAt,
        })
        .from(schema.providers)
        .orderBy(schema.providers.code),
      db.select().from(schema.customers).orderBy(schema.customers.name),
      db
        .select({
          id: schema.users.id,
          email: schema.users.email,
          name: schema.users.name,
          role: schema.users.role,
          isActive: schema.users.isActive,
          createdAt: schema.users.createdAt,
        })
        .from(schema.users)
        .orderBy(desc(schema.users.createdAt)),
    ]);

    return apiSuccess({ providers, customers, users }, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}

export async function PATCH(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const user = await requireAuth(req, ['ADMIN']);
    const body = await req.json();
    const parsed = updateProviderSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Invalid provider configuration', parsed.error.flatten());
    }

    const db = getDb();
    const [updated] = await db
      .update(schema.providers)
      .set({
        defaultOutcome: parsed.data.defaultOutcome,
        simulatedLatencyMs: parsed.data.simulatedLatencyMs,
        failureRateBps: parsed.data.failureRateBps,
        isEnabled: parsed.data.isEnabled,
        updatedAt: new Date(),
      })
      .where(eq(schema.providers.id, parsed.data.providerId))
      .returning({
        id: schema.providers.id,
        name: schema.providers.name,
        code: schema.providers.code,
        defaultOutcome: schema.providers.defaultOutcome,
        simulatedLatencyMs: schema.providers.simulatedLatencyMs,
        failureRateBps: schema.providers.failureRateBps,
        isEnabled: schema.providers.isEnabled,
        updatedAt: schema.providers.updatedAt,
      });

    if (!updated) {
      throw new AppError(404, 'PROVIDER_NOT_FOUND', 'Provider not found');
    }

    await recordAuditLog({
      actor: user,
      action: 'settings.provider_updated',
      resourceType: 'provider',
      resourceId: updated.id,
      correlationId,
      details: parsed.data,
    });

    return apiSuccess({ provider: updated }, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
