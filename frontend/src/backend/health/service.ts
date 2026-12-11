import 'server-only';

import { getManualPaymentConfig, getPolarConfig } from '@/backend/config/env';
import { logError } from '@/backend/lib/logger';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export type HealthResult = {
  status: 'ok' | 'degraded';
  checks: {
    database: 'ok' | 'unconfigured' | 'unreachable';
    payments: 'configured' | 'unconfigured';
  };
  checkedAt: string;
};

export async function getHealth(): Promise<HealthResult> {
  const checkedAt = new Date().toISOString();
  // Both payment routes must be configured for a green light: an
  // OR-check would report healthy while USD card checkout is broken.
  const payments =
    getManualPaymentConfig('PKR') && getPolarConfig()
      ? 'configured'
      : 'unconfigured';
  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return {
      status: 'degraded',
      checks: { database: 'unconfigured', payments },
      checkedAt,
    };
  }

  const { error } = await supabase
    .from('ebooks')
    .select('id', { head: true, count: 'exact' })
    .limit(1);

  if (error) {
    logError('Health: database check failed', { code: error.code });
    return {
      status: 'degraded',
      checks: { database: 'unreachable', payments },
      checkedAt,
    };
  }

  return {
    status: payments === 'configured' ? 'ok' : 'degraded',
    checks: { database: 'ok', payments },
    checkedAt,
  };
}
