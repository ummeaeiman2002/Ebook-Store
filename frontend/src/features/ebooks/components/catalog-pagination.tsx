import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";

type CatalogPaginationProps = {
  page: number;
  totalPages: number;
  basePath: string;
  params?: Record<string, string | undefined>;
  label?: string;
};

function buildHref(
  targetPage: number,
  basePath: string,
  params: Record<string, string | undefined>,
): string {
  const searchParams = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value) {
      searchParams.set(key, value);
    }
  }

  if (targetPage > 1) {
    searchParams.set("page", String(targetPage));
  }

  const query = searchParams.toString();
  return query ? `${basePath}?${query}` : basePath;
}

export function CatalogPagination({
  page,
  totalPages,
  basePath,
  params = {},
  label = 'Pagination',
}: CatalogPaginationProps) {
  if (totalPages <= 1) {
    return null;
  }

  return (
    <nav
      aria-label={label}
      className="flex flex-col items-center justify-between gap-3 border-t border-border pt-6 sm:flex-row"
    >
      <p className="text-sm text-muted-foreground">
        Page {page} of {totalPages}
      </p>

      <div className="flex items-center gap-2">
        {page > 1 ? (
          <Button
            variant="outline"
            size="sm"
            render={<Link href={buildHref(page - 1, basePath, params)} />}
          >
            <ChevronLeft aria-hidden="true" />
            Previous
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            <ChevronLeft aria-hidden="true" />
            Previous
          </Button>
        )}

        {page < totalPages ? (
          <Button
            variant="outline"
            size="sm"
            render={<Link href={buildHref(page + 1, basePath, params)} />}
          >
            Next
            <ChevronRight aria-hidden="true" />
          </Button>
        ) : (
          <Button variant="outline" size="sm" disabled>
            Next
            <ChevronRight aria-hidden="true" />
          </Button>
        )}
      </div>
    </nav>
  );
}
