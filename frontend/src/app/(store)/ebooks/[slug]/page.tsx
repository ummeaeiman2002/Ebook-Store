import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  BookOpen,
  ChevronRight,
  FileText,
  LockKeyhole,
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
  PKR_ONLY_UNAVAILABLE,
  ProductUnavailable,
} from "@/components/checkout/product-unavailable";
import { EbookCover } from "@/features/ebooks/components/ebook-cover";
import { ReleaseCountdown } from "@/features/ebooks/components/release-countdown";
import { formatStorePrice } from "@/features/ebooks/format";
import { formatReleaseDate, resolveEbookPrice } from "@/features/ebooks/price";
import { getPublishedEbookBySlug } from "@/backend/ebooks/queries";
import {
  getRatingSummaries,
  listApprovedReviews,
} from "@/backend/reviews/service";
import { createSupabaseServerClient } from "@/backend/supabase/server";
import { RatingStars } from "@/features/reviews/components/rating-stars";
import { ReviewForm } from "@/features/reviews/components/review-form";
import { formatDate } from "@/features/ebooks/format";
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

type EbookDetailPageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({
  params,
}: EbookDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const parsedSlug = slugSchema.safeParse(slug);

  if (!parsedSlug.success) {
    return { title: "Ebook not found" };
  }

  const ebook = await getPublishedEbookBySlug(parsedSlug.data);

  if (!ebook) {
    return { title: "Ebook not found" };
  }

  return buildProductMetadata({
    name: ebook.title,
    description: ebook.description,
    path: `/ebooks/${ebook.slug}`,
    imageUrl: getPublicCoverUrl(ebook.cover_path),
    priceAmount: ebook.price_usd_cents ?? ebook.price_pkr,
    priceCurrency: ebook.price_usd_cents !== null ? "USD" : "PKR",
    available: true,
  });
}

