import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { buyerInputSchema } from '@/backend/buyers/validation';
import { issueDownloadLink } from '@/backend/downloads/service';
import { logError } from '@/backend/lib/logger';
import { generatePersonalizedPdf } from '@/backend/pdf-generation/service';
import type { PdfStatus } from '@/types/domain';

type PurchaseRow = {
  id: string;
  order_id: string;
  ebook_id: string;
  buyer_id: string;
  pdf_path: string | null;
  pdf_status: PdfStatus;
  watermark_acknowledged_at: string | null;
  download_issued_at: string | null;
};

export type PrepareDeliveryResult =
  | { status: 'ok'; token: string; expiresAt: string; purchaseId: string }
  | { status: 'preorder-not-released'; releaseAt: string }
  | { status: 'not-paid' }
  | { status: 'not-found' }
  | { status: 'link-already-issued' }
  | { status: 'missing-source' }
  | { status: 'error' };

const PURCHASE_FIELDS =
  'id,order_id,ebook_id,buyer_id,pdf_path,pdf_status,watermark_acknowledged_at,download_issued_at';

async function loadPurchase(
  supabase: SupabaseClient,
  orderId: string,
  ebookId: string,
): Promise<PurchaseRow | null> {
  const { data, error } = await supabase
    .from('purchases')
    .select(PURCHASE_FIELDS)
    .eq('order_id', orderId)
    .eq('ebook_id', ebookId)
    .maybeSingle();

  if (error) {
    logError('Delivery: purchase lookup failed', { code: error.code });
    return null;
  }

  return (data as PurchaseRow | null) ?? null;
}

export type EnsurePurchaseResult =
  | {
      status: 'ok';
      purchase: PurchaseRow;
      orderId: string;
      orderNumber: string;
      ebookId: string;
      pdfGenerated: boolean;
    }
  | { status: 'preorder-not-released'; releaseAt: string }
  | { status: 'not-paid' }
  | { status: 'not-found' }
  | { status: 'missing-source' }
  | { status: 'error' };

/**
 * Shared fulfillment core: validates the order is paid, resolves the
 * target ebook (bundle orders require ebookId naming one of the
 * order's items; each item unlocks on its own release date), ensures
 * the purchase row exists with the watermark acknowledgement recorded,
 * and generates the personalized PDF when it is not ready yet. It does
 * NOT issue a download link: the guest one-time flow claims issuance
 * in prepareBuyerDelivery below, while the buyer library reissue path
 * revokes and re-issues under its own audit. Callers must have already
 * collected the buyer's watermark acknowledgement.
 */
