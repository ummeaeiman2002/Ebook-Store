import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { PublishedEbook, StoreCurrency } from "@/types/domain";
import { Badge } from "@/components/ui/badge";
import { EbookCover } from "./ebook-cover";
import { ReleaseCountdown } from "./release-countdown";
import { formatStorePrice } from "../format";
import { formatReleaseDate, resolveEbookPrice } from "../price";
import { RatingStars } from "@/features/reviews/components/rating-stars";
import type { RatingSummary } from "@/backend/reviews/service";

type LocalPriceDisplay = {
  /** e.g. "£3.94" */
  primary: string;
  /** e.g. "Charged in USD ($5.00)" */
  note: string;
};

type EbookCardProps = {
  ebook: PublishedEbook;
  currency: StoreCurrency;
  /**
   * Local-currency display for international buyers. When set, the local
   * price is shown as the primary price with the exact USD charge as a note.
   */
  localPrice?: LocalPriceDisplay | null;
  priority?: boolean;
  /** Approved-review rating summary, when the ebook has reviews. */
  rating?: RatingSummary | null;
};

export function EbookCard({
  ebook,
  currency,
  localPrice,
  priority = false,
  rating = null,
}: EbookCardProps) {
  const price = resolveEbookPrice(ebook, currency);

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <Link
        href={`/ebooks/${ebook.slug}`}
        className="block rounded-t-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <EbookCover
          coverPath={ebook.cover_path}
          title={ebook.title}
          priority={priority}
          className="rounded-none"
        />
      </Link>

      <CardHeader>
        {price.isPreorder ? (
          <div>
            <Badge>Pre-Order</Badge>
          </div>
        ) : null}
        <CardTitle className="text-lg">
          <Link
            href={`/ebooks/${ebook.slug}`}
            className="outline-none hover:underline focus-visible:underline"
          >
            {ebook.title}
          </Link>
        </CardTitle>
        <CardDescription className="line-clamp-3">
          {ebook.description || "Details for this ebook are coming soon."}
        </CardDescription>
        {rating && rating.count > 0 ? (
          <RatingStars rating={rating.average} count={rating.count} />
        ) : null}
      </CardHeader>

      <CardContent className="mt-auto flex items-center justify-between gap-3">
        <span className="flex flex-col">
          {price.isPreorder && price.regularAmount > price.amount ? (
            <span className="text-xs text-muted-foreground line-through">
              {formatStorePrice(price.currency, price.regularAmount)}
            </span>
          ) : null}
          <span className="text-base font-semibold">
            {price.currency === "USD" && localPrice
              ? localPrice.primary
              : formatStorePrice(price.currency, price.amount)}
          </span>
          {price.isPreorder && price.releaseAt ? (
            <span className="text-xs text-muted-foreground">
              Releases on {formatReleaseDate(price.releaseAt)}
              {" · "}
              <ReleaseCountdown releaseAt={price.releaseAt} />
            </span>
          ) : null}
          {price.currency === "USD" && localPrice ? (
            <span className="text-xs text-muted-foreground">
              {localPrice.note}
            </span>
          ) : null}
          {price.currency === "PKR" && currency === "USD" ? (
            <span className="text-xs text-muted-foreground">PKR only</span>
          ) : null}
        </span>
        <Button
          variant="outline"
          size="sm"
          render={<Link href={`/ebooks/${ebook.slug}`} />}
        >
          View ebook
          <ArrowRight aria-hidden="true" />
        </Button>
      </CardContent>
    </Card>
  );
}
