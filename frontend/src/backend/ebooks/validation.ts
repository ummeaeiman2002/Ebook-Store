import { z } from "zod";

import {
  COVER_MIME_TYPES,
  COVER_PATH_REGEX,
  DEFAULT_SAMPLE_PAGE_COUNT,
  EBOOK_STATUSES,
  MAX_COVER_BYTES,
  MAX_PDF_BYTES,
  MAX_SAMPLE_PAGE_COUNT,
  MIN_SAMPLE_PAGE_COUNT,
  PDF_MIME_TYPE,
  PDF_PATH_REGEX,
  SLUG_REGEX,
} from "@/features/ebooks/constants";

export const ebookStatusSchema = z.enum(EBOOK_STATUSES);

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter a slug.")
  .max(120, "Use 120 characters or fewer.")
  .regex(SLUG_REGEX, "Use lowercase letters, numbers, and single hyphens.");

const coverPathSchema = z
  .string()
  .regex(COVER_PATH_REGEX, "Upload the cover again.")
  .nullable();

const pdfPathSchema = z
  .string()
  .regex(PDF_PATH_REGEX, "Upload the PDF again.")
  .nullable();

export const ebookInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Enter a title.")
    .max(200, "Use 200 characters or fewer."),
  slug: slugSchema,
  description: z
    .string()
    .trim()
    .max(5000, "Use 5,000 characters or fewer."),
  price_pkr: z
    .string()
    .trim()
    .min(1, "Enter a price in PKR.")
    .regex(/^\d+$/, "Use whole rupees only.")
    .transform((value) => Number(value))
    .pipe(z.number().int().min(1, "Price must be at least Rs 1.").max(1_000_000)),
  price_usd: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === "" ? null : value))
    .pipe(
      z
        .string()
        .regex(/^\d{1,5}(\.\d{1,2})?$/, "Use dollars and up to two cents, e.g. 4.99.")
        .transform((value) => Math.round(Number(value) * 100))
        .pipe(
          z
            .number()
            .int()
            .min(50, "USD price must be at least $0.50.")
            .max(100_000, "Use $1,000 or less."),
        )
        .nullable(),
    ),
  status: ebookStatusSchema,
  cover_path: coverPathSchema,
  pdf_path: pdfPathSchema,
  release_at: z
    .string()
    .trim()
    .optional()
    .transform((value) =>
      value === undefined || value === "" ? null : value,
    )
    .pipe(
      z
        .string()
        .refine((value) => Number.isFinite(Date.parse(value)), {
          message: "Enter a valid release date and time.",
        })
        .transform((value) => new Date(value).toISOString())
        .nullable(),
    ),
  preorder_price_pkr: z
    .string()
    .trim()
    .optional()
    .transform((value) =>
      value === undefined || value === "" ? null : value,
    )
    .pipe(
      z
        .string()
        .regex(/^\d+$/, "Use whole rupees only.")
        .transform((value) => Number(value))
        .pipe(z.number().int().min(1, "Pre-order price must be at least Rs 1.").max(1_000_000))
        .nullable(),
    ),
  preorder_price_usd: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === "" ? null : value))
    .pipe(
      z
        .string()
        .regex(/^\d{1,5}(\.\d{1,2})?$/, "Use dollars and up to two cents, e.g. 2.99.")
        .transform((value) => Math.round(Number(value) * 100))
        .pipe(
          z
            .number()
            .int()
            .min(50, "Pre-order USD price must be at least $0.50.")
            .max(100_000, "Use $1,000 or less."),
        )
        .nullable(),
    ),
  sample_enabled: z
    .union([z.boolean(), z.enum(["on", "off", "true", "false"])])
    .optional()
    .transform((value) =>
      value === undefined
        ? true
        : typeof value === "boolean"
          ? value
          : value === "on" || value === "true",
    ),
  sample_page_count: z
    .union([z.number(), z.string()])
    .optional()
    .transform((value) => {
      if (value === undefined) {
        return String(DEFAULT_SAMPLE_PAGE_COUNT);
      }
      const trimmed = String(value).trim();
      return trimmed === "" ? String(DEFAULT_SAMPLE_PAGE_COUNT) : trimmed;
    })
    .pipe(
      z
        .string()
        .regex(/^\d+$/, "Use a whole number of pages.")
        .transform((value) => Number(value))
        .pipe(
          z
            .number()
            .int()
            .min(
              MIN_SAMPLE_PAGE_COUNT,
              `Sample must include at least ${MIN_SAMPLE_PAGE_COUNT} page.`,
            )
            .max(
              MAX_SAMPLE_PAGE_COUNT,
              `Sample can include at most ${MAX_SAMPLE_PAGE_COUNT} pages.`,
            ),
        ),
    ),
}).superRefine((value, ctx) => {
  if (
    value.preorder_price_pkr !== null &&
    value.preorder_price_pkr >= value.price_pkr
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["preorder_price_pkr"],
      message: "Pre-order PKR price must be lower than the regular price.",
    });
  }

  if (value.preorder_price_usd !== null) {
    if (value.price_usd === null) {
      ctx.addIssue({
        code: "custom",
        path: ["preorder_price_usd"],
        message: "Set a regular USD price before a pre-order USD price.",
      });
    } else if (value.preorder_price_usd >= value.price_usd) {
      ctx.addIssue({
        code: "custom",
        path: ["preorder_price_usd"],
        message: "Pre-order USD price must be lower than the regular price.",
      });
    }
  }

  const hasPreorderPrice =
    value.preorder_price_pkr !== null || value.preorder_price_usd !== null;

  if (hasPreorderPrice && value.release_at === null) {
    ctx.addIssue({
      code: "custom",
      path: ["release_at"],
      message: "Set a release date for the pre-order prices.",
    });
  }

  if (
    value.release_at !== null &&
    new Date(value.release_at).getTime() <= Date.now()
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["release_at"],
      message: "Release date must be in the future. Clear it once released.",
    });
  }
});

