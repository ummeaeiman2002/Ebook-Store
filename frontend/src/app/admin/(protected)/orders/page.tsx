import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertCircle, ReceiptText, Search } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CatalogPagination } from '@/features/ebooks/components/catalog-pagination';
import { formatDate } from '@/features/ebooks/format';
import { formatOrderAmount } from '@/features/orders/format';
import {
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
} from '@/features/orders/constants';
import { OrderStatusBadge } from '@/features/orders/components/order-status-badge';
import { getAdminOrders } from '@/backend/orders/queries';
import { orderStatusSchema } from '@/backend/orders/validation';

export const metadata: Metadata = {
  title: 'Orders',
};

type AdminOrdersPageProps = {
  searchParams: Promise<{ page?: string; status?: string; q?: string }>;
};

export default async function AdminOrdersPage({
  searchParams,
}: AdminOrdersPageProps) {
  const params = await searchParams;
  const parsedStatus = orderStatusSchema.safeParse(params.status);
  const activeStatus = parsedStatus.success ? parsedStatus.data : undefined;
  const q = params.q?.trim().slice(0, 64) || undefined;

  const result = await getAdminOrders({
    page: params.page,
    status: activeStatus,
    q,
  });

  const clearHref = activeStatus
    ? `/admin/orders?status=${activeStatus}`
    : '/admin/orders';

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Orders</h1>
        <p className="text-sm text-muted-foreground">
          Review orders, payment status, and delivery readiness.
        </p>
      </div>

      <form
        action="/admin/orders"
        method="get"
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        {activeStatus && (
          <input type="hidden" name="status" value={activeStatus} />
        )}
        <div className="space-y-1.5">
          <Label htmlFor="order-search">Search by order number</Label>
          <Input
            id="order-search"
            name="q"
            defaultValue={q}
            placeholder="ES-..."
            maxLength={64}
            className="sm:w-64"
          />
        </div>
        <Button type="submit" variant="outline">
          <Search aria-hidden="true" />
          Search
        </Button>
        {q && (
          <Button variant="ghost" render={<Link href={clearHref} />}>
            Clear search
          </Button>
        )}
      </form>

      <nav aria-label="Filter orders by status" className="flex flex-wrap gap-1">
        <Button
          size="sm"
          variant={activeStatus ? 'ghost' : 'secondary'}
          aria-current={activeStatus ? undefined : 'page'}
          render={<Link href={q ? `/admin/orders?q=${encodeURIComponent(q)}` : '/admin/orders'} />}
        >
          All
        </Button>
        {ORDER_STATUSES.map((status) => {
          const href = new URLSearchParams({ status });
          if (q) {
            href.set('q', q);
          }

          return (
            <Button
              key={status}
              size="sm"
              variant={activeStatus === status ? 'secondary' : 'ghost'}
              aria-current={activeStatus === status ? 'page' : undefined}
              render={<Link href={`/admin/orders?${href.toString()}`} />}
            >
              {ORDER_STATUS_LABELS[status]}
            </Button>
          );
        })}
      </nav>

      {result.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not load orders</AlertTitle>
          <AlertDescription>
            The order list is unavailable right now. Please try again.
          </AlertDescription>
        </Alert>
      )}

      {result.status === 'unconfigured' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Database is not configured</AlertTitle>
          <AlertDescription>
            Add the Supabase environment variables and apply the migrations
            before managing orders.
          </AlertDescription>
        </Alert>
      )}

      {result.status === 'ok' && result.total === 0 && (
        <Card>
          <CardHeader>
            <span className="mb-2 flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <ReceiptText className="size-5" aria-hidden="true" />
            </span>
            <CardTitle>No orders found</CardTitle>
            <CardDescription>
              {q || activeStatus
                ? 'Try a different search or status filter.'
                : 'Orders will appear here after buyers check out.'}
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {result.status === 'ok' && result.total > 0 && (
        <>
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <caption className="sr-only">Orders</caption>
                <thead className="border-b border-border bg-muted/50 text-xs tracking-wide text-muted-foreground uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Order
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Buyer
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Ebook
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Amount
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {result.orders.map((order) => (
                    <tr key={order.id} className="align-middle">
                      <td className="px-4 py-3">
                        <Link
                          href={`/admin/orders/${order.id}`}
                          className="font-medium underline-offset-4 hover:underline"
                        >
                          {order.order_number}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {formatDate(order.created_at)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium">
                          {order.buyer?.name ?? 'Unknown buyer'}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {order.buyer?.email ?? '—'}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        {order.bundle
                          ? `${order.bundle.name} (bundle)`
                          : (order.ebook?.title ?? 'Unknown ebook')}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {formatOrderAmount(order)}
                      </td>
                      <td className="space-y-1 px-4 py-3">
                        <OrderStatusBadge status={order.status} />
                        {order.manual_payment_submissions?.some(
                          (submission) => submission.status === 'pending_review',
                        ) && (
                          <Badge variant="secondary">Proof submitted</Badge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          render={<Link href={`/admin/orders/${order.id}`} />}
                        >
                          Open
                        </Button>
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
            basePath="/admin/orders"
            params={{ status: activeStatus, q }}
            label="Order pagination"
          />
        </>
      )}
    </div>
  );
}
