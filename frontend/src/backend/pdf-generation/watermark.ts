import 'server-only';

import {
  degrees,
  PDFDocument,
  PDFName,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';

import {
  MAX_PERSONALIZED_PDF_PAGES,
  SAMPLE_FOOTER_WARNING,
  SAMPLE_WATERMARK_LINES,
  WATERMARK_WARNING,
} from './constants';

/**
 * pdf-lib standard fonts only encode WinAnsi characters; drawText
 * throws on anything else (e.g. an Urdu ebook title or a buyer email
 * with non-Latin letters), which would break PDF generation for that
 * buyer. Replace unencodable characters and control characters with
 * safe equivalents so personalization can never fail on buyer input.
 */
const WINANSI_EXTRA = new Set([
  0x20ac, 0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2026, 0x2022,
  0x0152, 0x0153, 0x0160, 0x0161, 0x0178, 0x017d, 0x017e, 0x0192, 0x02c6,
  0x02dc, 0x2020, 0x2021, 0x2030, 0x2039, 0x203a, 0x2122,
]);

export function sanitizePdfText(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x20 && code <= 0x7e) {
      out += ch;
    } else if (code >= 0xa0 && code <= 0xff) {
      out += ch;
    } else if (WINANSI_EXTRA.has(code)) {
      out += ch;
    } else if (code === 0x09 || code === 0x0a || code === 0x0d) {
      out += ' ';
    } else {
      out += '?';
    }
  }
  return out;
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

// Tilted watermark across the page, in the classic diagonal style.
// pdf-lib rotates counterclockwise, so +30 degrees slopes the text upward
// to the right (the same visual tilt as CSS rotate(-30deg)).
// A single identity block sits exactly at the center of the page: the
// email line (the largest line) is centered on the page center at about
// the full page width, with the mobile number below it after a clear
// gap; low opacity keeps the novel text clearly readable underneath.
const WATERMARK_ANGLE_DEGREES = 30;
const WATERMARK_OPACITY = 0.14;
// The email line spans about the full page width along the tilt.
const WATERMARK_WIDTH_RATIO = 1.0;
// The mobile line is set smaller than the email line so the email stays
// the dominant identity mark.
const WATERMARK_SECONDARY_SIZE_RATIO = 0.62;
// Clear space between the email line and the mobile line, as a multiple
// of the email font size: wide enough that the two lines read as clearly
// separated, close enough to still read as one block.
const WATERMARK_LINE_GAP_RATIO = 1.6;

export type LicensePageInfo = {
  ebookTitle: string;
  buyerEmail: string;
  buyerMobile: string;
  orderNumber: string;
  purchaseDate: string;
};

export type PdfIdentityMetadata = {
  ebookTitle: string;
  orderNumber: string;
  buyerEmail: string;
};

