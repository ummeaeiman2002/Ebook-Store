/**
 * Auth cookie flags for every Supabase server client. httpOnly keeps
 * the session token away from page JavaScript (no client code reads
 * the auth cookie: the browser client is only used for signed storage
 * uploads), secure keeps it off plain HTTP in production, and
 * sameSite=lax still allows the magic-link top-level navigation back
 * into /library while blocking cross-site POST cookie sending.
 */
export function supabaseAuthCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
  };
}