export type EbookInput = z.infer<typeof ebookInputSchema>;

export const uploadSignSchema = z
  .object({
    kind: z.enum(["cover", "pdf"]),
    filename: z.string().trim().min(1).max(255),
    contentType: z.string().trim().min(1).max(100),
    size: z.number().int().positive(),
  })
  .superRefine((value, ctx) => {
    if (value.kind === "cover") {
      if (
        !COVER_MIME_TYPES.includes(
          value.contentType as (typeof COVER_MIME_TYPES)[number],
        )
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["contentType"],
          message: "Unsupported cover type.",
        });
      }

      if (value.size > MAX_COVER_BYTES) {
        ctx.addIssue({
          code: "custom",
          path: ["size"],
          message: "Cover is too large.",
        });
      }

      return;
    }

    if (value.contentType !== PDF_MIME_TYPE) {
      ctx.addIssue({
        code: "custom",
        path: ["contentType"],
        message: "Unsupported PDF type.",
      });
    }

    if (!value.filename.toLowerCase().endsWith(".pdf")) {
      ctx.addIssue({
        code: "custom",
        path: ["filename"],
        message: "Choose a PDF file.",
      });
    }

    if (value.size > MAX_PDF_BYTES) {
      ctx.addIssue({
        code: "custom",
        path: ["size"],
        message: "PDF is too large.",
      });
    }
  });

export type UploadSignInput = z.infer<typeof uploadSignSchema>;

export type EbookField =
  | "title"
  | "slug"
  | "description"
  | "price_pkr"
  | "price_usd"
  | "status"
  | "cover_path"
  | "pdf_path"
  | "release_at"
  | "preorder_price_pkr"
  | "preorder_price_usd"
  | "sample_enabled"
  | "sample_page_count";

export type EbookFieldErrors = Partial<Record<EbookField, string>>;

const EBOOK_FIELDS = new Set<EbookField>([
  "title",
  "slug",
  "description",
  "price_pkr",
  "price_usd",
  "status",
  "cover_path",
  "pdf_path",
  "release_at",
  "preorder_price_pkr",
  "preorder_price_usd",
  "sample_enabled",
  "sample_page_count",
]);

export function extractEbookFieldErrors(error: z.ZodError): EbookFieldErrors {
  const fieldErrors: EbookFieldErrors = {};

  for (const issue of error.issues) {
    const field = issue.path[0];

    if (
      typeof field === "string" &&
      EBOOK_FIELDS.has(field as EbookField) &&
      !fieldErrors[field as EbookField]
    ) {
      fieldErrors[field as EbookField] = issue.message;
    }
  }

  return fieldErrors;
}

export function normalizeOptionalPath(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

export function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "");
}
