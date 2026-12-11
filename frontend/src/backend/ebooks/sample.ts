import 'server-only';

import { createHash } from 'crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import { logError, logWarn } from '@/backend/lib/logger';
import { buildSamplePdf } from '@/backend/pdf-generation/watermark';
import { MAX_PDF_BYTES } from '@/features/ebooks/constants';

const EBOOKS_BUCKET = 'ebooks';

const SAMPLE_EBOOK_FIELDS =
  'id,title,slug,status,pdf_path,sample_enabled,sample_page_count,sample_path,sample_source_key';

type SampleEbookRow = {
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

export type EbookSampleResult =
  | { status: 'ok'; bytes: Uint8Array; filename: string }
  | { status: 'not-found' }
  | { status: 'unavailable' }
  | { status: 'error' };

/**
 * Cache key for a generated sample. Every re-upload of the source PDF
 * lands on a fresh uuid path, so pdf_path acts as the source-updated
 * marker; the title is included because it is printed on the sample's
 * closing page and metadata. (updated_at cannot be used: writing the
 * cache pointer itself bumps it via trigger, which would invalidate
 * the cache on every request.)
 */
export function buildSampleSourceKey(args: {
  pdfPath: string;
  samplePageCount: number;
  title: string;
}): string {
  return createHash('sha256')
    .update(`${args.pdfPath}|${args.samplePageCount}|${args.title}`)
    .digest('hex');
}

function sampleStoragePath(ebookId: string, sourceKey: string): string {
  return `samples/${ebookId}-${sourceKey.slice(0, 16)}.pdf`;
}

async function downloadStorageBytes(
  supabase: SupabaseClient,
  path: string,
): Promise<Uint8Array | null> {
  const { data, error } = await supabase.storage
    .from(EBOOKS_BUCKET)
    .download(path);

  if (error || !data) {
    return null;
  }

  // Source PDFs are capped at upload time; re-check here so a file
  // placed in storage by any other route cannot exhaust memory.
  if (data.size > MAX_PDF_BYTES) {
    logError('Ebook sample: stored PDF exceeds size cap', { size: data.size });
    return null;
  }

  const bytes = new Uint8Array(await data.arrayBuffer());
  return bytes.byteLength > 0 ? bytes : null;
}

/**
 * Returns the free sample PDF for a published ebook, generating and
 * caching it in private storage on first use. Draft/archived ebooks
 * report 'not-found' so their existence is not leaked; a published
 * ebook with samples disabled or no PDF uploaded reports
 * 'unavailable'. Requires a service-role client: the ebooks table
 * and storage buckets are not publicly readable.
 */
export async function getOrCreateEbookSample(
  supabase: SupabaseClient,
  ebookId: string,
): Promise<EbookSampleResult> {
  const { data, error } = await supabase
    .from('ebooks')
    .select(SAMPLE_EBOOK_FIELDS)
    .eq('id', ebookId)
    .maybeSingle();

  if (error) {
    logError('Ebook sample: ebook lookup failed', { code: error.code });
    return { status: 'error' };
  }

  const ebook = data as SampleEbookRow | null;

  if (!ebook || ebook.status !== 'published') {
    return { status: 'not-found' };
  }

  if (!ebook.sample_enabled || !ebook.pdf_path) {
    return { status: 'unavailable' };
  }

  const filename = `${ebook.slug}-sample.pdf`;
  const previousSamplePath = ebook.sample_path;
  const sourceKey = buildSampleSourceKey({
    pdfPath: ebook.pdf_path,
    samplePageCount: ebook.sample_page_count,
    title: ebook.title,
  });

  if (ebook.sample_path && ebook.sample_source_key === sourceKey) {
    const cached = await downloadStorageBytes(supabase, ebook.sample_path);

    if (cached) {
      return { status: 'ok', bytes: cached, filename };
    }

    // Cached file missing or unreadable: fall through and regenerate
    // so a storage hiccup self-heals instead of breaking the sample.
    logWarn('Ebook sample: cached sample unreadable, regenerating');
  }

  const sourceBytes = await downloadStorageBytes(supabase, ebook.pdf_path);

  if (!sourceBytes) {
    logError('Ebook sample: failed to download source PDF');
    return { status: 'error' };
  }

  let sampleBytes: Uint8Array;

  try {
    sampleBytes = await buildSamplePdf(sourceBytes, {
      ebookTitle: ebook.title,
      pageCount: ebook.sample_page_count,
    });
  } catch {
    logError('Ebook sample: sample generation failed');
    return { status: 'error' };
  }

  // Persist the cache best-effort: the reader still gets the sample
  // if storage or the pointer update fails; the next request simply
  // regenerates it.
  const destinationPath = sampleStoragePath(ebook.id, sourceKey);
  const { error: uploadError } = await supabase.storage
    .from(EBOOKS_BUCKET)
    .upload(destinationPath, sampleBytes, {
      contentType: 'application/pdf',
      upsert: true,
    });

  if (uploadError) {
    logError('Ebook sample: failed to cache sample', {
      code: uploadError.message,
    });
    return { status: 'ok', bytes: sampleBytes, filename };
  }

  const { error: updateError } = await supabase
    .from('ebooks')
    .update({ sample_path: destinationPath, sample_source_key: sourceKey })
    .eq('id', ebook.id);

  if (updateError) {
    logError('Ebook sample: failed to save cache pointer', {
      code: updateError.code,
    });
    return { status: 'ok', bytes: sampleBytes, filename };
  }

  // Drop the superseded cached file so stale samples do not pile up.
  if (previousSamplePath && previousSamplePath !== destinationPath) {
    const { error: removeError } = await supabase.storage
      .from(EBOOKS_BUCKET)
      .remove([previousSamplePath]);

    if (removeError) {
      logWarn('Ebook sample: stale sample cleanup failed');
    }
  }

  return { status: 'ok', bytes: sampleBytes, filename };
}
