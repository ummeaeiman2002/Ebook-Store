import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertCircle, Search, Users } from 'lucide-react';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getAdminBuyers } from '@/backend/buyers/queries';
import { CatalogPagination } from '@/features/ebooks/components/catalog-pagination';
import { formatDate } from '@/features/ebooks/format';

export const metadata: Metadata = {
  title: 'Buyers',
};

type AdminBuyersPageProps = {
  searchParams: Promise<{ page?: string; q?: string }>;
};

export default async function AdminBuyersPage({
  searchParams,
}: AdminBuyersPageProps) {
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 254) || undefined;
  const result = await getAdminBuyers({ page: params.page, q });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Buyers</h1>
        <p className="text-sm text-muted-foreground">
          Buyer records collected at checkout for fulfilment and support.
        </p>
      </div>

      <form
        action="/admin/buyers"
        method="get"
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        <div className="space-y-1.5">
          <Label htmlFor="buyer-search">Search by email</Label>
          <Input
            id="buyer-search"
            name="q"
            type="search"
            defaultValue={q}
            placeholder="buyer@example.com"
            maxLength={254}
            className="sm:w-72"
          />
        </div>
        <Button type="submit" variant="outline">
          <Search aria-hidden="true" />
          Search
        </Button>
        {q && (
          <Button variant="ghost" render={<Link href="/admin/buyers" />}>
            Clear search
          </Button>
        )}
      </form>

      {result.status === 'error' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Could not load buyers</AlertTitle>
          <AlertDescription>
            The buyer list is unavailable right now. Please try again.
          </AlertDescription>
        </Alert>
      )}

      {result.status === 'unconfigured' && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Database is not configured</AlertTitle>
          <AlertDescription>
            Add the Supabase environment variables and apply the migrations
            before managing buyers.
          </AlertDescription>
        </Alert>
      )}

      {result.status === 'ok' && result.total === 0 && (
        <Card>
          <CardHeader>
            <span className="mb-2 flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <Users className="size-5" aria-hidden="true" />
            </span>
            <CardTitle>No buyers found</CardTitle>
            <CardDescription>
              {q
                ? 'Try a different email search.'
                : 'Buyers appear here after they create an order.'}
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {result.status === 'ok' && result.total > 0 && (
        <>
          <div className="overflow-hidden rounded-xl border border-border bg-card">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <caption className="sr-only">Buyers</caption>
                <thead className="border-b border-border bg-muted/50 text-xs tracking-wide text-muted-foreground uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Buyer
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Mobile
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Orders
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Joined
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {result.buyers.map((buyer) => (
                    <tr key={buyer.id} className="align-middle">
                      <td className="px-4 py-3">
                        <p className="font-medium">{buyer.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {buyer.email}
                        </p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {buyer.mobile}
                      </td>
                      <td className="px-4 py-3">{buyer.orderCount}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                        {formatDate(buyer.created_at)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          render={<a href={`mailto:${buyer.email}`} />}
                        >
                          Email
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
            basePath="/admin/buyers"
            params={{ q }}
            label="Buyer pagination"
          />
        </>
      )}
    </div>
  );
}
