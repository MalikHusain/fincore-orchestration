import { Receiver } from '@upstash/qstash';
import { apiError, apiSuccess, AppError } from '@/lib/errors';
import { dispatchPendingOutboxEvents } from '@/services/outbox-webhooks';

export async function POST(req: Request) {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  try {
    const rawBody = await req.text();
    const qstashSig = req.headers.get('upstash-signature');
    const workerSecret = req.headers.get('x-internal-worker-secret');
    const expectedWorkerSecret = process.env.INTERNAL_WORKER_SECRET?.trim();

    let authorized = false;

    if (
      qstashSig &&
      process.env.QSTASH_CURRENT_SIGNING_KEY &&
      process.env.QSTASH_NEXT_SIGNING_KEY
    ) {
      const receiver = new Receiver({
        currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY,
        nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY,
      });
      authorized = await receiver.verify({ signature: qstashSig, body: rawBody });
    } else if (expectedWorkerSecret && workerSecret === expectedWorkerSecret) {
      authorized = true;
    }

    if (!authorized) {
      throw new AppError(401, 'UNAUTHORIZED_WORKER', 'Invalid worker or QStash signature');
    }

    let outboxId: string | undefined;
    if (rawBody) {
      try {
        const parsed = JSON.parse(rawBody) as { outboxId?: string };
        outboxId = parsed.outboxId;
      } catch {
        // Ignore empty/non-JSON payload and drain due batch
      }
    }

    const dispatched = await dispatchPendingOutboxEvents({ outboxId, correlationId });
    return apiSuccess({ dispatched }, { correlationId });
  } catch (err) {
    return apiError(err, correlationId);
  }
}
