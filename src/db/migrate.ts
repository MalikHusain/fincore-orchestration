import { config } from 'dotenv';
config({ path: '.env.local' });
config({ path: '.env' });

import { ensureLedgerImmutabilityTriggers } from './constraints';
import { getPool } from './index';

async function main() {
  console.log('[FINCORE] Applying ledger immutability database triggers...');
  await ensureLedgerImmutabilityTriggers();
  console.log('[FINCORE] Database constraints and triggers verified.');
  await getPool().end();
}

main().catch((err) => {
  console.error('[FINCORE] Migration constraint setup failed:', err);
  process.exit(1);
});
