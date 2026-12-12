import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { isCardPaymentsEnabled } from '@/backend/config/env';
import { logError } from '@/backend/lib/logger';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export type CardPaymentsState = {
  /** CARD_PAYMENTS_ENABLED server setting (hosting dashboard only). */
  serverEnabled: boolean;
  /** Admin-panel toggle stored in store_settings. */
  toggleEnabled: boolean;
  /** Card checkout is live only when BOTH switches are on. */
  effective: boolean;
};

/**
 * Card payments need both switches on (owner decision 2026-12-12):
 * the CARD_PAYMENTS_ENABLED server setting is the master safety that
 * only the owner can change in the hosting dashboard, and the
 * admin-panel toggle is the switch she sees and controls day to day.
 * Either one off means manual payments only and no card/Polar
 * wording anywhere buyer-facing.
 */
export function resolveCardPaymentsState(
  serverEnabled: boolean,
  toggleEnabled: boolean,
): CardPaymentsState {
  return {
    serverEnabled,
    toggleEnabled,
    effective: serverEnabled && toggleEnabled,
  };
}

/**
 * Reads the admin-panel toggle. Fail-closed: any error, a missing
 * row, or an unconfigured database means the toggle is OFF, so card
 * payments can never turn on by accident.
 */
export async function getCardPaymentsToggle(
  client?: SupabaseClient,
): Promise<boolean> {
  const supabase = client ?? createSupabaseServiceRoleClient();

  if (!supabase) {
    return false;
  }

  const { data, error } = await supabase
    .from('store_settings')
    .select('card_payments_enabled')
    .eq('id', true)
    .maybeSingle();

  if (error) {
    logError('Store settings lookup failed', { code: error.code });
    return false;
  }

  return data?.card_payments_enabled === true;
}

export async function getCardPaymentsState(
  client?: SupabaseClient,
): Promise<CardPaymentsState> {
  const serverEnabled = isCardPaymentsEnabled();

  // The toggle only matters when the master switch is on; skip the
  // database read otherwise (the common manual-only launch state),
  // but the admin page still needs the toggle value to display.
  const toggleEnabled = await getCardPaymentsToggle(client);

  return resolveCardPaymentsState(serverEnabled, toggleEnabled);
}

/**
 * Effective card state for gating points. Pass the caller's existing
 * Supabase client when there is one (payments, webhook, email).
 */
export async function isCardPaymentsEffectivelyEnabled(
  client?: SupabaseClient,
): Promise<boolean> {
  if (!isCardPaymentsEnabled()) {
    return false;
  }

  return getCardPaymentsToggle(client);
}

export async function setCardPaymentsToggle(
  client: SupabaseClient,
  enabled: boolean,
  adminUserId: string,
): Promise<{ ok: boolean }> {
  const { error } = await client.from('store_settings').upsert(
    {
      id: true,
      card_payments_enabled: enabled,
      updated_at: new Date().toISOString(),
      updated_by: adminUserId,
    },
    { onConflict: 'id' },
  );

  if (error) {
    logError('Store settings update failed', { code: error.code });
    return { ok: false };
  }

  return { ok: true };
}
