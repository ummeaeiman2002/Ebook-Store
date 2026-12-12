import type { SupabaseClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { deriveLibraryItemState } from '@/backend/library/queries';
import { reissueLibraryDownload } from '@/backend/library/service';
import {
  emailsMatch,
  safeLibraryNextPath,
} from '@/backend/library/validation';

type Row = Record<string, unknown>;

/**
 * In-memory Supabase fake covering the query shapes the library
 * service, fulfillment, downloads, and audit fallback use.
 */
function fakeSupabase(tables: Record<string, Row[]>) {
  const store: Record<string, Row[]> = {};
  for (const [name, rows] of Object.entries(tables)) {
    store[name] = rows.map((row) => ({ ...row }));
  }
  let idCounter = 0;

  function rowsFor(name: string): Row[] {
    if (!store[name]) {
      store[name] = [];
    }
    return store[name];
  }

  const client = {
    from(name: string) {
      const rows = rowsFor(name);
      const filters: [string, unknown][] = [];
      let updateValues: Row | null = null;
      let inserted: Row[] | null = null;

      const matches = (row: Row) =>
        filters.every(([column, value]) =>
          Array.isArray(value)
            ? value.includes(row[column])
            : row[column] === value,
        );

      const builder = {
        select() {
          return builder;
        },
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return builder;
        },
        in(column: string, values: unknown[]) {
          filters.push([column, values]);
          return builder;
        },
        is(column: string, value: unknown) {
          filters.push([column, value]);
          return builder;
        },
        order() {
          return builder;
        },
        insert(values: Row | Row[]) {
          const list = Array.isArray(values) ? values : [values];
          inserted = list.map((value) => ({
            id: `${name}-${++idCounter}`,
            ...value,
          }));
          rows.push(...inserted);
          return builder;
        },
        update(values: Row) {
          updateValues = values;
          return builder;
        },
        async maybeSingle() {
          if (updateValues) {
            const row = rows.find(matches);
            if (!row) {
              return { data: null, error: null };
            }
            Object.assign(row, updateValues);
            return { data: { ...row }, error: null };
          }
          const row = rows.find(matches);
          return { data: row ? { ...row } : null, error: null };
        },
        async single() {
          if (inserted && inserted.length > 0) {
            return { data: { ...inserted[0] }, error: null };
          }
          const row = rows.find(matches);
          return { data: row ? { ...row } : null, error: null };
        },
        then(resolve: (value: { data: unknown; error: null }) => void) {
          if (updateValues) {
            for (const row of rows) {
              if (matches(row)) {
                Object.assign(row, updateValues);
              }
            }
            resolve({ data: null, error: null });
            return;
          }
          if (inserted) {
            resolve({ data: inserted.map((row) => ({ ...row })), error: null });
            return;
          }
          resolve({
            data: rows.filter(matches).map((row) => ({ ...row })),
            error: null,
          });
        },
      };

      return builder;
    },
  };

  return { client: client as unknown as SupabaseClient, store };
}

function sessionClientFake() {
  const rpcCalls: { name: string; args: Row }[] = [];
  const client = {
    // record_admin_audit is admin-gated, so a buyer's RPC fails and
    // the audit service falls back to a service-role insert.
    rpc: vi.fn(async (name: string, args: Row) => {
      rpcCalls.push({ name, args });
      return { data: null, error: { code: '42501' } };
    }),
  };
  return { client: client as unknown as SupabaseClient, rpcCalls };
}

const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const EBOOK_ID = '22222222-2222-4222-8222-222222222222';
const BUYER_ID = '33333333-3333-4333-8333-333333333333';
const PURCHASE_ID = '44444444-4444-4444-8444-444444444444';
const USER_ID = '55555555-5555-4555-8555-555555555555';

