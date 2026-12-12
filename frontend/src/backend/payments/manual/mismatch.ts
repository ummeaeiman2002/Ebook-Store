import type { ManualPaymentMethodId } from '@/types/domain';

/**
 * Fraud check for manual payment approvals (owner request
 * 2026-12-12). Flags proofs whose country, method, or amount does
 * not line up with the order, for example an international reader
 * whose relative in Pakistan paid the PKR price and whose screenshot
 * is submitted against a USD order. A mismatch never auto-rejects:
 * the admin sees the warnings and must explicitly confirm before
 * approving.
 */
export type ManualPaymentMismatchInput = {
  order: {
    currency: string;
    amount_pkr: number | null;
    amount_usd_cents: number | null;
    checkout_country: string | null;
  };
  submission: {
    payment_method: ManualPaymentMethodId;
    stated_amount_pkr: number | null;
    stated_amount_usd_cents: number | null;
  };
};

export type ManualPaymentMismatch = {
  mismatch: boolean;
  reasons: string[];
};

export function checkManualPaymentMismatch(
  input: ManualPaymentMismatchInput,
): ManualPaymentMismatch {
  const { order } = input;
  const submission = {
    ...input.submission,
    stated_amount_pkr: input.submission.stated_amount_pkr ?? null,
    stated_amount_usd_cents:
      input.submission.stated_amount_usd_cents ?? null,
  };
  const reasons: string[] = [];
  const country = order.checkout_country?.toUpperCase() ?? null;
  const isUsdOrder = order.currency === 'USD';

  if (isUsdOrder && submission.stated_amount_pkr !== null) {
    reasons.push(
      'USD order, but the buyer entered a PKR amount. The payment may have been made in Pakistan instead of by international remittance.',
    );
  }

  if (!isUsdOrder && submission.stated_amount_usd_cents !== null) {
    reasons.push(
      'PKR order, but the buyer entered a USD amount.',
    );
  }

  if (
    country &&
    country !== 'PK' &&
    (submission.payment_method === 'jazzcash' ||
      submission.payment_method === 'easypaisa')
  ) {
    reasons.push(
      `Checkout country is ${country} (not Pakistan), but the payment method is ${submission.payment_method === 'jazzcash' ? 'JazzCash' : 'Easypaisa'}, which only works in Pakistan.`,
    );
  }

  if (country && country !== 'PK' && !isUsdOrder) {
    reasons.push(
      `Checkout country is ${country} (not Pakistan), but this is a PKR order. PKR pricing is for Pakistan only.`,
    );
  }

  if (
    isUsdOrder &&
    submission.stated_amount_usd_cents !== null &&
    order.amount_usd_cents !== null &&
    submission.stated_amount_usd_cents !== order.amount_usd_cents
  ) {
    reasons.push(
      'The amount the buyer says they sent does not match the USD order amount.',
    );
  }

  if (
    !isUsdOrder &&
    submission.stated_amount_pkr !== null &&
    order.amount_pkr !== null &&
    submission.stated_amount_pkr !== order.amount_pkr
  ) {
    reasons.push(
      'The amount the buyer says they sent does not match the PKR order amount.',
    );
  }

  return { mismatch: reasons.length > 0, reasons };
}
