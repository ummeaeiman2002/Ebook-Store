import { z } from "zod";

import {
  COVER_MIME_TYPES,
  COVER_PATH_REGEX,
  EBOOK_STATUSES,
  MAX_COVER_BYTES,
  MAX_PDF_BYTES,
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
    .pipe(z.number().int().min(0, "Price cannot be negative.").max(1_000_000)),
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
  | "pdf_path";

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
