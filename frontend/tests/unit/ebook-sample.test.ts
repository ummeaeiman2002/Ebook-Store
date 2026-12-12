import { PDFDocument, StandardFonts } from 'pdf-lib';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import {
  buildSampleSourceKey,
  getOrCreateEbookSample,
} from '@/backend/ebooks/sample';
import { handleEbookSampleRequest } from '@/backend/http/ebook-sample';

const EBOOK_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const PDF_PATH = '3f2504e0-4f89-41d3-9a0c-0305e82c3302.pdf';

type FakeEbook = {
  id: string;
  title: string;
  slug: string;
  status: string;
  pdf_path: string | null;
  sample_enabled: boolean;
  sample_page_count: number;
  sample_path: string | null;
  sample_source_key: string | null;
};

function fakeEbook(overrides: Partial<FakeEbook> = {}): FakeEbook {
  return {
    id: EBOOK_ID,
    title: 'Haraa Junoon',
    slug: 'haraa-junoon',
    status: 'published',
    pdf_path: PDF_PATH,
    sample_enabled: true,
    sample_page_count: 2,
    sample_path: null,
    sample_source_key: null,
    ...overrides,
  };
}

async function createSourcePdf(pageCount: number): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (let index = 0; index < pageCount; index += 1) {
    const page = pdfDoc.addPage([400, 600]);
    page.drawText(`Story page ${index + 1}`, { x: 40, y: 540, size: 18, font });
  }

  return pdfDoc.save();
}

function buildFakeSupabase(ebook: FakeEbook | null, files: Map<string, Uint8Array>) {
  const uploads: string[] = [];
  const removals: string[] = [];
  const downloads: string[] = [];
  const updates: Array<Record<string, unknown>> = [];

  const client = {
    from() {
      let pendingUpdate: Record<string, unknown> | null = null;

      const builder = {
        select() {
          return builder;
        },
        update(values: Record<string, unknown>) {
          pendingUpdate = values;
          return builder;
        },
        eq() {
          return builder;
        },
        async maybeSingle() {
          return { data: ebook, error: null };
        },
        then(
          resolve: (value: { data: null; error: null }) => unknown,
        ) {
          if (pendingUpdate) {
            updates.push(pendingUpdate);
            if (ebook) {
              Object.assign(ebook, pendingUpdate);
            }
          }
          return Promise.resolve({ data: null, error: null }).then(resolve);
        },
      };

      return builder;
    },
    storage: {
      from() {
        return {
          async download(path: string) {
            downloads.push(path);
            const bytes = files.get(path);
            if (!bytes) {
              return { data: null, error: { message: 'Object not found' } };
            }
            return {
              data: new Blob([bytes as BlobPart], {
                type: 'application/pdf',
              }),
              error: null,
            };
          },
          async upload(path: string, body: Uint8Array) {
            uploads.push(path);
            files.set(path, new Uint8Array(body));
            return { data: { path }, error: null };
          },
          async remove(paths: string[]) {
            removals.push(...paths);
            for (const path of paths) {
              files.delete(path);
            }
            return { data: [], error: null };
          },
        };
      },
    },
  };

  return {
    supabase: client as unknown as SupabaseClient,
    uploads,
    removals,
    downloads,
    updates,
  };
}

