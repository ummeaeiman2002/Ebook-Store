import 'server-only';

import { randomUUID } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  BACKUP_BUCKETS,
  BACKUP_TABLES,
  STORAGE_INCLUDE_CAP_BYTES,
  backupFilename,
  buildBackupDocument,
  buildZip,
  encryptBackup,
  expiredBackupNames,
  type BackupStorageManifestItem,
} from '@/backend/backup/backup-format.mjs';
import { logError, logInfo } from '@/backend/lib/logger';

export const BACKUPS_BUCKET = 'backups';

/** Stable pagination order per table (primary key column). */
const TABLE_ORDER_COLUMN: Record<string, string> = {
  admin_users: 'user_id',
  bundle_ebooks: 'bundle_id',
  payment_webhook_events: 'webhook_id',
};

const PAGE_SIZE = 1000;

async function fetchAllRows(
  supabase: SupabaseClient,
  table: string,
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  const orderColumn = TABLE_ORDER_COLUMN[table] ?? 'id';
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .order(orderColumn, { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      throw new Error(`Backup failed reading table ${table}: ${error.code}`);
    }
    rows.push(...((data ?? []) as Record<string, unknown>[]));
    if (!data || data.length < PAGE_SIZE) {
      return rows;
    }
  }
}

async function listBucketObjects(
  supabase: SupabaseClient,
  bucket: string,
  prefix = '',
): Promise<BackupStorageManifestItem[]> {
  const items: BackupStorageManifestItem[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .list(prefix, { limit: 1000, offset });
    if (error) {
      throw new Error(`Backup failed listing bucket ${bucket}`);
    }
    for (const entry of data ?? []) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null) {
        // Folder placeholder: recurse.
        items.push(...(await listBucketObjects(supabase, bucket, path)));
      } else {
        items.push({
          bucket,
          path,
          size: Number(entry.metadata?.size ?? 0),
        });
      }
    }
    if (!data || data.length < 1000) {
      return items;
    }
  }
}

export type GeneratedBackup = {
  runId: string;
  filename: string;
  bytes: Buffer;
  tableCounts: Record<string, number>;
  storageFiles: number;
  storageBytes: number;
  filesIncluded: boolean;
  note: string;
};

/**
 * Builds one encrypted backup: all critical tables (with counts and
 * SHA-256 checksums) plus a storage manifest, embedding the actual
 * storage files when their total size fits the cap. Throws on any read
 * failure: a partial backup must never look like a complete one.
 */
export async function generateEncryptedBackup(
  supabase: SupabaseClient,
  passphrase: string,
  source: 'admin-download' | 'cron',
): Promise<GeneratedBackup> {
  const tables: Record<string, Record<string, unknown>[]> = {};
  const tableCounts: Record<string, number> = {};
  for (const table of BACKUP_TABLES) {
    tables[table] = await fetchAllRows(supabase, table);
    tableCounts[table] = tables[table].length;
  }

  const manifest: BackupStorageManifestItem[] = [];
  for (const bucket of BACKUP_BUCKETS) {
    manifest.push(...(await listBucketObjects(supabase, bucket)));
  }
  const storageBytes = manifest.reduce((sum, item) => sum + item.size, 0);
  const filesIncluded = storageBytes <= STORAGE_INCLUDE_CAP_BYTES;
  const note = filesIncluded
    ? 'Storage files are embedded in this backup.'
    : `Storage files total ${(storageBytes / 1024 / 1024).toFixed(1)} MB, ` +
      `over the ${STORAGE_INCLUDE_CAP_BYTES / 1024 / 1024} MB embed cap, so ` +
      'this backup contains the storage manifest only (bucket, path, size). ' +
      'Download the bucket files separately from Supabase Dashboard > Storage.';

  const doc = buildBackupDocument({
    tables,
    storage: { manifest, filesIncluded, note },
    source,
  });

  const entries: { name: string; data: Buffer }[] = [
    { name: 'backup.json', data: Buffer.from(JSON.stringify(doc), 'utf8') },
  ];
  if (filesIncluded) {
    for (const item of manifest) {
      const { data, error } = await supabase.storage
        .from(item.bucket)
        .download(item.path);
      if (error || !data) {
        throw new Error(
          `Backup failed downloading storage file ${item.bucket}/${item.path}`,
        );
      }
      entries.push({
        name: `files/${item.bucket}/${item.path}`,
        data: Buffer.from(await data.arrayBuffer()),
      });
    }
  }

  const bytes = encryptBackup(buildZip(entries), passphrase);
  return {
    runId: randomUUID(),
    filename: backupFilename(),
    bytes,
    tableCounts,
    storageFiles: manifest.length,
    storageBytes,
    filesIncluded,
    note,
  };
}

