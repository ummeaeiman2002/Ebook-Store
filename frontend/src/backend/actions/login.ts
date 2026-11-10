"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { getClientKey } from "@/backend/http/client-ip";
import { rateLimit } from "@/backend/rate-limit/memory";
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
  const ipLimit = rateLimit(`admin-login:ip:${clientIp}`, 10);
  const accountLimit = rateLimit(`admin-login:account:${email}`, 5);

  if (!ipLimit.ok || !accountLimit.ok) {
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
    return { error: "Invalid email or password." };
  }

  redirect(safeNextPath(formData.get("next")));
}
