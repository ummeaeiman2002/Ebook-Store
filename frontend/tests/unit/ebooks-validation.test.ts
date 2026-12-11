import { describe, expect, it } from 'vitest';

import {
  MAX_COVER_BYTES,
  MAX_PDF_BYTES,
} from '@/features/ebooks/constants';
import {
  ebookInputSchema,
  slugify,
  uploadSignSchema,
} from '@/backend/ebooks/validation';

const validEbook = {
  title: 'A Secure Ebook',
  slug: 'a-secure-ebook',
  description: 'About the ebook.',
  price_pkr: '1500',
  status: 'draft',
  cover_path: '3f2504e0-4f89-41d3-9a0c-0305e82c3301.webp',
  pdf_path: '3f2504e0-4f89-41d3-9a0c-0305e82c3302.pdf',
};

describe('slugify', () => {
  it('normalizes titles into URL-safe slugs', () => {
    expect(slugify('  À Secure Ebook!  ')).toBe('a-secure-ebook');
    expect(slugify('Multiple --- dashes')).toBe('multiple-dashes');
    expect(slugify('')).toBe('');
  });

  it('truncates long slugs without a trailing hyphen', () => {
    const slug = slugify(`${'a'.repeat(119)} word`);

    expect(slug.length).toBeLessThanOrEqual(120);
    expect(slug.endsWith('-')).toBe(false);
  });
});

describe('ebook input validation', () => {
  it('converts whole-rupee prices to numbers', () => {
    const parsed = ebookInputSchema.parse(validEbook);

    expect(parsed.price_pkr).toBe(1500);
  });

  it('treats an empty USD price as PKR-only and parses dollars into cents', () => {
    expect(ebookInputSchema.parse(validEbook).price_usd).toBeNull();

    const parsed = ebookInputSchema.parse({ ...validEbook, price_usd: '4.99' });
    expect(parsed.price_usd).toBe(499);

    const whole = ebookInputSchema.parse({
      ...validEbook,
      price_usd: '5',
    });
    expect(whole.price_usd).toBe(500);
  });

  it('rejects malformed, too-small, and too-large USD prices', () => {
    expect(
      ebookInputSchema.safeParse({ ...validEbook, price_usd: '4.999' })
        .success,
    ).toBe(false);
    expect(
      ebookInputSchema.safeParse({ ...validEbook, price_usd: 'abc' }).success,
    ).toBe(false);
    expect(
      ebookInputSchema.safeParse({ ...validEbook, price_usd: '-1' }).success,
    ).toBe(false);
    expect(
      ebookInputSchema.safeParse({ ...validEbook, price_usd: '0.25' }).success,
    ).toBe(false);
    expect(
      ebookInputSchema.safeParse({ ...validEbook, price_usd: '1000.01' })
        .success,
    ).toBe(false);
  });

  it('rejects invalid prices and statuses', () => {
    expect(
      ebookInputSchema.safeParse({ ...validEbook, price_pkr: '-1' }).success,
    ).toBe(false);
    expect(
      ebookInputSchema.safeParse({ ...validEbook, price_pkr: '10.50' }).success,
    ).toBe(false);
    expect(
      ebookInputSchema.safeParse({
        ...validEbook,
        price_pkr: '1000001',
      }).success,
    ).toBe(false);
    expect(
      ebookInputSchema.safeParse({ ...validEbook, status: 'deleted' }).success,
    ).toBe(false);
  });

  it('defaults the free sample on with 8 pages', () => {
    const parsed = ebookInputSchema.parse(validEbook);

    expect(parsed.sample_enabled).toBe(true);
    expect(parsed.sample_page_count).toBe(8);
  });

  it('parses sample settings from form values', () => {
    const parsed = ebookInputSchema.parse({
      ...validEbook,
      sample_enabled: false,
      sample_page_count: '12',
    });

    expect(parsed.sample_enabled).toBe(false);
    expect(parsed.sample_page_count).toBe(12);

    const fromCheckbox = ebookInputSchema.parse({
      ...validEbook,
      sample_enabled: 'on',
      sample_page_count: 1,
    });
    expect(fromCheckbox.sample_enabled).toBe(true);
    expect(fromCheckbox.sample_page_count).toBe(1);

    const atMax = ebookInputSchema.parse({
      ...validEbook,
      sample_page_count: '50',
    });
    expect(atMax.sample_page_count).toBe(50);
  });

  it('rejects sample page counts outside 1-50 or non-numeric', () => {
    for (const sample_page_count of ['0', '51', '-1', '2.5', 'abc']) {
      expect(
        ebookInputSchema.safeParse({ ...validEbook, sample_page_count })
          .success,
      ).toBe(false);
    }
  });

  it('rejects unsafe file paths', () => {
    expect(
      ebookInputSchema.safeParse({
        ...validEbook,
        pdf_path: '../private/book.pdf',
      }).success,
    ).toBe(false);
    expect(
      ebookInputSchema.safeParse({
        ...validEbook,
        cover_path: 'not a path',
      }).success,
    ).toBe(false);
  });
});

describe('upload signing validation', () => {
  it('accepts supported cover and PDF uploads', () => {
    expect(
      uploadSignSchema.safeParse({
        kind: 'cover',
        filename: 'cover.webp',
        contentType: 'image/webp',
        size: MAX_COVER_BYTES,
      }).success,
    ).toBe(true);

    expect(
      uploadSignSchema.safeParse({
        kind: 'pdf',
        filename: 'ebook.pdf',
        contentType: 'application/pdf',
        size: MAX_PDF_BYTES,
      }).success,
    ).toBe(true);
  });

  it('rejects oversized or mismatched uploads', () => {
    expect(
      uploadSignSchema.safeParse({
        kind: 'cover',
        filename: 'cover.svg',
        contentType: 'image/svg+xml',
        size: 100,
      }).success,
    ).toBe(false);

    expect(
      uploadSignSchema.safeParse({
        kind: 'pdf',
        filename: 'ebook.exe',
        contentType: 'application/pdf',
        size: 100,
      }).success,
    ).toBe(false);

    expect(
      uploadSignSchema.safeParse({
        kind: 'pdf',
        filename: 'ebook.pdf',
        contentType: 'application/pdf',
        size: MAX_PDF_BYTES + 1,
      }).success,
    ).toBe(false);
  });
});
