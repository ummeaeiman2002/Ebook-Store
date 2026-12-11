import { z } from 'zod';

import { orderNumberSchema } from '@/backend/orders/validation';

export const manualPaymentMethodSchema = z.enum([
  'bank_transfer',
  'jazzcash',
  'easypaisa',
]);

export const submitManualPaymentSchema = z.object({
  orderNumber: orderNumberSchema,
  paymentMethod: manualPaymentMethodSchema,
  reference: z
    .string()
    .trim()
    .min(3, 'Enter the transaction ID or reference from your receipt.')
    .max(200, 'Use 200 characters or fewer.'),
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
 * Server-side validation for the payment screenshot. Only the declared
 * image type and size are checked here; the file is stored privately and
 * only ever shown to the admin through a short-lived signed URL.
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
