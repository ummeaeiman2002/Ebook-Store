import { afterEach, describe, expect, it, vi } from 'vitest';

import { bundleInputSchema } from '@/backend/bundles/service';
import { getTrustedEdge } from '@/backend/config/trusted-edge';
import { detectRequestCountry } from '@/backend/currency/resolver';
import { validateDiscountCode } from '@/backend/discounts/service';
import { getClientKey } from '@/backend/http/client-ip';
import { isCrossOriginRequest } from '@/backend/http/origin';
import { resolveAppOrigin } from '@/backend/library/service';
import { isAllowedPolarCheckoutUrl } from '@/backend/payments/polar/client';
import { maskBuyerName } from '@/features/orders/mask';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('TRUSTED_EDGE parsing', () => {
  it('accepts vercel/cloudflare, treats unset as null and typos as none', () => {
    expect(getTrustedEdge({ TRUSTED_EDGE: 'vercel' })).toBe('vercel');
    expect(getTrustedEdge({ TRUSTED_EDGE: ' Cloudflare ' })).toBe(
      'cloudflare',
    );
    expect(getTrustedEdge({})).toBeNull();
    expect(getTrustedEdge({ TRUSTED_EDGE: '' })).toBeNull();
    expect(getTrustedEdge({ TRUSTED_EDGE: 'vercell' })).toBe('none');
  });
});

describe('geo header trust', () => {
  const both = new Headers({
    'x-vercel-ip-country': 'US',
    'cf-ipcountry': 'PK',
  });

  it('on Vercel ignores a spoofed cf-ipcountry', () => {
    expect(detectRequestCountry(both, 'vercel')).toBe('US');
    expect(
      detectRequestCountry(new Headers({ 'cf-ipcountry': 'PK' }), 'vercel'),
    ).toBeNull();
  });

  it('on Cloudflare ignores a spoofed x-vercel-ip-country', () => {
    expect(detectRequestCountry(both, 'cloudflare')).toBe('PK');
    expect(
      detectRequestCountry(
        new Headers({ 'x-vercel-ip-country': 'PK' }),
        'cloudflare',
      ),
    ).toBeNull();
  });

  it('unset in production trusts neither geo header (fail closed)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(detectRequestCountry(both, null)).toBeNull();
    expect(detectRequestCountry(both, 'none')).toBeNull();
  });

  it('unset outside production keeps either-header behavior', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(detectRequestCountry(both, null)).toBe('US');
  });
});

describe('client IP trust', () => {
  const headers = new Headers({
    'cf-connecting-ip': '203.0.113.1',
    'x-real-ip': '203.0.113.2',
    'x-forwarded-for': '198.51.100.1, 198.51.100.2',
  });

  it('uses only the pinned platform header', () => {
    expect(getClientKey(headers, 'cloudflare')).toBe('203.0.113.1');
    expect(getClientKey(headers, 'vercel')).toBe('203.0.113.2');
    expect(
      getClientKey(new Headers({ 'cf-connecting-ip': '203.0.113.1' }), 'vercel'),
    ).toBe('unknown');
    expect(
      getClientKey(new Headers({ 'x-real-ip': '203.0.113.2' }), 'cloudflare'),
    ).toBe('unknown');
  });

  it('unset in production uses the last x-forwarded-for entry', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(getClientKey(headers, null)).toBe('198.51.100.2');
    expect(getClientKey(headers, 'none')).toBe('198.51.100.2');
  });

  it('unset outside production keeps the historical chain', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(getClientKey(headers, null)).toBe('203.0.113.1');
    expect(
      getClientKey(
        new Headers({ 'x-forwarded-for': '198.51.100.1, 198.51.100.2' }),
        null,
      ),
    ).toBe('198.51.100.1');
  });
});

describe('magic-link origin', () => {
  it('refuses the forwarded-host fallback in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    expect(
      resolveAppOrigin(new Headers({ 'x-forwarded-host': 'evil.example' })),
    ).toBeNull();
  });

  it('uses the configured origin in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://store.example.com');
    expect(
      resolveAppOrigin(new Headers({ 'x-forwarded-host': 'evil.example' })),
    ).toBe('https://store.example.com');
  });

  it('keeps the request-host fallback outside production', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    expect(
      resolveAppOrigin(new Headers({ host: 'localhost:3000' })),
    ).toBe('http://localhost:3000');
  });
});

describe('origin check', () => {
  function request(headers: Record<string, string>): Request {
    return new Request('https://store.example.com/api/downloads', {
      method: 'POST',
      headers,
    });
  }

  it('allows same-origin and missing Origin', () => {
    expect(
      isCrossOriginRequest(
        request({ origin: 'https://store.example.com', host: 'store.example.com' }),
      ),
    ).toBe(false);
    expect(isCrossOriginRequest(request({ host: 'store.example.com' }))).toBe(
      false,
    );
  });

  it('rejects cross-origin and malformed Origin', () => {
    expect(
      isCrossOriginRequest(
        request({ origin: 'https://evil.example', host: 'store.example.com' }),
      ),
    ).toBe(true);
    expect(
      isCrossOriginRequest(request({ origin: 'null', host: 'store.example.com' })),
    ).toBe(true);
  });
});

describe('Polar checkout URL allowlist', () => {
  it('allows Polar HTTPS hosts only', () => {
    expect(isAllowedPolarCheckoutUrl('https://buy.polar.sh/checkout/x')).toBe(true);
    expect(isAllowedPolarCheckoutUrl('https://polar.sh/x')).toBe(true);
    expect(isAllowedPolarCheckoutUrl('https://sandbox.polar.sh/x')).toBe(true);
    expect(isAllowedPolarCheckoutUrl('https://polar.sh.evil.example/x')).toBe(false);
    expect(isAllowedPolarCheckoutUrl('https://evilpolar.sh/x')).toBe(false);
    expect(isAllowedPolarCheckoutUrl('http://buy.polar.sh/x')).toBe(false);
    expect(isAllowedPolarCheckoutUrl('not a url')).toBe(false);
  });
});

describe('buyer name masking', () => {
  it('keeps only the first letter of each word', () => {
    expect(maskBuyerName('Aisha Khan')).toBe('A••• K•••');
    expect(maskBuyerName('  Fatima  Noor  Zahra ')).toBe('F••• N••• Z•••');
    expect(maskBuyerName('')).toBe('•••');
  });
});

describe('validation tightening', () => {
  it('rejects discount codes longer than 64 characters without a lookup', async () => {
    const supabase = {
      from() {
        throw new Error('must not query');
      },
    } as never;

    const result = await validateDiscountCode(supabase, {
      code: 'A'.repeat(65),
      ebookId: null,
    });
    expect(result.status).toBe('not-found');
  });

  it('rejects bundle cover paths that are not uploaded cover names', () => {
    const base = {
      name: 'Bundle',
      slug: 'bundle',
      description: '',
      price_pkr: '1000',
      price_usd: '',
      status: 'draft',
      ebookIds: [
        '11111111-1111-4111-8111-111111111111',
        '22222222-2222-4222-8222-222222222222',
      ],
    };

    expect(
      bundleInputSchema.safeParse({ ...base, cover_path: '../../etc/passwd' })
        .success,
    ).toBe(false);
    expect(
      bundleInputSchema.safeParse({
        ...base,
        cover_path: '3f2504e0-4f89-41d3-9a0c-0305e82c3301.webp',
      }).success,
    ).toBe(true);
    expect(
      bundleInputSchema.safeParse({ ...base, cover_path: null }).success,
    ).toBe(true);
  });
});
