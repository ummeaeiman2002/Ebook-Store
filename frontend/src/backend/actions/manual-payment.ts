'use server';

import { headers } from 'next/headers';

import { detectRequestCountry } from '@/backend/currency/resolver';
import { getClientKey } from '@/backend/http/client-ip';
import { submitManualPayment } from '@/backend/payments/manual/service';
import {
  submitManualPaymentSchema,
  validateScreenshotBytes,
  validateScreenshotFile,
  type SubmitManualPaymentInput,
} from '@/backend/payments/manual/validation';
import { rateLimit } from '@/backend/rate-limit/memory';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';

export type ManualPaymentFormState =
  | { status: 'idle' }
  | {
      status: 'field-error';
      fieldErrors: Partial<
        Record<
          'buyerEmail' | 'paymentMethod' | 'reference' | 'statedAmountPkr' | 'statedAmountUsd' | 'note' | 'screenshot',
          string
        >
      >;
    }
  | { status: 'error'; message: string }
  | { status: 'success'; message: string };

function extractFieldErrors(
  issues: { path: PropertyKey[]; message: string }[],
): Partial<
  Record<
    'buyerEmail' | 'paymentMethod' | 'reference' | 'statedAmountPkr' | 'statedAmountUsd' | 'note' | 'screenshot',
    string
  >
> {
  const fieldErrors: Partial<
    Record<
      'buyerEmail' | 'paymentMethod' | 'reference' | 'statedAmountPkr' | 'statedAmountUsd' | 'note' | 'screenshot',
      string
    >
  > = {};

  for (const issue of issues) {
    const field = issue.path[0];

    if (
      (field === 'buyerEmail' ||
        field === 'paymentMethod' ||
        field === 'reference' ||
        field === 'statedAmountPkr' ||
        field === 'statedAmountUsd' ||
        field === 'note' ||
        field === 'screenshot') &&
      !fieldErrors[field]
    ) {
      fieldErrors[field] = issue.message;
    }
  }

  return fieldErrors;
}

