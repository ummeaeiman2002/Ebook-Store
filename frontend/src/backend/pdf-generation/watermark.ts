import 'server-only';

import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';

import { WATERMARK_WARNING } from './constants';

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export async function applyWatermark(
  inputPdfBytes: Uint8Array,
  watermarkText: string,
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

    // Diagonal watermark text
    const fontSize = clamp(Math.min(size.width, size.height) * 0.018, 10, 18);
    const textWidth = font.widthOfTextAtSize(watermarkText, fontSize);
    const textHeight = font.heightAtSize(fontSize);
    const centerX = size.width / 2;
    const centerY = size.height / 2;

    // Draw semi-transparent diagonal watermark
    page.drawText(watermarkText, {
      x: centerX - textWidth / 2,
      y: centerY - textHeight / 2,
      size: fontSize,
      font,
      color: rgb(0.4, 0.4, 0.4),
      opacity: 0.18,
      rotate: degrees(45),
    });

    // Footer warning
    const footerFontSize = clamp(Math.min(size.width, size.height) * 0.01, 8, 11);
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
