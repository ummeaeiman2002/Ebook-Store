import { z } from 'zod';

export const buyerInputSchema = z.object({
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
});

export type BuyerInput = z.infer<typeof buyerInputSchema>;
