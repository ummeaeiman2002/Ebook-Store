import 'server-only';

import {
  getManualPaymentConfig,
  getPolarConfig,
  isCardPaymentsEnabled,
} from '@/backend/config/env';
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

const HEALTH_CACHE_MS = 30_000;

let cachedHealth: { result: HealthResult; expiresAt: number } | null = null;
let inFlightHealth: Promise<HealthResult> | null = null;

/** Test hook: clears the cached health result. */
export function resetHealthCache(): void {
  cachedHealth = null;
  inFlightHealth = null;
}

/**
 * Health result cached for ~30s (with in-flight dedupe) so a public
 * health endpoint cannot be used to hammer the database. The
 * response shape is unchanged; checkedAt is when the check ran.
 */
export async function getHealth(): Promise<HealthResult> {
  if (cachedHealth && cachedHealth.expiresAt > Date.now()) {
    return cachedHealth.result;
  }

  if (!inFlightHealth) {
    inFlightHealth = computeHealth()
      .then((result) => {
        cachedHealth = { result, expiresAt: Date.now() + HEALTH_CACHE_MS };
        return result;
      })
      .finally(() => {
        inFlightHealth = null;
      });
  }

  return inFlightHealth;
}

async function computeHealth(): Promise<HealthResult> {
  const checkedAt = new Date().toISOString();
  // Every live payment route must be configured for a green light.
  // Manual-only launch: PKR manual + international bank manual.
  // When the card switch is on, Polar must be configured too.
  const payments =
    getManualPaymentConfig('PKR') &&
    getManualPaymentConfig('USD') &&
    (!isCardPaymentsEnabled() || getPolarConfig())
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
