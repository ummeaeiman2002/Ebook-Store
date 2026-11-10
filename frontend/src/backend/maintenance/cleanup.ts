import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { logError } from '@/backend/lib/logger';

const DAY_MS = 24 * 60 * 60 * 1000;

export function retentionCutoff(
  now: Date,
  retentionDays: number,
): string {
  return new Date(now.getTime() - retentionDays * DAY_MS).toISOString();
}

export type CleanupResult =
  | {
      status: 'ok';
      downloadLinksDeleted: number;
      webhookEventsDeleted: number;
      downloadLinkCutoff: string;
      webhookEventCutoff: string;
    }
  | { status: 'error'; reason: string };

export async function cleanupExpiredRecords(
  supabase: SupabaseClient,
  args: {
    now?: Date;
    downloadLinkRetentionDays: number;
    webhookEventRetentionDays: number;
  },
): Promise<CleanupResult> {
  const now = args.now ?? new Date();
  const downloadLinkCutoff = retentionCutoff(
    now,
    args.downloadLinkRetentionDays,
  );
  const webhookEventCutoff = retentionCutoff(
    now,
    args.webhookEventRetentionDays,
  );

  const [links, events] = await Promise.all([
    supabase
      .from('download_links')
      .delete({ count: 'exact' })
      .lt('expires_at', downloadLinkCutoff),
    supabase
      .from('payment_webhook_events')
      .delete({ count: 'exact' })
      .lt('created_at', webhookEventCutoff),
  ]);

  if (links.error) {
    logError('Cleanup: download link retention failed', {
      code: links.error.code,
    });
    return { status: 'error', reason: 'download link cleanup failed' };
  }

  if (events.error) {
    logError('Cleanup: webhook event retention failed', {
      code: events.error.code,
    });
    return { status: 'error', reason: 'webhook event cleanup failed' };
  }

  return {
    status: 'ok',
    downloadLinksDeleted: links.count ?? 0,
    webhookEventsDeleted: events.count ?? 0,
    downloadLinkCutoff,
    webhookEventCutoff,
  };
}
