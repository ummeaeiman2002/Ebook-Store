import { z } from 'zod';

export const magicLinkSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Enter your email address.')
    .email('Enter a valid email address.')
    .max(254, 'Use 254 characters or fewer.'),
});

export type MagicLinkInput = z.infer<typeof magicLinkSchema>;

/**
 * Library download requests name an order and one ebook in it. The ids
 * are only ever locators: ownership is always re-verified server-side
 * against the session email before anything is issued.
 */
export const libraryDownloadSchema = z.object({
  orderId: z.string().uuid('Invalid request.'),
  ebookId: z.string().uuid('Invalid request.'),
  acknowledged: z.string().refine((value) => value === 'on', {
    message:
      'Acknowledge the watermark notice before generating your personalized copy.',
  }),
});

export type LibraryDownloadInput = z.infer<typeof libraryDownloadSchema>;

/**
 * Only same-site library paths may be used as the post-sign-in
 * destination. Anything else (absolute URLs, protocol-relative URLs,
 * backslash tricks, other sections) falls back to /library so a
 * crafted magic link can never bounce a buyer off-site.
 */
export function safeLibraryNextPath(value: string | null | undefined): string {
  if (typeof value !== 'string') {
    return '/library';
  }

  const candidate = value.trim();

  if (!/^\/library(?:[/?#]|$)/.test(candidate)) {
    return '/library';
  }

  if (
    candidate.startsWith('//') ||
    candidate.includes('\\') ||
    candidate.includes('://') ||
    // Dot segments (raw or percent-encoded) could normalize out of
    // /library when the redirect URL is constructed.
    candidate.includes('..') ||
    candidate.toLowerCase().includes('%2e')
  ) {
    return '/library';
  }

  // The login page itself is never a useful destination once signed in.
  if (candidate === '/library/login' || candidate.startsWith('/library/login?')) {
    return '/library';
  }

  return candidate;
}

/** Case-insensitive, whitespace-tolerant email comparison. */
export function emailsMatch(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}
