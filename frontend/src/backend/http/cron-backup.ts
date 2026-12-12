import { NextResponse } from 'next/server';

import { runScheduledBackup } from '@/backend/backup/service';
import { getBackupConfig } from '@/backend/config/env';
import { logError } from '@/backend/lib/logger';
import { isAuthorizedCronRequest } from '@/backend/maintenance/auth';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

function json(
  body: Record<string, unknown>,
  status: number,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

/**
 * Daily automated backup: POST /api/cron/backup with
 * `Authorization: Bearer <BACKUP_CRON_SECRET>` (falls back to the shared
 * CRON_SECRET used by the cleanup cron). Generates the same encrypted
 * backup as the admin download and stores it in the private `backups`
 * bucket, keeping 14 days. Wrong/missing secret is a generic 401.
 */
export async function POST(request: Request): Promise<NextResponse> {
  const { passphrase, cronSecret } = getBackupConfig();

  if (!cronSecret || !passphrase) {
    return json({ error: 'Backup is not configured.' }, 503);
  }

  if (!isAuthorizedCronRequest(request.headers, cronSecret)) {
    return json({ error: 'Unauthorized' }, 401);
  }

  // One scheduled run per day is expected; allow a few manual retries.
  const limit = rateLimit('cron:backup', 6, 24 * 60 * 60 * 1000);
  if (!limit.ok) {
    return json({ error: 'Too many backup runs.' }, 429);
  }

  const supabase = createSupabaseServiceRoleClient();
  if (!supabase) {
    return json({ error: 'Store is not configured.' }, 503);
  }

  try {
    const result = await runScheduledBackup(supabase, passphrase);
    return json(
      {
        ok: true,
        filename: result.filename,
        sizeBytes: result.sizeBytes,
        filesIncluded: result.filesIncluded,
        deletedExpired: result.deletedExpired,
      },
      200,
    );
  } catch {
    logError('Scheduled backup failed', {});
    return json({ error: 'Backup failed.' }, 500);
  }
}
