import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertCircle, Download, Search } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { CatalogPagination } from '@/features/ebooks/components/catalog-pagination';
import {
  LinkStatusBadge,
  getLinkStatus,
} from '@/features/downloads/components/link-status-badge';
import { PdfStatusBadge } from '@/features/downloads/components/pdf-status-badge';
import { ReissueDownloadButton } from '@/features/downloads/components/reissue-download-button';
import { getAdminDownloads } from '@/backend/downloads/queries';

export const metadata: Metadata = {
  title: 'Downloads',
};

type AdminDownloadsPageProps = {
  searchParams: Promise<{ page?: string }>;
};

function formatDateTime(value: string | null): string {
  if (!value) {
    return '—';
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
}

export default async function AdminDownloadsPage({
  searchParams,
}: AdminDownloadsPageProps) {
  const params = await searchParams;
  const result = await getAdminDownloads({ page: params.page });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Downloads</h1>
        <p className="text-sm text-muted-foreground">
          Purchases, personalized PDF status, and secure download links.
        </p>
      </div>

      {result.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not load downloads</AlertTitle>
          <AlertDescription>
            The download list is unavailable right now. Please try again.
          </AlertDescription>
        </Alert>
      )}

      {result.status === 'unconfigured' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Database is not configured</AlertTitle>
          <AlertDescription>
            Add the Supabase environment variables and apply the migrations
            before managing downloads.
          </AlertDescription>
        </Alert>
      )}

      {result.status === 'ok' && result.total === 0 && (
        <Card>
          <CardHeader>
            <span className="mb-2 flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <Download className="size-5" aria-hidden="true" />
            </span>
            <CardTitle>No purchases yet</CardTitle>
            <CardDescription>
              Purchases appear here after a paid buyer acknowledges the
              watermark notice on their order page.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" render={<Link href="/admin/orders" />}>
              <Search aria-hidden="true" />
              View orders
            </Button>
          </CardContent>
        </Card>
      )}

      {result.status === 'ok' && result.total > 0 && (
        <>
          <div className="space-y-4">
            {result.downloads.map((item) => {
              const latestLink = item.links[0] ?? null;
              const latestStatus = latestLink
                ? getLinkStatus(latestLink.expires_at, latestLink.revoked_at)
                : null;

              let disabledReason: string | undefined;

              if (!item.order) {
                disabledReason = 'Order details are unavailable.';
              } else if (item.order.status !== 'paid') {
                disabledReason = 'Payment is not confirmed.';
              } else if (!item.watermark_acknowledged_at) {
                disabledReason =
                  'Waiting for the buyer to acknowledge the watermark notice.';
              }

              return (
                <Card key={item.id}>
                  <CardHeader>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle>{item.ebook?.title ?? 'Unknown ebook'}</CardTitle>
                      <PdfStatusBadge status={item.pdf_status} />
                      <Badge
                        variant={
                          item.activeLinkCount > 0 ? 'default' : 'secondary'
                        }
                      >
                        {item.activeLinkCount} active{' '}
                        {item.activeLinkCount === 1 ? 'link' : 'links'}
                      </Badge>
                    </div>
                    <CardDescription>
                      {item.order ? (
                        <Link
                          href={`/admin/orders/${item.order_id}`}
                          className="underline-offset-4 hover:underline"
                        >
                          Order {item.order.order_number}
                        </Link>
                      ) : (
                        'Order unavailable'
                      )}{' '}
                      · {item.buyer?.name ?? 'Unknown buyer'} (
                      {item.buyer?.email ?? '—'})
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="rounded-lg border border-border p-3">
                        <p className="text-xs tracking-wide text-muted-foreground uppercase">
                          Purchase created
                        </p>
                        <p className="mt-1 text-sm font-medium">
                          {formatDateTime(item.created_at)}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border p-3">
                        <p className="text-xs tracking-wide text-muted-foreground uppercase">
                          Acknowledged
                        </p>
                        <p className="mt-1 text-sm font-medium">
                          {formatDateTime(item.watermark_acknowledged_at)}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border p-3">
                        <p className="text-xs tracking-wide text-muted-foreground uppercase">
                          Latest link
                        </p>
                        {latestLink ? (
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <LinkStatusBadge
                              expiresAt={latestLink.expires_at}
                              revokedAt={latestLink.revoked_at}
                            />
                            <span className="text-xs text-muted-foreground">
                              {latestStatus === 'active'
                                ? `expires ${formatDateTime(latestLink.expires_at)}`
                                : `issued ${formatDateTime(latestLink.created_at)}`}
                            </span>
                          </div>
                        ) : (
                          <p className="mt-1 text-sm font-medium">
                            Not issued yet
                          </p>
                        )}
                      </div>
                    </div>

                    {disabledReason ? (
                      <Alert>
                        <AlertCircle aria-hidden="true" />
                        <AlertTitle>Link actions are locked</AlertTitle>
                        <AlertDescription>{disabledReason}</AlertDescription>
                      </Alert>
                    ) : (
                      <ReissueDownloadButton purchaseId={item.id} />
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <CatalogPagination
            page={result.page}
            totalPages={result.totalPages}
            basePath="/admin/downloads"
            label="Download pagination"
          />
        </>
      )}
    </div>
  );
}
