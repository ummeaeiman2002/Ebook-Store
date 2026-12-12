import type { Metadata } from "next";

/**
 * Public site origin for canonical URLs, sitemap, robots and
 * structured data. NEXT_PUBLIC_APP_URL must be the exact public
 * origin in production (https://store.humaqureshinovels.com); the
 * localhost fallback only serves local development.
 */
export function getSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const base = raw && raw.length > 0 ? raw : "http://localhost:3000";
  return base.replace(/\/+$/, "");
}

export function absoluteUrl(path: string): string {
  return `${getSiteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

export type ProductSeoInput = {
  name: string;
  description: string;
  /** Canonical path, e.g. /ebooks/haraa-junoon */
  path: string;
  /** Absolute cover image URL, when the product has a cover. */
  imageUrl?: string | null;
  /** Amount in the stored unit: PKR rupees or USD cents. */
  priceAmount: number;
  priceCurrency: "PKR" | "USD";
  /** False for PKR-only/incomplete products shown as unavailable. */
  available: boolean;
};

/** Canonical + Open Graph + Twitter metadata for a product page. */
export function buildProductMetadata(input: ProductSeoInput): Metadata {
  const url = absoluteUrl(input.path);
  const description =
    input.description.slice(0, 160) ||
    `Buy ${input.name} from Huma Qureshi Ebooks.`;
  const images = input.imageUrl
    ? [{ url: input.imageUrl, alt: `Cover of ${input.name}` }]
    : undefined;

  return {
    title: input.name,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      siteName: "Huma Qureshi Ebooks",
      title: input.name,
      description,
      url,
      images,
    },
    twitter: {
      card: input.imageUrl ? "summary_large_image" : "summary",
      title: input.name,
      description,
      images: input.imageUrl ? [input.imageUrl] : undefined,
    },
  };
}

/**
 * schema.org Product/Offer JSON-LD. Price is the current selling
 * price resolved for this visitor (pre-order price while in the
 * window) as a decimal string.
 */
export function buildProductJsonLd(input: ProductSeoInput) {
  const price =
    input.priceCurrency === "USD"
      ? (input.priceAmount / 100).toFixed(2)
      : String(input.priceAmount);

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: input.name,
    description:
      input.description.slice(0, 500) ||
      `Buy ${input.name} from Huma Qureshi Ebooks.`,
    url: absoluteUrl(input.path),
    ...(input.imageUrl ? { image: input.imageUrl } : {}),
    brand: { "@type": "Brand", name: "Huma Qureshi Ebooks" },
    offers: {
      "@type": "Offer",
      url: absoluteUrl(input.path),
      priceCurrency: input.priceCurrency,
      price,
      availability: input.available
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
    },
  };
}

/** JSON-LD safe to inline in a script tag (no `</script>` breakout). */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
