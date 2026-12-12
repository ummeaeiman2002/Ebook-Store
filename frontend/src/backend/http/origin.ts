import { getConfiguredAppOrigin } from '@/backend/config/env';

/**
 * CSRF defense for cookie-authenticated route handlers. Browsers
 * send an Origin header on every cross-site POST (and same-site
 * POSTs), so when Origin is present its host must match the host
 * the request was made to (or the configured app origin, for
 * deployments behind a proxy that rewrites Host). A missing Origin
 * means a non-browser client, which cannot ride a victim's cookies,
 * so it is allowed; the auth checks still apply.
 */
export function isCrossOriginRequest(request: Request): boolean {
  const origin = request.headers.get('origin');

  if (!origin) {
    return false;
  }

  let originHost: string;

  try {
    originHost = new URL(origin).host;
  } catch {
    return true;
  }

  if (!originHost) {
    return true;
  }

  const host = request.headers.get('host');

  if (host && originHost === host) {
    return false;
  }

  const configured = getConfiguredAppOrigin();

  if (configured) {
    try {
      return originHost !== new URL(configured).host;
    } catch {
      return true;
    }
  }

  return true;
}
