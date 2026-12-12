import { describe, expect, it } from 'vitest';

import {
  parseScreenshotDimensions,
  PAYMENT_PROOF_MAX_BYTES,
  validateScreenshotBytes,
  validateScreenshotFile,
} from '@/backend/payments/manual/validation';

describe('validateScreenshotFile', () => {
  it('accepts JPG, PNG, and WebP screenshots', () => {
    expect(validateScreenshotFile({ type: 'image/jpeg', size: 1024 })).toEqual(
      { ok: true, extension: 'jpg' },
    );
    expect(validateScreenshotFile({ type: 'image/png', size: 2048 })).toEqual(
      { ok: true, extension: 'png' },
    );
    expect(validateScreenshotFile({ type: 'image/webp', size: 4096 })).toEqual(
      { ok: true, extension: 'webp' },
    );
  });

  it('rejects non-image files', () => {
    const result = validateScreenshotFile({
      type: 'application/pdf',
      size: 1024,
    });
    expect(result.ok).toBe(false);
  });

  it('rejects empty and oversized files', () => {
    expect(validateScreenshotFile({ type: 'image/png', size: 0 }).ok).toBe(
      false,
    );
    expect(
      validateScreenshotFile({
        type: 'image/png',
        size: PAYMENT_PROOF_MAX_BYTES + 1,
      }).ok,
    ).toBe(false);
    expect(
      validateScreenshotFile({
        type: 'image/png',
        size: PAYMENT_PROOF_MAX_BYTES,
      }).ok,
    ).toBe(true);
  });
});

describe('validateScreenshotBytes', () => {
  it('accepts real JPEG, PNG, and WebP magic bytes', () => {
    expect(
      validateScreenshotBytes(
        new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]),
        'image/jpeg',
      ).ok,
    ).toBe(true);
    expect(
      validateScreenshotBytes(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]),
        'image/png',
      ).ok,
    ).toBe(true);
    expect(
      validateScreenshotBytes(
        new Uint8Array([
          0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42,
          0x50,
        ]),
        'image/webp',
      ).ok,
    ).toBe(true);
  });

  it('rejects spoofed content whose bytes do not match the declared type', () => {
    const html = new TextEncoder().encode('<html><script>alert(1)</script>');

    expect(validateScreenshotBytes(html, 'image/png').ok).toBe(false);
    expect(validateScreenshotBytes(html, 'image/jpeg').ok).toBe(false);
    expect(
      validateScreenshotBytes(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
        'image/jpeg',
      ).ok,
    ).toBe(false);
  });
});

describe('screenshot dimension guard', () => {
  function png(width: number, height: number): Uint8Array {
    const bytes = new Uint8Array(24);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const view = new DataView(bytes.buffer);
    view.setUint32(16, width);
    view.setUint32(20, height);
    return bytes;
  }

  it('parses PNG dimensions and rejects oversize headers', () => {
    expect(parseScreenshotDimensions(png(1080, 2400), 'image/png')).toEqual({
      width: 1080,
      height: 2400,
    });
    expect(validateScreenshotBytes(png(1080, 2400), 'image/png').ok).toBe(
      true,
    );
    expect(validateScreenshotBytes(png(20000, 100), 'image/png').ok).toBe(
      false,
    );
    // 8000x8000 = 64MP, over the pixel cap even within dimension cap.
    expect(validateScreenshotBytes(png(8000, 8000), 'image/png').ok).toBe(
      false,
    );
  });

  it('parses JPEG SOF and WebP VP8X dimensions', () => {
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x09, 0x60, 0x04, 0x38,
    ]);
    expect(parseScreenshotDimensions(jpeg, 'image/jpeg')).toEqual({
      width: 1080,
      height: 2400,
    });

    const webp = new Uint8Array(30);
    webp.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    webp.set([0x56, 0x50, 0x38, 0x58], 12); // VP8X
    // width-1 = 1079, height-1 = 2399 as 24-bit little endian.
    webp.set([0x37, 0x04, 0x00], 24);
    webp.set([0x5f, 0x09, 0x00], 27);
    expect(parseScreenshotDimensions(webp, 'image/webp')).toEqual({
      width: 1080,
      height: 2400,
    });
    expect(validateScreenshotBytes(webp, 'image/webp').ok).toBe(true);
  });
});