function stampWatermarkOnPage(
  page: PDFPage,
  font: PDFFont,
  rawWatermarkLines: string[],
  footerWarning: string = WATERMARK_WARNING,
): void {
  const watermarkLines = rawWatermarkLines.map(sanitizePdfText);
  const { width, height } = page.getSize();
  const rotation = page.getRotation();

  // Work in page's natural coordinates where possible
  const size =
    rotation.angle % 180 === 0 ? { width, height } : { width: height, height: width };
  const centerX = size.width / 2;
  const centerY = size.height / 2;

  // Size the email line (first line) to about the full page width
  // along the tilt, keeping the novel text readable underneath at low
  // opacity.
  const angleRad = (WATERMARK_ANGLE_DEGREES * Math.PI) / 180;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const targetWidth = size.width * WATERMARK_WIDTH_RATIO;
  const emailLine = watermarkLines[0] ?? ' ';
  const emailUnitWidth = font.widthOfTextAtSize(emailLine || ' ', 100);
  const emailFontSize = clamp((targetWidth / emailUnitWidth) * 100, 24, 160);
  // Visual text height above the baseline (ascender only): glyphs sit
  // between the baseline and the ascender, so half of this is the true
  // visual center offset. Using the full height (with descender) would
  // place the glyphs below the intended center.
  const emailTextHeight = font.heightAtSize(emailFontSize, { descender: false });

  // Line centers are offset along the direction perpendicular to the
  // tilted text, so the gap between lines stays even across the block.
  // The email line's center sits exactly on the page center; each
  // following line sits below the previous one with a clear gap.
  const perpX = -sin;
  const perpY = cos;
  let prevCenterX = centerX;
  let prevCenterY = centerY;
  let prevTextHeight = emailTextHeight;

  watermarkLines.forEach((line, index) => {
    let fontSize = emailFontSize;
    if (index > 0) {
      fontSize = emailFontSize * WATERMARK_SECONDARY_SIZE_RATIO;
      // Never let a secondary line overflow the target width.
      const unitWidth = font.widthOfTextAtSize(line || ' ', 100);
      fontSize = Math.min(fontSize, (targetWidth / unitWidth) * 100);
    }
    const textWidth = font.widthOfTextAtSize(line, fontSize);
    const textHeight = font.heightAtSize(fontSize, { descender: false });

    let lineCenterX = prevCenterX;
    let lineCenterY = prevCenterY;
    if (index > 0) {
      const centerDistance =
        (prevTextHeight + textHeight) / 2 +
        WATERMARK_LINE_GAP_RATIO * emailFontSize;
      lineCenterX = prevCenterX - perpX * centerDistance;
      lineCenterY = prevCenterY - perpY * centerDistance;
    }

    // Back out the rotated half-extents so the tilted line sits exactly
    // on its desired visual center.
    const halfW = textWidth / 2;
    const halfH = textHeight / 2;

    page.drawText(line, {
      x: lineCenterX - (halfW * cos - halfH * sin),
      y: lineCenterY - (halfW * sin + halfH * cos),
      size: fontSize,
      font,
      color: rgb(0.4, 0.4, 0.4),
      opacity: WATERMARK_OPACITY,
      rotate: degrees(WATERMARK_ANGLE_DEGREES),
    });

    prevCenterX = lineCenterX;
    prevCenterY = lineCenterY;
    prevTextHeight = textHeight;
  });

  stampFooterWarning(page, font, size, footerWarning);
}

function stampFooterWarning(
  page: PDFPage,
  font: PDFFont,
  size: { width: number; height: number },
  warning: string = WATERMARK_WARNING,
): void {
  // Footer warning, shrunk to fit the page width when needed.
  let footerFontSize = clamp(Math.min(size.width, size.height) * 0.01, 8, 11);
  const maxFooterWidth = size.width * 0.92;
  const rawFooterWidth = font.widthOfTextAtSize(warning, footerFontSize);
  if (rawFooterWidth > maxFooterWidth) {
    footerFontSize = Math.max(6, (footerFontSize * maxFooterWidth) / rawFooterWidth);
  }
  const footerWidth = font.widthOfTextAtSize(warning, footerFontSize);
  const footerX = size.width / 2 - footerWidth / 2;
  const footerY = Math.max(12, size.height * 0.06);

  page.drawText(warning, {
    x: footerX,
    y: footerY,
    size: footerFontSize,
    font,
    color: rgb(0.5, 0.0, 0.0),
    opacity: 0.7,
  });
}

function wrapText(rawText: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const words = sanitizePdfText(rawText).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines;
}

function drawCenteredText(
  page: PDFPage,
  rawText: string,
  y: number,
  font: PDFFont,
  fontSize: number,
  color = rgb(0.1, 0.1, 0.1),
): void {
  const text = sanitizePdfText(rawText);
  const { width } = page.getSize();
  const textWidth = font.widthOfTextAtSize(text, fontSize);
  page.drawText(text, {
    x: width / 2 - textWidth / 2,
    y,
    size: fontSize,
    font,
    color,
  });
}

