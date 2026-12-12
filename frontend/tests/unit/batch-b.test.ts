import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

import { resolveEbookPrice } from '@/features/ebooks/price';
import {
  formatKarachiDateTime,
  orderTotalLabel,
} from '@/features/orders/format';
import {
  buildProductJsonLd,
  buildProductMetadata,
  serializeJsonLd,
} from '@/lib/seo';
import {
  PdfTooManyPagesError,
  personalizePdf,
} from '@/backend/pdf-generation/watermark';
import { MAX_PERSONALIZED_PDF_PAGES } from '@/backend/pdf-generation/constants';

describe('catalog preorder local price basis (F1)', () => {
  it('resolves the preorder USD amount, not the regular price', () => {
    const price = resolveEbookPrice(
      {
        price_pkr: 1000,
        price_usd_cents: 500,
        release_at: new Date(Date.now() + 86_400_000).toISOString(),
        preorder_price_pkr: 700,
        preorder_price_usd_cents: 299,
      },
      'USD',
    );

    // The catalog converts price.amount to the local display price;
    // it must be the 299 preorder amount checkout will charge.
    expect(price.amount).toBe(299);
    expect(price.regularAmount).toBe(500);
  });
});

describe('order total label + Karachi time (F7)', () => {
  it('only says Total paid for paid orders', () => {
    expect(orderTotalLabel('paid')).toBe('Total paid');
    expect(orderTotalLabel('pending_payment')).toBe('Total due');
    expect(orderTotalLabel('refunded')).toBe('Total refunded');
    expect(orderTotalLabel('cancelled')).toBe('Order total');
  });

  it('formats in Asia/Karachi with a label', () => {
    // 2026-12-12T16:15:00Z is 21:15 in Karachi (UTC+5).
    const formatted = formatKarachiDateTime('2026-12-12T16:15:00.000Z');
    expect(formatted).toContain('12 December 2026');
    expect(formatted).toContain('9:15');
    expect(formatted).toContain('Pakistan time');
  });
});

describe('product SEO metadata + JSON-LD (F5)', () => {
  const input = {
    name: 'Haraa Junoon',
    description: 'A novel.',
    path: '/ebooks/haraa-junoon',
    imageUrl: 'https://example.supabase.co/storage/v1/object/public/covers/x.jpg',
    priceAmount: 499,
    priceCurrency: 'USD' as const,
    available: true,
  };

  it('builds canonical, OG and Twitter with the cover image', () => {
    const metadata = buildProductMetadata(input);
    expect(metadata.alternates?.canonical).toContain('/ebooks/haraa-junoon');
    expect(metadata.openGraph).toMatchObject({
      title: 'Haraa Junoon',
      images: [{ url: input.imageUrl }],
    });
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      images: [input.imageUrl],
    });
  });

  it('builds Product/Offer JSON-LD with decimal price', () => {
    const jsonLd = buildProductJsonLd(input);
    expect(jsonLd['@type']).toBe('Product');
    expect(jsonLd.offers).toMatchObject({
      '@type': 'Offer',
      priceCurrency: 'USD',
      price: '4.99',
      availability: 'https://schema.org/InStock',
    });
    expect(
      buildProductJsonLd({ ...input, available: false }).offers.availability,
    ).toBe('https://schema.org/OutOfStock');
  });

  it('serializes JSON-LD without script breakout', () => {
    const serialized = serializeJsonLd({ name: '</script><script>' });
    expect(serialized).not.toContain('</script>');
    expect(serialized).toContain('\\u003c/script>');
  });
});

describe('personalized PDF page cap (P3)', () => {
  it('rejects sources over the page cap', async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < MAX_PERSONALIZED_PDF_PAGES + 1; i += 1) {
      doc.addPage([200, 200]);
    }
    const bytes = await doc.save();

    await expect(
      personalizePdf(bytes, {
        watermarkLines: ['buyer@example.com'],
        license: {
          ebookTitle: 'Huge',
          buyerEmail: 'buyer@example.com',
          buyerMobile: '03000000000',
          orderNumber: 'HQ-TEST',
          purchaseDate: '12 December 2026',
        },
      }),
    ).rejects.toBeInstanceOf(PdfTooManyPagesError);
  }, 30_000);
});
