import { describe, expect, it } from 'vitest';

import {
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
