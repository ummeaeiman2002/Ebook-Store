#!/usr/bin/env node
// Restore an encrypted backup into a Supabase project.
//
// DRY RUN by default: decrypts, verifies checksums, and prints exactly
// what would be imported. Nothing is written until you add --apply.
//
// Full restore steps (also in README > Backups):
//   1. Create a FRESH Supabase project.
//   2. Apply migrations 0001..0022 (supabase/migrations) in order.
//   3. Create the admin auth user manually (Auth > Users) and add the
//      new user id to admin_users. Auth passwords are NOT in backups.
//   4. Run this script with --apply against the new project.
//   5. Point hosting env vars at the new project and redeploy.
//
// Usage:
//   BACKUP_PASSPHRASE='...' \
//   NEXT_PUBLIC_SUPABASE_URL='https://<ref>.supabase.co' \
//   SUPABASE_SERVICE_ROLE_KEY='...' \
//   node scripts/restore-backup.mjs <backup.enc> [--apply]
//
// The service-role key is read from the environment only; never paste
// it into chat or commit it.
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

import { createClient } from '@supabase/supabase-js';

import {
  BACKUP_TABLES,
  openBackup,
} from '../src/backend/backup/backup-format.mjs';

const PRIMARY_KEYS = {
  admin_users: 'user_id',
  bundle_ebooks: 'bundle_id,ebook_id',
  payment_webhook_events: 'webhook_id',
};

const CONTENT_TYPES = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

async function passphraseFromEnvOrPrompt() {
  if (process.env.BACKUP_PASSPHRASE) return process.env.BACKUP_PASSPHRASE;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const answer = await new Promise((resolve) =>
    rl.question('Backup passphrase: ', resolve),
  );
  rl.close();
  return answer;
}

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const file = args.find((arg) => !arg.startsWith('--'));
if (!file) {
  console.error(
    'Usage: node scripts/restore-backup.mjs <backup.enc> [--apply]',
  );
  process.exit(2);
}

const passphrase = await passphraseFromEnvOrPrompt();
let opened;
try {
  opened = openBackup(await readFile(file), passphrase);
} catch (error) {
  console.error(`RESTORE ABORTED: ${error.message}`);
  process.exit(1);
}
const { doc, files, verification } = opened;
if (!verification.ok) {
  console.error('RESTORE ABORTED: backup verification failed:');
  for (const problem of verification.problems) console.error(`  - ${problem}`);
  process.exit(1);
}

console.log(`Backup created: ${doc.createdAt} (source: ${doc.source})`);
for (const table of verification.tables) {
  console.log(`  ${table.name.padEnd(28)} ${table.count} rows`);
}
console.log(
  doc.storage.filesIncluded
    ? `Storage: ${files.length} embedded files will be re-uploaded.`
    : `Storage: manifest only (${doc.storage.manifest.length} files). ` +
        'Re-upload bucket files separately; the manifest lists bucket/path/size.',
);

if (!apply) {
  console.log(
    '\nDRY RUN: nothing written. Re-run with --apply to restore into ' +
      'the project named by NEXT_PUBLIC_SUPABASE_URL.',
  );
  process.exit(0);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceRoleKey) {
  console.error(
    'Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the TARGET project.',
  );
  process.exit(2);
}
const supabase = createClient(url, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// admin_users / audit rows reference auth.users, which are not in the
// backup. Keep only ids that exist in the target project; null the rest.
const existingAuthIds = new Set();
for (let page = 1; ; page += 1) {
  const { data, error } = await supabase.auth.admin.listUsers({
    page,
    perPage: 1000,
  });
  if (error) {
    console.error(`Could not list auth users: ${error.message}`);
    process.exit(1);
  }
  for (const user of data.users) existingAuthIds.add(user.id);
  if (data.users.length < 1000) break;
}

for (const table of BACKUP_TABLES) {
  let rows = doc.tables[table].rows;
  if (table === 'admin_users') {
    const kept = rows.filter((row) => existingAuthIds.has(row.user_id));
    if (kept.length < rows.length) {
      console.log(
        `  admin_users: skipping ${rows.length - kept.length} row(s) whose auth user does not exist in the target project (recreate the admin manually, then insert into admin_users).`,
      );
    }
    rows = kept;
  }
  if (table === 'admin_audit_logs') {
    rows = rows.map((row) =>
      row.admin_user_id && !existingAuthIds.has(row.admin_user_id)
        ? { ...row, admin_user_id: null }
        : row,
    );
  }
  const onConflict = PRIMARY_KEYS[table] ?? 'id';
  for (let i = 0; i < rows.length; i += 500) {
    const batch = rows.slice(i, i + 500);
    const { error } = await supabase
      .from(table)
      .upsert(batch, { onConflict });
    if (error) {
      console.error(`Import failed at ${table} row ${i}: ${error.message}`);
      process.exit(1);
    }
  }
  console.log(`  ${table}: imported ${rows.length} rows`);
}

for (const entry of files) {
  // files/<bucket>/<path...>
  const rest = entry.name.slice('files/'.length);
  const slash = rest.indexOf('/');
  const bucket = rest.slice(0, slash);
  const path = rest.slice(slash + 1);
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const { error } = await supabase.storage.from(bucket).upload(path, entry.data, {
    upsert: true,
    contentType: CONTENT_TYPES[ext] ?? 'application/octet-stream',
  });
  if (error) {
    console.error(`Storage upload failed ${bucket}/${path}: ${error.message}`);
    process.exit(1);
  }
}
if (files.length > 0) console.log(`Storage: uploaded ${files.length} files.`);

console.log(
  '\nRESTORE COMPLETE. Next: confirm the admin user exists in admin_users, ' +
    'update hosting env vars to this project, redeploy, and place a test order.',
);
