/**
 * Client key for rate limiting. Prefers headers the edge platform sets
 * itself (Cloudflare's cf-connecting-ip, then x-real-ip) over the
 * client-influencable x-forwarded-for chain. This assumes the app is only
 * reachable through the platform edge (Vercel/Cloudflare), which strips
 * or overwrites these headers; never expose the origin directly.
 */
export function getClientKey(requestHeaders: Headers): string {
  const cfConnectingIp = requestHeaders.get('cf-connecting-ip')?.trim();

  if (cfConnectingIp) {
    return cfConnectingIp;
  }

  const realIp = requestHeaders.get('x-real-ip')?.trim();

  if (realIp) {
    return realIp;
  }

  const forwarded = requestHeaders.get('x-forwarded-for');

  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) {
      return first;
    }
  }

  return 'unknown';
}