describe('getOrCreateEbookSample', () => {
  it('generates, caches, and returns a sample on a cache miss', async () => {
    const ebook = fakeEbook();
    const files = new Map([[PDF_PATH, await createSourcePdf(5)]]);
    const { supabase, uploads, updates } = buildFakeSupabase(ebook, files);

    const result = await getOrCreateEbookSample(supabase, EBOOK_ID);

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;

    expect(result.filename).toBe('haraa-junoon-sample.pdf');
    const sample = await PDFDocument.load(result.bytes);
    // 2 sample pages + closing page.
    expect(sample.getPageCount()).toBe(3);
    expect(sample.getTitle()).toBe('Haraa Junoon (Free Sample)');

    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toMatch(new RegExp(`^samples/${EBOOK_ID}-[0-9a-f]{16}\\.pdf$`));
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      sample_path: uploads[0],
      sample_source_key: buildSampleSourceKey({
        pdfPath: PDF_PATH,
        samplePageCount: 2,
        title: 'Haraa Junoon',
      }),
    });
  });

  it('serves the cached sample without regenerating on a cache hit', async () => {
    const sourceKey = buildSampleSourceKey({
      pdfPath: PDF_PATH,
      samplePageCount: 2,
      title: 'Haraa Junoon',
    });
    const cachedPath = `samples/${EBOOK_ID}-${sourceKey.slice(0, 16)}.pdf`;
    const cachedBytes = await createSourcePdf(3);
    const ebook = fakeEbook({
      sample_path: cachedPath,
      sample_source_key: sourceKey,
    });
    const files = new Map([
      [PDF_PATH, await createSourcePdf(5)],
      [cachedPath, cachedBytes],
    ]);
    const { supabase, uploads, downloads } = buildFakeSupabase(ebook, files);

    const result = await getOrCreateEbookSample(supabase, EBOOK_ID);

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    expect(result.bytes).toEqual(cachedBytes);
    expect(uploads).toHaveLength(0);
    // Only the cached file was downloaded, never the source PDF.
    expect(downloads).toEqual([cachedPath]);
  });

  it('regenerates when the page count changed and removes the stale cache', async () => {
    const staleKey = buildSampleSourceKey({
      pdfPath: PDF_PATH,
      samplePageCount: 2,
      title: 'Haraa Junoon',
    });
    const stalePath = `samples/${EBOOK_ID}-${staleKey.slice(0, 16)}.pdf`;
    const ebook = fakeEbook({
      sample_page_count: 4,
      sample_path: stalePath,
      sample_source_key: staleKey,
    });
    const files = new Map([
      [PDF_PATH, await createSourcePdf(6)],
      [stalePath, await createSourcePdf(3)],
    ]);
    const { supabase, uploads, removals } = buildFakeSupabase(ebook, files);

    const result = await getOrCreateEbookSample(supabase, EBOOK_ID);

    expect(result.status).toBe('ok');
    if (result.status !== 'ok') return;
    const sample = await PDFDocument.load(result.bytes);
    expect(sample.getPageCount()).toBe(5);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).not.toBe(stalePath);
    expect(removals).toEqual([stalePath]);
  });

  it('reports not-found for missing and unpublished ebooks', async () => {
    const missing = buildFakeSupabase(null, new Map());
    expect(
      (await getOrCreateEbookSample(missing.supabase, EBOOK_ID)).status,
    ).toBe('not-found');

    const draft = buildFakeSupabase(fakeEbook({ status: 'draft' }), new Map());
    expect(
      (await getOrCreateEbookSample(draft.supabase, EBOOK_ID)).status,
    ).toBe('not-found');
  });

  it('reports unavailable when samples are disabled or no PDF is uploaded', async () => {
    const disabled = buildFakeSupabase(
      fakeEbook({ sample_enabled: false }),
      new Map(),
    );
    expect(
      (await getOrCreateEbookSample(disabled.supabase, EBOOK_ID)).status,
    ).toBe('unavailable');

    const noPdf = buildFakeSupabase(fakeEbook({ pdf_path: null }), new Map());
    expect(
      (await getOrCreateEbookSample(noPdf.supabase, EBOOK_ID)).status,
    ).toBe('unavailable');
  });

  it('reports error when the source PDF cannot be downloaded', async () => {
    const { supabase } = buildFakeSupabase(fakeEbook(), new Map());

    expect(
      (await getOrCreateEbookSample(supabase, EBOOK_ID)).status,
    ).toBe('error');
  });
});

describe('sample route handler', () => {
  function requestWithIp(ip: string): Request {
    return new Request(`http://localhost/api/ebooks/${EBOOK_ID}/sample`, {
      headers: { 'x-real-ip': ip },
    });
  }

  function depsReturning(status: 'ok' | 'not-found' | 'unavailable' | 'error') {
    return {
      createClient: () => ({}) as SupabaseClient,
      getSample: async () =>
        status === 'ok'
          ? {
              status: 'ok' as const,
              bytes: new Uint8Array([37, 80, 68, 70]),
              filename: 'haraa-junoon-sample.pdf',
            }
          : { status },
    };
  }

  it('streams the sample inline as a PDF', async () => {
    const response = await handleEbookSampleRequest(
      requestWithIp('203.0.113.10'),
      EBOOK_ID,
      depsReturning('ok'),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('content-disposition')).toBe(
      'inline; filename="haraa-junoon-sample.pdf"',
    );
    // Free/public sample: publicly cacheable with an ETag.
    expect(response.headers.get('cache-control')).toContain('public');
    expect(response.headers.get('cache-control')).toContain('max-age=');
    expect(response.headers.get('etag')).toMatch(/^"[0-9a-f]{32}"$/);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array([37, 80, 68, 70]),
    );
  });

  it('answers If-None-Match with 304 and no body', async () => {
    const first = await handleEbookSampleRequest(
      requestWithIp('203.0.113.20'),
      EBOOK_ID,
      depsReturning('ok'),
    );
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();

    const second = await handleEbookSampleRequest(
      new Request(`http://localhost/api/ebooks/${EBOOK_ID}/sample`, {
        headers: { 'x-real-ip': '203.0.113.21', 'if-none-match': etag ?? '' },
      }),
      EBOOK_ID,
      depsReturning('ok'),
    );

    expect(second.status).toBe(304);
    expect(second.headers.get('etag')).toBe(etag);
    expect(await second.text()).toBe('');
  });

  it('returns 404 for unavailable and malformed ebook ids', async () => {
    const unavailable = await handleEbookSampleRequest(
      requestWithIp('203.0.113.11'),
      EBOOK_ID,
      depsReturning('unavailable'),
    );
    expect(unavailable.status).toBe(404);

    const malformed = await handleEbookSampleRequest(
      requestWithIp('203.0.113.12'),
      'not-a-uuid',
      depsReturning('ok'),
    );
    expect(malformed.status).toBe(404);
  });

  it('rate limits after 20 requests per hour per IP', async () => {
    const deps = depsReturning('ok');

    for (let index = 0; index < 20; index += 1) {
      const response = await handleEbookSampleRequest(
        requestWithIp('203.0.113.13'),
        EBOOK_ID,
        deps,
      );
      expect(response.status).toBe(200);
    }

    const blocked = await handleEbookSampleRequest(
      requestWithIp('203.0.113.13'),
      EBOOK_ID,
      deps,
    );
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).not.toBeNull();

    // A different IP keeps its own budget.
    const otherIp = await handleEbookSampleRequest(
      requestWithIp('203.0.113.14'),
      EBOOK_ID,
      deps,
    );
    expect(otherIp.status).toBe(200);
  });
});
