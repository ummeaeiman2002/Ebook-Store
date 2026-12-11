"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getClientKey } from "@/backend/http/client-ip";
import {
  peekRateLimit,
  rateLimit,
  resetRateLimit,
} from "@/backend/rate-limit/memory";
import { createSupabaseServerClient } from "@/backend/supabase/server";

export type LoginState = {
  error: string | null;
};

const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(6).max(200),
});

function safeNextPath(value: FormDataEntryValue | null): string {
  if (typeof value !== "string") {
    return "/admin/dashboard";
  }

  if (!value.startsWith("/admin/") || value.startsWith("//")) {
    return "/admin/dashboard";
  }

  if (value.startsWith("/admin/login")) {
    return "/admin/dashboard";
  }

  return value;
}

export async function signInAction(
  _previousState: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { error: "Enter a valid email address and password." };
  }

  const requestHeaders = await headers();
  const clientIp = getClientKey(requestHeaders);
  const email = parsed.data.email.toLowerCase();
  const ipKey = `admin-login:ip:${clientIp}`;
  const accountKey = `admin-login:account:${email}`;

  // Only failures count toward the limits, and a successful sign-in
  // clears them. Counting every attempt would let an attacker keep the
  // admin locked out indefinitely with periodic failed logins.
  if (peekRateLimit(ipKey).blocked || peekRateLimit(accountKey).blocked) {
    return { error: "Too many sign-in attempts. Try again later." };
  }

  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return { error: "Admin authentication is not configured." };
  }

  const { error } = await supabase.auth.signInWithPassword({
    email,
    password: parsed.data.password,
  });

  if (error) {
    rateLimit(ipKey, 10, 10 * 60 * 1000);
    rateLimit(accountKey, 20, 30 * 60 * 1000);
    return { error: "Invalid email or password." };
  }

  resetRateLimit(ipKey);
  resetRateLimit(accountKey);

  redirect(safeNextPath(formData.get("next")));
}