function libraryTables(overrides: {
  order?: Row;
  ebook?: Row;
  purchase?: Row;
} = {}) {
  return {
    orders: [
      {
        id: ORDER_ID,
        order_number: 'ES-ABCDEF0123456789',
        status: 'paid',
        ebook_id: EBOOK_ID,
        bundle_id: null,
        buyer_id: BUYER_ID,
        buyer_name_snapshot: 'Ayesha Khan',
        buyer_mobile_snapshot: '+923001234567',
        created_at: '2026-12-01T10:00:00.000Z',
        ...overrides.order,
      },
    ],
    buyers: [
      {
        id: BUYER_ID,
        name: 'Ayesha Khan',
        email: 'ayesha@example.com',
        mobile: '+923001234567',
      },
    ],
    ebooks: [
      {
        id: EBOOK_ID,
        title: 'Test Novel',
        pdf_path: 'ebooks/source.pdf',
        release_at: null,
        ...overrides.ebook,
      },
    ],
    order_items: [] as Row[],
    purchases: [
      {
        id: PURCHASE_ID,
        order_id: ORDER_ID,
        ebook_id: EBOOK_ID,
        buyer_id: BUYER_ID,
        pdf_path: 'purchases/test/watermarked.pdf',
        pdf_status: 'ready',
        watermark_acknowledged_at: '2026-12-01T11:00:00.000Z',
        download_issued_at: '2026-12-01T11:05:00.000Z',
        ...overrides.purchase,
      },
    ],
    download_links: [
      {
        id: 'link-old',
        purchase_id: PURCHASE_ID,
        token_hash: 'old-hash',
        expires_at: '2999-01-01T00:00:00.000Z',
        revoked_at: null,
      },
    ],
    admin_audit_logs: [],
  };
}

describe('safeLibraryNextPath', () => {
  it('allows library paths', () => {
    expect(safeLibraryNextPath('/library')).toBe('/library');
    expect(safeLibraryNextPath('/library/orders')).toBe('/library/orders');
    expect(safeLibraryNextPath('/library?tab=books')).toBe('/library?tab=books');
  });

  it('rejects off-site and non-library destinations', () => {
    expect(safeLibraryNextPath('https://evil.example/phish')).toBe('/library');
    expect(safeLibraryNextPath('//evil.example/phish')).toBe('/library');
    expect(safeLibraryNextPath('/admin/dashboard')).toBe('/library');
    expect(safeLibraryNextPath('/library/../admin')).toBe('/library');
    expect(safeLibraryNextPath('/library/%2e%2e/admin')).toBe('/library');
    expect(safeLibraryNextPath('/library\\@evil.example')).toBe('/library');
    expect(safeLibraryNextPath('')).toBe('/library');
    expect(safeLibraryNextPath(null)).toBe('/library');
    expect(safeLibraryNextPath(undefined)).toBe('/library');
  });

  it('never sends a signed-in buyer back to the login page', () => {
    expect(safeLibraryNextPath('/library/login')).toBe('/library');
    expect(safeLibraryNextPath('/library/login?error=link')).toBe('/library');
  });
});

describe('emailsMatch', () => {
  it('compares case-insensitively and ignores surrounding space', () => {
    expect(emailsMatch('Ayesha@Example.com', ' ayesha@example.com ')).toBe(true);
    expect(emailsMatch('ayesha@example.com', 'other@example.com')).toBe(false);
  });
});

describe('deriveLibraryItemState', () => {
  const now = Date.parse('2026-12-12T00:00:00.000Z');

  it('marks refunded orders revoked regardless of issuance', () => {
    expect(
      deriveLibraryItemState({
        orderStatus: 'refunded',
        releaseAt: null,
        downloadIssuedAt: '2026-12-01T00:00:00.000Z',
        now,
      }),
    ).toBe('refunded');
  });

  it('marks unpaid orders pending-payment', () => {
    expect(
      deriveLibraryItemState({
        orderStatus: 'pending_payment',
        releaseAt: null,
        downloadIssuedAt: null,
        now,
      }),
    ).toBe('pending-payment');
  });

  it('marks paid items prebooked until release, then ready/issued', () => {
    expect(
      deriveLibraryItemState({
        orderStatus: 'paid',
        releaseAt: '2027-01-01T00:00:00.000Z',
        downloadIssuedAt: null,
        now,
      }),
    ).toBe('prebooked');
    expect(
      deriveLibraryItemState({
        orderStatus: 'paid',
        releaseAt: '2026-12-01T00:00:00.000Z',
        downloadIssuedAt: null,
        now,
      }),
    ).toBe('ready');
    expect(
      deriveLibraryItemState({
        orderStatus: 'paid',
        releaseAt: null,
        downloadIssuedAt: '2026-12-02T00:00:00.000Z',
        now,
      }),
    ).toBe('issued');
  });
});

