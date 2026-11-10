import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

import { logError } from '@/backend/lib/logger';

export type RecordAdminAuditInput = {
  client: SupabaseClient;
  serviceClient: SupabaseClient;
  adminUserId: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
};

export async function recordAdminAudit({
  client,
  serviceClient,
  adminUserId,
  action,
  entityType,
  entityId,
  metadata = {},
}: RecordAdminAuditInput): Promise<{ ok: boolean }> {
  const { error } = await client.rpc('record_admin_audit', {
    p_action: action,
    p_entity_type: entityType,
    p_entity_id: entityId,
    p_metadata: metadata,
  });

  if (!error) {
    return { ok: true };
  }

  logError('Admin audit RPC failed', { code: error.code });

  const { error: insertError } = await serviceClient
    .from('admin_audit_logs')
    .insert({
      admin_user_id: adminUserId,
      action,
      entity_type: entityType,
      entity_id: entityId,
      metadata,
    });

  if (insertError) {
    logError('Admin audit fallback failed', { code: insertError.code });
    return { ok: false };
  }

  return { ok: true };
}
