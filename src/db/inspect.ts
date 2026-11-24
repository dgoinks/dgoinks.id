import 'dotenv/config';
import { getTursoConfigStatus, inspectExistingDatabase } from './client';

async function main() {
  const status = getTursoConfigStatus();
  console.log('=== DGOINKS Turso Database Inspection ===');
  console.log('Configured:', status.configured);
  console.log('Status:', status.message);

  if (!status.configured) {
    process.exitCode = 1;
    return;
  }

  const report = await inspectExistingDatabase();
  console.log('Connected:', report.connected);
  if (report.error) {
    console.error('Error:', report.error);
    process.exitCode = 1;
    return;
  }

  console.log(`Existing tables (${report.tables.length}):`);
  for (const table of report.tables) {
    console.log(`- ${table.name} (${table.rowCount} rows)`);
    for (const col of table.columns) {
      console.log(
        `    * ${col.name}: ${col.type || 'ANY'}${col.pk ? ' PRIMARY KEY' : ''}${col.notnull ? ' NOT NULL' : ''}`
      );
    }
    if (table.foreignKeys.length > 0) {
      for (const fk of table.foreignKeys) {
        console.log(`    -> FK ${fk.from} REFERENCES ${fk.table}(${fk.to})`);
      }
    }
  }

  console.log('Missing Stage-1 tables:', report.missingStage1Tables.length > 0 ? report.missingStage1Tables.join(', ') : 'None');
}

main().catch((err) => {
  console.error('Inspection failed:', err);
  process.exitCode = 1;
});
