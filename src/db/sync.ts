import 'dotenv/config';
import { bootstrapTursoDatabase } from './bootstrap';

async function main() {
  console.log('=== DGOINKS Turso Auto-Sync ===');
  const result = await bootstrapTursoDatabase();
  console.log('Configured:', result.configured);
  console.log('Connected:', result.connected);
  console.log('Synced:', result.synced);
  console.log('Statements executed:', result.statementsExecuted);
  console.log('Roles seeded:', result.rolesSeeded);
  console.log('Tables:', result.existingTables.join(', ') || 'None');
  console.log('Message:', result.message);

  if (!result.configured || !result.connected) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exitCode = 1;
});
