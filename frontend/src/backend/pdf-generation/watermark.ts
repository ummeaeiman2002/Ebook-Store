import 'server-only';

import {
  degrees,
  PDFDocument,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFPage,
} from 'pdf-lib';

import { WATERMARK_WARNING } from './constants';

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
  watermarkLines: string[],
): void {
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

  stampFooterWarning(page, font, size);
}

function stampFooterWarning(
  page: PDFPage,
  font: PDFFont,
  size: { width: number; height: number },
): void {
  // Footer warning, shrunk to fit the page width when needed.
  let footerFontSize = clamp(Math.min(size.width, size.height) * 0.01, 8, 11);
  const maxFooterWidth = size.width * 0.92;
  const rawFooterWidth = font.widthOfTextAtSize(WATERMARK_WARNING, footerFontSize);
  if (rawFooterWidth > maxFooterWidth) {
    footerFontSize = Math.max(6, (footerFontSize * maxFooterWidth) / rawFooterWidth);
  }
  const footerWidth = font.widthOfTextAtSize(WATERMARK_WARNING, footerFontSize);
  const footerX = size.width / 2 - footerWidth / 2;
  const footerY = Math.max(12, size.height * 0.06);

  page.drawText(WATERMARK_WARNING, {
    x: footerX,
    y: footerY,
    size: footerFontSize,
    font,
    color: rgb(0.5, 0.0, 0.0),
    opacity: 0.7,
  });
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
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
  text: string,
  y: number,
  font: PDFFont,
  fontSize: number,
  color = rgb(0.1, 0.1, 0.1),
): void {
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

  for (const [label, value] of details) {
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

function applyIdentityMetadata(pdfDoc: PDFDocument, metadata: PdfIdentityMetadata): void {
  // Hidden identity: survives even if the visible watermark is cropped
  // or patched out of a leaked copy, so the store owner can trace it
  // with the admin "Check PDF" tool.
  pdfDoc.setTitle(metadata.ebookTitle);
  pdfDoc.setAuthor('Huma Qureshi Ebooks');
  pdfDoc.setSubject(
    `Licensed copy. Order ${metadata.orderNumber}. Buyer ${metadata.buyerEmail}.`,
  );
  pdfDoc.setKeywords([
    metadata.orderNumber,
    metadata.buyerEmail,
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

export async function personalizePdf(
  inputPdfBytes: Uint8Array,
  args: {
    watermarkLines: string[];
    license: LicensePageInfo;
  },
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(inputPdfBytes);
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
