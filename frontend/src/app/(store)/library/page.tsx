import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BookOpen, LogOut, Star } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { signOutLibraryAction } from '@/backend/actions/library';
import { getAuthUser } from '@/backend/auth/admin';
import {
  getLibraryOrders,
  type LibraryItem,
  type LibraryOrder,
} from '@/backend/library/queries';
import { EbookCover } from '@/features/ebooks/components/ebook-cover';
import { formatDate, formatStorePrice } from '@/features/ebooks/format';
import { formatReleaseDate } from '@/features/ebooks/price';
import { LibraryItemActions } from '@/features/library/components/library-item-actions';
import { ORDER_STATUS_LABELS } from '@/features/orders/constants';
import type { OrderStatus } from '@/types/domain';

// Unlocking an ebook runs personalized PDF generation in a server
// action on this page; give it room beyond the default timeout.
export const maxDuration = 60;

export const metadata: Metadata = {
  title: 'My Library',
  robots: { index: false, follow: false },
};

function statusBadgeVariant(
  status: OrderStatus,
): 'default' | 'secondary' | 'destructive' | 'outline' {
  switch (status) {
    case 'paid':
      return 'default';
    case 'refunded':
      return 'destructive';
    case 'pending_payment':
      return 'secondary';
    default:
      return 'outline';
  }
}

function ItemStateText({ item }: { item: LibraryItem }) {
  switch (item.state) {
    case 'refunded':
      return (
        <p className="text-sm text-muted-foreground">
          This order was refunded, so download access for this ebook has
          been revoked.
        </p>
      );
    case 'pending-payment':
      return (
        <p className="text-sm text-muted-foreground">
          Payment is still pending. Complete your payment from the order
          page and this ebook will unlock here.
        </p>
      );
    case 'prebooked':
      return (
        <p className="text-sm text-muted-foreground">
          Pre-booked — unlocks on{' '}
          {item.releaseAt ? formatReleaseDate(item.releaseAt) : 'the release date'}.
        </p>
      );
    case 'issued':
      return (
        <p className="text-sm text-muted-foreground">
          Your download was already prepared for this ebook. Request a
          new download anytime if yours has expired.
        </p>
      );
    case 'ready':
      return (
        <p className="text-sm text-muted-foreground">
          Ready to unlock. Your personalized, watermarked copy will be
          prepared for you.
        </p>
      );
  }
}

function LibraryOrderCard({ order }: { order: LibraryOrder }) {
  return (
    <Card>
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">
            Order {order.orderNumber}
          </CardTitle>
          <Badge variant={statusBadgeVariant(order.status)}>
            {ORDER_STATUS_LABELS[order.status]}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {formatDate(order.createdAt)} ·{' '}
          {formatStorePrice(order.currency, order.total)}
          {order.bundleName ? ` · Bundle: ${order.bundleName}` : ''}
        </p>
      </CardHeader>
      <CardContent className="space-y-6">
        {order.items.map((item) => (
          <div
            key={item.ebookId}
            className="flex flex-col gap-4 border-t border-border pt-4 first:border-t-0 first:pt-0 sm:flex-row"
          >
            <Link
              href={`/ebooks/${item.slug}`}
              className="block w-24 shrink-0 rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              aria-label={`View ${item.title}`}
            >
              <EbookCover
                coverPath={item.coverPath}
                title={item.title}
                sizes="96px"
              />
            </Link>
            <div className="min-w-0 flex-1 space-y-3">
              <div className="space-y-1">
                <h3 className="font-medium">
                  <Link
                    href={`/ebooks/${item.slug}`}
                    className="outline-none hover:underline focus-visible:underline"
                  >
                    {item.title}
                  </Link>
                </h3>
                <ItemStateText item={item} />
              </div>

              {item.state === 'ready' && (
                <LibraryItemActions
                  orderId={order.id}
                  ebookId={item.ebookId}
                  mode="unlock"
                />
              )}
              {item.state === 'issued' && (
                <LibraryItemActions
                  orderId={order.id}
                  ebookId={item.ebookId}
                  mode="reissue"
                />
              )}
              {item.state === 'pending-payment' && (
                <Button
                  size="sm"
                  variant="secondary"
                  render={<Link href={`/orders/${order.orderNumber}`} />}
                >
                  Continue to payment
                </Button>
              )}

              {(item.state === 'ready' || item.state === 'issued') && (
                <Button
                  size="sm"
                  variant="ghost"
                  render={
                    <Link href={`/ebooks/${item.slug}#reviews-heading`} />
                  }
                >
                  <Star aria-hidden="true" />
                  Write a review
                </Button>
              )}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export default async function LibraryPage() {
  const user = await getAuthUser();

  if (!user?.email) {
    redirect('/library/login');
  }

  const result = await getLibraryOrders(user.email);

  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6"
    >
      <div className="space-y-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-3xl font-semibold tracking-tight">
              My Library
            </h1>
            <p className="text-sm text-muted-foreground">
              Signed in as {user.email}. Every ebook you bought with this
              email lives here.
            </p>
          </div>
          <form action={signOutLibraryAction}>
            <Button type="submit" variant="outline" size="sm">
              <LogOut aria-hidden="true" />
              Sign out
            </Button>
          </form>
        </div>

        {result.status !== 'ok' ? (
          <Alert variant="destructive">
            <AlertTitle>Your library could not be loaded</AlertTitle>
            <AlertDescription>
              Please try again in a few minutes. Your order page link
              still works in the meantime.
            </AlertDescription>
          </Alert>
        ) : result.orders.length === 0 ? (
          <Card>
            <CardContent className="space-y-4 py-10 text-center">
              <BookOpen
                className="mx-auto size-10 text-muted-foreground"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h2 className="text-lg font-medium">
                  No orders yet for this email
                </h2>
                <p className="mx-auto max-w-md text-sm text-muted-foreground">
                  When you buy an ebook with this email address, it will
                  appear here. Bought with a different email? Sign out and
                  sign in with your checkout email — or keep using your
                  order page link, which still works exactly as before.
                </p>
              </div>
              <Button render={<Link href="/ebooks" />}>Browse ebooks</Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            {result.orders.map((order) => (
              <LibraryOrderCard key={order.id} order={order} />
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
