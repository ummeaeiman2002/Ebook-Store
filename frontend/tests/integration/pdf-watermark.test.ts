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
import { applyWatermark } from '@/backend/pdf-generation/watermark';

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
        // Two diagonal bands per page: each identity line is drawn twice.
        expect(content.split(line).length - 1).toBeGreaterThanOrEqual(2);
      }
      // The buyer name is collected for the order but never stamped.
      expect(content).not.toContain('Test Buyer');
      expect(content).toContain(WATERMARK_WARNING);
      // Diagonal placement: a rotation matrix (cos/sin of 30 degrees)
      // appears in the text matrix of the watermark lines.
      expect(content).toContain('0.866025');
    }
  });
});