// First page of every personalized copy: names the licensed buyer in
// plain sight so sharing is discouraged before the story even starts,
// and the copy stays traceable even if a later page is screenshotted.
function drawLicensePage(
  page: PDFPage,
  font: PDFFont,
  boldFont: PDFFont,
  license: LicensePageInfo,
): void {
  const { width, height } = page.getSize();
  const margin = width * 0.12;
  const contentWidth = width - margin * 2;
  let y = height * 0.82;

  drawCenteredText(page, 'Huma Qureshi Ebooks', y, boldFont, 22, rgb(0.05, 0.23, 0.18));
  y -= 14;
  page.drawLine({
    start: { x: margin, y },
    end: { x: width - margin, y },
    thickness: 1.5,
    color: rgb(0.79, 0.64, 0.15),
  });
  y -= 44;

  drawCenteredText(page, 'Licensed Copy', y, boldFont, 16);
  y -= 30;

  for (const line of wrapText(license.ebookTitle, boldFont, 15, contentWidth)) {
    drawCenteredText(page, line, y, boldFont, 15);
    y -= 22;
  }

  y -= 18;

  const details: Array<[string, string]> = [
    ['Licensed to', license.buyerEmail],
    ['Mobile', license.buyerMobile],
    ['Order', license.orderNumber],
    ['Purchase date', license.purchaseDate],
  ];

  for (const [label, rawValue] of details) {
    const value = sanitizePdfText(rawValue);
    const labelWidth = boldFont.widthOfTextAtSize(`${label}: `, 12);
    const valueWidth = font.widthOfTextAtSize(value, 12);
    const startX = width / 2 - (labelWidth + valueWidth) / 2;
    page.drawText(`${label}: `, { x: startX, y, size: 12, font: boldFont });
    page.drawText(value, { x: startX + labelWidth, y, size: 12, font });
    y -= 24;
  }

  y -= 22;

  const notice =
    'This ebook copy is licensed to the buyer named above for personal ' +
    'reading only. Sharing, copying, reselling or redistributing this ' +
    'file in any form is prohibited. Every page of this copy carries ' +
    'the buyer\u2019s email address and mobile number, and this copy ' +
    'can be traced back to the order shown above. Unauthorized ' +
    'distribution may be reported to Pakistan\u2019s relevant ' +
    'cybercrime authorities. All rights reserved.';

  for (const line of wrapText(notice, font, 11.5, contentWidth)) {
    drawCenteredText(page, line, y, font, 11.5, rgb(0.25, 0.25, 0.25));
    y -= 18;
  }

  stampFooterWarning(page, font, { width, height });
}

function stripControlChars(text: string): string {
  // Metadata strings must never carry raw control characters from
  // buyer input; keep printable text (metadata itself is unicode-safe).
  return text.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300);
}

function applyIdentityMetadata(pdfDoc: PDFDocument, metadata: PdfIdentityMetadata): void {
  // Hidden identity: survives even if the visible watermark is cropped
  // or patched out of a leaked copy, so the store owner can trace it
  // with the admin "Check PDF" tool.
  pdfDoc.setTitle(stripControlChars(metadata.ebookTitle));
  pdfDoc.setAuthor('Huma Qureshi Ebooks');
  pdfDoc.setSubject(
    `Licensed copy. Order ${stripControlChars(metadata.orderNumber)}. Buyer ${stripControlChars(metadata.buyerEmail)}.`,
  );
  pdfDoc.setKeywords([
    stripControlChars(metadata.orderNumber),
    stripControlChars(metadata.buyerEmail),
    'licensed-copy',
    'huma-qureshi-ebooks',
  ]);
  pdfDoc.setProducer('Huma Qureshi Ebooks');
  pdfDoc.setCreator('Huma Qureshi Ebooks');
}

export async function applyWatermark(
  inputPdfBytes: Uint8Array,
  watermarkLines: string[],
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(inputPdfBytes);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (const page of pdfDoc.getPages()) {
    stampWatermarkOnPage(page, font, watermarkLines);
  }

  return pdfDoc.save();
}

export class PdfTooManyPagesError extends Error {
  readonly pageCount: number;

  constructor(pageCount: number) {
    super(
      `PDF has ${pageCount} pages; personalized generation supports at most ${MAX_PERSONALIZED_PDF_PAGES} pages. Split or compress the source PDF and re-upload it.`,
    );
    this.name = 'PdfTooManyPagesError';
    this.pageCount = pageCount;
  }
}

export async function personalizePdf(
  inputPdfBytes: Uint8Array,
  args: {
    watermarkLines: string[];
    license: LicensePageInfo;
  },
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(inputPdfBytes);
  const pageCount = pdfDoc.getPageCount();

  if (pageCount > MAX_PERSONALIZED_PDF_PAGES) {
    throw new PdfTooManyPagesError(pageCount);
  }
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const firstPage = pdfDoc.getPage(0);
  const licenseSize = firstPage
    ? firstPage.getSize()
    : { width: 595, height: 842 };
  const licensePage = pdfDoc.insertPage(0, [licenseSize.width, licenseSize.height]);
  drawLicensePage(licensePage, font, boldFont, args.license);

  // Watermark every story page; the license page carries the identity
  // in plain sight and stays free of the diagonal mark.
  const pages = pdfDoc.getPages();
  for (let i = 1; i < pages.length; i += 1) {
    stampWatermarkOnPage(pages[i], font, args.watermarkLines);
  }

  applyIdentityMetadata(pdfDoc, {
    ebookTitle: args.license.ebookTitle,
    orderNumber: args.license.orderNumber,
    buyerEmail: args.license.buyerEmail,
  });

  return pdfDoc.save();
}

