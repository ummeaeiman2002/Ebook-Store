import { z } from 'zod';

export const reissueDownloadSchema = z.object({
  purchaseId: z.string().uuid('Invalid purchase.'),
});

export type ReissueDownloadInput = z.infer<typeof reissueDownloadSchema>;
