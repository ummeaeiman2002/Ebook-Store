import { NextResponse } from 'next/server';

import { recordAdminAudit } from '@/backend/audit/service';
import { checkAdminApi } from '@/backend/auth/admin';
import {
  generateEncryptedBackup,
  recordBackupRun,
} from '@/backend/backup/service';
import { getBackupConfig } from '@/backend/config/env';
import { isCrossOriginRequest } from '@/backend/http/origin';
import { logError } from '@/backend/lib/logger';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

function jsonError(error: string, status: number): NextResponse {
  return NextResponse.json(
    { error },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

/**
 * Admin-only encrypted backup download. There is deliberately NO
 * plaintext path: without a usable BACKUP_PASSPHRASE this returns 503.
 * Every successful download is audit-logged (counts/sizes only, no PII).
 */
export async function POST(request: Request): Promise<NextResponse> {
  if (isCrossOriginRequest(request)) {
    return jsonError('Forbidden', 403);
  }

  const auth = await checkAdminApi();
  if (!auth.ok) {
    return jsonError('Unauthorized', auth.status);
  }

  const limit = rateLimit(`admin:backup:${auth.user.id}`, 5, 60 * 60 * 1000);
  if (!limit.ok) {
    return jsonError('Too many backup downloads. Please wait.', 429);
  }

  const { passphrase } = getBackupConfig();
  if (!passphrase) {
    return jsonError(
      'Backup is not configured: set BACKUP_PASSPHRASE (16+ characters) in hosting settings.',
      503,
    );
  }

  const supabase = createSupabaseServiceRoleClient();
  const client = await createSupabaseServerClient();
  if (!supabase || !client) {
    return jsonError('Store is not configured.', 503);
  }

  let backup;
  try {
    backup = await generateEncryptedBackup(supabase, passphrase, 'admin-download');
  } catch {
    logError('Admin backup generation failed', {});
    return jsonError('Backup failed. Please try again.', 500);
  }

  await recordAdminAudit({
    client,
    serviceClient: supabase,
    adminUserId: auth.user.id,
    action: 'backup_download',
    entityType: 'backup',
    entityId: backup.runId,
    metadata: {
      filename: backup.filename,
      sizeBytes: backup.bytes.length,
      filesIncluded: backup.filesIncluded,
      storageFiles: backup.storageFiles,
      tableCounts: backup.tableCounts,
    },
  });
  await recordBackupRun(supabase, {
    runId: backup.runId,
    source: 'admin-download',
    filename: backup.filename,
    sizeBytes: backup.bytes.length,
    filesIncluded: backup.filesIncluded,
    adminUserId: auth.user.id,
  });

  return new NextResponse(new Uint8Array(backup.bytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${backup.filename}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
