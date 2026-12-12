import type { ManualPaymentMethodId } from '@/types/domain';

/**
 * Fraud check for manual payment approvals (owner request
 * 2026-12-12). Flags proofs whose country, method, or amount does
 * not line up with the order, for example an international reader
 * whose relative in Pakistan paid the PKR price and whose screenshot
 * is submitted against a USD order. A mismatch never auto-rejects:
 * the admin sees the warnings and must explicitly confirm before
 * approving.
 *
 * No warning does NOT mean the payment is verified: this check only
 * compares what the buyer typed with the order snapshot. The admin
 * must always compare the screenshot and the transaction reference
 * against their own bank/wallet statement before approving.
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
  const isWalletMethod =
    submission.payment_method === 'jazzcash' ||
    submission.payment_method === 'easypaisa';
  const walletLabel =
    submission.payment_method === 'jazzcash' ? 'JazzCash' : 'Easypaisa';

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

  // The amount in the order currency is missing entirely (for
  // example only the other currency was entered, or an older proof
  // recorded no amount): there is nothing to compare, so the admin
  // must verify from the statement alone.
  if (isUsdOrder && submission.stated_amount_usd_cents === null) {
    reasons.push(
      'The buyer did not enter a USD amount for this USD order, so the sent amount cannot be compared with the order total.',
    );
  }

  if (!isUsdOrder && submission.stated_amount_pkr === null) {
    reasons.push(
      'The buyer did not enter a PKR amount for this PKR order, so the sent amount cannot be compared with the order total.',
    );
  }

  // JazzCash/Easypaisa only work in Pakistan, so a wallet method on
  // a USD order is a mismatch whatever the checkout country was.
  if (isUsdOrder && isWalletMethod) {
    reasons.push(
      `USD order, but the payment method is ${walletLabel}, which only works in Pakistan. USD orders must be paid by international bank remittance.`,
    );
  } else if (country && country !== 'PK' && isWalletMethod) {
    reasons.push(
      `Checkout country is ${country} (not Pakistan), but the payment method is ${walletLabel}, which only works in Pakistan.`,
    );
  }

  if (country && country !== 'PK' && !isUsdOrder) {
    reasons.push(
      `Checkout country is ${country} (not Pakistan), but this is a PKR order. PKR pricing is for Pakistan only.`,
    );
  }

  // PKR pricing is Pakistan-only; without a recorded checkout
  // country there is no evidence this buyer was in Pakistan.
  if (!country && !isUsdOrder) {
    reasons.push(
      'Checkout country is unknown for this PKR order, so it cannot be confirmed that the buyer was in Pakistan. PKR pricing is for Pakistan only.',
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
