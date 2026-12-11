import { describe, expect, it } from 'vitest';

import {
  PAYMENT_PROOF_MAX_BYTES,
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
