import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanupExpiredRecords } from '@/backend/maintenance/cleanup';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import { GET } from '@/backend/http/cron-cleanup';

vi.mock('@/backend/supabase/service-role', () => ({
  createSupabaseServiceRoleClient: vi.fn(),
}));

vi.mock('@/backend/maintenance/cleanup', () => ({
  cleanupExpiredRecords: vi.fn(),
}));

const SECRET = 'test-cron-secret';

function requestWith(headers: Record<string, string> = {}): Request {
  return new Request('https://example.com/api/cron/cleanup', { headers });
}

const originalEnv = { ...process.env };

beforeEach(() => {
  delete process.env.CRON_SECRET;
  delete process.env.CLEANUP_DOWNLOAD_LINK_RETENTION_DAYS;
  delete process.env.CLEANUP_WEBHOOK_EVENT_RETENTION_DAYS;
});

afterEach(() => {
  for (const key of Object.keys(originalEnv)) {
    process.env[key] = originalEnv[key];
  }
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) {
      delete process.env[key];
    }
  }
  vi.mocked(createSupabaseServiceRoleClient).mockReset();
  vi.mocked(cleanupExpiredRecords).mockReset();
});

describe('GET /api/cron/cleanup', () => {
  it('returns 503 when maintenance is not configured', async () => {
    const response = await GET(requestWith());

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: 'Maintenance is not configured.',
    });
    expect(cleanupExpiredRecords).not.toHaveBeenCalled();
  });

  it('returns 401 without a valid bearer secret', async () => {
    process.env.CRON_SECRET = SECRET;

    const missing = await GET(requestWith());
    expect(missing.status).toBe(401);

    const wrong = await GET(
      requestWith({ authorization: 'Bearer not-the-secret' }),
    );
    expect(wrong.status).toBe(401);

    expect(cleanupExpiredRecords).not.toHaveBeenCalled();
  });

  it('returns 503 when Supabase is not configured', async () => {
    process.env.CRON_SECRET = SECRET;
    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue(null);

    const response = await GET(
      requestWith({ authorization: `Bearer ${SECRET}` }),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: 'Store is not configured.',
    });
    expect(cleanupExpiredRecords).not.toHaveBeenCalled();
  });

  it('runs cleanup and reports deletion counts', async () => {
    process.env.CRON_SECRET = SECRET;
    process.env.CLEANUP_DOWNLOAD_LINK_RETENTION_DAYS = '14';
    process.env.CLEANUP_WEBHOOK_EVENT_RETENTION_DAYS = '60';

    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue({} as never);
    vi.mocked(cleanupExpiredRecords).mockResolvedValue({
      status: 'ok',
      downloadLinksDeleted: 4,
      webhookEventsDeleted: 9,
      downloadLinkCutoff: 'cutoff-a',
      webhookEventCutoff: 'cutoff-b',
    });

    const response = await GET(
      requestWith({ authorization: `Bearer ${SECRET}` }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      downloadLinksDeleted: 4,
      webhookEventsDeleted: 9,
    });
    expect(cleanupExpiredRecords).toHaveBeenCalledWith(expect.anything(), {
      downloadLinkRetentionDays: 14,
      webhookEventRetentionDays: 60,
    });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('returns 500 when cleanup fails', async () => {
    process.env.CRON_SECRET = SECRET;

    vi.mocked(createSupabaseServiceRoleClient).mockReturnValue({} as never);
    vi.mocked(cleanupExpiredRecords).mockResolvedValue({
      status: 'error',
      reason: 'download link cleanup failed',
    });

    const response = await GET(
      requestWith({ authorization: `Bearer ${SECRET}` }),
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'Cleanup failed.' });
  });
});
