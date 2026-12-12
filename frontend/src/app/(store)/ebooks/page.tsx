import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, BookOpen, ShieldCheck } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CatalogPagination } from "@/features/ebooks/components/catalog-pagination";
import { EbookCard } from "@/features/ebooks/components/ebook-card";
import { BundleCard } from "@/features/bundles/components/bundle-card";
import { getPublishedEbooks } from "@/backend/ebooks/queries";
import { getPublishedBundles } from "@/backend/bundles/queries";
import { getRatingSummaries } from "@/backend/reviews/service";
import { createSupabaseServerClient } from "@/backend/supabase/server";
import { resolveStoreCurrency } from "@/backend/currency/resolver";
import { buildLocalPriceDisplay } from "@/backend/currency/display";
import { resolveEbookPrice } from "@/features/ebooks/price";
import { resolveBundlePrice } from "@/features/bundles/price";

export const metadata: Metadata = {
  title: "Ebooks",
  description: "Browse the published ebook catalog.",
};

type EbooksPageProps = {
  searchParams: Promise<{ page?: string }>;
};

export default async function EbooksPage({ searchParams }: EbooksPageProps) {
  const params = await searchParams;
  const [{ currency, country }, result, bundles] = await Promise.all([
    resolveStoreCurrency(),
    getPublishedEbooks(params.page),
    getPublishedBundles(),
  ]);

  const bundleCards = await Promise.all(
    bundles.map(async (bundle) => {
      const price = resolveBundlePrice(bundle, bundle.items, currency);
      return {
        bundle,
        localPrice:
          price.currency === "USD"
            ? await buildLocalPriceDisplay(price.amount, country)
            : null,
      };
    }),
  );

  const ratingClient =
    result.status === "ok" ? await createSupabaseServerClient() : null;
  const ratings =
    ratingClient && result.status === "ok"
      ? await getRatingSummaries(
          ratingClient,
          result.ebooks.map((ebook) => ebook.id),
        )
      : new Map();

  const catalogCards =
    result.status === "ok"
      ? await Promise.all(
          result.ebooks.map(async (ebook) => {
            // Resolve first (pre-order price while in the window), then
            // convert that amount: converting the regular price would
            // show a local price higher than what checkout charges.
            const price = resolveEbookPrice(ebook, currency);
            return {
              ebook,
              localPrice:
                price.currency === "USD"
                  ? await buildLocalPriceDisplay(price.amount, country)
                  : null,
              rating: ratings.get(ebook.id) ?? null,
            };
          }),
        )
      : [];

  return (
    <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="max-w-2xl space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">Ebooks</h1>
          <p className="text-sm text-muted-foreground">
            Browse the catalog. Only published ebooks appear here.
          </p>
        </div>
        {result.status === "ok" && result.total > 0 && (
          <Badge variant="secondary">
            {result.total} {result.total === 1 ? "ebook" : "ebooks"}
          </Badge>
        )}
      </div>

      {result.status === "error" && (
        <Alert variant="destructive" className="mt-8">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Catalog unavailable</AlertTitle>
          <AlertDescription>
            We could not load the catalog right now. Please try again shortly.
          </AlertDescription>
        </Alert>
      )}

      {result.status === "unconfigured" && (
        <Card className="mt-8">
          <CardHeader>
            <span className="mb-2 flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <BookOpen className="size-5" aria-hidden="true" />
            </span>
            <CardTitle>The catalog is temporarily unavailable</CardTitle>
            <CardDescription>
              Please try again later, or contact support if the problem continues.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" render={<Link href="/" />}>
              Back to home
            </Button>
          </CardContent>
        </Card>
      )}

      {result.status === "ok" && result.total === 0 && (
        <Card className="mt-8">
          <CardHeader>
            <span className="mb-2 flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <BookOpen className="size-5" aria-hidden="true" />
            </span>
            <CardTitle>No ebooks published yet</CardTitle>
            <CardDescription>
              The catalog will appear here once the store owner publishes the
              first ebook.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button variant="outline" render={<Link href="/" />}>
              Back to home
            </Button>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              Catalog data is loaded from the server.
            </p>
          </CardContent>
        </Card>
      )}

      {bundleCards.length > 0 && result.status === "ok" && result.page === 1 && (
        <section aria-labelledby="bundles-heading" className="mt-10">
          <div className="space-y-1">
            <h2 id="bundles-heading" className="text-2xl font-semibold tracking-tight">
              Bundles
            </h2>
            <p className="text-sm text-muted-foreground">
              Buy several ebooks together and save versus buying them one
              by one.
            </p>
          </div>
          <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {bundleCards.map(({ bundle, localPrice }, index) => (
              <BundleCard
                key={bundle.id}
                bundle={bundle}
                currency={currency}
                localPrice={localPrice}
                priority={index < 3}
              />
            ))}
          </div>
        </section>
      )}

      {result.status === "ok" && result.total > 0 && (
        <>
          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {catalogCards.map(({ ebook, localPrice, rating }, index) => (
              <EbookCard
                key={ebook.id}
                ebook={ebook}
                currency={currency}
                localPrice={localPrice}
                priority={
                  index <
                  Math.max(
                    0,
                    3 -
                      (result.page === 1
                        ? Math.min(bundleCards.length, 3)
                        : 0),
                  )
                }
                rating={rating}
              />
            ))}
          </div>

          <div className="mt-10">
            <CatalogPagination
              page={result.page}
              totalPages={result.totalPages}
              basePath="/ebooks"
            />
          </div>
        </>
      )}
    </main>
  );
}
