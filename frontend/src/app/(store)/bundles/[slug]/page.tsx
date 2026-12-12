import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  BookOpen,
  ChevronRight,
  FileText,
  LockKeyhole,
  Package,
  ShieldCheck,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { SecurePaymentNote } from "@/components/checkout/secure-payment-note";
import {
  BUNDLE_UNAVAILABLE,
  PKR_ONLY_UNAVAILABLE,
  ProductUnavailable,
} from "@/components/checkout/product-unavailable";
import { EbookCover } from "@/features/ebooks/components/ebook-cover";
import { ReleaseCountdown } from "@/features/ebooks/components/release-countdown";
import { formatStorePrice } from "@/features/ebooks/format";
import { formatReleaseDate, isEbookPreorder } from "@/features/ebooks/price";
import { resolveBundlePrice } from "@/features/bundles/price";
import { getPublishedBundleBySlug } from "@/backend/bundles/queries";
import { resolveStoreCurrency } from "@/backend/currency/resolver";
import { buildLocalPriceDisplay } from "@/backend/currency/display";
import { slugSchema } from "@/backend/ebooks/validation";
import { getPublicCoverUrl } from "@/lib/supabase/storage";
import {
  buildProductJsonLd,
  buildProductMetadata,
  serializeJsonLd,
} from "@/lib/seo";

// Secure-payment wording follows the admin card toggle; never prerender.
export const dynamic = "force-dynamic";

type BundleDetailPageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({
  params,
}: BundleDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const parsedSlug = slugSchema.safeParse(slug);

  if (!parsedSlug.success) {
    return { title: "Bundle not found" };
  }

  const bundle = await getPublishedBundleBySlug(parsedSlug.data);

  if (!bundle) {
    return { title: "Bundle not found" };
  }

  return buildProductMetadata({
    name: bundle.name,
    description: bundle.description,
    path: `/bundles/${bundle.slug}`,
    imageUrl: getPublicCoverUrl(
      bundle.cover_path ?? bundle.items[0]?.cover_path ?? null,
    ),
    priceAmount: bundle.price_usd_cents ?? bundle.price_pkr,
    priceCurrency: bundle.price_usd_cents !== null ? "USD" : "PKR",
    available: bundle.isComplete && bundle.items.length >= 2,
  });
}

