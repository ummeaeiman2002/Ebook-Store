import 'server-only';

import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';

import { WATERMARK_WARNING } from './constants';

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

// Tilted watermark across the page, in the classic diagonal style.
// pdf-lib rotates counterclockwise, so +30 degrees slopes the text upward
// to the right (the same visual tilt as CSS rotate(-30deg)).
// The identity block is drawn in two diagonal bands (upper-center and
// lower-center) at near-full page width, so cropping or patching out the
// watermark would visibly damage the page; low opacity keeps the novel
// text clearly readable underneath.
const WATERMARK_ANGLE_DEGREES = 30;
const WATERMARK_OPACITY = 0.14;
const WATERMARK_WIDTH_RATIO = 0.95;
const WATERMARK_BAND_OFFSET_RATIO = 0.19;

export async function applyWatermark(
  inputPdfBytes: Uint8Array,
  watermarkLines: string[],
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(inputPdfBytes);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();
  const angleRad = (WATERMARK_ANGLE_DEGREES * Math.PI) / 180;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);

  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    const { width, height } = page.getSize();
    const rotation = page.getRotation();

    // Work in page's natural coordinates where possible
    const size = rotation.angle % 180 === 0 ? { width, height } : { width: height, height: width };
    const centerX = size.width / 2;
    const centerY = size.height / 2;

    // Large diagonal watermark bands covering the page: size the text so
    // the longest identity line spans nearly the full page width, keeping
    // the novel text readable underneath at low opacity.
    const longestLine = watermarkLines.reduce(
      (longest, line) => (line.length > longest.length ? line : longest),
      '',
    );
    const targetWidth = size.width * WATERMARK_WIDTH_RATIO;
    const unitWidth = font.widthOfTextAtSize(longestLine || ' ', 100);
    const fontSize = clamp((targetWidth / unitWidth) * 100, 24, 96);
    const textHeight = font.heightAtSize(fontSize);
    const lineGap = textHeight * 1.55;
    const blockHeight = lineGap * (watermarkLines.length - 1);
    const bandOffset = size.height * WATERMARK_BAND_OFFSET_RATIO;
    const bandCentersY = [centerY + bandOffset, centerY - bandOffset];

    for (const bandCenterY of bandCentersY) {
      watermarkLines.forEach((line, index) => {
        const textWidth = font.widthOfTextAtSize(line, fontSize);
        // Desired visual center of this line, then back out the rotated
        // half-extents so the tilted block sits exactly on the band center.
        const lineCenterY = bandCenterY + blockHeight / 2 - index * lineGap;
        const halfW = textWidth / 2;
        const halfH = textHeight / 2;

        page.drawText(line, {
          x: centerX - (halfW * cos - halfH * sin),
          y: lineCenterY - (halfW * sin + halfH * cos),
          size: fontSize,
          font,
          color: rgb(0.4, 0.4, 0.4),
          opacity: WATERMARK_OPACITY,
          rotate: degrees(WATERMARK_ANGLE_DEGREES),
        });
      });
    }

    // Footer warning, shrunk to fit the page width when needed.
    let footerFontSize = clamp(Math.min(size.width, size.height) * 0.01, 8, 11);
    const maxFooterWidth = size.width * 0.92;
    const rawFooterWidth = font.widthOfTextAtSize(WATERMARK_WARNING, footerFontSize);
    if (rawFooterWidth > maxFooterWidth) {
      footerFontSize = Math.max(6, (footerFontSize * maxFooterWidth) / rawFooterWidth);
    }
    const footerWidth = font.widthOfTextAtSize(WATERMARK_WARNING, footerFontSize);
    const footerX = centerX - footerWidth / 2;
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

  const bytes = await pdfDoc.save();
  return bytes;
}
