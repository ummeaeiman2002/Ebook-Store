import 'server-only';

/**
 * Which edge platform's IP/geo headers may be trusted (TRUSTED_EDGE).
 *
 * Only the platform actually in front of the app overwrites its own
 * headers; the other platform's headers are client-spoofable when the
 * app is not behind that platform. Example: on Vercel a visitor can
 * send a fake "cf-ipcountry: PK" header themselves, so trusting it
 * would unlock Pakistan-only PKR pricing and JazzCash payments for
 * anyone. TRUSTED_EDGE pins trust to exactly one platform:
 *
 *   TRUSTED_EDGE=vercel      trust x-vercel-ip-country + x-real-ip
 *   TRUSTED_EDGE=cloudflare  trust cf-ipcountry + cf-connecting-ip
 *   unset, non-production    trust either (local development)
 *   unset, production        trust NEITHER geo header (fail closed:
 *                            unknown geo is USD-only) and use the last
 *                            x-forwarded-for entry as the rate-limit
 *                            key. Set TRUSTED_EDGE in production or
 *                            Pakistan buyers lose PKR/manual payment.
 *   any other value          treated like unset-in-production (a typo
 *                            must fail closed, never open)
 */
export type TrustedEdge = 'vercel' | 'cloudflare' | 'none' | null;

export function getTrustedEdge(
  env: Record<string, string | undefined> = process.env,
): TrustedEdge {
  const raw = env.TRUSTED_EDGE?.trim().toLowerCase();

  if (!raw) {
    return null;
  }

  if (raw === 'vercel' || raw === 'cloudflare') {
    return raw;
  }

  return 'none';
}

/** True when no platform is pinned and we are not in production. */
export function trustEitherEdge(edge: TrustedEdge): boolean {
  return edge === null && process.env.NODE_ENV !== 'production';
}
