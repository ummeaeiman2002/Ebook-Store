import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, BookOpen, Plus } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { EBOOK_STATUSES } from "@/features/ebooks/constants";
import { CatalogPagination } from "@/features/ebooks/components/catalog-pagination";
import { EbookCover } from "@/features/ebooks/components/ebook-cover";
import { EbookStatusBadge } from "@/features/ebooks/components/admin/ebook-status-badge";
import { formatDate, formatPkr, formatUsdCents } from "@/features/ebooks/format";
import { Badge } from "@/components/ui/badge";
import { formatReleaseDate, isEbookPreorder } from "@/features/ebooks/price";
import { getPreorderCounts } from "@/backend/admin/queries";
import { getAdminEbooks } from "@/backend/ebooks/queries";
import { ebookStatusSchema } from "@/backend/ebooks/validation";

export const metadata: Metadata = {
  title: "Manage ebooks",
};

type AdminEbooksPageProps = {
  searchParams: Promise<{ page?: string; status?: string }>;
};

const statusLabels: Record<(typeof EBOOK_STATUSES)[number], string> = {
  draft: "Draft",
  published: "Published",
  archived: "Archived",
};

export default async function AdminEbooksPage({
  searchParams,
}: AdminEbooksPageProps) {
  const params = await searchParams;
  const parsedStatus = ebookStatusSchema.safeParse(params.status);
  const activeStatus = parsedStatus.success ? parsedStatus.data : undefined;

  const [result, preorderCounts] = await Promise.all([
    getAdminEbooks({
      page: params.page,
      status: activeStatus,
    }),
    getPreorderCounts(),
  ]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            Manage ebooks
          </h1>
          <p className="text-sm text-muted-foreground">
            Create, edit, and publish catalog entries.
          </p>
        </div>
        <Button render={<Link href="/admin/ebooks/new" />}>
          <Plus aria-hidden="true" />
          New ebook
        </Button>
      </div>

      <nav aria-label="Filter ebooks by status" className="flex flex-wrap gap-1">
        <Button
          size="sm"
          variant={activeStatus ? "ghost" : "secondary"}
          aria-current={activeStatus ? undefined : "page"}
          render={<Link href="/admin/ebooks" />}
        >
          All
        </Button>
        {EBOOK_STATUSES.map((status) => (
          <Button
            key={status}
            size="sm"
            variant={activeStatus === status ? "secondary" : "ghost"}
            aria-current={activeStatus === status ? "page" : undefined}
            render={<Link href={`/admin/ebooks?status=${status}`} />}
          >
            {statusLabels[status]}
          </Button>
        ))}
      </nav>

      {result.status === "error" && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not load ebooks</AlertTitle>
          <AlertDescription>
            The ebook list is unavailable right now. Please try again.
          </AlertDescription>
        </Alert>
      )}

      {result.status === "unconfigured" && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Database is not configured</AlertTitle>
          <AlertDescription>
            Add the Supabase environment variables and apply the migrations
            before managing ebooks.
          </AlertDescription>
        </Alert>
      )}

      {result.status === "ok" && result.total === 0 && (
        <Card>
          <CardHeader>
            <span className="mb-2 flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <BookOpen className="size-5" aria-hidden="true" />
            </span>
            <CardTitle>
              {activeStatus
                ? `No ${statusLabels[activeStatus].toLowerCase()} ebooks`
                : "No ebooks yet"}
            </CardTitle>
            <CardDescription>
              {activeStatus
                ? "Try a different status filter or create a new ebook."
                : "Create the first catalog entry to get started."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {activeStatus ? (
              <Button variant="outline" render={<Link href="/admin/ebooks" />}>
                Clear filter
              </Button>
            ) : null}
            <Button render={<Link href="/admin/ebooks/new" />}>
              <Plus aria-hidden="true" />
              New ebook
            </Button>
          </CardContent>
        </Card>
      )}

      {result.status === "ok" && result.total > 0 && (
        <>
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <caption className="sr-only">Ebooks</caption>
                <thead className="border-b border-border bg-muted/50 text-xs tracking-wide text-muted-foreground uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Ebook
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Price
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Updated
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {result.ebooks.map((ebook) => (
                    <tr key={ebook.id} className="align-middle">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <EbookCover
                            coverPath={ebook.cover_path}
                            title={ebook.title}
                            className="w-10 shrink-0 rounded"
                            sizes="40px"
                          />
                          <div className="min-w-0">
                            <p className="truncate font-medium">{ebook.title}</p>
                            <p className="truncate text-xs text-muted-foreground">
                              /ebooks/{ebook.slug}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <EbookStatusBadge status={ebook.status} />
                          {ebook.status === "published" &&
                          !ebook.pdf_path &&
                          !isEbookPreorder(ebook) ? (
                            <Badge variant="destructive">
                              No PDF — checkout blocked
                            </Badge>
                          ) : null}
                          {isEbookPreorder(ebook) && ebook.release_at ? (
                            <>
                              <Badge>Pre-Order</Badge>
                              <span className="text-xs text-muted-foreground">
                                Releases{" "}
                                {formatReleaseDate(ebook.release_at)} ·{" "}
                                {preorderCounts.get(ebook.id) ?? 0} pre-orders
                              </span>
                            </>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex flex-col">
                          <span>{formatPkr(ebook.price_pkr)}</span>
                          <span className="text-xs text-muted-foreground">
                            {ebook.price_usd_cents !== null
                              ? formatUsdCents(ebook.price_usd_cents)
                              : "USD not set"}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                        {formatDate(ebook.updated_at)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {ebook.status === "published" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              render={
                                <Link
                                  href={`/ebooks/${ebook.slug}`}
                                  target="_blank"
                                  rel="noreferrer"
                                />
                              }
                            >
                              View
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            render={
                              <Link href={`/admin/ebooks/${ebook.id}`} />
                            }
                          >
                            Edit
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <CatalogPagination
            page={result.page}
            totalPages={result.totalPages}
            basePath="/admin/ebooks"
            params={{ status: activeStatus }}
          />
        </>
      )}
    </div>
  );
}
