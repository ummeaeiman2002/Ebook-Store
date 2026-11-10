export type LinkStatus = 'active' | 'expired' | 'revoked';

export function getLinkStatus(
  expiresAt: string,
  revokedAt: string | null,
  now: number = Date.now(),
): LinkStatus {
  if (revokedAt) {
    return 'revoked';
  }

  return new Date(expiresAt).getTime() > now ? 'active' : 'expired';
}
