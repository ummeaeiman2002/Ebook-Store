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
import type { PublishedEbook } from "@/types/domain";
import { EbookCover } from "./ebook-cover";
import { formatPkr } from "../format";

type EbookCardProps = {
  ebook: PublishedEbook;
  priority?: boolean;
};

export function EbookCard({ ebook, priority = false }: EbookCardProps) {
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
      </CardHeader>

      <CardContent className="mt-auto flex items-center justify-between gap-3">
        <span className="text-base font-semibold">
          {formatPkr(ebook.price_pkr)}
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
