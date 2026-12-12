import {
  getTrustedEdge,
  trustEitherEdge,
  type TrustedEdge,
} from '@/backend/config/trusted-edge';

/**
 * Client key for rate limiting. Only the pinned platform's IP header
 * is trusted (see TRUSTED_EDGE in backend/config/trusted-edge):
 * Vercel sets x-real-ip, Cloudflare sets cf-connecting-ip, and each
 * platform strips/overwrites its own header at the edge. The other
 * platform's header is client-spoofable and ignored.
 *
 * Unset outside production keeps the historical chain for local dev.
 * Unset in production (or an invalid value) trusts neither platform
 * header and falls back to the LAST x-forwarded-for entry: proxies
 * append the address they saw, so the last entry is the one added by
 * the proxy closest to us, while earlier entries can be prepended by
 * the client to dodge rate limits.
 */
export function getClientKey(
  requestHeaders: Headers,
  edge: TrustedEdge = getTrustedEdge(),
): string {
  if (edge === 'cloudflare' || trustEitherEdge(edge)) {
    const cfConnectingIp = requestHeaders.get('cf-connecting-ip')?.trim();

    if (cfConnectingIp) {
      return cfConnectingIp;
    }

    if (edge === 'cloudflare') {
      return 'unknown';
    }
  }

  if (edge === 'vercel' || trustEitherEdge(edge)) {
    const realIp = requestHeaders.get('x-real-ip')?.trim();

    if (realIp) {
      return realIp;
    }

    if (edge === 'vercel') {
      return 'unknown';
    }
  }

  const forwarded = requestHeaders.get('x-forwarded-for');

  if (forwarded) {
    const entries = forwarded
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    // Local dev keeps the first entry; fail-closed mode uses the last
    // (closest-proxy) entry so clients cannot prepend fake addresses.
    const picked = trustEitherEdge(edge)
      ? entries[0]
      : entries[entries.length - 1];

    if (picked) {
      return picked;
    }
  }

  return 'unknown';
}
