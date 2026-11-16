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
