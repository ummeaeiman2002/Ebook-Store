import { NextResponse } from 'next/server';

import { safeLibraryNextPath } from '@/backend/library/validation';
import { logError } from '@/backend/lib/logger';
import { createSupabaseServerClient } from '@/backend/supabase/server';

/**
 * Magic-link landing: exchanges the one-time code for a session
 * (cookies are written through the server client) and redirects to
 * the sanitized library destination. Any failure returns the buyer
 * to the login page with a generic link error.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const nextPath = safeLibraryNextPath(url.searchParams.get('next'));

  const loginErrorUrl = new URL('/library/login?error=link', url.origin);

  if (!code) {
    return NextResponse.redirect(loginErrorUrl);
  }

  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return NextResponse.redirect(loginErrorUrl);
  }

  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    logError('Library auth callback exchange failed', { code: error.code });
    return NextResponse.redirect(loginErrorUrl);
  }

  return NextResponse.redirect(new URL(nextPath, url.origin));
}
