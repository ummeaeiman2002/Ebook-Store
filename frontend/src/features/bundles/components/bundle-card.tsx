import Link from "next/link";
import { ArrowRight, Package } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { StoreCurrency } from "@/types/domain";
import { Badge } from "@/components/ui/badge";
import { EbookCover } from "@/features/ebooks/components/ebook-cover";
import { formatStorePrice } from "@/features/ebooks/format";
import type { PublishedBundleWithItems } from "@/backend/bundles/queries";
import { resolveBundlePrice } from "../price";

type BundleCardProps = {
  bundle: PublishedBundleWithItems;
  currency: StoreCurrency;
  localPrice?: { primary: string; note: string } | null;
  priority?: boolean;
};

export function BundleCard({
  bundle,
  currency,
  localPrice,
  priority = false,
}: BundleCardProps) {
  const price = resolveBundlePrice(bundle, bundle.items, currency);
  const coverPath = bundle.cover_path ?? bundle.items[0]?.cover_path ?? null;

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <Link
        href={`/bundles/${bundle.slug}`}
        className="block rounded-t-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <EbookCover
          coverPath={coverPath}
          title={bundle.name}
          priority={priority}
          className="rounded-none"
        />
      </Link>

      <CardHeader>
        <div className="flex flex-wrap gap-2">
          <Badge>
            <Package aria-hidden="true" />
            Bundle · {bundle.items.length} ebooks
          </Badge>
          {price.savingsPercent > 0 ? (
            <Badge variant="secondary">Save {price.savingsPercent}%</Badge>
          ) : null}
        </div>
        <CardTitle className="text-lg">
          <Link
            href={`/bundles/${bundle.slug}`}
            className="outline-none hover:underline focus-visible:underline"
          >
            {bundle.name}
          </Link>
        </CardTitle>
        <CardDescription className="line-clamp-3">
          {bundle.description ||
            bundle.items.map((item) => item.title).join(", ")}
        </CardDescription>
      </CardHeader>

      <CardContent className="mt-auto flex items-center justify-between gap-3">
        <span className="flex flex-col">
          {price.sumAmount > price.amount ? (
            <span className="text-xs text-muted-foreground line-through">
              {formatStorePrice(price.currency, price.sumAmount)}
            </span>
          ) : null}
          <span className="text-base font-semibold">
            {price.currency === "USD" && localPrice
              ? localPrice.primary
              : formatStorePrice(price.currency, price.amount)}
          </span>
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
          render={<Link href={`/bundles/${bundle.slug}`} />}
        >
          View bundle
          <ArrowRight aria-hidden="true" />
        </Button>
      </CardContent>
    </Card>
  );
}
