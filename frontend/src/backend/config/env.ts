import 'server-only';

import type {
  ManualPaymentConfig,
  ManualPaymentMethod,
  StoreCurrency,
} from '@/types/domain';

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

/*
 * Whop payments are disabled while the store uses manual payment review.
 * Kept here for reference so the integration can be re-enabled later.
 *
 * export type WhopApiConfig = {
 *   apiKey: string;
 *   companyId: string;
 *   apiBaseUrl: string;
 *   appUrl: string;
 * };
 *
 * export function getWhopApiConfig(): WhopApiConfig | null {
 *   const apiKey = process.env.WHOP_API_KEY?.trim();
 *   const companyId = process.env.WHOP_COMPANY_ID?.trim();
 *   const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
 *   const apiBaseUrl =
 *     process.env.WHOP_API_BASE_URL?.trim() || 'https://api.whop.com/api/v1';
 *
 *   if (!apiKey || !companyId || !appUrl) {
 *     return null;
 *   }
 *
 *   return { apiKey, companyId, apiBaseUrl, appUrl: appUrl.replace(/\/+$/, '') };
 * }
 */

/**
 * The store's public origin from NEXT_PUBLIC_APP_URL (no trailing
 * slash), or null when unset/invalid. Auth email links (buyer library
 * magic links) must point at the configured origin so they keep
 * working regardless of the host a request arrived on; callers fall
 * back to the request origin only when this returns null.
 */
export function getConfiguredAppOrigin(): string | null {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();

  if (!configured) {
    return null;
  }

  try {
    return new URL(configured).origin;
  } catch {
    return null;
  }
}

export type EmailConfig = {
  resendApiKey: string;
  from: string;
};

/**
 * Order email receipts via Resend. Both values are server-only; the
 * API key must never reach the browser. When either is unset the
 * store simply skips receipt emails (payments are never blocked).
 * EMAIL_FROM should be a sender on a domain verified in Resend,
 * for example "Huma Qureshi Ebooks <receipts@humaqureshinovels.com>".
 */
export function getEmailConfig(): EmailConfig | null {
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();

  if (!resendApiKey || !from) {
    return null;
  }

  return { resendApiKey, from };
}

export type PolarConfig = {
  accessToken: string;
  webhookSecret: string;
  server: 'sandbox' | 'production';
  apiBaseUrl: string;
  appUrl: string;
};

/**
 * Polar (Merchant of Record) configuration for automatic card payments.
 * The access token and webhook secret are server-only and must never reach
 * the browser. POLAR_SERVER selects the sandbox API unless explicitly set
 * to "production", so a misconfigured deploy cannot take real payments.
 */
/**
 * Card payment switch (owner decision 2026-12-12: manual-only launch).
 * Card/Polar checkout is OFF unless CARD_PAYMENTS_ENABLED is exactly
 * "true", even when Polar keys are configured. While off, buyers only
 * see manual payment (JazzCash/Easypaisa in Pakistan, bank remittance
 * abroad) and no new card checkout can be created. The Polar webhook
 * still processes refund events, but a card payment that settles
 * while the switch is off does not mark the order paid: it is queued
 * as refund-needed for the owner to refund in Polar. Flip to "true"
 * after Polar
 * review approval to turn card payments on; no code change needed.
 */
export function isCardPaymentsEnabled(): boolean {
  return (
    process.env.CARD_PAYMENTS_ENABLED?.trim().toLowerCase() === 'true'
  );
}

export function getPolarConfig(): PolarConfig | null {
  const accessToken = process.env.POLAR_ACCESS_TOKEN?.trim();
  const webhookSecret = process.env.POLAR_WEBHOOK_SECRET?.trim();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();

  if (!accessToken || !webhookSecret || !appUrl) {
    return null;
  }

  const server =
    process.env.POLAR_SERVER?.trim().toLowerCase() === 'production'
      ? 'production'
      : 'sandbox';

  return {
    accessToken,
    webhookSecret,
    server,
    apiBaseUrl:
      server === 'production'
        ? 'https://api.polar.sh'
        : 'https://sandbox-api.polar.sh',
    appUrl: appUrl.replace(/\/+$/, ''),
  };
}

function optionalEnv(value: string | undefined): string | null {
  const trimmed = value?.trim();

  return trimmed ? trimmed : null;
}

