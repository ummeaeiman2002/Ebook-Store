import 'server-only';

import {
  getManualPaymentConfig,
  getPolarConfig,
} from '@/backend/config/env';
import { getTrustedEdge } from '@/backend/config/trusted-edge';
import { isCardPaymentsEffectivelyEnabled } from '@/backend/settings/service';
import { logError } from '@/backend/lib/logger';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export type HealthResult = {
  status: 'ok' | 'degraded';
  checks: {
    database: 'ok' | 'unconfigured' | 'unreachable';
    payments: 'configured' | 'unconfigured';
  };
  /**
   * Non-secret configuration warnings, for example
   * 'trusted_edge_unset' when production has no pinned edge
   * platform: geo fails closed to USD-only, so Pakistan buyers lose
   * PKR/manual payment until TRUSTED_EDGE is set.
   */
  warnings: string[];
  checkedAt: string;
};

function healthWarnings(): string[] {
  const warnings: string[] = [];

  if (
    process.env.NODE_ENV === 'production' &&
    getTrustedEdge() !== 'vercel' &&
    getTrustedEdge() !== 'cloudflare'
  ) {
    warnings.push('trusted_edge_unset');
  }

  return warnings;
}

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
  const warnings = healthWarnings();
  // Every live payment route must be configured for a green light.
  // Manual-only launch: PKR manual + international bank manual.
  // When the card switch is on, Polar must be configured too.
  const cardEffective = await isCardPaymentsEffectivelyEnabled();
  const payments =
    getManualPaymentConfig('PKR') &&
    getManualPaymentConfig('USD') &&
    (!cardEffective || getPolarConfig())
      ? 'configured'
      : 'unconfigured';
  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return {
      status: 'degraded',
      checks: { database: 'unconfigured', payments },
      warnings,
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
      warnings,
      checkedAt,
    };
  }

  return {
    status:
      payments === 'configured' && warnings.length === 0
        ? 'ok'
        : 'degraded',
    checks: { database: 'ok', payments },
    warnings,
    checkedAt,
  };
}
