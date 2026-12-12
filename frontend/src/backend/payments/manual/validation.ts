import { z } from 'zod';

import { orderNumberSchema } from '@/backend/orders/validation';

export const manualPaymentMethodSchema = z.enum([
  'bank_transfer',
  'jazzcash',
  'easypaisa',
]);

/**
 * Canonical transaction reference: only [A-Z0-9] kept, upper case,
 * and leading zeros stripped from a purely numeric reference. Stored
 * and deduplicated in this form so the same payment cannot be
 * resubmitted by reformatting ("1234 5678" vs "1234-5678" vs
 * "001234/5678"). Deduplication stays global across methods: a real
 * transaction reference must never back two orders.
 */
export function normalizePaymentReference(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');

  return /^\d+$/.test(cleaned)
    ? cleaned.replace(/^0+(?=\d)/, '')
    : cleaned;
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
  // service requires at least one of them and stores both exactly as
  // entered, so a cross-currency payment (for example PKR sent for a
  // USD order) is visible to the admin fraud check instead of being
  // silently dropped.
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
/** Decompression-bomb guard for the admin screenshot viewer. */
export const PAYMENT_PROOF_MAX_DIMENSION_PX = 12_000;
export const PAYMENT_PROOF_MAX_PIXELS = 50_000_000;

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

  const dimensions = parseScreenshotDimensions(bytes, declaredType);

  if (
    dimensions &&
    (dimensions.width > PAYMENT_PROOF_MAX_DIMENSION_PX ||
      dimensions.height > PAYMENT_PROOF_MAX_DIMENSION_PX ||
      dimensions.width * dimensions.height > PAYMENT_PROOF_MAX_PIXELS)
  ) {
    return {
      ok: false,
      message:
        'That screenshot is too large to process. Please upload a normal screenshot from your payment app.',
    };
  }

  return { ok: true, extension };
}

/**
 * Reads pixel dimensions from the image header (PNG IHDR, JPEG SOF,
 * WebP VP8/VP8L/VP8X) without decoding the image. Returns null when
 * the header carries no readable dimensions; such a file cannot be
 * rendered at a huge size either, so only a parsed oversize header
 * is rejected above.
 */
export function parseScreenshotDimensions(
  bytes: Uint8Array,
  declaredType: string,
): { width: number; height: number } | null {
  const u16be = (offset: number) =>
    bytes.length >= offset + 2
      ? (bytes[offset] << 8) | bytes[offset + 1]
      : null;
  const u32be = (offset: number) =>
    bytes.length >= offset + 4
      ? bytes[offset] * 0x1000000 +
        ((bytes[offset + 1] << 16) |
          (bytes[offset + 2] << 8) |
          bytes[offset + 3])
      : null;
  const u24le = (offset: number) =>
    bytes.length >= offset + 3
      ? bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16)
      : null;

  if (declaredType === 'image/png') {
    // IHDR is the first chunk: width/height are big-endian u32 at
    // offsets 16 and 20.
    const width = u32be(16);
    const height = u32be(20);
    return width && height ? { width, height } : null;
  }

  if (declaredType === 'image/jpeg') {
    // Walk JPEG segments looking for a Start Of Frame marker
    // (C0-CF except C4, C8, CC), which carries height then width.
    let offset = 2;

    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) {
        return null;
      }

      const marker = bytes[offset + 1];

      if (marker === 0xd9 || marker === 0xda) {
        return null;
      }

      const segmentLength = u16be(offset + 2);

      if (!segmentLength || segmentLength < 2) {
        return null;
      }

      const isSof =
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc;

      if (isSof) {
        const height = u16be(offset + 5);
        const width = u16be(offset + 7);
        return width && height ? { width, height } : null;
      }

      offset += 2 + segmentLength;
    }

    return null;
  }

  if (declaredType === 'image/webp' && bytes.length >= 21) {
    const chunk = String.fromCharCode(...bytes.subarray(12, 16));

    if (chunk === 'VP8X') {
      const width = u24le(24);
      const height = u24le(27);
      return width !== null && height !== null
        ? { width: width + 1, height: height + 1 }
        : null;
    }

    if (chunk === 'VP8L' && bytes.length >= 25) {
      // 14-bit width-1 then 14-bit height-1, little-endian packed
      // after the 0x2f signature byte at offset 20.
      const bits =
        bytes[21] |
        (bytes[22] << 8) |
        (bytes[23] << 16) |
        (bytes[24] << 24);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }

    if (chunk === 'VP8 ' && bytes.length >= 30) {
      // Lossy keyframe: 14-bit dimensions at offsets 26 and 28.
      const width =
        (bytes[26] | (bytes[27] << 8)) & 0x3fff;
      const height =
        (bytes[28] | (bytes[29] << 8)) & 0x3fff;
      return width && height ? { width, height } : null;
    }
  }

  return null;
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
