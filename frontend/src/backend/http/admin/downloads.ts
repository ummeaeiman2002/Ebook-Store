import { NextResponse } from 'next/server';

import { recordAdminAudit } from '@/backend/audit/service';
import { revokeActiveDownloadLinks } from '@/backend/downloads/service';
import { reissueDownloadSchema } from '@/backend/downloads/validation';
import { logError } from '@/backend/lib/logger';
import { generatePersonalizedPdf } from '@/backend/pdf-generation/service';
import { checkAdminApi } from '@/backend/auth/admin';
import { isCrossOriginRequest } from '@/backend/http/origin';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export async function POST(request: Request) {
  if (isCrossOriginRequest(request)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const auth = await checkAdminApi();

  if (!auth.ok) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: auth.status });
  }

  const limit = rateLimit(`admin:reissue:${auth.user.id}`, 20, 60_000);

  if (!limit.ok) {
    return NextResponse.json(
      { error: 'Too many reissue attempts. Please wait and try again.' },
      {
        status: 429,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': String(Math.ceil(limit.retryAfterMs / 1000)),
        },
      },
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid request.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const parsed = reissueDownloadSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid request.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const supabase = await createSupabaseServerClient();
  const serviceClient = createSupabaseServiceRoleClient();

  if (!supabase || !serviceClient) {
    return NextResponse.json(
      { error: 'Downloads are not configured.' },
      { status: 503 },
    );
  }

  const { purchaseId } = parsed.data;

  const { data: purchase, error: purchaseError } = await serviceClient
    .from('purchases')
    .select(
      'id,order_id,buyer_id,ebook_id,pdf_path,pdf_status,watermark_acknowledged_at',
    )
    .eq('id', purchaseId)
    .maybeSingle();

  if (purchaseError) {
    logError('Admin reissue: purchase lookup failed', {
      code: purchaseError.code,
    });
    return NextResponse.json(
      { error: 'Could not load purchase.' },
      { status: 500 },
    );
  }

  if (!purchase) {
    return NextResponse.json({ error: 'Purchase not found.' }, { status: 404 });
  }

  const [
    { data: order, error: orderError },
    { data: buyer, error: buyerError },
    { data: ebook, error: ebookError },
  ] = await Promise.all([
    serviceClient
      .from('orders')
      .select('order_number,status,buyer_name_snapshot,buyer_mobile_snapshot,created_at')
      .eq('id', purchase.order_id)
      .maybeSingle(),
    serviceClient
      .from('buyers')
      .select('name,mobile,email')
      .eq('id', purchase.buyer_id)
      .maybeSingle(),
    serviceClient
      .from('ebooks')
      .select('title,pdf_path,release_at')
      .eq('id', purchase.ebook_id)
      .maybeSingle(),
  ]);

  if (orderError || buyerError || ebookError) {
    logError('Admin reissue: related record lookup failed', {
      order: orderError?.code,
      buyer: buyerError?.code,
      ebook: ebookError?.code,
    });
    return NextResponse.json(
      { error: 'Could not load purchase details.' },
      { status: 500 },
    );
  }

  if (!order || !buyer || !ebook) {
    return NextResponse.json(
      { error: 'Purchase details are incomplete.' },
      { status: 404 },
    );
  }

  if (order.status !== 'paid') {
    return NextResponse.json(
      { error: 'Purchase is not confirmed. Downloads are locked.' },
      { status: 403 },
    );
  }

  // Pre-order guard (defense in depth alongside the buyer delivery
  // guard): never generate or issue a pre-order PDF before release,
  // even through the admin reissue path.
  if (ebook.release_at) {
    const release = new Date(ebook.release_at).getTime();
    if (Number.isFinite(release) && release > Date.now()) {
      return NextResponse.json(
        {
          error:
            'This ebook is still on pre-order. Downloads unlock on the release date.',
        },
        { status: 409 },
      );
    }
  }

  if (!purchase.watermark_acknowledged_at) {
    return NextResponse.json(
      {
        error:
          'The buyer has not acknowledged the watermark notice yet. Wait for acknowledgement before resetting the download.',
      },
      { status: 409 },
    );
  }

  let pdfGenerated = false;

  if (purchase.pdf_status !== 'ready' || !purchase.pdf_path) {
    if (!ebook.pdf_path) {
      return NextResponse.json(
        { error: 'This ebook file is not available.' },
        { status: 422 },
      );
    }

    await serviceClient
      .from('purchases')
      .update({ pdf_status: 'generating' })
      .eq('id', purchase.id);

    const generated = await generatePersonalizedPdf({
      supabase: serviceClient,
      purchaseId: purchase.id,
      ebookId: purchase.ebook_id,
      buyerName: order.buyer_name_snapshot ?? buyer.name,
      buyerMobile: order.buyer_mobile_snapshot ?? buyer.mobile,
      buyerEmail: buyer.email,
      orderNumber: order.order_number,
      ebookTitle: ebook.title,
      purchaseDate: new Date(order.created_at).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
      sourcePdfPath: ebook.pdf_path,
    });

    if (generated.status !== 'ok') {
      await serviceClient
        .from('purchases')
        .update({ pdf_status: 'failed' })
        .eq('id', purchase.id);

      return NextResponse.json(
        {
          error:
            generated.status === 'missing-source'
              ? 'This ebook file is not available.'
              : generated.status === 'too-many-pages'
                ? `This ebook PDF has ${generated.pageCount} pages, over the 2000-page limit for personalized generation. Split or compress it and re-upload.`
                : 'Could not prepare the personalized PDF.',
        },
        { status: 500 },
      );
    }

    const { error: readyError } = await serviceClient
      .from('purchases')
      .update({ pdf_path: generated.path, pdf_status: 'ready' })
      .eq('id', purchase.id);

    if (readyError) {
      logError('Admin reissue: purchase update failed', {
        code: readyError.code,
      });
      return NextResponse.json(
        { error: 'Could not prepare the personalized PDF.' },
        { status: 500 },
      );
    }

    pdfGenerated = true;
  }

  const revoked = await revokeActiveDownloadLinks(serviceClient, purchase.id);

  if (!revoked.ok) {
    return NextResponse.json(
      { error: 'Could not cancel the previous download.' },
      { status: 500 },
    );
  }

  // Hidden download: no copyable link is created or shown. Clearing
  // the issuance flag lets the buyer unlock again from their order
  // page or library, where only a Download PDF button appears.
  const { error: resetError } = await serviceClient
    .from('purchases')
    .update({ download_issued_at: null })
    .eq('id', purchase.id);

  if (resetError) {
    logError('Admin reissue: issuance reset failed', {
      code: resetError.code,
    });
    return NextResponse.json(
      { error: 'Could not reset the buyer download.' },
      { status: 500 },
    );
  }

  const audit = await recordAdminAudit({
    client: supabase,
    serviceClient,
    adminUserId: auth.user.id,
    action: 'download_link.reissued',
    entityType: 'purchase',
    entityId: purchase.id,
    metadata: {
      orderId: purchase.order_id,
      ebookId: purchase.ebook_id,
      pdfGenerated,
      mode: 'buyer_unlock_reset',
    },
  });

  if (!audit.ok) {
    return NextResponse.json(
      {
        error:
          'The buyer download was reset, but the audit record could not be saved. Check the audit log before retrying.',
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return NextResponse.json(
    {
      ok: true,
      message:
        'Done. The previous download was cancelled. Ask the buyer to unlock the ebook again from their order page or library.',
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
