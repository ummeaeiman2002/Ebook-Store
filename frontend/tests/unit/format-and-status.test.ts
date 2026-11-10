import { describe, expect, it } from 'vitest';

import { getLinkStatus } from '@/features/downloads/status';
import { formatDate, formatPkr } from '@/features/ebooks/format';

describe('formatting', () => {
  it('formats PKR amounts without decimals', () => {
    expect(formatPkr(1500)).toContain('1,500');
  });

  it('handles invalid dates safely', () => {
    expect(formatDate('not-a-date')).toBe('Unknown date');
    expect(formatDate('2026-11-03T00:00:00.000Z')).not.toBe('Unknown date');
  });
});

describe('download link status', () => {
  const now = Date.parse('2026-11-03T12:00:00.000Z');

  it('prefers revocation over expiry', () => {
    expect(
      getLinkStatus(
        '2026-11-03T12:05:00.000Z',
        '2026-11-03T12:01:00.000Z',
        now,
      ),
    ).toBe('revoked');
    expect(
      getLinkStatus('2026-11-03T11:59:00.000Z', null, now),
    ).toBe('expired');
    expect(getLinkStatus('2026-11-03T12:01:00.000Z', null, now)).toBe(
      'active',
    );
  });
});
