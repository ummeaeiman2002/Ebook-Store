import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";

import { getPublishedBundles } from "@/backend/bundles/queries";
import { logError } from "@/backend/lib/logger";
import { getSupabasePublicConfig } from "@/lib/env";
import { absoluteUrl } from "@/lib/seo";

// Regenerated at most hourly; newly published titles appear without a
// redeploy, and crawlers never hammer the database.
export const revalidate = 3600;

const STATIC_PATHS = [
  "/",
  "/ebooks",
  "/privacy",
  "/terms",
  "/refund-policy",
  "/contact",
] as const;

async function publishedEbookSlugs(): Promise<
  { slug: string; updated_at: string }[]
> {
  const config = getSupabasePublicConfig();

  if (!config) {
    return [];
  }

  // Plain anon client (no cookies): the published_ebooks view is the
  // public catalog projection, same fields the storefront reads.
  const supabase = createClient(config.url, config.anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data, error } = await supabase
    .from("published_ebooks")
    .select("slug,updated_at")
    .order("created_at", { ascending: false })
    .limit(1000);

  if (error) {
    logError("Sitemap ebook query failed", { code: error.code });
    return [];
  }

  return (data ?? []) as { slug: string; updated_at: string }[];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [ebooks, bundles] = await Promise.all([
    publishedEbookSlugs(),
    // Complete, sellable bundles only (same filter as the catalog).
    getPublishedBundles(1000),
  ]);

  return [
    ...STATIC_PATHS.map((path) => ({
      url: absoluteUrl(path),
      changeFrequency: path === "/" || path === "/ebooks"
        ? ("daily" as const)
        : ("monthly" as const),
      priority: path === "/" ? 1 : path === "/ebooks" ? 0.9 : 0.5,
    })),
    ...ebooks.map((ebook) => ({
      url: absoluteUrl(`/ebooks/${ebook.slug}`),
      lastModified: ebook.updated_at,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...bundles.map((bundle) => ({
      url: absoluteUrl(`/bundles/${bundle.slug}`),
      lastModified: bundle.updated_at,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
  ];
}
