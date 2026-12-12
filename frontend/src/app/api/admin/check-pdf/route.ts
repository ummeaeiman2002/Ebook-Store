import { NextResponse } from 'next/server';

import { checkAdminApi } from '@/backend/auth/admin';
import { isCrossOriginRequest } from '@/backend/http/origin';
import { checkPdf } from '@/backend/pdf-check/service';
import { rateLimit } from '@/backend/rate-limit/memory';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_PDF_BYTES = 25 * 1024 * 1024;

function json(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function POST(request: Request) {
  if (isCrossOriginRequest(request)) {
    return json({ error: 'Forbidden' }, 403);
  }

  const auth = await checkAdminApi();

  if (!auth.ok) {
    return json({ error: 'Unauthorized' }, auth.status);
  }

  const limit = rateLimit(`admin:check-pdf:${auth.user.id}`, 30, 60_000);

  if (!limit.ok) {
    return json({ error: 'Too many checks. Please wait and try again.' }, 429);
  }

  let formData: FormData;

  try {
    formData = await request.formData();
  } catch {
    return json({ error: 'Invalid upload.' }, 400);
  }

  const file = formData.get('pdf');

  if (!(file instanceof File)) {
    return json({ error: 'Choose a PDF file to check.' }, 400);
  }

  if (file.size === 0 || file.size > MAX_PDF_BYTES) {
    return json({ error: 'PDF must be between 1 byte and 25 MB.' }, 400);
  }

  // Processed in memory only; the uploaded file is never stored.
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (
    bytes.length < 5 ||
    bytes[0] !== 0x25 || // %
    bytes[1] !== 0x50 || // P
    bytes[2] !== 0x44 || // D
    bytes[3] !== 0x46 // F
  ) {
    return json({ error: 'That file is not a PDF.' }, 400);
  }

  const result = await checkPdf(bytes);

  if (result.status === 'invalid-pdf') {
    return json({ error: 'This PDF could not be read. It may be damaged.' }, 422);
  }

  if (result.status === 'error') {
    return json({ error: 'The check could not be completed. Please try again.' }, 500);
  }

  return json({ result });
}
