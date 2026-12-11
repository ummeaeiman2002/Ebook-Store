import 'server-only';

import { inflateSync } from 'node:zlib';

import { PDFArray, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';

// Order numbers are generated as ES- + 16 uppercase hex characters
// (see backend/orders/format.ts).
const ORDER_NUMBER_PATTERN = /ES-[0-9A-F]{16}/g;
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const MOBILE_PATTERN = /(?:\+?92|0)3\d{2}[- ]?\d{7}/g;

export type PdfIdentity = {
  orderNumbers: string[];
  emails: string[];
  mobiles: string[];
  /** Where each kind of identifier was found, for honest reporting. */
  foundInMetadata: boolean;
  foundInPageText: boolean;
  pageCount: number;
};

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function decodePdfTextOperators(content: string): string {
  // Text drawn by pdf-lib appears as hex strings (<...> Tj / TJ) or
  // literal strings ((...) Tj). Decode both so identifiers can be
  // matched in plain text.
  const hexDecoded = content.replace(/<([0-9a-fA-F]+)>\s*T[jJ]/g, (_, hex: string) =>
    Buffer.from(hex, 'hex').toString('latin1'),
  );

  return hexDecoded.replace(/\((?:\\.|[^\\()])*\)\s*T[jJ]/g, (match) => {
    const inner = match.slice(1, match.lastIndexOf(')'));
    return inner
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '\r')
      .replace(/\\t/g, '\t')
      .replace(/\\([()\\])/g, '$1');
  });
}

// A suspect PDF is untrusted input: cap decompression and scanning so
// a crafted file (zip-bomb stream, thousands of pages) cannot exhaust
// server memory while the owner checks it.
const MAX_STREAM_BYTES = 8 * 1024 * 1024;
const MAX_PAGES_SCANNED = 25;
const MAX_TEXT_CHARS = 2_000_000;

function readPageText(pdfDoc: PDFDocument, pageIndex: number): string {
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
        try {
          return inflateSync(bytes, {
            maxOutputLength: MAX_STREAM_BYTES,
          }).toString('latin1');
        } catch {
          return '';
        }
      }

      return bytes.toString('latin1');
    })
    .join('\n');

  return decodePdfTextOperators(raw);
}

function findIdentifiers(text: string): {
  orderNumbers: string[];
  emails: string[];
  mobiles: string[];
} {
  return {
    orderNumbers: unique(text.toUpperCase().match(ORDER_NUMBER_PATTERN) ?? []),
    emails: unique(
      (text.match(EMAIL_PATTERN) ?? []).map((email) => email.toLowerCase()),
    ),
    mobiles: unique(text.match(MOBILE_PATTERN) ?? []),
  };
}

/**
 * Reads the hidden identity embedded in a personalized store PDF:
 * document metadata first (survives watermark removal), then the
 * visible page text (license page, watermark, footer) as a fallback.
 * Purely in-memory; the uploaded file is never stored.
 */
export async function extractPdfIdentity(
  pdfBytes: Uint8Array,
): Promise<PdfIdentity> {
  const pdfDoc = await PDFDocument.load(pdfBytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });

  const metadataText = [
    pdfDoc.getTitle() ?? '',
    pdfDoc.getAuthor() ?? '',
    pdfDoc.getSubject() ?? '',
    pdfDoc.getKeywords() ?? '',
    pdfDoc.getProducer() ?? '',
    pdfDoc.getCreator() ?? '',
  ].join(' ');

  const fromMetadata = findIdentifiers(metadataText);
  const foundInMetadata =
    fromMetadata.orderNumbers.length > 0 || fromMetadata.emails.length > 0;

  // Scan page text until an order number or email turns up; the
  // license page is first, so this normally stops immediately.
  let pageText = '';
  const pageCount = pdfDoc.getPageCount();
  const scanLimit = Math.min(pageCount, MAX_PAGES_SCANNED);
  for (let i = 0; i < scanLimit; i += 1) {
    pageText += `\n${readPageText(pdfDoc, i)}`;
    if (pageText.length > MAX_TEXT_CHARS) {
      pageText = pageText.slice(0, MAX_TEXT_CHARS);
      break;
    }
    const soFar = findIdentifiers(pageText);
    if (soFar.orderNumbers.length > 0 && soFar.emails.length > 0) {
      break;
    }
    if (i >= 9 && (soFar.orderNumbers.length > 0 || soFar.emails.length > 0)) {
      break;
    }
  }

  const fromPages = findIdentifiers(pageText);
  const foundInPageText =
    fromPages.orderNumbers.length > 0 || fromPages.emails.length > 0;

  return {
    orderNumbers: unique([...fromMetadata.orderNumbers, ...fromPages.orderNumbers]),
    emails: unique([...fromMetadata.emails, ...fromPages.emails]),
    mobiles: unique([...fromMetadata.mobiles, ...fromPages.mobiles]),
    foundInMetadata,
    foundInPageText,
    pageCount,
  };
}
