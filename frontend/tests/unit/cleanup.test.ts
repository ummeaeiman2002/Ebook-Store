import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import { cleanupExpiredRecords, retentionCutoff } from '@/backend/maintenance/cleanup';

type DeleteOutcome = { count: number | null; error: { code: string } | null };

type RecordedDelete = {
  table: string;
  column: string;
  value: string;
};

function fakeCleanupSupabase(outcomes: Record<string, DeleteOutcome>) {
  const deletes: RecordedDelete[] = [];

  const client = {
    from(table: string) {
      const builder = {
        delete() {
          return builder;
        },
        lt(column: string, value: string) {
          deletes.push({ table, column, value });
          return Promise.resolve(outcomes[table] ?? { count: 0, error: null });
        },
      };

      return builder;
    },
  };

  return { client: client as unknown as SupabaseClient, deletes };
}

describe('retentionCutoff', () => {
  it('returns an ISO timestamp the configured number of days in the past', () => {
    const now = new Date('2026-11-10T12:00:00.000Z');

    expect(retentionCutoff(now, 7)).toBe('2026-11-03T12:00:00.000Z');
    expect(retentionCutoff(now, 90)).toBe('2026-08-12T12:00:00.000Z');
  });
});

describe('cleanupExpiredRecords', () => {
  const args = {
    now: new Date('2026-11-10T12:00:00.000Z'),
    downloadLinkRetentionDays: 7,
    webhookEventRetentionDays: 90,
  };

  it('deletes expired links and webhook events with the retention cutoffs', async () => {
    const { client, deletes } = fakeCleanupSupabase({
      download_links: { count: 3, error: null },
      payment_webhook_events: { count: 5, error: null },
    });

    const result = await cleanupExpiredRecords(client, args);

    expect(result).toEqual({
      status: 'ok',
      downloadLinksDeleted: 3,
      webhookEventsDeleted: 5,
      downloadLinkCutoff: '2026-11-03T12:00:00.000Z',
      webhookEventCutoff: '2026-08-12T12:00:00.000Z',
    });

    expect(deletes).toEqual([
      {
        table: 'download_links',
        column: 'expires_at',
        value: '2026-11-03T12:00:00.000Z',
      },
      {
        table: 'payment_webhook_events',
        column: 'created_at',
        value: '2026-08-12T12:00:00.000Z',
      },
    ]);
  });

  it('reports an error when the download link deletion fails', async () => {
    const { client } = fakeCleanupSupabase({
      download_links: { count: null, error: { code: '42501' } },
      payment_webhook_events: { count: 0, error: null },
    });

    const result = await cleanupExpiredRecords(client, args);

    expect(result).toEqual({
      status: 'error',
      reason: 'download link cleanup failed',
    });
  });

  it('reports an error when the webhook event deletion fails', async () => {
    const { client } = fakeCleanupSupabase({
      download_links: { count: 0, error: null },
      payment_webhook_events: { count: null, error: { code: '42501' } },
    });

    const result = await cleanupExpiredRecords(client, args);

    expect(result).toEqual({
      status: 'error',
      reason: 'webhook event cleanup failed',
    });
  });
});
