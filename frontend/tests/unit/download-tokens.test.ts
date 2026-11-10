import { describe, expect, it } from 'vitest';

import {
  generateDownloadToken,
  hashDownloadToken,
} from '@/backend/downloads/tokens';

describe('download tokens', () => {
  it('generates 256-bit lowercase hex tokens', () => {
    const token = generateDownloadToken();

    expect(token).toMatch(/^[0-9a-f]{64}$/);
  });

  it('generates unique tokens', () => {
    const tokens = new Set(
      Array.from({ length: 200 }, () => generateDownloadToken()),
    );

    expect(tokens.size).toBe(200);
  });

  it('hashes deterministically without exposing the raw token', () => {
    const token = generateDownloadToken();
    const hash = hashDownloadToken(token);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashDownloadToken(token));
    expect(hash).not.toBe(token);
  });

  it('produces different hashes for different tokens', () => {
    const first = generateDownloadToken();
    const second = generateDownloadToken();

    expect(hashDownloadToken(first)).not.toBe(hashDownloadToken(second));
  });
});
