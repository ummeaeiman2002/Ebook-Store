import 'server-only';

import { createClient } from '@supabase/supabase-js';

import { getSupabaseServiceRoleConfig } from '@/backend/config/env';

export function createSupabaseServiceRoleClient() {
  const config = getSupabaseServiceRoleConfig();

  if (!config) {
    return null;
  }

  return createClient(config.url, config.serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
