import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { revokeOrderDownloadLinks } from '@/backend/downloads/service';
import { logError } from '@/backend/lib/logger';

export type ManualRefundResult =
  | { status: 'ok'; orderId: string; auditOk: boolean }
  | { status: 'already-refunded'; orderId: string }
  | { status: 'not-found' }
  | { status: 'not-paid' }
  | { status: 'polar-order' }
  | { status: 'error' };

type OrderRow = {
  id: string;
  status: string;
  currency: string;
  amount_usd_cents: number | null;
  refunded_usd_cents: number | null;
  polar_order_id: string | null;
};

/**
 * Marks a manually-paid (JazzCash/bank/Easypaisa) order refunded
 * after the owner has sent the money back outside the store.
 * Mirrors the Polar full-refund path: status flips to refunded,
 * every active download link is revoked, and the action is
 * audit-logged. Polar-paid orders are refused here; those must be
 * refunded in Polar so the money actually returns, and the webhook
 * flips the order.
 *
 * Safe to retry: an already-refunded order re-runs the revoke sweep
 * (in case the first attempt failed after the status flip).
 */
export async function markOrderRefundedManually(
  supabase: SupabaseClient,
  args: { orderId: string; adminUserId: string },
): Promise<ManualRefundResult> {
  const { data: orderData, error } = await supabase
    .from('orders')
    .select(
      'id,status,currency,amount_usd_cents,refunded_usd_cents,polar_order_id',
    )
    .eq('id', args.orderId)
    .maybeSingle();

  if (error) {
    logError('Manual refund: order lookup failed', { code: error.code });
    return { status: 'error' };
  }

  if (!orderData) {
    return { status: 'not-found' };
  }

  const order = orderData as OrderRow;

  if (order.polar_order_id) {
    return { status: 'polar-order' };
  }

  if (order.status === 'refunded') {
    const revoked = await revokeOrderDownloadLinks(supabase, order.id);

    if (!revoked.ok) {
      return { status: 'error' };
    }

    return { status: 'already-refunded', orderId: order.id };
  }

  if (order.status !== 'paid') {
    return { status: 'not-paid' };
  }

  const { data: updated, error: updateError } = await supabase
    .from('orders')
    .update({
      status: 'refunded',
      refunded_at: new Date().toISOString(),
      // Keep the cumulative USD total truthful for sales reporting
      // (manual orders are PKR, so this is normally untouched).
      refunded_usd_cents: Math.max(
        order.refunded_usd_cents ?? 0,
        order.amount_usd_cents ?? 0,
      ),
    })
    .eq('id', order.id)
    .eq('status', 'paid')
    .select('id')
    .maybeSingle();

  if (updateError) {
    logError('Manual refund: order update failed', {
      code: updateError.code,
    });
    return { status: 'error' };
  }

  if (!updated) {
    return { status: 'error' };
  }

  const revoked = await revokeOrderDownloadLinks(supabase, order.id);

  if (!revoked.ok) {
    // The order is refunded but links may still be live; the admin
    // retries the same action, which re-runs the sweep.
    logError('Manual refund: link revoke failed', { orderId: order.id });
    return { status: 'error' };
  }

  const { error: auditError } = await supabase
    .from('admin_audit_logs')
    .insert({
      admin_user_id: args.adminUserId,
      action: 'order.manual_refund',
      entity_type: 'order',
      entity_id: order.id,
      metadata: { currency: order.currency },
    });

  // A unique-index conflict means a previous attempt already wrote
  // the audit entry; that still counts as audited.
  const auditOk = !auditError || auditError.code === '23505';

  if (!auditOk) {
    logError('Manual refund: audit insert failed', {
      code: auditError?.code,
    });
  }

  return { status: 'ok', orderId: order.id, auditOk };
}