/**
 * Strict manual-payment switch parsing, fail-closed: unset/empty
 * keeps the route enabled when accounts are configured (the launch
 * default), exactly "true" enables, and every other value disables
 * ("false", "0", "no", "off", or a typo). A mis-typed switch must
 * never leave a payment route open the owner meant to close.
 */
export function manualPaymentSwitchEnabled(
  value: string | undefined,
): boolean {
  const normalized = optionalEnv(value)?.toLowerCase() ?? null;

  return normalized === null || normalized === 'true';
}

/**
 * Pakistan (PKR) manual payment instructions shown to buyers. Configure at
 * least one account to enable manual checkout. Only an admin can confirm the
 * payment, so these values are never treated as proof of payment.
 */
function getLocalManualPaymentConfig(): ManualPaymentConfig | null {
  if (!manualPaymentSwitchEnabled(process.env.MANUAL_PAYMENT_ENABLED)) {
    return null;
  }

  const accountName =
    optionalEnv(process.env.MANUAL_PAYMENT_ACCOUNT_NAME) ??
    optionalEnv(process.env.BANK_ACCOUNT_TITLE);

  if (!accountName) {
    return null;
  }

  const methods: ManualPaymentMethod[] = [];

  // Bank transfer is offered in Pakistan too (owner correction
  // 2026-12-12): PK buyers choose JazzCash/Easypaisa or bank transfer
  // in PKR to the same account international buyers remit USD to.
  const iban =
    optionalEnv(process.env.MANUAL_PAYMENT_IBAN) ??
    optionalEnv(process.env.BANK_IBAN);
  const accountNumber =
    optionalEnv(process.env.MANUAL_PAYMENT_ACCOUNT_NUMBER) ?? iban;

  if (accountNumber) {
    methods.push({
      id: 'bank_transfer',
      label: 'Bank transfer',
      accountName,
      accountNumber,
      bankName:
        optionalEnv(process.env.MANUAL_PAYMENT_BANK_NAME) ??
        optionalEnv(process.env.BANK_NAME),
      iban,
      swift: null,
    });
  }

  const jazzcashNumber = optionalEnv(
    process.env.MANUAL_PAYMENT_JAZZCASH_NUMBER,
  );

  if (jazzcashNumber) {
    methods.push({
      id: 'jazzcash',
      label: 'JazzCash',
      accountName,
      accountNumber: jazzcashNumber,
      bankName: null,
      iban: null,
      swift: null,
    });
  }

  const easypaisaNumber = optionalEnv(
    process.env.MANUAL_PAYMENT_EASYPAISA_NUMBER,
  );

  if (easypaisaNumber) {
    methods.push({
      id: 'easypaisa',
      label: 'Easypaisa',
      accountName,
      accountNumber: easypaisaNumber,
      bankName: null,
      iban: null,
      swift: null,
    });
  }

  if (methods.length === 0) {
    return null;
  }

  return {
    methods,
    instructions: optionalEnv(process.env.MANUAL_PAYMENT_INSTRUCTIONS),
    whatsapp: optionalEnv(process.env.MANUAL_PAYMENT_WHATSAPP),
  };
}

/**
 * International (USD) manual payment instructions, kept separate from the
 * Pakistan accounts so buyers never see a wallet they cannot use. This
 * is the live route for non-PK buyers while card payments are off
 * (manual-only launch, 2026-12-12): the buyer sends a bank remittance
 * in USD, uploads the screenshot, and an admin approves it. Simple
 * BANK_* names are preferred; the older MANUAL_PAYMENT_INTL_* names
 * still work as aliases.
 */