describe('reissueLibraryDownload', () => {
  it('revokes the old link, issues a fresh one, stamps issuance, and audits', async () => {
    const { client, store } = fakeSupabase(libraryTables());
    const session = sessionClientFake();

    const result = await reissueLibraryDownload({
      serviceClient: client,
      sessionClient: session.client,
      userId: USER_ID,
      sessionEmail: 'AYESHA@example.com',
      orderId: ORDER_ID,
      ebookId: EBOOK_ID,
    });

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.token).toBeTruthy();

    const oldLink = store.download_links.find((link) => link.id === 'link-old');
    expect(oldLink?.revoked_at).toBeTruthy();

    const newLinks = store.download_links.filter((link) => link.id !== 'link-old');
    expect(newLinks).toHaveLength(1);
    expect(newLinks[0].purchase_id).toBe(PURCHASE_ID);
    expect(newLinks[0].created_by).toBe(USER_ID);
    expect(newLinks[0].revoked_at).toBeUndefined();

    const purchase = store.purchases[0];
    expect(purchase.download_issued_at).toBeTruthy();
    expect(purchase.download_issued_at).not.toBe('2026-12-01T11:05:00.000Z');

    expect(session.rpcCalls).toHaveLength(1);
    expect(store.admin_audit_logs).toHaveLength(1);
    expect(store.admin_audit_logs[0].action).toBe('library.download_reissued');
    expect(store.admin_audit_logs[0].entity_type).toBe('purchase');
    expect(store.admin_audit_logs[0].entity_id).toBe(PURCHASE_ID);
    expect(store.admin_audit_logs[0].admin_user_id).toBe(USER_ID);
    expect(store.admin_audit_logs[0].metadata).toMatchObject({
      orderId: ORDER_ID,
      ebookId: EBOOK_ID,
    });
  });

  it("rejects another buyer's order without issuing anything", async () => {
    const { client, store } = fakeSupabase(libraryTables());
    const session = sessionClientFake();

    const result = await reissueLibraryDownload({
      serviceClient: client,
      sessionClient: session.client,
      userId: USER_ID,
      sessionEmail: 'stranger@example.com',
      orderId: ORDER_ID,
      ebookId: EBOOK_ID,
    });

    expect(result.status).toBe('not-found');
    expect(store.download_links).toHaveLength(1);
    expect(store.download_links[0].revoked_at).toBeNull();
    expect(store.admin_audit_logs).toHaveLength(0);
  });

  it('blocks refunded orders', async () => {
    const { client, store } = fakeSupabase(
      libraryTables({ order: { status: 'refunded' } }),
    );
    const session = sessionClientFake();

    const result = await reissueLibraryDownload({
      serviceClient: client,
      sessionClient: session.client,
      userId: USER_ID,
      sessionEmail: 'ayesha@example.com',
      orderId: ORDER_ID,
      ebookId: EBOOK_ID,
    });

    expect(result.status).toBe('refunded');
    expect(store.download_links).toHaveLength(1);
  });

  it('blocks pre-order items before release', async () => {
    const releaseAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const { client, store } = fakeSupabase(
      libraryTables({ ebook: { release_at: releaseAt } }),
    );
    const session = sessionClientFake();

    const result = await reissueLibraryDownload({
      serviceClient: client,
      sessionClient: session.client,
      userId: USER_ID,
      sessionEmail: 'ayesha@example.com',
      orderId: ORDER_ID,
      ebookId: EBOOK_ID,
    });

    expect(result.status).toBe('preorder-not-released');
    expect(store.download_links).toHaveLength(1);
    expect(store.download_links[0].revoked_at).toBeNull();
  });

  it('rejects an ebook that is not part of a bundle order', async () => {
    const tables = libraryTables({
      order: { ebook_id: null, bundle_id: 'bundle-1' },
    });
    tables.order_items = [{ order_id: ORDER_ID, ebook_id: 'some-other-ebook' }];
    const { client } = fakeSupabase(tables);
    const session = sessionClientFake();

    const result = await reissueLibraryDownload({
      serviceClient: client,
      sessionClient: session.client,
      userId: USER_ID,
      sessionEmail: 'ayesha@example.com',
      orderId: ORDER_ID,
      ebookId: EBOOK_ID,
    });

    expect(result.status).toBe('not-found');
  });
});

// ---- Action / callback tests with mocked platform modules ----

