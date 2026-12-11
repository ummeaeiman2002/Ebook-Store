import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it } from 'vitest';

import { extractPdfIdentity } from '@/backend/pdf-check/extract';
import { buildWatermarkLines } from '@/backend/pdf-generation/service';
import { personalizePdf } from '@/backend/pdf-generation/watermark';

async function createStoryPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const page = pdfDoc.addPage([595, 842]);
  page.drawText('Chapter one', { x: 50, y: 780, size: 16, font });
  return pdfDoc.save();
}

describe('PDF identity extraction (Check PDF)', () => {
  it('reads order number and email from a personalized store PDF', async () => {
    const source = await createStoryPdf();
    const personalized = await personalizePdf(source, {
      watermarkLines: buildWatermarkLines(
        'Test Buyer',
        '03001234567',
        'buyer@example.com',
      ),
      license: {
        ebookTitle: 'Haraa Junoon',
        buyerEmail: 'buyer@example.com',
        buyerMobile: '03001234567',
        orderNumber: 'ES-0123456789ABCDEF',
        purchaseDate: '12 December 2026',
      },
    });

    const identity = await extractPdfIdentity(personalized);

    expect(identity.orderNumbers).toContain('ES-0123456789ABCDEF');
    expect(identity.emails).toContain('buyer@example.com');
    expect(identity.mobiles.join(' ')).toContain('03001234567');
    expect(identity.foundInMetadata).toBe(true);
    expect(identity.foundInPageText).toBe(true);
    expect(identity.pageCount).toBe(2);
  });

  it('still traces a copy whose visible marks were removed (metadata only)', async () => {
    // Simulate a leaked copy with pages stripped of visible identity:
    // a fresh document carrying only the store metadata.
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const page = pdfDoc.addPage([595, 842]);
    page.drawText('Chapter one', { x: 50, y: 780, size: 16, font });
    pdfDoc.setTitle('Haraa Junoon');
    pdfDoc.setSubject(
      'Licensed copy. Order ES-0123456789ABCDEF. Buyer buyer@example.com.',
    );
    pdfDoc.setKeywords(['ES-0123456789ABCDEF', 'buyer@example.com']);
    const bytes = await pdfDoc.save();

    const identity = await extractPdfIdentity(bytes);

    expect(identity.orderNumbers).toContain('ES-0123456789ABCDEF');
    expect(identity.emails).toContain('buyer@example.com');
    expect(identity.foundInMetadata).toBe(true);
    expect(identity.foundInPageText).toBe(false);
  });

  it('caps page scanning on very long documents (untrusted input)', async () => {
    const pdfDoc = await PDFDocument.create();
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    for (let i = 0; i < 60; i += 1) {
      const page = pdfDoc.addPage([595, 842]);
      page.drawText(`Filler page ${i}`, { x: 50, y: 780, size: 12, font });
    }
    // Identity planted beyond the scan cap must not be reached, and
    // extraction must still complete normally.
    const last = pdfDoc.getPage(59);
    last.drawText('ES-0123456789ABCDEF buyer@example.com', {
      x: 50,
      y: 700,
      size: 12,
      font,
    });
    const bytes = await pdfDoc.save();

    const identity = await extractPdfIdentity(bytes);

    expect(identity.pageCount).toBe(60);
    expect(identity.orderNumbers).toEqual([]);
    expect(identity.emails).toEqual([]);
  });

  it('reports no identity for a plain PDF', async () => {
    const identity = await extractPdfIdentity(await createStoryPdf());

    expect(identity.orderNumbers).toEqual([]);
    expect(identity.emails).toEqual([]);
    expect(identity.foundInMetadata).toBe(false);
    expect(identity.foundInPageText).toBe(false);
  });
});
