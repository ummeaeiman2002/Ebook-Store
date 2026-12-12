import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getSupabasePublicConfig } from "@/lib/env";
import { supabaseAuthCookieOptions } from "@/lib/supabase/cookie-options";

const LOGIN_PATH = "/admin/login";
const LIBRARY_LOGIN_PATH = "/library/login";

function createProxySupabaseClient(
  request: NextRequest,
  config: NonNullable<ReturnType<typeof getSupabasePublicConfig>>,
  onCookies: (response: NextResponse) => void,
) {
  return createServerClient(config.url, config.anonKey, {
    cookieOptions: supabaseAuthCookieOptions(),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }

        const response = NextResponse.next({ request });

        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }

        onCookies(response);
      },
    },
  });
}

async function libraryProxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const config = getSupabasePublicConfig();

  if (!config) {
    if (pathname === LIBRARY_LOGIN_PATH) {
      return NextResponse.next();
    }

    const loginUrl = new URL(LIBRARY_LOGIN_PATH, request.url);
    loginUrl.searchParams.set("error", "config");
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  let response = NextResponse.next({ request });
  const supabase = createProxySupabaseClient(request, config, (next) => {
    response = next;
  });

  // Refreshes the session cookies; the library pages re-check the
  // session server-side as defense in depth.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && pathname !== LIBRARY_LOGIN_PATH) {
    const loginUrl = new URL(LIBRARY_LOGIN_PATH, request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (pathname.startsWith("/library")) {
    return libraryProxy(request);
  }

  if (!pathname.startsWith("/admin") || pathname === LOGIN_PATH) {
    return NextResponse.next();
  }

  const config = getSupabasePublicConfig();

  if (!config) {
    const loginUrl = new URL(LOGIN_PATH, request.url);
    loginUrl.searchParams.set("error", "config");
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  let response = NextResponse.next({ request });
  const supabase = createProxySupabaseClient(request, config, (next) => {
    response = next;
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    const loginUrl = new URL(LOGIN_PATH, request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  // Authorize, not just authenticate: a signed-in non-admin account must
  // not reach any /admin page, even one added outside the protected
  // layout later. Layout/API checks remain as defense in depth.
  const { data: isAdmin, error: adminError } = await supabase.rpc("is_admin");

  if (adminError || isAdmin !== true) {
    const loginUrl = new URL(LOGIN_PATH, request.url);
    loginUrl.searchParams.set("error", "not-admin");
    return NextResponse.redirect(loginUrl);
  }

  return response;
}

export const config = {
  matcher: ["/admin/:path*", "/library/:path*"],
};
