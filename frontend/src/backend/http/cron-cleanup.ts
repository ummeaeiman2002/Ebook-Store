import { NextResponse } from 'next/server';

import { getMaintenanceConfig } from '@/backend/config/env';
import { isAuthorizedCronRequest } from '@/backend/maintenance/auth';
import { cleanupExpiredRecords } from '@/backend/maintenance/cleanup';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

function json(
  body: Record<string, unknown>,
  status: number,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function GET(request: Request): Promise<NextResponse> {
  const config = getMaintenanceConfig();

  if (!config) {
    return json({ error: 'Maintenance is not configured.' }, 503);
  }

  if (!isAuthorizedCronRequest(request.headers, config.cronSecret)) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return json({ error: 'Store is not configured.' }, 503);
  }

  const result = await cleanupExpiredRecords(supabase, {
    downloadLinkRetentionDays: config.downloadLinkRetentionDays,
    webhookEventRetentionDays: config.webhookEventRetentionDays,
  });

  if (result.status === 'error') {
    return json({ error: 'Cleanup failed.' }, 500);
  }

  return json(
    {
      ok: true,
      downloadLinksDeleted: result.downloadLinksDeleted,
      webhookEventsDeleted: result.webhookEventsDeleted,
    },
    200,
  );
}
