import 'server-only';

import { cookies } from 'next/headers';

/**
 * Hidden download tokens. The one-time token is never rendered into
 * page HTML or a copyable href; it travels in an httpOnly cookie
 * scoped to the download endpoint, and the buyer only sees a
 * "Download PDF" button that POSTs to /api/downloads.
 */
export function downloadCookieName(purchaseId: string): string {
  return `dl_${purchaseId}`;
}

export async function setDownloadCookie(
  purchaseId: string,
  token: string,
  expiresAt: string,
): Promise<void> {
  const store = await cookies();
  const maxAge = Math.max(
    0,
    Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000),
  );

  store.set(downloadCookieName(purchaseId), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/downloads',
    maxAge,
  });
}

export function parseDownloadCookie(
  cookieHeader: string | null,
  purchaseId: string,
): string | null {
  if (!cookieHeader) {
    return null;
  }

  const name = downloadCookieName(purchaseId);

  for (const part of cookieHeader.split(';')) {
    const [key, ...rest] = part.trim().split('=');

    if (key === name) {
      const value = rest.join('=').trim();
      return value ? decodeURIComponent(value) : null;
    }
  }

  return null;
}