/**
 * Records a backup run for the dashboard "last backup" display. Best
 * effort: if migration 0022 has not been applied yet the backup itself
 * still succeeds (the audit log remains the fallback record).
 */
export async function recordBackupRun(
  supabase: SupabaseClient,
  input: {
    runId: string;
    source: 'admin-download' | 'cron';
    filename: string;
    sizeBytes: number;
    filesIncluded: boolean;
    adminUserId?: string | null;
  },
): Promise<void> {
  const { error } = await supabase.from('backup_runs').insert({
    id: input.runId,
    source: input.source,
    filename: input.filename,
    size_bytes: input.sizeBytes,
    files_included: input.filesIncluded,
    admin_user_id: input.adminUserId ?? null,
  });
  if (error) {
    logError('Backup run record failed (migration 0022 applied?)', {
      code: error.code,
    });
  }
}

/** True when there is no backup or the last one is older than 7 days. */
export function isBackupStale(lastBackup: LastBackup): boolean {
  return (
    !lastBackup ||
    Date.now() - new Date(lastBackup.createdAt).getTime() >
      7 * 24 * 60 * 60 * 1000
  );
}

export type LastBackup = {
  createdAt: string;
  source: string;
  filename: string | null;
  sizeBytes: number | null;
  filesIncluded: boolean | null;
} | null;

export async function getLastBackup(
  supabase: SupabaseClient,
): Promise<LastBackup> {
  const { data, error } = await supabase
    .from('backup_runs')
    .select('created_at, source, filename, size_bytes, files_included')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!error && data) {
    return {
      createdAt: data.created_at as string,
      source: data.source as string,
      filename: (data.filename as string | null) ?? null,
      sizeBytes: (data.size_bytes as number | null) ?? null,
      filesIncluded: (data.files_included as boolean | null) ?? null,
    };
  }
  // Fallback before migration 0022: the audit log.
  const { data: audit } = await supabase
    .from('admin_audit_logs')
    .select('created_at, action')
    .in('action', ['backup_download', 'backup_cron'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (audit) {
    return {
      createdAt: audit.created_at as string,
      source: audit.action === 'backup_cron' ? 'cron' : 'admin-download',
      filename: null,
      sizeBytes: null,
      filesIncluded: null,
    };
  }
  return null;
}

/**
 * Daily cron body: generate, upload to the private `backups` bucket,
 * record the run, then delete backups older than the retention window.
 */
export async function runScheduledBackup(
  supabase: SupabaseClient,
  passphrase: string,
): Promise<{
  filename: string;
  sizeBytes: number;
  filesIncluded: boolean;
  deletedExpired: number;
}> {
  const backup = await generateEncryptedBackup(supabase, passphrase, 'cron');
  const objectPath = `daily/${backup.filename}`;
  const { error: uploadError } = await supabase.storage
    .from(BACKUPS_BUCKET)
    .upload(objectPath, backup.bytes, {
      contentType: 'application/octet-stream',
      upsert: true,
    });
  if (uploadError) {
    throw new Error('Backup upload to private bucket failed.');
  }
  await recordBackupRun(supabase, {
    runId: backup.runId,
    source: 'cron',
    filename: objectPath,
    sizeBytes: backup.bytes.length,
    filesIncluded: backup.filesIncluded,
  });

  let deletedExpired = 0;
  const { data: objects, error: listError } = await supabase.storage
    .from(BACKUPS_BUCKET)
    .list('daily', { limit: 1000 });
  if (!listError && objects) {
    const expired = expiredBackupNames(
      objects
        .filter((object) => object.id !== null)
        .map((object) => ({
          name: `daily/${object.name}`,
          createdAt: object.created_at ?? object.updated_at ?? '',
        })),
    );
    if (expired.length > 0) {
      const { error: removeError } = await supabase.storage
        .from(BACKUPS_BUCKET)
        .remove(expired);
      if (removeError) {
        logError('Expired backup cleanup failed', {});
      } else {
        deletedExpired = expired.length;
      }
    }
  }

  // No PII, no passphrase: counts and sizes only.
  logInfo('Scheduled backup stored', {
    sizeBytes: backup.bytes.length,
    filesIncluded: backup.filesIncluded,
    deletedExpired,
  });
  return {
    filename: objectPath,
    sizeBytes: backup.bytes.length,
    filesIncluded: backup.filesIncluded,
    deletedExpired,
  };
}
