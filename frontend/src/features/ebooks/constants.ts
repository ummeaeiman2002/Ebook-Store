export const CATALOG_PAGE_SIZE = 12;
export const ADMIN_EBOOKS_PAGE_SIZE = 20;

export const MAX_COVER_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_BYTES = 50 * 1024 * 1024;

export const COVER_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const PDF_MIME_TYPE = "application/pdf";

export const COVER_EXTENSIONS: Record<(typeof COVER_MIME_TYPES)[number], string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const COVER_PATH_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|jpeg|png|webp)$/;
export const PDF_PATH_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/;

export const EBOOK_STATUSES = ["draft", "published", "archived"] as const;

export const DEFAULT_SAMPLE_PAGE_COUNT = 8;
export const MIN_SAMPLE_PAGE_COUNT = 1;
export const MAX_SAMPLE_PAGE_COUNT = 50;

export const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
