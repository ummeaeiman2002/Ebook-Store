import { describe, expect, it } from 'vitest';

import { isAuthorizedCronRequest } from '@/backend/maintenance/auth';

const SECRET = 'cron-secret-value-0123456789abcdef';

function requestWith(headers: Record<string, string>): Headers {
  return new Headers(headers);
}

describe('isAuthorizedCronRequest', () => {
  it('accepts the exact bearer secret', () => {
    expect(
      isAuthorizedCronRequest(
        requestWith({ authorization: `Bearer ${SECRET}` }),
        SECRET,
      ),
    ).toBe(true);
  });

  it('rejects a missing authorization header', () => {
    expect(isAuthorizedCronRequest(requestWith({}), SECRET)).toBe(false);
  });

  it('rejects a wrong secret', () => {
    expect(
      isAuthorizedCronRequest(
        requestWith({ authorization: 'Bearer wrong-secret' }),
        SECRET,
      ),
    ).toBe(false);
  });

  it('rejects a non-bearer scheme', () => {
    expect(
      isAuthorizedCronRequest(
        requestWith({ authorization: `Basic ${SECRET}` }),
        SECRET,
      ),
    ).toBe(false);
  });

  it('rejects a different-length secret (timing-safe length check)', () => {
    expect(
      isAuthorizedCronRequest(
        requestWith({ authorization: `Bearer ${SECRET.slice(0, 10)}` }),
        SECRET,
      ),
    ).toBe(false);
  });

  it('rejects an empty bearer value', () => {
    expect(
      isAuthorizedCronRequest(requestWith({ authorization: 'Bearer ' }), SECRET),
    ).toBe(false);
  });
});