const holders = vi.hoisted(() => ({
  ip: '203.0.113.1',
  authUser: null as { id: string; email: string } | null,
  serviceClient: null as unknown,
  otpError: null as { code: string } | null,
  exchangeError: null as { code: string } | null,
  otpCalls: [] as Row[],
}));

const cookieSets: Array<[string, string]> = [];

vi.mock('next/headers', () => ({
  cookies: async () => ({
    set: (name: string, value: string) => {
      cookieSets.push([name, value]);
    },
  }),
  headers: async () =>
    new Headers({
      'cf-connecting-ip': holders.ip,
      host: 'store.example.com',
      'x-forwarded-proto': 'https',
    }),
}));

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));

vi.mock('@/backend/auth/admin', () => ({
  getAuthUser: async () => holders.authUser,
}));

vi.mock('@/backend/supabase/service-role', () => ({
  createSupabaseServiceRoleClient: () => holders.serviceClient,
}));

vi.mock('@/backend/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      signInWithOtp: async (args: Row) => {
        holders.otpCalls.push(args);
        return { data: {}, error: holders.otpError };
      },
      exchangeCodeForSession: async () => ({
        data: {},
        error: holders.exchangeError,
      }),
      signOut: async () => ({ error: null }),
    },
    rpc: async () => ({ data: null, error: { code: '42501' } }),
  }),
}));

import {
  requestLibraryDownloadAction,
  requestMagicLinkAction,
  unlockLibraryDownloadAction,
} from '@/backend/actions/library';
import { GET as authCallback } from '@/backend/http/auth-callback';

function formData(entries: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) {
    data.set(key, value);
  }
  return data;
}

describe('requestMagicLinkAction', () => {
  beforeEach(() => {
    holders.otpError = null;
    holders.otpCalls = [];
  });

  it('returns the same generic success whether or not Supabase accepts the send', async () => {
    holders.ip = '203.0.113.10';
    const accepted = await requestMagicLinkAction(
      { status: 'idle' },
      formData({ email: 'known@example.com' }),
    );

    holders.ip = '203.0.113.11';
    holders.otpError = { code: 'unexpected_failure' };
    const rejected = await requestMagicLinkAction(
      { status: 'idle' },
      formData({ email: 'unknown@example.com' }),
    );

    expect(accepted.status).toBe('sent');
    expect(rejected).toEqual(accepted);
    expect(holders.otpCalls).toHaveLength(2);
    expect(holders.otpCalls[0]).toMatchObject({
      email: 'known@example.com',
      options: {
        emailRedirectTo: 'https://store.example.com/auth/callback?next=/library',
        shouldCreateUser: true,
      },
    });
  });

  it('rejects malformed emails without sending', async () => {
    holders.ip = '203.0.113.12';
    const result = await requestMagicLinkAction(
      { status: 'idle' },
      formData({ email: 'not-an-email' }),
    );
    expect(result.status).toBe('error');
    expect(holders.otpCalls).toHaveLength(0);
  });

  it('rate limits per email after 3 requests in 30 minutes', async () => {
    const email = 'throttled@example.com';
    for (let attempt = 0; attempt < 3; attempt += 1) {
      holders.ip = `203.0.113.${20 + attempt}`;
      const result = await requestMagicLinkAction(
        { status: 'idle' },
        formData({ email }),
      );
      expect(result.status).toBe('sent');
    }

    holders.ip = '203.0.113.30';
    const blocked = await requestMagicLinkAction(
      { status: 'idle' },
      formData({ email }),
    );
    expect(blocked.status).toBe('error');
    expect(holders.otpCalls).toHaveLength(3);
  });

  it('rate limits per IP after 5 requests in 30 minutes', async () => {
    holders.ip = '203.0.113.40';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const result = await requestMagicLinkAction(
        { status: 'idle' },
        formData({ email: `ip-limit-${attempt}@example.com` }),
      );
      expect(result.status).toBe('sent');
    }

    const blocked = await requestMagicLinkAction(
      { status: 'idle' },
      formData({ email: 'ip-limit-extra@example.com' }),
    );
    expect(blocked.status).toBe('error');
  });
});

