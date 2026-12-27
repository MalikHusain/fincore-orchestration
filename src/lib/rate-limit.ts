import { Redis } from '@upstash/redis';
import { Ratelimit } from '@upstash/ratelimit';
import { AppError } from './errors';

interface LocalBucket {
  count: number;
  resetAt: number;
}

const localStore = new Map<string, LocalBucket>();

let _ratelimit: Ratelimit | null = null;
let _redisInitialized = false;

function getUpstashRatelimiter(): Ratelimit | null {
  if (_redisInitialized) return _ratelimit;
  _redisInitialized = true;

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    return null;
  }

  const redis = new Redis({ url, token });
  _ratelimit = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(60, '60 s'),
    analytics: false,
    prefix: 'fincore:ratelimit',
  });
  return _ratelimit;
}

export async function enforceRateLimit(
  identifier: string,
  options?: { limit?: number; windowMs?: number },
): Promise<{ remaining: number; mode: 'upstash-redis' | 'memory-fallback' }> {
  const upstash = getUpstashRatelimiter();
  if (upstash) {
    try {
      const result = await upstash.limit(identifier);
      if (!result.success) {
        throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Please slow down and retry.', {
          reset: result.reset,
        });
      }
      return { remaining: result.remaining, mode: 'upstash-redis' };
    } catch (err) {
      if (err instanceof AppError) throw err;
      // Redis unavailability must never break core payment endpoints
      console.warn('[FINCORE] Upstash Redis rate limit fallback triggered:', err);
    }
  }

  const limit = options?.limit ?? 120;
  const windowMs = options?.windowMs ?? 60_000;
  const now = Date.now();
  const existing = localStore.get(identifier);

  if (!existing || existing.resetAt <= now) {
    localStore.set(identifier, { count: 1, resetAt: now + windowMs });
    return { remaining: limit - 1, mode: 'memory-fallback' };
  }

  if (existing.count >= limit) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many requests. Please wait before retrying.', {
      retryAfterMs: existing.resetAt - now,
    });
  }

  existing.count += 1;
  return { remaining: limit - existing.count, mode: 'memory-fallback' };
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return req.headers.get('x-real-ip') || '127.0.0.1';
}
