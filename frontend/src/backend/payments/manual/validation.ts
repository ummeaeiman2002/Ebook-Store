import { z } from 'zod';

import { orderNumberSchema } from '@/backend/orders/validation';

export const manualPaymentMethodSchema = z.enum([
  'bank_transfer',
  'jazzcash',
  'easypaisa',
]);

/**
 * Canonical transaction reference: spaces and dashes removed, upper
 * case. Stored and deduplicated in this form so the same payment
 * cannot be resubmitted by reformatting ("1234 5678" vs "1234-5678").
 */
export function normalizePaymentReference(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase();
}

export const submitManualPaymentSchema = z.object({
  orderNumber: orderNumberSchema,
  buyerEmail: z
    .string()
    .trim()
    .min(1, 'Enter the email address you used at checkout.')
    .email('Enter the email address you used at checkout.')
    .max(254, 'Use 254 characters or fewer.'),
  paymentMethod: manualPaymentMethodSchema,
  reference: z
    .string()
    .trim()
    .min(3, 'Enter the transaction ID or reference from your receipt.')
    .max(200, 'Use 200 characters or fewer.')
    .refine(
      (value) => normalizePaymentReference(value).length >= 3,
      'Enter the transaction ID or reference from your receipt.',
    ),
  // The amount the buyer says they sent, so the admin can compare it
  // with the expected order amount before approving. PKR orders send
  // statedAmountPkr (whole rupees); USD bank-remittance orders send
  // statedAmountUsd (dollars, up to 2 decimals, stored as cents). The
  // service requires the one matching the order currency.
  statedAmountPkr: z
    .string()
    .trim()
    .regex(/^\d+$/, 'Enter the amount you sent in PKR, numbers only.')
    .transform((value) => Number(value))
    .pipe(
      z
        .number()
        .int()
        .min(1, 'Enter the amount you sent in PKR.')
        .max(1_000_000, 'Use 1,000,000 or less.'),
    )
    .optional(),
  statedAmountUsd: z
    .string()
    .trim()
    .regex(
      /^\d+(\.\d{1,2})?$/,
      'Enter the amount you sent in USD, for example 4.99.',
    )
    .transform((value) => Math.round(Number(value) * 100))
    .pipe(
      z
        .number()
        .int()
        .min(1, 'Enter the amount you sent in USD.')
        .max(1_000_000, 'Use 10,000 or less.'),
    )
    .optional(),
  note: z
    .string()
    .trim()
    .max(1000, 'Use 1000 characters or fewer.')
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

export type SubmitManualPaymentInput = z.infer<
  typeof submitManualPaymentSchema
>;

export const PAYMENT_PROOF_BUCKET = 'payment-proofs';
export const PAYMENT_PROOF_MAX_BYTES = 5 * 1024 * 1024;

export const PAYMENT_PROOF_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export type ScreenshotValidation =
  | { ok: true; extension: string }
  | { ok: false; message: string };

/**
 * Server-side validation for the payment screenshot: declared type and
 * size here, then magic-byte sniffing of the actual bytes (the declared
 * MIME type is attacker-controlled in multipart uploads). The file is
 * stored privately and only ever shown to the admin through a
 * short-lived signed URL.
 */
export function validateScreenshotFile(file: {
  type: string;
  size: number;
}): ScreenshotValidation {
  const extension = PAYMENT_PROOF_EXTENSIONS[file.type];

  if (!extension) {
    return {
      ok: false,
      message: 'Upload a JPG, PNG, or WebP screenshot of your payment.',
    };
  }

  if (!Number.isInteger(file.size) || file.size <= 0) {
    return { ok: false, message: 'The screenshot file is empty.' };
  }

  if (file.size > PAYMENT_PROOF_MAX_BYTES) {
    return {
      ok: false,
      message: 'The screenshot must be 5 MB or smaller.',
    };
  }

  return { ok: true, extension };
}

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

/**
 * Verifies the file bytes really are the declared image type:
 * JPEG FF D8 FF, PNG 89 50 4E 47, WebP RIFF....WEBP.
 */
export function validateScreenshotBytes(
  bytes: Uint8Array,
  declaredType: string,
): ScreenshotValidation {
  const extension = PAYMENT_PROOF_EXTENSIONS[declaredType];

  if (!extension) {
    return {
      ok: false,
      message: 'Upload a JPG, PNG, or WebP screenshot of your payment.',
    };
  }

  const matches =
    declaredType === 'image/jpeg'
      ? startsWith(bytes, [0xff, 0xd8, 0xff])
      : declaredType === 'image/png'
        ? startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])
        : startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
          bytes.length >= 12 &&
          startsWith(bytes.subarray(8), [0x57, 0x45, 0x42, 0x50]);

  if (!matches) {
    return {
      ok: false,
      message:
        'That file does not look like a real JPG, PNG, or WebP screenshot. Please upload the screenshot from your payment app.',
    };
  }

  return { ok: true, extension };
}

export const reviewManualPaymentSchema = z.object({
  submissionId: z.string().uuid('Invalid payment submission.'),
  orderId: z.string().uuid('Invalid order.'),
});

export const rejectManualPaymentSchema = reviewManualPaymentSchema.extend({
  reason: z
    .string()
    .trim()
    .min(3, 'Explain why the payment proof was rejected.')
    .max(500, 'Use 500 characters or fewer.'),
});
