import { createHash } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import { issueDownloadLink } from '@/backend/downloads/service';
import { prepareBuyerDelivery } from '@/backend/orders/fulfillment';

type Row = Record<string, unknown>;

type FakeDb = {
  client: unknown;
  insertedLinks: Row[];
  revokedUpdates: Row[];
  purchaseRows: Row[];
};

function fakeSupabaseDb(
  tables: Record<string, Row[]>,
  opts: { purchaseFlagError?: { code: string } | null } = {},
): FakeDb {
  const insertedLinks: Row[] = [];
  const revokedUpdates: Row[] = [];
  const purchaseRows = [...(tables.purchases ?? [])];

  const allRows = { ...tables, purchases: purchaseRows };

  const client = {
    from(table: string) {
      const filters: [string, unknown][] = [];
      let mode: 'select' | 'update' | null = null;
      let pending: Row | null = null;

      const matches = (row: Row) =>
        filters.every(([column, value]) => row[column] === value);

      const builder = {
        select() {
          mode = 'select';
          return builder;
        },
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return builder;
        },
        is(column: string, value: unknown) {
          filters.push([column, value]);
          return builder;
        },
        update(values: Row) {
          mode = 'update';
          pending = values;
          return builder;
        },
        insert(values: Row) {
          if (table === 'download_links') {
            insertedLinks.push(values);
            return Promise.resolve({ error: null });
          }
          if (table === 'purchases') {
            purchaseRows.push(values);
            return Promise.resolve({
              data: values,
              error: null,
            });
          }
          return Promise.resolve({ error: null });
        },
        async maybeSingle() {
          const rows = (allRows as Record<string, Row[]>)[table] ?? [];
          const match = rows.find(matches);

          if (mode === 'update' && match && pending) {
            Object.assign(match, pending);
          }

          return { data: match ? { ...match } : null, error: null };
        },
        then(
          onFulfilled: (value: { data: unknown; error: unknown }) => unknown,
        ) {
          if (mode === 'update' && pending) {
            const rows = (allRows as Record<string, Row[]>)[table] ?? [];
            const match = rows.find(matches);

            if (match) {
              Object.assign(match, pending);
            }

            if (table === 'download_links') {
              revokedUpdates.push(pending);
            }

            return Promise.resolve(
              onFulfilled({
                data: null,
                error:
                  table === 'purchases'
                    ? (opts.purchaseFlagError ?? null)
                    : null,
              }),
            );
          }

          return Promise.resolve(onFulfilled({ data: null, error: null }));
        },
      };

      return builder;
    },
  };

  return { client, insertedLinks, revokedUpdates, purchaseRows };
}

function deliveryTables(overrides: { purchase?: Partial<Row> } = {}) {
  return {
    orders: [
      {
        id: 'order-1',
        status: 'paid',
        ebook_id: 'ebook-1',
        buyer_id: 'buyer-1',
      },
    ],
    buyers: [
      {
        id: 'buyer-1',
        name: 'Ayesha Khan',
        email: 'ayesha@example.com',
        mobile: '+923001234567',
      },
    ],
    ebooks: [{ id: 'ebook-1', pdf_path: 'ebooks/source.pdf' }],
    purchases: [
      {
        id: 'purchase-1',
        order_id: 'order-1',
        ebook_id: 'ebook-1',
        buyer_id: 'buyer-1',
        pdf_path: 'purchases/ebook-1/watermarked.pdf',
        pdf_status: 'ready',
        watermark_acknowledged_at: '2026-11-01T10:00:00.000Z',
        download_issued_at: null,
        ...overrides.purchase,
      },
    ],
    download_links: [],
  };
}

describe('issueDownloadLink', () => {
  it('stores only the token hash and marks the purchase as issued', async () => {
    const db = fakeSupabaseDb({
      purchases: [{ id: 'purchase-1', download_issued_at: null }],
      download_links: [],
    });

    const result = await issueDownloadLink(db.client as SupabaseClient, {
      purchaseId: 'purchase-1',
      createdBy: null,
    });

    expect(result.status).toBe('ok');

    if (result.status !== 'ok') {
      throw new Error('expected ok result');
    }

    expect(result.token).toMatch(/^[0-9a-f]{64}$/);
    expect(db.insertedLinks).toHaveLength(1);
    expect(db.insertedLinks[0]).toMatchObject({
      purchase_id: 'purchase-1',
      created_by: null,
      token_hash: createHash('sha256').update(result.token).digest('hex'),
    });
    expect(db.purchaseRows[0].download_issued_at).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/,
    );
  });

  it('keeps the first issuance timestamp on repeat issuance', async () => {
    const db = fakeSupabaseDb({
      purchases: [{ id: 'purchase-1', download_issued_at: '2026-11-01T00:00:00.000Z' }],
      download_links: [],
    });

    const result = await issueDownloadLink(db.client as SupabaseClient, {
      purchaseId: 'purchase-1',
    });

    expect(result.status).toBe('ok');
    expect(db.purchaseRows[0].download_issued_at).toBe(
      '2026-11-01T00:00:00.000Z',
    );
  });

  it('revokes the new link when the issuance flag cannot be recorded', async () => {
    const db = fakeSupabaseDb(
      {
        purchases: [
          { id: 'purchase-1', download_issued_at: null },
        ],
        download_links: [{ purchase_id: 'purchase-1', revoked_at: null }],
      },
      { purchaseFlagError: { code: 'XX000' } },
    );

    const result = await issueDownloadLink(db.client as SupabaseClient, {
      purchaseId: 'purchase-1',
    });

    expect(result.status).toBe('error');
    expect(db.insertedLinks).toHaveLength(1);
    expect(db.revokedUpdates).toHaveLength(1);
    expect(db.revokedUpdates[0]).toHaveProperty('revoked_at');
  });
});

describe('prepareBuyerDelivery issuance gate', () => {
  it('issues a single buyer link and records the issuance on the purchase', async () => {
    const db = fakeSupabaseDb(deliveryTables());

    const result = await prepareBuyerDelivery(
      db.client as SupabaseClient,
      'order-1',
    );

    expect(result.status).toBe('ok');
    expect(db.insertedLinks).toHaveLength(1);
    expect(db.purchaseRows[0].download_issued_at).toBeTruthy();
  });

  it('refuses self-service issuance after retention cleanup removed link rows', async () => {
    const db = fakeSupabaseDb(
      deliveryTables({
        purchase: { download_issued_at: '2026-11-01T10:30:00.000Z' },
      }),
    );

    const result = await prepareBuyerDelivery(
      db.client as SupabaseClient,
      'order-1',
    );

    expect(result).toEqual({ status: 'link-already-issued' });
    expect(db.insertedLinks).toHaveLength(0);
  });
});
