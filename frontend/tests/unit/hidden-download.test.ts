import { createHash } from 'crypto';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { parseDownloadCookie } from '@/backend/downloads/cookie';
import { DownloadPdfButton } from '@/features/orders/components/download-pdf-button';

type Row = Record<string, unknown>;

const TOKEN = 'a'.repeat(64);
const PURCHASE_ID = '22222222-2222-4222-8222-222222222222';
const holders = vi.hoisted(() => ({
  client: null as unknown,
}));

vi.mock('@/backend/supabase/service-role', () => ({
  createSupabaseServiceRoleClient: () => holders.client,
}));

function fakeSupabase(state: {
  links: Row[];
  purchases: Row[];
  orders: Row[];
  ebooks: Row[];
}) {
  function table(name: string): Row[] {
    if (name === 'download_links') return state.links;
    if (name === 'purchases') return state.purchases;
    if (name === 'orders') return state.orders;
    return state.ebooks;
  }

  return {
    from(name: string) {
      const rows = table(name);
      const filters: Array<[string, unknown]> = [];
      let updateValues: Row | null = null;

      const matches = (row: Row) =>
        filters.every(([column, value]) => row[column] === value);

      const chain = {
        select() {
          return chain;
        },
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return chain;
        },
        is(column: string, value: unknown) {
          filters.push([column, value]);
          return chain;
        },
        update(values: Row) {
          updateValues = values;
          return chain;
        },
        maybeSingle() {
          const row = rows.find(matches);

          if (!row) {
            return Promise.resolve({ data: null, error: null });
          }

          if (updateValues) {
            Object.assign(row, updateValues);
            return Promise.resolve({ data: { id: row.id }, error: null });
          }

          return Promise.resolve({ data: row, error: null });
        },
      };

      return chain;
    },
    storage: {
      from() {
        return {
          download: async () => ({
            data: new Blob(['%PDF-fake'], { type: 'application/pdf' }),
            error: null,
          }),
        };
      },
    },
  } as never;
}

function state(expiresAt: string) {
  return {
    links: [
      {
        id: 'link-1',
        purchase_id: PURCHASE_ID,
        token_hash: createHash('sha256').update(TOKEN).digest('hex'),
        expires_at: expiresAt,
        revoked_at: null,
      },
    ],
    purchases: [
      {
        id: PURCHASE_ID,
        order_id: 'order-1',
        ebook_id: 'ebook-1',
        pdf_path: 'purchases/x.pdf',
        pdf_status: 'ready',
      },
    ],
    orders: [{ id: 'order-1', status: 'paid' }],
    ebooks: [{ id: 'ebook-1', title: 'Haraa Junoon' }],
  };
}

function downloadRequest(withCookie = true): Request {
  const form = new FormData();
  form.set('purchaseId', PURCHASE_ID);

  return new Request('https://store.example.com/api/downloads', {
    method: 'POST',
    body: form,
    headers: withCookie
      ? { cookie: `dl_${PURCHASE_ID}=${TOKEN}` }
      : {},
  });
}

describe('hidden download button', () => {
  it('renders only a button, with no token or download URL in HTML', () => {
    const html = renderToString(
      createElement(DownloadPdfButton, { purchaseId: PURCHASE_ID }),
    );

    expect(html).toContain('Download PDF');
    expect(html).toContain('action="/api/downloads"');
    expect(html).not.toContain(TOKEN);
    expect(html).not.toMatch(/href="\/api\/downloads\//);
  });

  it('parses only the matching purchase cookie', () => {
    expect(
      parseDownloadCookie(`other=1; dl_${PURCHASE_ID}=${TOKEN}`, PURCHASE_ID),
    ).toBe(TOKEN);
    expect(parseDownloadCookie('other=1', PURCHASE_ID)).toBeNull();
    expect(parseDownloadCookie(null, PURCHASE_ID)).toBeNull();
  });
});

describe('POST /api/downloads', () => {
  it('streams the PDF once, then rejects reuse', async () => {
    const { POST } = await import('@/backend/http/downloads');
    const data = state(new Date(Date.now() + 10 * 60 * 1000).toISOString());
    holders.client = fakeSupabase(data);

    const first = await POST(downloadRequest());
    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('application/pdf');
    expect(first.headers.get('content-disposition')).toContain('attachment');
    expect(first.headers.get('content-disposition')).toContain(
      'Haraa Junoon.pdf',
    );
    expect(await first.text()).toBe('%PDF-fake');
    expect(data.links[0].revoked_at).toBeTruthy();
    expect(
      (data.links[0] as Record<string, unknown>).downloaded_at,
    ).toBeTruthy();

    const second = await POST(downloadRequest());
    expect(second.status).toBe(410);
  });

  it('enforces the 10-minute expiry', async () => {
    const { POST } = await import('@/backend/http/downloads');
    holders.client = fakeSupabase(
      state(new Date(Date.now() - 1000).toISOString()),
    );

    const response = await POST(downloadRequest());
    expect(response.status).toBe(410);
  });

  it('rejects requests without the hidden cookie', async () => {
    const { POST } = await import('@/backend/http/downloads');
    holders.client = fakeSupabase(
      state(new Date(Date.now() + 10 * 60 * 1000).toISOString()),
    );

    const response = await POST(downloadRequest(false));
    expect(response.status).toBe(410);
  });

  it('blocks downloads after refund', async () => {
    const { POST } = await import('@/backend/http/downloads');
    const data = state(new Date(Date.now() + 10 * 60 * 1000).toISOString());
    data.orders[0].status = 'refunded';
    holders.client = fakeSupabase(data);

    const response = await POST(downloadRequest());
    expect(response.status).toBe(403);
  });
});