export default async function BundleDetailPage({
  params,
}: BundleDetailPageProps) {
  const { slug } = await params;
  const parsedSlug = slugSchema.safeParse(slug);

  if (!parsedSlug.success) {
    notFound();
  }

  const [{ currency, country }, bundle] = await Promise.all([
    resolveStoreCurrency(),
    getPublishedBundleBySlug(parsedSlug.data),
  ]);

  if (!bundle) {
    notFound();
  }

  // A bundle with an archived/unpublished ebook (or fewer than two
  // published ebooks left) is rejected at order creation, so show an
  // unavailable state instead of a checkout button that would fail.
  const bundleUnavailable = !bundle.isComplete || bundle.items.length < 2;

  const price = resolveBundlePrice(bundle, bundle.items, currency);
  const localPrice =
    price.currency === "USD"
      ? await buildLocalPriceDisplay(price.amount, country)
      : null;
  const pkrOnly = price.currency === "PKR" && currency === "USD";
  const coverPath = bundle.cover_path ?? bundle.items[0]?.cover_path ?? null;
  const hasPreorderItem = bundle.items.some((item) => isEbookPreorder(item));

  const jsonLd = buildProductJsonLd({
    name: bundle.name,
    description: bundle.description,
    path: `/bundles/${bundle.slug}`,
    imageUrl: getPublicCoverUrl(coverPath),
    priceAmount: price.amount,
    priceCurrency: price.currency,
    available: !bundleUnavailable && !pkrOnly,
  });

  return (
    <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <nav
        aria-label="Breadcrumb"
        className="mb-6 flex items-center gap-1.5 text-sm text-muted-foreground"
      >
        <Link
          href="/ebooks"
          className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
        >
          Ebooks
        </Link>
        <ChevronRight className="size-3.5" aria-hidden="true" />
        <span aria-current="page" className="truncate text-foreground">
          {bundle.name}
        </span>
      </nav>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,340px)_1fr] lg:gap-14">
        <div className="mx-auto w-full max-w-xs lg:mx-0 lg:max-w-none">
          <EbookCover
            coverPath={coverPath}
            title={bundle.name}
            priority
            sizes="(min-width: 1024px) 340px, 80vw"
            className="shadow-soft"
          />
        </div>

        <div className="space-y-8">
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge>
                <Package aria-hidden="true" />
                Bundle · {bundle.items.length} ebooks
              </Badge>
              {price.savingsPercent > 0 ? (
                <Badge variant="secondary">
                  Save {price.savingsPercent}%
                </Badge>
              ) : null}
              <Badge variant="secondary">
                <ShieldCheck aria-hidden="true" />
                Personalized PDFs
              </Badge>
              <Badge variant="outline">
                <LockKeyhole aria-hidden="true" />
                Private downloads
              </Badge>
            </div>

            <div className="space-y-2">
              <h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
                {bundle.name}
              </h1>
              <div className="space-y-1">
                {price.sumAmount > price.amount ? (
                  <p className="text-base text-muted-foreground line-through">
                    {formatStorePrice(price.currency, price.sumAmount)}
                  </p>
                ) : null}
                <p className="text-2xl font-semibold">
                  {price.currency === "USD" && localPrice
                    ? localPrice.primary
                    : formatStorePrice(price.currency, price.amount)}
                </p>
                {price.sumAmount > price.amount ? (
                  <p className="text-sm text-muted-foreground">
                    You save{" "}
                    {formatStorePrice(
                      price.currency,
                      price.sumAmount - price.amount,
                    )}{" "}
                    versus buying these ebooks separately.
                  </p>
                ) : null}
                {price.currency === "USD" && localPrice ? (
                  <p className="text-sm text-muted-foreground">
                    {localPrice.note}
                  </p>
                ) : null}
                {pkrOnly ? (
                  <p className="text-sm text-muted-foreground">
                    This bundle is currently available in PKR only.
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-semibold tracking-tight">
              About this bundle
            </h2>
            <p className="whitespace-pre-line text-pretty text-sm leading-6 text-muted-foreground">
              {bundle.description ||
                "Buy these ebooks together and save versus buying them one by one."}
            </p>
          </div>

          <Separator />

          <div className="space-y-3">
            <h2 className="text-sm font-semibold tracking-tight">
              Included ebooks
            </h2>
            <ul className="space-y-3">
              {bundle.items.map((item) => {
                const preorder = isEbookPreorder(item);
                return (
                  <li
                    key={item.ebook_id}
                    className="flex gap-4 rounded-lg border border-border p-3"
                  >
                    <div className="w-16 shrink-0">
                      <EbookCover
                        coverPath={item.cover_path}
                        title={item.title}
                        sizes="64px"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-medium">
                        <Link
                          href={`/ebooks/${item.slug}`}
                          className="outline-none hover:underline focus-visible:underline"
                        >
                          {item.title}
                        </Link>
                        {preorder ? (
                          <Badge className="ml-2">Pre-Order</Badge>
                        ) : null}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {formatStorePrice("PKR", item.price_pkr)}
                        {item.price_usd_cents !== null
                          ? ` · ${formatStorePrice("USD", item.price_usd_cents)}`
                          : ""}
                      </p>
                      {preorder && item.release_at ? (
                        <p className="text-xs text-muted-foreground">
                          Unlocks on {formatReleaseDate(item.release_at)}
                          {" · "}
                          <ReleaseCountdown releaseAt={item.release_at} />
                        </p>
                      ) : null}
                      {item.sample_available ? (
                        <p>
                          <a
                            href={`/api/ebooks/${item.ebook_id}/sample`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-sm underline-offset-4 hover:underline"
                          >
                            <BookOpen className="size-3.5" aria-hidden="true" />
                            Read free sample (first {item.sample_page_count}{" "}
                            pages)
                          </a>
                        </p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Buy this bundle</CardTitle>
              <CardDescription>
                {hasPreorderItem
                  ? "Pay once for the whole bundle. Released ebooks unlock right after payment; pre-order ebooks unlock on their release dates."
                  : "Complete checkout to receive a personalized copy of every ebook, each with its own secure one-time download."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {bundleUnavailable ? (
                <ProductUnavailable {...BUNDLE_UNAVAILABLE} />
              ) : pkrOnly ? (
                <ProductUnavailable {...PKR_ONLY_UNAVAILABLE} />
              ) : (
                <>
                  <Button
                    size="lg"
                    className="w-full"
                    render={<Link href={`/checkout/bundle/${bundle.id}`} />}
                  >
                    Continue to checkout
                  </Button>

                  <SecurePaymentNote currency={price.currency} />
                </>
              )}

              <ul className="space-y-2 text-xs text-muted-foreground">
                <li className="flex items-start gap-2">
                  <FileText className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  Your mobile number and email address are printed on every
                  page of each ebook after purchase.
                </li>
                <li className="flex items-start gap-2">
                  <LockKeyhole className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  Files stay private and downloads use short-lived links.
                </li>
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </main>
  );
}
