import { inflateSync } from 'node:zlib';

import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFRawStream,
  StandardFonts,
} from 'pdf-lib';
import { describe, expect, it } from 'vitest';

import { SAMPLE_FOOTER_WARNING } from '@/backend/pdf-generation/constants';
import { buildSamplePdf } from '@/backend/pdf-generation/watermark';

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

async function createPdf(pageCount: number): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (let index = 0; index < pageCount; index += 1) {
    const page = pdfDoc.addPage([400, 600]);
    page.drawText(`Story page ${index + 1}`, { x: 40, y: 540, size: 18, font });
  }

  return pdfDoc.save();
}

describe('buildSamplePdf', () => {
  it('copies the first N pages and appends a closing page', async () => {
    const source = await createPdf(12);
    const output = await buildSamplePdf(source, {
      ebookTitle: 'Haraa Junoon',
      pageCount: 8,
    });

    const result = await PDFDocument.load(output);

    // 8 story pages + 1 closing page.
    expect(result.getPageCount()).toBe(9);
    expect(readPageContent(result, 0)).toContain('Story page 1');
    expect(readPageContent(result, 7)).toContain('Story page 8');
    // Page 9 of the source is not included.
    for (let index = 0; index < result.getPageCount(); index += 1) {
      expect(readPageContent(result, index)).not.toContain('Story page 9');
    }
  });

  it('stamps the free-sample watermark and footer on every story page', async () => {
    const source = await createPdf(3);
    const output = await buildSamplePdf(source, {
      ebookTitle: 'Haraa Junoon',
      pageCount: 3,
    });

    const result = await PDFDocument.load(output);

    for (let index = 0; index < 3; index += 1) {
      const content = readPageContent(result, index);
      expect(content).toContain('Free Sample');
      expect(content).toContain('Huma Qureshi Ebooks');
      expect(content).toContain(SAMPLE_FOOTER_WARNING);
      // Diagonal placement (cos of 30 degrees in the text matrix).
      expect(content).toContain('0.866025');
    }
  });

  it('adds an end page pointing to the complete novel', async () => {
    const source = await createPdf(2);
    const output = await buildSamplePdf(source, {
      ebookTitle: 'Haraa Junoon',
      pageCount: 2,
    });

    const result = await PDFDocument.load(output);
    const endContent = readPageContent(result, result.getPageCount() - 1);

    expect(endContent).toContain('End of free sample');
    expect(endContent).toContain('Read the complete novel: Haraa Junoon');
    expect(endContent).toContain('Huma Qureshi Ebooks');
    expect(endContent).toContain('store.humaqureshinovels.com');
  });

  it('sets sample metadata', async () => {
    const source = await createPdf(2);
    const output = await buildSamplePdf(source, {
      ebookTitle: 'Haraa Junoon',
      pageCount: 2,
    });

    // updateMetadata: false so pdf-lib does not overwrite the stored
    // producer in memory before we read it back.
    const result = await PDFDocument.load(output, { updateMetadata: false });

    expect(result.getTitle()).toBe('Haraa Junoon (Free Sample)');
    expect(result.getProducer()).toBe('Huma Qureshi Ebooks');
    expect(result.getAuthor()).toBe('Huma Qureshi Ebooks');
  });

  it('clamps the page count to the book length', async () => {
    const source = await createPdf(3);
    const output = await buildSamplePdf(source, {
      ebookTitle: 'Short Novel',
      pageCount: 50,
    });

    const result = await PDFDocument.load(output);

    // All 3 pages + closing page.
    expect(result.getPageCount()).toBe(4);
    expect(readPageContent(result, 2)).toContain('Story page 3');
  });

  it('handles an Urdu title without failing and keeps it in metadata', async () => {
    const source = await createPdf(2);
    const output = await buildSamplePdf(source, {
      ebookTitle: 'عشقِ زارون',
      pageCount: 2,
    });

    const result = await PDFDocument.load(output);

    expect(result.getPageCount()).toBe(3);
    expect(result.getTitle()).toBe('عشقِ زارون (Free Sample)');
    expect(readPageContent(result, 2)).toContain('End of free sample');
  });

  it('strips annotations from copied pages', async () => {
    const sourceDoc = await PDFDocument.create();
    const font = await sourceDoc.embedFont(StandardFonts.Helvetica);
    const page = sourceDoc.addPage([400, 600]);
    page.drawText('Story page 1', { x: 40, y: 540, size: 18, font });
    page.node.set(
      PDFName.of('Annots'),
      sourceDoc.context.obj([
        sourceDoc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: [0, 0, 100, 100],
        }),
      ]),
    );
    const source = await sourceDoc.save();

    const output = await buildSamplePdf(source, {
      ebookTitle: 'Linked Novel',
      pageCount: 1,
    });

    const result = await PDFDocument.load(output);
    // pdf-lib leaves an empty Annots array behind when drawing; the
    // invariant is that no annotation entries survive.
    const annots = result.getPage(0).node.Annots();
    expect(annots?.size() ?? 0).toBe(0);
  });
});