export async function ensurePurchaseReady(
  supabase: SupabaseClient,
  orderId: string,
  ebookId?: string,
): Promise<EnsurePurchaseResult> {
  const { data: order, error: orderError } = await supabase
    .from('orders')
    .select(
      'id,order_number,status,ebook_id,bundle_id,buyer_id,buyer_name_snapshot,buyer_mobile_snapshot,created_at',
    )
    .eq('id', orderId)
    .maybeSingle();

  if (orderError) {
    logError('Delivery: order lookup failed', { code: orderError.code });
    return { status: 'error' };
  }

  if (!order) {
    return { status: 'not-found' };
  }

  if (order.status !== 'paid') {
    return { status: 'not-paid' };
  }

  // Resolve which ebook this delivery is for. A bundle order only
  // delivers ebooks listed in its order_items; a single-ebook order
  // only delivers its own ebook.
  let targetEbookId: string;

  if (order.bundle_id) {
    if (!ebookId) {
      return { status: 'not-found' };
    }

    const { data: item, error: itemError } = await supabase
      .from('order_items')
      .select('ebook_id')
      .eq('order_id', order.id)
      .eq('ebook_id', ebookId)
      .maybeSingle();

    if (itemError) {
      logError('Delivery: order item lookup failed', { code: itemError.code });
      return { status: 'error' };
    }

    if (!item) {
      return { status: 'not-found' };
    }

    targetEbookId = ebookId;
  } else {
    if (!order.ebook_id || (ebookId && ebookId !== order.ebook_id)) {
      return { status: 'not-found' };
    }

    targetEbookId = order.ebook_id;
  }

  const [{ data: buyer, error: buyerError }, { data: ebook, error: ebookError }] =
    await Promise.all([
      supabase
        .from('buyers')
        .select('name,email,mobile')
        .eq('id', order.buyer_id)
        .maybeSingle(),
      supabase
        .from('ebooks')
        .select('title,pdf_path,release_at')
        .eq('id', targetEbookId)
        .maybeSingle(),
    ]);

  if (buyerError || ebookError) {
    logError('Delivery: related record lookup failed', {
      buyer: buyerError?.code,
      ebook: ebookError?.code,
    });
    return { status: 'error' };
  }

  if (!buyer || !ebook) {
    return { status: 'error' };
  }

  // Pre-order guard: no PDF is generated and no link is issued before
  // the ebook's current release moment. Orders follow the ebook's
  // release_at, so moving the date moves every pre-order with it.
  if (ebook.release_at) {
    const release = new Date(ebook.release_at).getTime();

    if (Number.isFinite(release) && release > Date.now()) {
      return { status: 'preorder-not-released', releaseAt: ebook.release_at };
    }
  }

  // The watermark identity comes from the checkout snapshot on the order,
  // so a later order placed with the same email can never rewrite the
  // name/mobile printed on this buyer's copy.
  const parsedBuyer = buyerInputSchema.safeParse({
    name: order.buyer_name_snapshot ?? buyer.name,
    email: buyer.email,
    mobile: order.buyer_mobile_snapshot ?? buyer.mobile,
  });

  if (!parsedBuyer.success) {
    logError('Delivery: buyer details failed validation');
    return { status: 'error' };
  }

  let purchase = await loadPurchase(supabase, order.id, targetEbookId);

  if (!purchase) {
    const acknowledgedAt = new Date().toISOString();
    const { data: created, error: createError } = await supabase
      .from('purchases')
      .insert({
        order_id: order.id,
        ebook_id: targetEbookId,
        buyer_id: order.buyer_id,
        pdf_status: 'pending',
        watermark_acknowledged_at: acknowledgedAt,
      })
      .select(PURCHASE_FIELDS)
      .single();

    if (createError) {
      if (createError.code !== '23505') {
        logError('Delivery: purchase create failed', {
          code: createError.code,
        });
        return { status: 'error' };
      }

      purchase = await loadPurchase(supabase, order.id, targetEbookId);
    } else {
      purchase = created as PurchaseRow;
    }
  }

  if (!purchase) {
    return { status: 'error' };
  }

  if (!purchase.watermark_acknowledged_at) {
    const { error: acknowledgeError } = await supabase
      .from('purchases')
      .update({ watermark_acknowledged_at: new Date().toISOString() })
      .eq('id', purchase.id);

    if (acknowledgeError) {
      logError('Delivery: acknowledgement update failed', {
        code: acknowledgeError.code,
      });
      return { status: 'error' };
    }
  }

  let pdfGenerated = false;

  if (purchase.pdf_status !== 'ready' || !purchase.pdf_path) {
    if (!ebook.pdf_path) {
      return { status: 'missing-source' };
    }

    await supabase
      .from('purchases')
      .update({ pdf_status: 'generating' })
      .eq('id', purchase.id);

    const generated = await generatePersonalizedPdf({
      supabase,
      purchaseId: purchase.id,
      ebookId: targetEbookId,
      buyerName: parsedBuyer.data.name,
      buyerMobile: parsedBuyer.data.mobile,
      buyerEmail: parsedBuyer.data.email,
      orderNumber: order.order_number,
      ebookTitle: ebook.title,
      purchaseDate: new Date(order.created_at).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
      sourcePdfPath: ebook.pdf_path,
    });

    if (generated.status === 'missing-source') {
      await supabase
        .from('purchases')
        .update({ pdf_status: 'failed' })
        .eq('id', purchase.id);
      return { status: 'missing-source' };
    }

    if (generated.status !== 'ok') {
      await supabase
        .from('purchases')
        .update({ pdf_status: 'failed' })
        .eq('id', purchase.id);
      return { status: 'error' };
    }

    const { error: readyError } = await supabase
      .from('purchases')
      .update({ pdf_path: generated.path, pdf_status: 'ready' })
      .eq('id', purchase.id);

    if (readyError) {
      logError('Delivery: purchase ready update failed', {
        code: readyError.code,
      });
      return { status: 'error' };
    }

    purchase = {
      ...purchase,
      pdf_path: generated.path,
      pdf_status: 'ready',
    };
    pdfGenerated = true;
  }

  return {
    status: 'ok',
    purchase,
    orderId: order.id,
    orderNumber: order.order_number,
    ebookId: targetEbookId,
    pdfGenerated,
  };
}

/**
 * Guest one-time delivery: prepares the personalized PDF and issues
 * its single download link. The library reissue path deliberately
 * does not reuse the one-time claim below; it revokes and re-issues
 * under session ownership checks instead.
 */
export async function prepareBuyerDelivery(
  supabase: SupabaseClient,
  orderId: string,
  ebookId?: string,
): Promise<PrepareDeliveryResult> {
  const ensured = await ensurePurchaseReady(supabase, orderId, ebookId);

  if (ensured.status !== 'ok') {
    return ensured;
  }

  const purchase = ensured.purchase;

  // Buyer self-service issuance is allowed only once per purchase. The
  // download_issued_at flag survives retention cleanup of expired link
  // rows, so expired links can never be self-renewed (constitution §6).
  // Claim the flag with a single conditional update so two concurrent
  // requests cannot both pass the check.
  if (purchase.download_issued_at) {
    return { status: 'link-already-issued' };
  }

  const { data: claimed, error: claimError } = await supabase
    .from('purchases')
    .update({ download_issued_at: new Date().toISOString() })
    .eq('id', purchase.id)
    .is('download_issued_at', null)
    .select('id')
    .maybeSingle();

  if (claimError) {
    logError('Delivery: issuance claim failed', { code: claimError.code });
    return { status: 'error' };
  }

  if (!claimed) {
    return { status: 'link-already-issued' };
  }

  const issued = await issueDownloadLink(supabase, {
    purchaseId: purchase.id,
    createdBy: null,
  });

  if (issued.status !== 'ok') {
    // Release the claim so the buyer can retry after a transient failure.
    await supabase
      .from('purchases')
      .update({ download_issued_at: null })
      .eq('id', purchase.id);
    return { status: 'error' };
  }

  return {
    status: 'ok',
    token: issued.token,
    expiresAt: issued.expiresAt,
    purchaseId: purchase.id,
  };
}
