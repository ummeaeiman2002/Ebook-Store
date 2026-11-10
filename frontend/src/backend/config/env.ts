import 'server-only';

export type SupabaseServiceRoleConfig = {
  url: string;
  serviceRoleKey: string;
};

export function getSupabaseServiceRoleConfig(): SupabaseServiceRoleConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    return null;
  }

  return { url, serviceRoleKey };
}

export type WhopApiConfig = {
  apiKey: string;
  companyId: string;
  apiBaseUrl: string;
  appUrl: string;
};

export function getWhopApiConfig(): WhopApiConfig | null {
  const apiKey = process.env.WHOP_API_KEY?.trim();
  const companyId = process.env.WHOP_COMPANY_ID?.trim();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const apiBaseUrl =
    process.env.WHOP_API_BASE_URL?.trim() || 'https://api.whop.com/api/v1';

  if (!apiKey || !companyId || !appUrl) {
    return null;
  }

  return { apiKey, companyId, apiBaseUrl, appUrl: appUrl.replace(/\/+$/, '') };
}

export type MaintenanceConfig = {
  cronSecret: string;
  downloadLinkRetentionDays: number;
  webhookEventRetentionDays: number;
};

function retentionDays(value: string | undefined, fallback: number): number {
  const parsed = Number(value);

  return Number.isInteger(parsed) && parsed > 0 && parsed <= 3650
    ? parsed
    : fallback;
}

export function getMaintenanceConfig(): MaintenanceConfig | null {
  const cronSecret = process.env.CRON_SECRET?.trim();

  if (!cronSecret) {
    return null;
  }

  return {
    cronSecret,
    downloadLinkRetentionDays: retentionDays(
      process.env.CLEANUP_DOWNLOAD_LINK_RETENTION_DAYS,
      7,
    ),
    webhookEventRetentionDays: retentionDays(
      process.env.CLEANUP_WEBHOOK_EVENT_RETENTION_DAYS,
      90,
    ),
  };
}

export type WhopWebhookConfig = {
  secret: string;
  toleranceSeconds: number;
};

export function getWhopWebhookConfig(): WhopWebhookConfig | null {
  const secret = process.env.WHOP_WEBHOOK_SECRET?.trim();

  if (!secret) {
    return null;
  }

  const rawTolerance = process.env.WHOP_WEBHOOK_TOLERANCE_SECONDS?.trim();
  const parsedTolerance = rawTolerance ? Number(rawTolerance) : 0;
  const toleranceSeconds =
    Number.isInteger(parsedTolerance) && parsedTolerance > 0
      ? parsedTolerance
      : 0;

  return { secret, toleranceSeconds };
}
