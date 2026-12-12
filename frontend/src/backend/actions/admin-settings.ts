'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { recordAdminAudit } from '@/backend/audit/service';
import { checkAdminApi } from '@/backend/auth/admin';
import { rateLimit } from '@/backend/rate-limit/memory';
import {
  getCardPaymentsState,
  setCardPaymentsToggle,
} from '@/backend/settings/service';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export type CardToggleState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'success'; message: string };

const toggleSchema = z.object({
  enabled: z.enum(['true', 'false']),
  confirm: z.literal('yes'),
});

/**
 * Admin-panel card-payment switch. Requires admin auth, an explicit
 * confirmation checkbox, and writes an audit entry. The toggle alone
 * cannot enable card payments while the CARD_PAYMENTS_ENABLED server
 * setting is off (master safety in the hosting dashboard).
 */
export async function toggleCardPaymentsAction(
  _prevState: CardToggleState,
  formData: FormData,
): Promise<CardToggleState> {
  const auth = await checkAdminApi();

  if (!auth.ok) {
    return { status: 'error', message: 'You are not authorized.' };
  }

  const parsed = toggleSchema.safeParse({
    enabled: formData.get('enabled'),
    confirm: formData.get('confirm'),
  });

  if (!parsed.success) {
    return {
      status: 'error',
      message: 'Pehle confirmation wala box tick karein, phir button dabayein.',
    };
  }

  const limit = rateLimit(
    `admin-card-toggle:${auth.user.id}`,
    10,
    60 * 60 * 1000,
  );

  if (!limit.ok) {
    return {
      status: 'error',
      message: 'Bohat zyada tabdeeliyan ho gayi hain. Ek ghante baad try karein.',
    };
  }

  const service = createSupabaseServiceRoleClient();
  const server = await createSupabaseServerClient();

  if (!service || !server) {
    return { status: 'error', message: 'The database is not configured.' };
  }

  const enabled = parsed.data.enabled === 'true';
  const before = await getCardPaymentsState(service);

  const result = await setCardPaymentsToggle(service, enabled, auth.user.id);

  if (!result.ok) {
    return {
      status: 'error',
      message: 'Switch save nahi hua. Dobara try karein.',
    };
  }

  const audit = await recordAdminAudit({
    client: server,
    serviceClient: service,
    adminUserId: auth.user.id,
    action: enabled
      ? 'card_payments_toggle_on'
      : 'card_payments_toggle_off',
    entityType: 'store_settings',
    entityId: 'card_payments',
    metadata: {
      toggle_before: before.toggleEnabled,
      toggle_after: enabled,
      server_enabled: before.serverEnabled,
      effective_after: before.serverEnabled && enabled,
    },
  });

  if (!audit.ok) {
    return {
      status: 'error',
      message:
        'Switch save ho gaya hai lekin audit record nahi bana. Dashboard par haalat check kar lein.',
    };
  }

  // Card wording appears across the store; refresh everything.
  revalidatePath('/', 'layout');
  revalidatePath('/admin/settings');

  const after = await getCardPaymentsState(service);

  if (enabled && !after.serverEnabled) {
    return {
      status: 'success',
      message:
        'Admin switch ON kar diya hai, lekin server setting abhi band hai, is liye card payment abhi bhi band hai. Hosting settings mein CARD_PAYMENTS_ENABLED=true karne par hi card chalega.',
    };
  }

  return {
    status: 'success',
    message: after.effective
      ? 'Card payments ON ho gayi hain. Buyers ko ab card wala option bhi nazar ayega.'
      : 'Card payments OFF hain. Buyers ko sirf JazzCash, Easypaisa aur bank transfer nazar ayega.',
  };
}
