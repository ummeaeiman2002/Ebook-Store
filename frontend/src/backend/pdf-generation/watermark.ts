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

export async function applyWatermark(
  inputPdfBytes: Uint8Array,
  watermarkLines: string[],
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(inputPdfBytes);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();

  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    const { width, height } = page.getSize();
    const rotation = page.getRotation();

    // Work in page's natural coordinates where possible
    const size = rotation.angle % 180 === 0 ? { width, height } : { width: height, height: width };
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
