import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";

import { createSupabaseAdminClient } from "@/backend/supabase/admin";
import { createSupabaseServerClient } from "@/backend/supabase/server";
import { logError } from "@/backend/lib/logger";

export type AdminSession = {
  user: User;
};

export const getAuthUser = cache(async (): Promise<User | null> => {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return null;
  }

  const { data, error } = await supabase.auth.getUser();

  if (error) {
    return null;
  }

  return data.user ?? null;
});

export const isAdminUser = cache(async (userId: string): Promise<boolean> => {
  const admin = createSupabaseAdminClient();

  if (!admin) {
    return false;
  }

  const { data, error } = await admin
    .from("admin_users")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    logError("Admin role lookup failed", { code: error.code });
    return false;
  }

  return Boolean(data);
});

export async function getAdminSession(): Promise<AdminSession | null> {
  const user = await getAuthUser();

  if (!user) {
    return null;
  }

  if (!(await isAdminUser(user.id))) {
    return null;
  }

  return { user };
}

export async function requireAdminPage(): Promise<AdminSession> {
  const session = await getAdminSession();

  if (!session) {
    redirect("/admin/login");
  }

  return session;
}

export type AdminApiCheck =
  | { ok: true; user: User }
  | { ok: false; status: 401 | 403 };

export async function checkAdminApi(): Promise<AdminApiCheck> {
  const user = await getAuthUser();

  if (!user) {
    return { ok: false, status: 401 };
  }

  if (!(await isAdminUser(user.id))) {
    return { ok: false, status: 403 };
  }

  return { ok: true, user };
}
