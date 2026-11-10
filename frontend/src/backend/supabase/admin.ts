import "server-only";

import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

import { getSupabasePublicConfig } from "@/lib/env";

const serviceRoleKeySchema = z.string().min(20);

export function isSupabaseAdminConfigured(): boolean {
  return (
    getSupabasePublicConfig() !== null &&
    serviceRoleKeySchema.safeParse(process.env.SUPABASE_SERVICE_ROLE_KEY)
      .success
  );
}

export function createSupabaseAdminClient() {
  const config = getSupabasePublicConfig();
  const serviceRoleKey = serviceRoleKeySchema.safeParse(
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  );

  if (!config || !serviceRoleKey.success) {
    return null;
  }

  return createClient(config.url, serviceRoleKey.data, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