export async function submitManualPaymentAction(
  _prevState: ManualPaymentFormState,
  formData: FormData,
): Promise<ManualPaymentFormState> {
  const parsed = submitManualPaymentSchema.safeParse({
    orderNumber: formData.get('orderNumber'),
    buyerEmail: formData.get('buyerEmail'),
    paymentMethod: formData.get('paymentMethod'),
    reference: formData.get('reference'),
    statedAmountPkr: formData.get('statedAmountPkr') || undefined,
    statedAmountUsd: formData.get('statedAmountUsd') || undefined,
    note: formData.get('note') ?? undefined,
  });

  if (!parsed.success) {
    return {
      status: 'field-error',
      fieldErrors: extractFieldErrors(
        parsed.error.issues as { path: PropertyKey[]; message: string }[],
      ),
    };
  }

  const input: SubmitManualPaymentInput = parsed.data;

  const screenshotFile = formData.get('screenshot');

  if (!(screenshotFile instanceof File) || screenshotFile.size === 0) {
    return {
      status: 'field-error',
      fieldErrors: {
        screenshot:
          'Upload a screenshot of your payment from your bank or wallet app.',
      },
    };
  }

  const screenshotCheck = validateScreenshotFile(screenshotFile);

  if (!screenshotCheck.ok) {
    return {
      status: 'field-error',
      fieldErrors: { screenshot: screenshotCheck.message },
    };
  }

  const orderNumber = input.orderNumber.toUpperCase();
  const requestHeaders = await headers();
  const clientKey = getClientKey(requestHeaders);

  const ipLimit = rateLimit(
    `manual-pay:ip:${clientKey}`,
    10,
    10 * 60 * 1000,
  );

  if (!ipLimit.ok) {
    return {
      status: 'error',
      message: 'Too many attempts. Please try again in a few minutes.',
    };
  }

  const orderLimit = rateLimit(
    `manual-pay:order:${orderNumber}`,
    5,
    10 * 60 * 1000,
  );

  if (!orderLimit.ok) {
    return {
      status: 'error',
      message: 'Too many attempts for this order. Please try again later.',
    };
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return {
      status: 'error',
      message: 'Payment is temporarily unavailable. Please try again later, or contact support.',
    };
  }

  const screenshotBytes = new Uint8Array(
    await screenshotFile.arrayBuffer(),
  );

  // The declared MIME type is attacker-controlled; verify the bytes.
  const bytesCheck = validateScreenshotBytes(
    screenshotBytes,
    screenshotFile.type,
  );

  if (!bytesCheck.ok) {
    return {
      status: 'field-error',
      fieldErrors: { screenshot: bytesCheck.message },
    };
  }

  const result = await submitManualPayment(supabase, {
    orderNumber,
    buyerEmail: input.buyerEmail,
    paymentMethod: input.paymentMethod,
    reference: input.reference,
    statedAmountPkr: input.statedAmountPkr,
    statedAmountUsdCents: input.statedAmountUsd,
    note: input.note,
    screenshot: {
      bytes: screenshotBytes,
      contentType: screenshotFile.type,
      extension: screenshotCheck.extension,
    },
    country: detectRequestCountry(requestHeaders),
  });

  switch (result.status) {
    case 'ok':
      return {
        status: 'success',
        message:
          'We will unlock your ebook after checking your payment screenshot.',
      };
    case 'duplicate-proof':
      return {
        status: 'error',
        message:
          'This transaction reference or screenshot was already used for another order. Each payment can only be used once. If you paid again, submit the new receipt. If this payment was for a cancelled or rejected order, contact support with your transaction ID instead of paying again.',
      };
    case 'card-route':
      return {
        status: 'error',
        message:
          'This USD order is paid by card. Please use the card payment button on your order page. If you already sent a bank transfer for this order, do not pay again: contact support with your transaction ID.',
      };
    case 'email-mismatch':
      return {
        status: 'field-error',
        fieldErrors: {
          buyerEmail:
            'This email does not match the email used for this order. Enter the checkout email and try again.',
        },
      };
    case 'already-pending':
      return {
        status: 'error',
        message:
          'You already submitted a payment proof for this order. Please wait for the store owner to review it.',
      };
    case 'expired':
      return {
        status: 'error',
        message:
          'This order has expired (orders must be paid within 7 days), so this payment cannot be accepted for it. Please place a new order. If you already sent the money, contact the store owner with your transaction ID for a refund or help.',
      };
    case 'unavailable':
      return {
        status: 'error',
        message:
          'This ebook is temporarily unavailable, so this payment cannot be accepted right now. If you already sent the money, contact the store owner with your transaction ID for a refund or help.',
      };
    case 'not-found':
      return {
        status: 'error',
        message: 'We could not find this order.',
      };
    case 'not-payable':
      return {
        status: 'error',
        message:
          'This order is not awaiting payment. If you already paid, refresh the order page.',
      };
    case 'invalid-method':
      return {
        status: 'field-error',
        fieldErrors: {
          paymentMethod: 'Choose one of the available payment methods.',
        },
      };
    case 'not-configured':
      return {
        status: 'error',
        message:
          'This payment method is not available for your order. Please contact support for help.',
      };
    case 'geo-restricted':
      return {
        status: 'error',
        message:
          'JazzCash and Easypaisa payment is available in Pakistan only. Please place a new order in USD and pay by bank transfer, or contact support.',
      };
    case 'amount-required':
      return {
        status: 'error',
        message:
          'Enter the exact amount you sent, then submit your payment proof again.',
      };
    case 'screenshot-required':
      return {
        status: 'field-error',
        fieldErrors: {
          screenshot:
            'Upload a screenshot of your payment from your bank or wallet app.',
        },
      };
    default:
      return {
        status: 'error',
        message: 'Could not submit your payment proof. Please try again.',
      };
  }
}
