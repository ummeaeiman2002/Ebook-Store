import 'server-only';

import { createHash } from 'crypto';

import { logError } from '@/backend/lib/logger';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import type { SupabaseClient } from '@supabase/supabase-js';
import { PdfTooManyPagesError, personalizePdf } from './watermark';

const EBOOKS_BUCKET = 'ebooks';
const PURCHASES_BUCKET = 'purchases';

export function buildWatermarkLines(
  _name: string,
  mobile: string,
  email: string,
): string[] {
  const safeMobile = mobile.trim().replace(/\s+/g, ' ').slice(0, 40);
  const safeEmail = email.trim().replace(/\s+/g, ' ').slice(0, 120);
  // Only the email (largest line) and mobile number are stamped: a name
  // can be a nickname, while the checkout email and mobile identify the
  // buyer unambiguously. The name is still collected for the order.
  return [safeEmail, safeMobile].filter((line) => line.length > 0);
}

export type GeneratePersonalizedPdfResult =
  | { status: 'ok'; path: string }
  | { status: 'missing-source' }
  | { status: 'too-many-pages'; pageCount: number }
  | { status: 'error' };

export async function generatePersonalizedPdf(args: {
  supabase: SupabaseClient;
  purchaseId: string;
  ebookId: string;
  buyerName: string;
  buyerMobile: string;
  buyerEmail: string;
  orderNumber: string;
  ebookTitle: string;
  purchaseDate: string;
  sourcePdfPath: string | null;
}): Promise<GeneratePersonalizedPdfResult> {
  if (!args.sourcePdfPath) {
    return { status: 'missing-source' };
  }

  try {
    const { data: source, error: downloadError } = await args.supabase.storage
      .from(EBOOKS_BUCKET)
      .download(args.sourcePdfPath);

    if (downloadError || !source) {
      logError('PDF gen: failed to download source', { code: downloadError?.message });
      return { status: 'error' };
    }

    const arrayBuffer = await source.arrayBuffer();
    const inputBytes = new Uint8Array(arrayBuffer);
    const watermarkLines = buildWatermarkLines(
      args.buyerName,
      args.buyerMobile,
      args.buyerEmail,
    );
    const watermarkedBytes = await personalizePdf(inputBytes, {
      watermarkLines,
      license: {
        ebookTitle: args.ebookTitle,
        buyerEmail: args.buyerEmail,
        buyerMobile: args.buyerMobile,
        orderNumber: args.orderNumber,
        purchaseDate: args.purchaseDate,
      },
    });

    const hash = createHash('sha256').update(watermarkedBytes).digest('hex').slice(0, 16);
    const filename = args.purchaseId + '-' + hash + '.pdf';
    const destinationPath = 'purchases/' + args.ebookId + '/' + filename;

    const { error: uploadError } = await args.supabase.storage
      .from(PURCHASES_BUCKET)
      .upload(destinationPath, watermarkedBytes, {
        contentType: 'application/pdf',
        upsert: true,
      });

    if (uploadError) {
      logError('PDF gen: failed to upload', { code: uploadError.message });
      return { status: 'error' };
    }

    return { status: 'ok', path: destinationPath };
  } catch (error) {
    if (error instanceof PdfTooManyPagesError) {
      // Admin-visible: logged with the ebook id, the purchase is
      // marked pdf_status=failed by the caller, and the admin reissue
      // route returns this reason instead of a generic failure.
      logError('PDF gen: source PDF exceeds page cap', {
        ebookId: args.ebookId,
        pageCount: error.pageCount,
      });
      return { status: 'too-many-pages', pageCount: error.pageCount };
    }

    logError('PDF gen: unexpected error');
    return { status: 'error' };
  }
}

export async function generatePersonalizedPdfWithServiceRole(args: {
  purchaseId: string;
  ebookId: string;
  buyerName: string;
  buyerMobile: string;
  buyerEmail: string;
  orderNumber: string;
  ebookTitle: string;
  purchaseDate: string;
  sourcePdfPath: string | null;
}): Promise<GeneratePersonalizedPdfResult> {
  const supabase = createSupabaseServiceRoleClient();
  if (!supabase) {
    return { status: 'error' };
  }
  return generatePersonalizedPdf({ supabase, ...args });
}