export type SamplePdfArgs = {
  ebookTitle: string;
  pageCount: number;
};

// Final page of every free sample: closes the excerpt and points the
// reader at the store, in the same visual style as the license page.
function drawSampleEndPage(
  page: PDFPage,
  font: PDFFont,
  boldFont: PDFFont,
  ebookTitle: string,
): void {
  const { width, height } = page.getSize();
  const margin = width * 0.12;
  const contentWidth = width - margin * 2;
  let y = height * 0.78;

  drawCenteredText(page, 'Huma Qureshi Ebooks', y, boldFont, 22, rgb(0.05, 0.23, 0.18));
  y -= 14;
  page.drawLine({
    start: { x: margin, y },
    end: { x: width - margin, y },
    thickness: 1.5,
    color: rgb(0.79, 0.64, 0.15),
  });
  y -= 52;

  drawCenteredText(page, 'End of free sample', y, boldFont, 18);
  y -= 40;

  for (const line of wrapText(
    `Read the complete novel: ${ebookTitle}`,
    boldFont,
    15,
    contentWidth,
  )) {
    drawCenteredText(page, line, y, boldFont, 15);
    y -= 22;
  }

  y -= 16;

  const invitation =
    'This was a free sample. The complete ebook is available at ' +
    'Huma Qureshi Ebooks (store.humaqureshinovels.com), delivered as a ' +
    'personalized PDF with a secure private download.';

  for (const line of wrapText(invitation, font, 12, contentWidth)) {
    drawCenteredText(page, line, y, font, 12, rgb(0.25, 0.25, 0.25));
    y -= 19;
  }

  stampFooterWarning(page, font, { width, height }, SAMPLE_FOOTER_WARNING);
}

/**
 * Builds a free sample from the opening pages of the source PDF: the
 * first `pageCount` pages (fewer when the book is shorter), each
 * stamped with the diagonal free-sample watermark, plus a closing
 * page that points readers to the store. Copied pages have their
 * annotations and additional actions stripped, so links or scripts
 * embedded in the source cannot ride along into a publicly served
 * file. Throws when the source has no pages or cannot be parsed.
 */
export async function buildSamplePdf(
  inputPdfBytes: Uint8Array,
  args: SamplePdfArgs,
): Promise<Uint8Array> {
  const sourceDoc = await PDFDocument.load(inputPdfBytes);
  const totalPages = sourceDoc.getPageCount();

  if (totalPages === 0) {
    throw new Error('Source PDF has no pages.');
  }

  const requested = Number.isFinite(args.pageCount)
    ? Math.floor(args.pageCount)
    : 1;
  const samplePages = clamp(requested, 1, totalPages);
  const indices = Array.from({ length: samplePages }, (_, index) => index);

  const sampleDoc = await PDFDocument.create();
  const copiedPages = await sampleDoc.copyPages(sourceDoc, indices);

  for (const page of copiedPages) {
    page.node.delete(PDFName.of('Annots'));
    page.node.delete(PDFName.of('AA'));
    sampleDoc.addPage(page);
  }

  const font = await sampleDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await sampleDoc.embedFont(StandardFonts.HelveticaBold);

  for (const page of sampleDoc.getPages()) {
    stampWatermarkOnPage(page, font, SAMPLE_WATERMARK_LINES, SAMPLE_FOOTER_WARNING);
  }

  const lastPage = copiedPages[copiedPages.length - 1];
  const endSize = lastPage ? lastPage.getSize() : { width: 595, height: 842 };
  const endPage = sampleDoc.addPage([endSize.width, endSize.height]);
  drawSampleEndPage(endPage, font, boldFont, args.ebookTitle);

  // Metadata is unicode-safe, so the real title survives here even
  // when the drawn end-page text had to be sanitized for the font.
  const safeTitle = stripControlChars(args.ebookTitle);
  sampleDoc.setTitle(`${safeTitle} (Free Sample)`);
  sampleDoc.setAuthor('Huma Qureshi Ebooks');
  sampleDoc.setSubject(
    `Free sample of ${safeTitle}. Read the complete novel at store.humaqureshinovels.com.`,
  );
  sampleDoc.setKeywords(['free-sample', 'huma-qureshi-ebooks']);
  sampleDoc.setProducer('Huma Qureshi Ebooks');
  sampleDoc.setCreator('Huma Qureshi Ebooks');

  return sampleDoc.save();
}
