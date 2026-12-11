import { z } from 'zod';

import { ORDER_STATUSES } from '@/features/orders/constants';

export const orderStatusSchema = z.enum(ORDER_STATUSES);

const buyerFields = {
  name: z
    .string()
    .trim()
    .min(1, 'Enter your full name.')
    .max(200, 'Use 200 characters or fewer.'),
  email: z
    .string()
    .trim()
    .min(1, 'Enter your email address.')
    .email('Enter a valid email address.')
    .max(254, 'Use 254 characters or fewer.'),
  mobile: z
    .string()
    .trim()
    .min(1, 'Enter your mobile number.')
    .regex(/^[0-9+\-\s()]{7,20}$/, 'Enter a valid mobile number.'),
};

export const createOrderSchema = z.object({
  ebookId: z.string().uuid('Invalid ebook.'),
  ...buyerFields,
});

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const createBundleOrderSchema = z.object({
  bundleId: z.string().uuid('Invalid bundle.'),
  ...buyerFields,
});

export type CreateBundleOrderInput = z.infer<typeof createBundleOrderSchema>;

export const orderNumberSchema = z
  .string()
  .trim()
  .min(1, 'Invalid order number.')
  .max(64, 'Invalid order number.')
  .regex(/^ES-[0-9A-F]{16}$/i, 'Invalid order number.');

export const acknowledgeDeliverySchema = z.object({
  orderNumber: orderNumberSchema,
  buyerEmail: z
    .string()
    .trim()
    .min(1, 'Enter the email address you used at checkout.')
    .email('Enter the email address you used at checkout.')
    .max(254, 'Use 254 characters or fewer.'),
  acknowledged: z.string().refine((value) => value === 'on', {
    message:
      'Acknowledge the watermark notice before generating your personalized copy.',
  }),
});

export type AcknowledgeDeliveryInput = z.infer<
  typeof acknowledgeDeliverySchema
>;
