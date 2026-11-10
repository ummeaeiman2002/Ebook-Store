"use server";

import { redirect } from "next/navigation";

import { createSupabaseServerClient } from "@/backend/supabase/server";

export async function signOutAction(): Promise<void> {
  const supabase = await createSupabaseServerClient();

  if (supabase) {
    await supabase.auth.signOut();
  }

  redirect("/admin/login");
}
