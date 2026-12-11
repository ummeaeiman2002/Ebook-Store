import { NextResponse } from 'next/server';
import { z } from 'zod';

import {
  getOrCreateEbookSample,
  type EbookSampleResult,
} from '@/backend/ebooks/sample';
import { getClientKey } from '@/backend/http/client-ip';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

const ebookIdSchema = z.string().uuid();

const SAMPLE_RATE_LIMIT = 20;
const SAMPLE_RATE_WINDOW_MS = 60 * 60 * 1000;

export type EbookSampleHandlerDeps = {
  createClient: typeof createSupabaseServiceRoleClient;
  getSample: typeof getOrCreateEbookSample;
};

const defaultDeps: EbookSampleHandlerDeps = {
  createClient: createSupabaseServiceRoleClient,
  getSample: getOrCreateEbookSample,
};

function errorResponse(
  error: string,
  status: number,
  retryAfterMs?: number,
): NextResponse {
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };

  if (retryAfterMs && retryAfterMs > 0) {
    headers['Retry-After'] = String(Math.ceil(retryAfterMs / 1000));
  }

  return NextResponse.json({ error }, { status, headers });
}

/**
 * Serves the free sample PDF inline for in-browser reading. The file
 * lives in private storage and is streamed through this handler, so
 * no storage URL or path is ever exposed; rate limiting keeps the
 * public endpoint from being used to scrape or hammer generation.
 */
export async function handleEbookSampleRequest(
  request: Request,
  ebookId: string,
  deps: EbookSampleHandlerDeps = defaultDeps,
): Promise<Response> {
  const clientKey = getClientKey(request.headers);
  const limit = rateLimit(
    `sample:ip:${clientKey}`,
    SAMPLE_RATE_LIMIT,
    SAMPLE_RATE_WINDOW_MS,
  );

  if (!limit.ok) {
    return errorResponse(
      'Too many sample requests. Please try again later.',
      429,
      limit.retryAfterMs,
    );
  }

  const parsedId = ebookIdSchema.safeParse(ebookId);

  if (!parsedId.success) {
    return errorResponse('Free sample not found.', 404);
  }

  const supabase = deps.createClient();

  if (!supabase) {
    return errorResponse('Store not configured.', 503);
  }

  const result: EbookSampleResult = await deps.getSample(
    supabase,
    parsedId.data,
  );

  if (result.status === 'not-found' || result.status === 'unavailable') {
    return errorResponse('Free sample is not available for this ebook.', 404);
  }

  if (result.status === 'error') {
    return errorResponse('Could not prepare the free sample.', 500);
  }

  // The filename is built from the validated slug, so it is safe to
  // place in the header unquoted-escaped.
  const body = new Blob([result.bytes as BlobPart], {
    type: 'application/pdf',
  });

  return new NextResponse(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${result.filename}"`,
      'Content-Length': String(result.bytes.byteLength),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return handleEbookSampleRequest(request, id);
}
