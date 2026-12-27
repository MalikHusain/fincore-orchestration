import { config } from 'dotenv';
config({ path: '.env.local' });
config({ path: '.env' });

import { dispatchPendingOutboxEvents } from '../services/outbox-webhooks';
import { getPool } from '../db';

async function runOnce() {
  const results = await dispatchPendingOutboxEvents({ limit: 50 });
  if (results.length > 0) {
    console.log('[FINCORE OUTBOX WORKER] Dispatched:', results);
  }
}

async function main() {
  console.log('[FINCORE OUTBOX WORKER] Starting local development polling loop...');
  await runOnce();
  const interval = setInterval(() => {
    void runOnce().catch((err) => console.error('[FINCORE OUTBOX WORKER] Error:', err));
  }, 5000);

  process.on('SIGINT', async () => {
    clearInterval(interval);
    await getPool().end();
    process.exit(0);
  });
}

void main();
