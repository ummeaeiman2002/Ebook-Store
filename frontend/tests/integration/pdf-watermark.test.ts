import { inflateSync } from 'node:zlib';

import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFRawStream,
  StandardFonts,
} from 'pdf-lib';
import { describe, expect, it } from 'vitest';

import { WATERMARK_WARNING } from '@/backend/pdf-generation/constants';
import { buildWatermarkLines } from '@/backend/pdf-generation/service';
import {
  applyWatermark,
  personalizePdf,
  sanitizePdfText,
} from '@/backend/pdf-generation/watermark';

function readPageContent(pdfDoc: PDFDocument, pageIndex: number): string {
  const contents = pdfDoc.getPage(pageIndex).node.Contents();

  if (!contents) {
    return '';
  }

  const refs = contents instanceof PDFArray ? contents.asArray() : [contents];

  const raw = refs
    .map((ref) => {
      const stream = pdfDoc.context.lookup(ref);

      if (!(stream instanceof PDFRawStream)) {
        return '';
      }

      const filter = stream.dict.get(PDFName.of('Filter'));
      const bytes = Buffer.from(stream.contents);

      if (filter?.toString() === '/FlateDecode') {
        return inflateSync(bytes).toString('latin1');
      }

      return bytes.toString('latin1');
    })
    .join('\n');

  return raw.replace(
    /<([0-9a-fA-F]+)>\s*Tj/g,
    (_, hex: string) => Buffer.from(hex, 'hex').toString('latin1'),
  );
}

async function createTwoPagePdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (const label of ['Page one', 'Page two']) {
    const page = pdfDoc.addPage([400, 600]);
    page.drawText(label, { x: 40, y: 540, size: 18, font });
  }

  return pdfDoc.save();
}

describe('PDF watermarking', () => {
  it('sanitizes text the standard PDF font cannot encode', () => {
    expect(sanitizePdfText('buyer@example.com')).toBe('buyer@example.com');
    expect(sanitizePdfText('عشقِ زارون')).toMatch(/^[? ]+$/);
    expect(sanitizePdfText('a\u0000b\nc')).toBe('a?b c');
    expect(sanitizePdfText('It’s fine…')).toBe('It’s fine…');
  });

  it('personalizes a PDF with an Urdu title and unicode email without failing', async () => {
    const source = await createTwoPagePdf();
    const output = await personalizePdf(source, {
      watermarkLines: buildWatermarkLines(
        'Test Buyer',
        '03001234567',
        'ayesha.خان@example.com',
      ),
      license: {
        ebookTitle: 'عشقِ زارون',
        buyerEmail: 'ayesha.خان@example.com',
        buyerMobile: '03001234567',
        orderNumber: 'ES-0123456789ABCDEF',
        purchaseDate: '12 December 2026',
      },
    });

    const result = await PDFDocument.load(output);
    expect(result.getPageCount()).toBe(3);
    expect(result.getSubject()).toContain('ES-0123456789ABCDEF');
  });

  it('builds watermark lines with email and mobile only (no name)', () => {
    expect(
      buildWatermarkLines('  Test   Buyer ', ' 03001234567 ', ' buyer@example.com '),
    ).toEqual(['buyer@example.com', '03001234567']);
  });

  it('applies the buyer watermark and warning to every page', async () => {
    const source = await createTwoPagePdf();
    const watermarkLines = buildWatermarkLines(
      'Test Buyer',
      '03001234567',
      'buyer@example.com',
    );

    const output = await applyWatermark(source, watermarkLines);
    const result = await PDFDocument.load(output);

    expect(output.byteLength).toBeGreaterThan(source.byteLength);
    expect(result.getPageCount()).toBe(2);

    for (let index = 0; index < result.getPageCount(); index += 1) {
      const content = readPageContent(result, index);

      for (const line of watermarkLines) {
        expect(content).toContain(line);
        // Single centered block per page: each identity line is drawn once.
        expect(content.split(line).length - 1).toBe(1);
      }
      // The buyer name is collected for the order but never stamped.
      expect(content).not.toContain('Test Buyer');
      expect(content).toContain(WATERMARK_WARNING);
      // Diagonal placement: a rotation matrix (cos/sin of 30 degrees)
      // appears in the text matrix of the watermark lines.
      expect(content).toContain('0.866025');
    }
  });

  it('personalizes with a license page first and hidden identity metadata', async () => {
    const source = await createTwoPagePdf();
    const watermarkLines = buildWatermarkLines(
      'Test Buyer',
      '03001234567',
      'buyer@example.com',
    );

    const output = await personalizePdf(source, {
      watermarkLines,
      license: {
        ebookTitle: 'Haraa Junoon',
        buyerEmail: 'buyer@example.com',
        buyerMobile: '03001234567',
        orderNumber: 'ES-0123456789ABCDEF',
        purchaseDate: '12 December 2026',
      },
    });
    const result = await PDFDocument.load(output);

    // License page inserted before the two story pages.
    expect(result.getPageCount()).toBe(3);

    const licenseContent = readPageContent(result, 0);
    expect(licenseContent).toContain('Huma Qureshi Ebooks');
    expect(licenseContent).toContain('Licensed Copy');
    expect(licenseContent).toContain('Haraa Junoon');
    expect(licenseContent).toContain('buyer@example.com');
    expect(licenseContent).toContain('03001234567');
    expect(licenseContent).toContain('ES-0123456789ABCDEF');
    expect(licenseContent).toContain('12 December 2026');
    // No diagonal watermark on the license page.
    expect(licenseContent).not.toContain('0.866025');

    // Story pages keep the diagonal watermark and warning.
    for (let index = 1; index < result.getPageCount(); index += 1) {
      const content = readPageContent(result, index);
      expect(content).toContain('buyer@example.com');
      expect(content).toContain('03001234567');
      expect(content).toContain(WATERMARK_WARNING);
      expect(content).toContain('0.866025');
    }

    // Hidden identity survives in document metadata.
    expect(result.getTitle()).toBe('Haraa Junoon');
    expect(result.getSubject()).toContain('ES-0123456789ABCDEF');
    expect(result.getSubject()).toContain('buyer@example.com');
    expect(result.getKeywords()).toContain('ES-0123456789ABCDEF');
    expect(result.getKeywords()).toContain('buyer@example.com');
  });
});
