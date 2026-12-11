import "server-only";

import { cache } from "react";
import { z } from "zod";

import { logError } from "@/backend/lib/logger";
import { createSupabaseServerClient } from "@/backend/supabase/server";
import type { Ebook, PublishedEbook } from "@/types/domain";
import { ADMIN_EBOOKS_PAGE_SIZE, CATALOG_PAGE_SIZE } from "@/features/ebooks/constants";
import { ebookStatusSchema } from "./validation";

const pageSchema = z.coerce.number().int().min(1).max(100_000);

const PUBLISHED_EBOOK_FIELDS =
  "id,title,slug,description,price_pkr,price_usd_cents,cover_path,release_at,preorder_price_pkr,preorder_price_usd_cents,sample_enabled,sample_page_count,sample_available,created_at,updated_at";

const ADMIN_EBOOK_FIELDS =
  "id,title,slug,description,price_pkr,price_usd_cents,cover_path,pdf_path,release_at,preorder_price_pkr,preorder_price_usd_cents,sample_enabled,sample_page_count,sample_path,sample_source_key,status,created_at,updated_at";

function parsePage(value: string | number | undefined): number {
  const parsed = pageSchema.safeParse(value ?? 1);
  return parsed.success ? parsed.data : 1;
}

export type CatalogResult =
  | {
      status: "ok";
      ebooks: PublishedEbook[];
      total: number;
      page: number;
      totalPages: number;
    }
  | { status: "unconfigured" }
  | { status: "error" };

export async function getPublishedEbooks(
  pageInput?: string | number,
): Promise<CatalogResult> {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return { status: "unconfigured" };
  }

  let page = parsePage(pageInput);
  let from = (page - 1) * CATALOG_PAGE_SIZE;

  const firstResult = await supabase
    .from("published_ebooks")
    .select(PUBLISHED_EBOOK_FIELDS, { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, from + CATALOG_PAGE_SIZE - 1);

  const { count, error } = firstResult;
  let data = firstResult.data;

  if (error) {
    logError("Published ebook query failed", { code: error.code });
    return { status: "error" };
  }

  const total = count ?? data?.length ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / CATALOG_PAGE_SIZE));

  if (total > 0 && page > totalPages) {
    page = totalPages;
    from = (page - 1) * CATALOG_PAGE_SIZE;

    const retry = await supabase
      .from("published_ebooks")
      .select(PUBLISHED_EBOOK_FIELDS, { count: "exact" })
      .order("created_at", { ascending: false })
      .range(from, from + CATALOG_PAGE_SIZE - 1);

    if (retry.error) {
      logError("Published ebook query failed", { code: retry.error.code });
      return { status: "error" };
    }

    data = retry.data;
  }

  return {
    status: "ok",
    ebooks: (data ?? []) as PublishedEbook[],
    total,
    page,
    totalPages,
  };
}

export const getPublishedEbookBySlug = cache(
  async (slug: string): Promise<PublishedEbook | null> => {
    const supabase = await createSupabaseServerClient();

    if (!supabase) {
      return null;
    }

    const { data, error } = await supabase
      .from("published_ebooks")
      .select(PUBLISHED_EBOOK_FIELDS)
      .eq("slug", slug)
      .maybeSingle();

    if (error) {
      logError("Published ebook detail query failed", { code: error.code });
      return null;
    }

    return (data as PublishedEbook | null) ?? null;
  },
);

export type AdminEbooksResult =
  | {
      status: "ok";
      ebooks: Ebook[];
      total: number;
      page: number;
      totalPages: number;
    }
  | { status: "unconfigured" }
  | { status: "error" };

export async function getAdminEbooks({
  page: pageInput,
  status,
}: {
  page?: string | number;
  status?: string;
}): Promise<AdminEbooksResult> {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return { status: "unconfigured" };
  }

  const parsedStatus = ebookStatusSchema.safeParse(status);
  let page = parsePage(pageInput);
  let from = (page - 1) * ADMIN_EBOOKS_PAGE_SIZE;

  let query = supabase
    .from("ebooks")
    .select(ADMIN_EBOOK_FIELDS, { count: "exact" })
    .order("updated_at", { ascending: false })
    .range(from, from + ADMIN_EBOOKS_PAGE_SIZE - 1);

  if (parsedStatus.success) {
    query = query.eq("status", parsedStatus.data);
  }

  const initialResult = await query;
  const { count, error } = initialResult;
  let data = initialResult.data;

  if (error) {
    logError("Admin ebook query failed", { code: error.code });
    return { status: "error" };
  }

  const total = count ?? data?.length ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / ADMIN_EBOOKS_PAGE_SIZE));

  if (total > 0 && page > totalPages) {
    page = totalPages;
    from = (page - 1) * ADMIN_EBOOKS_PAGE_SIZE;

    let retry = supabase
      .from("ebooks")
      .select(ADMIN_EBOOK_FIELDS, { count: "exact" })
      .order("updated_at", { ascending: false })
      .range(from, from + ADMIN_EBOOKS_PAGE_SIZE - 1);

    if (parsedStatus.success) {
      retry = retry.eq("status", parsedStatus.data);
    }

    const retryResult = await retry;

    if (retryResult.error) {
      logError("Admin ebook query failed", {
        code: retryResult.error.code,
      });
      return { status: "error" };
    }

    data = retryResult.data;
  }

  return {
    status: "ok",
    ebooks: (data ?? []) as Ebook[],
    total,
    page,
    totalPages,
  };
}

export async function getAdminEbookById(
  ebookId: string,
): Promise<Ebook | null> {
  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return null;
  }

  const { data, error } = await supabase
    .from("ebooks")
    .select(ADMIN_EBOOK_FIELDS)
    .eq("id", ebookId)
    .maybeSingle();

  if (error) {
    logError("Admin ebook detail query failed", { code: error.code });
    return null;
  }

  return (data as Ebook | null) ?? null;
}