export default async function EbookDetailPage({
  params,
}: EbookDetailPageProps) {
  const { slug } = await params;
  const parsedSlug = slugSchema.safeParse(slug);

  if (!parsedSlug.success) {
    notFound();
  }

  const [{ currency, country }, ebook] = await Promise.all([
    resolveStoreCurrency(),
    getPublishedEbookBySlug(parsedSlug.data),
  ]);

  if (!ebook) {
    notFound();
  }

  const price = resolveEbookPrice(ebook, currency);
  const localPrice =
    price.currency === "USD"
      ? await buildLocalPriceDisplay(price.amount, country)
      : null;
  const pkrOnly = price.currency === "PKR" && currency === "USD";

  const reviewClient = await createSupabaseServerClient();
  const [reviews, ratingSummaries] = reviewClient
    ? await Promise.all([
        listApprovedReviews(reviewClient, ebook.id),
        getRatingSummaries(reviewClient, [ebook.id]),
      ])
    : [[], new Map()];
  const rating = ratingSummaries.get(ebook.id) ?? null;

  const jsonLd = buildProductJsonLd({
    name: ebook.title,
    description: ebook.description,
    path: `/ebooks/${ebook.slug}`,
    imageUrl: getPublicCoverUrl(ebook.cover_path),
    priceAmount: price.amount,
    priceCurrency: price.currency,
    available: !pkrOnly,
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
          {ebook.title}
        </span>
      </nav>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,340px)_1fr] lg:gap-14">
        <div className="mx-auto w-full max-w-xs lg:mx-0 lg:max-w-none">
          <EbookCover
            coverPath={ebook.cover_path}
            title={ebook.title}
            priority
            sizes="(min-width: 1024px) 340px, 80vw"
            className="shadow-soft"
          />
        </div>

        <div className="space-y-8">
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {price.isPreorder ? <Badge>Pre-Order</Badge> : null}
              <Badge variant="secondary">
                <ShieldCheck aria-hidden="true" />
                Personalized PDF
              </Badge>
              <Badge variant="outline">
                <LockKeyhole aria-hidden="true" />
                Private download
              </Badge>
            </div>

            <div className="space-y-2">
              <h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
                {ebook.title}
              </h1>
              {rating && rating.count > 0 ? (
                <RatingStars rating={rating.average} count={rating.count} />
              ) : null}
              <div className="space-y-1">
                {price.isPreorder && price.regularAmount > price.amount ? (
                  <p className="text-base text-muted-foreground line-through">
                    {formatStorePrice(price.currency, price.regularAmount)}
                  </p>
                ) : null}
                <p className="text-2xl font-semibold">
                  {price.currency === "USD" && localPrice
                    ? localPrice.primary
                    : formatStorePrice(price.currency, price.amount)}
                </p>
                {price.isPreorder && price.releaseAt ? (
                  <p className="text-sm text-muted-foreground">
                    Pre-order price. Releases on{" "}
                    {formatReleaseDate(price.releaseAt)}
                    {" · "}
                    <ReleaseCountdown releaseAt={price.releaseAt} />
                  </p>
                ) : null}
                {price.currency === "USD" && localPrice ? (
                  <p className="text-sm text-muted-foreground">
                    {localPrice.note}
                  </p>
                ) : null}
                {pkrOnly ? (
                  <p className="text-sm text-muted-foreground">
                    This ebook is currently available in PKR only.
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-sm font-semibold tracking-tight">
              About this ebook
            </h2>
            <p className="whitespace-pre-line text-pretty text-sm leading-6 text-muted-foreground">
              {ebook.description ||
                "The author has not added a description for this ebook yet."}
            </p>
          </div>

          <Separator />

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {price.isPreorder ? "Pre-order this ebook" : "Buy this ebook"}
              </CardTitle>
              <CardDescription>
                {price.isPreorder && price.releaseAt
                  ? `Pay the pre-order price now. Your personalized copy unlocks on ${formatReleaseDate(price.releaseAt)}.`
                  : "Complete checkout to receive your personalized copy with a secure one-time download."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {pkrOnly ? (
                <ProductUnavailable {...PKR_ONLY_UNAVAILABLE} />
              ) : (
                <>
                  <Button
                    size="lg"
                    className="w-full"
                    render={<Link href={`/checkout/${ebook.id}`} />}
                  >
                    {price.isPreorder
                      ? "Pre-Order Now"
                      : "Continue to checkout"}
                  </Button>

                  <SecurePaymentNote currency={price.currency} />
                </>
              )}

              {ebook.sample_available ? (
                <Button
                  size="lg"
                  variant="outline"
                  className="w-full"
                  render={
                    <a
                      href={`/api/ebooks/${ebook.id}/sample`}
                      target="_blank"
                      rel="noopener noreferrer"
                    />
                  }
                >
                  <BookOpen aria-hidden="true" />
                  Read Free Sample (first {ebook.sample_page_count} pages)
                </Button>
              ) : null}

              <ul className="space-y-2 text-xs text-muted-foreground">
                {ebook.sample_available ? (
                  <li className="flex items-start gap-2">
                    <BookOpen className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    Read the opening pages free before you buy.
                  </li>
                ) : null}
                <li className="flex items-start gap-2">
                  <FileText className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  Your mobile number and email address are printed on every
                  page after purchase.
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

      <section aria-labelledby="reviews-heading" className="mt-14 space-y-6">
        <div className="space-y-2">
          <h2
            id="reviews-heading"
            className="text-2xl font-semibold tracking-tight"
          >
            Reader reviews
          </h2>
          {rating && rating.count > 0 ? (
            <RatingStars rating={rating.average} count={rating.count} />
          ) : (
            <p className="text-sm text-muted-foreground">
              No reviews yet. Buyers can review this ebook after purchase.
            </p>
          )}
        </div>

        {reviews.length > 0 ? (
          <ul className="space-y-4">
            {reviews.map((review) => (
              <li key={review.id}>
                <Card>
                  <CardContent className="space-y-2 pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <RatingStars rating={review.rating} />
                      <span className="font-medium">{review.display_name}</span>
                      <Badge variant="secondary">Verified buyer</Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatDate(review.created_at)}
                      </span>
                    </div>
                    {review.body ? (
                      <p className="text-sm leading-6 text-muted-foreground">
                        {review.body}
                      </p>
                    ) : null}
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Write a review</CardTitle>
            <CardDescription>
              Bought this ebook? Enter your order number and checkout email
              to leave a review.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ReviewForm ebookId={ebook.id} ebookSlug={ebook.slug} />
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
