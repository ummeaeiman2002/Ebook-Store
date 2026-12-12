#!/usr/bin/env node
// Verify an encrypted backup file WITHOUT restoring it:
// decrypts, checks every table's row count + SHA-256 checksum, and
// lists the storage manifest. A wrong passphrase or any tampering
// makes this fail.
//
// Usage:
//   BACKUP_PASSPHRASE='...' node scripts/verify-backup.mjs <backup.enc>
// (or run without the env var and type the passphrase when asked)
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

import { openBackup } from '../src/backend/backup/backup-format.mjs';

async function passphraseFromEnvOrPrompt() {
  if (process.env.BACKUP_PASSPHRASE) return process.env.BACKUP_PASSPHRASE;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const answer = await new Promise((resolve) =>
    rl.question('Backup passphrase: ', resolve),
  );
  rl.close();
  return answer;
}

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/verify-backup.mjs <backup.enc>');
  process.exit(2);
}

const passphrase = await passphraseFromEnvOrPrompt();
let opened;
try {
  opened = openBackup(await readFile(file), passphrase);
} catch (error) {
  console.error(`VERIFY FAILED: ${error.message}`);
  process.exit(1);
}

const { doc, files, verification } = opened;
console.log(`Backup created: ${doc.createdAt} (source: ${doc.source})`);
for (const table of verification.tables) {
  console.log(
    `  ${table.name.padEnd(28)} ${String(table.count).padStart(6)} rows  checksum ${table.checksumOk ? 'OK' : 'MISMATCH'}`,
  );
}
console.log(
  `Storage: ${doc.storage.manifest.length} files in manifest, ` +
    `${(doc.storage.totalBytes / 1024 / 1024).toFixed(1)} MB total, ` +
    (doc.storage.filesIncluded
      ? `${files.length} files embedded in this backup.`
      : 'files NOT embedded (manifest only).'),
);
if (doc.storage.note) console.log(`Note: ${doc.storage.note}`);

if (!verification.ok) {
  console.error('VERIFY FAILED:');
  for (const problem of verification.problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log('VERIFY OK: passphrase correct, all checksums match.');