function getInternationalManualPaymentConfig(): ManualPaymentConfig | null {
  if (
    !manualPaymentSwitchEnabled(process.env.MANUAL_PAYMENT_INTL_ENABLED)
  ) {
    return null;
  }

  const accountName =
    optionalEnv(process.env.BANK_ACCOUNT_TITLE) ??
    optionalEnv(process.env.MANUAL_PAYMENT_INTL_ACCOUNT_NAME);
  const iban =
    optionalEnv(process.env.BANK_IBAN) ??
    optionalEnv(process.env.MANUAL_PAYMENT_INTL_IBAN);
  const accountNumber =
    optionalEnv(process.env.MANUAL_PAYMENT_INTL_ACCOUNT_NUMBER) ?? iban;

  if (!accountName || !accountNumber) {
    return null;
  }

  return {
    methods: [
      {
        id: 'bank_transfer',
        label:
          optionalEnv(process.env.MANUAL_PAYMENT_INTL_METHOD_LABEL) ??
          'International bank transfer',
        accountName,
        accountNumber,
        bankName:
          optionalEnv(process.env.BANK_NAME) ??
          optionalEnv(process.env.MANUAL_PAYMENT_INTL_BANK_NAME),
        iban,
        swift:
          optionalEnv(process.env.BANK_SWIFT) ??
          optionalEnv(process.env.MANUAL_PAYMENT_INTL_SWIFT),
      },
    ],
    instructions: optionalEnv(process.env.MANUAL_PAYMENT_INTL_INSTRUCTIONS),
    whatsapp:
      optionalEnv(process.env.MANUAL_PAYMENT_INTL_WHATSAPP) ??
      optionalEnv(process.env.MANUAL_PAYMENT_WHATSAPP),
  };
}

/**
 * Selects the manual payment account set for the order currency: PKR buyers
 * see the Pakistan bank/JazzCash/Easypaisa details, USD buyers see the
 * international account. Never falls back across currencies, because a buyer
 * must not be shown a payment route that cannot receive their amount.
 */
export function getManualPaymentConfig(
  currency: StoreCurrency = 'PKR',
): ManualPaymentConfig | null {
  return currency === 'USD'
    ? getInternationalManualPaymentConfig()
    : getLocalManualPaymentConfig();
}

/**
 * WhatsApp support number for the storefront floating button.
 * WHATSAPP_SUPPORT_NUMBER wins; MANUAL_PAYMENT_WHATSAPP is the
 * fallback so the owner only sets one number. Returns digits only
 * in international format (wa.me style), or null when unset.
 */
export function normalizeWhatsAppNumber(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }

  let digits = raw.replace(/\D/g, '');

  if (!digits) {
    return null;
  }

  // Pakistani local format 03xx -> 923xx for wa.me links.
  if (digits.startsWith('0')) {
    digits = `92${digits.slice(1)}`;
  }

  return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

export function getWhatsAppSupportNumber(): string | null {
  return (
    normalizeWhatsAppNumber(optionalEnv(process.env.WHATSAPP_SUPPORT_NUMBER)) ??
    normalizeWhatsAppNumber(optionalEnv(process.env.MANUAL_PAYMENT_WHATSAPP))
  );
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

export type BackupConfig = {
  /** Null when unset/too short: backups are disabled, never plaintext. */
  passphrase: string | null;
  /** BACKUP_CRON_SECRET, falling back to the shared CRON_SECRET. */
  cronSecret: string | null;
};

/**
 * Backup settings. The passphrase lives ONLY in hosting environment
 * variables: never in the database, never in chat, never in logs. It is
 * not trimmed beyond surrounding whitespace from copy/paste.
 */
export function getBackupConfig(): BackupConfig {
  const passphrase = process.env.BACKUP_PASSPHRASE?.trim();
  const cronSecret =
    process.env.BACKUP_CRON_SECRET?.trim() ||
    process.env.CRON_SECRET?.trim() ||
    null;

  return {
    passphrase:
      passphrase && passphrase.length >= 16 ? passphrase : null,
    cronSecret,
  };
}

/*
 * Whop webhook verification is disabled while manual payment review is used.
 *
 * export type WhopWebhookConfig = {
 *   secret: string;
 *   toleranceSeconds: number;
 * };
 *
 * export function getWhopWebhookConfig(): WhopWebhookConfig | null {
 *   const secret = process.env.WHOP_WEBHOOK_SECRET?.trim();
 *
 *   if (!secret) {
 *     return null;
 *   }
 *
 *   const rawTolerance = process.env.WHOP_WEBHOOK_TOLERANCE_SECONDS?.trim();
 *   const parsedTolerance = rawTolerance ? Number(rawTolerance) : 0;
 *   const toleranceSeconds =
 *     Number.isInteger(parsedTolerance) && parsedTolerance > 0
 *       ? parsedTolerance
 *       : 0;
 *
 *   return { secret, toleranceSeconds };
 * }
 */