describe('auth callback', () => {
  beforeEach(() => {
    holders.exchangeError = null;
  });

  it('redirects to the library after a successful exchange', async () => {
    const response = await authCallback(
      new Request('https://store.example.com/auth/callback?code=abc&next=/library'),
    );
    expect(response.headers.get('location')).toBe(
      'https://store.example.com/library',
    );
  });

  it('sanitizes hostile next paths to /library', async () => {
    const response = await authCallback(
      new Request(
        'https://store.example.com/auth/callback?code=abc&next=https://evil.example/phish',
      ),
    );
    expect(response.headers.get('location')).toBe(
      'https://store.example.com/library',
    );
  });

  it('redirects to the login page with a generic error on failure', async () => {
    holders.exchangeError = { code: 'otp_expired' };
    const failed = await authCallback(
      new Request('https://store.example.com/auth/callback?code=stale'),
    );
    expect(failed.headers.get('location')).toBe(
      'https://store.example.com/library/login?error=link',
    );

    holders.exchangeError = null;
    const missing = await authCallback(
      new Request('https://store.example.com/auth/callback'),
    );
    expect(missing.headers.get('location')).toBe(
      'https://store.example.com/library/login?error=link',
    );
  });
});

describe('library download actions', () => {
  beforeEach(() => {
    holders.authUser = { id: USER_ID, email: 'ayesha@example.com' };
  });

  it('unlocks a never-issued ebook with a one-time link', async () => {
    const { client, store } = fakeSupabase(
      libraryTables({ purchase: { download_issued_at: null } }),
    );
    holders.serviceClient = client;

    const result = await unlockLibraryDownloadAction(
      { status: 'idle' },
      formData({
        orderId: ORDER_ID,
        ebookId: EBOOK_ID,
        acknowledged: 'on',
      }),
    );

    expect(result.status).toBe('success');
    if (result.status !== 'success') return;
    // Hidden download: no URL or token in the action result; the
    // token went into an httpOnly cookie instead.
    expect(result.purchaseId).toBeTruthy();
    expect(JSON.stringify(result)).not.toContain('/api/downloads/');
    expect(cookieSets.some(([name]) => name.startsWith('dl_'))).toBe(true);
    expect(store.purchases[0].download_issued_at).toBeTruthy();
  });

  it('requires the watermark acknowledgement', async () => {
    const { client } = fakeSupabase(libraryTables());
    holders.serviceClient = client;

    const result = await requestLibraryDownloadAction(
      { status: 'idle' },
      formData({ orderId: ORDER_ID, ebookId: EBOOK_ID }),
    );

    expect(result.status).toBe('error');
    if (result.status !== 'error') return;
    expect(result.message).toMatch(/watermark/i);
  });

  it("rejects another buyer's order with a generic message", async () => {
    holders.authUser = { id: USER_ID, email: 'stranger@example.com' };
    const { client, store } = fakeSupabase(libraryTables());
    holders.serviceClient = client;

    const result = await requestLibraryDownloadAction(
      { status: 'idle' },
      formData({
        orderId: ORDER_ID,
        ebookId: EBOOK_ID,
        acknowledged: 'on',
      }),
    );

    expect(result).toEqual({
      status: 'error',
      message: 'We could not find this order in your library.',
    });
    expect(store.download_links).toHaveLength(1);
  });

  it('rate limits reissues to 3 per purchase per day', async () => {
    // Fresh ids so earlier tests' rate-limit buckets cannot interfere.
    const orderId = '66666666-6666-4666-8666-666666666666';
    const ebookId = '77777777-7777-4777-8777-777777777777';
    const tables = libraryTables();
    tables.orders[0].id = orderId;
    tables.orders[0].ebook_id = ebookId;
    tables.ebooks[0].id = ebookId;
    tables.purchases[0].order_id = orderId;
    tables.purchases[0].ebook_id = ebookId;
    const { client } = fakeSupabase(tables);
    holders.serviceClient = client;
    holders.authUser = { id: 'rate-user-1', email: 'ayesha@example.com' };

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await requestLibraryDownloadAction(
        { status: 'idle' },
        formData({
          orderId,
          ebookId,
          acknowledged: 'on',
        }),
      );
      expect(result.status).toBe('success');
    }

    const blocked = await requestLibraryDownloadAction(
      { status: 'idle' },
      formData({
        orderId,
        ebookId,
        acknowledged: 'on',
      }),
    );
    expect(blocked.status).toBe('error');
    if (blocked.status !== 'error') return;
    expect(blocked.message).toMatch(/limit/i);
  });
});
