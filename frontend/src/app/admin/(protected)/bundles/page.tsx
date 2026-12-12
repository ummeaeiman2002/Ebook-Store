import type { Metadata } from 'next';
import Link from 'next/link';
import { Package } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { deleteBundleAction } from '@/backend/bundles/actions';
import { listAdminBundles } from '@/backend/bundles/service';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import { formatStorePrice } from '@/features/ebooks/format';

export const metadata: Metadata = {
  title: 'Bundles',
};

export default async function AdminBundlesPage() {
  const supabase = createSupabaseServiceRoleClient();
  const bundlesResult = supabase
    ? await listAdminBundles(supabase)
    : { status: 'error' as const };
  const bundles = bundlesResult.status === 'ok' ? bundlesResult.bundles : [];

  return (
    <main className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Bundles</h1>
          <p className="text-sm text-muted-foreground">
            Sell several ebooks together at one price below the total of
            the parts. Buyers unlock each ebook separately, on its own
            release date.
          </p>
        </div>
        <Button render={<Link href="/admin/bundles/new" />}>
          <Package aria-hidden="true" />
          New bundle
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Your bundles</CardTitle>
          <CardDescription>
            {bundlesResult.status === 'error'
              ? 'Could not load bundles. This is a database error, not an empty list — please refresh, and check the server logs if it continues.'
              : bundles.length === 0
                ? 'No bundles yet. Create your first bundle to offer readers a saving.'
                : `${bundles.length} bundle${bundles.length === 1 ? '' : 's'}`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {bundles.map((bundle) => (
            <div
              key={bundle.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-3"
            >
              <div className="space-y-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {bundle.name}
                  <Badge variant={bundle.status === 'published' ? 'default' : 'outline'}>
                    {bundle.status}
                  </Badge>
                  {bundle.savings.pkr.percent > 0 ? (
                    <Badge variant="secondary">
                      Save {bundle.savings.pkr.percent}%
                    </Badge>
                  ) : null}
                </p>
                <p className="text-sm text-muted-foreground">
                  {bundle.ebooks.length} ebooks ·{' '}
                  {formatStorePrice('PKR', bundle.price_pkr)}
                  {bundle.price_usd_cents !== null
                    ? ` · ${formatStorePrice('USD', bundle.price_usd_cents)}`
                    : ' · PKR only'}
                  {' · '}Bought separately:{' '}
                  {formatStorePrice('PKR', bundle.savings.pkr.sum)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {bundle.ebooks.map((ebook) => ebook.title).join(', ') ||
                    'No ebooks selected'}
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  render={<Link href={`/admin/bundles/${bundle.id}`} />}
                >
                  Edit
                </Button>
                {bundle.status === 'published' ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    render={
                      <Link
                        href={`/bundles/${bundle.slug}`}
                        target="_blank"
                        rel="noreferrer"
                      />
                    }
                  >
                    View
                  </Button>
                ) : null}
                <form action={deleteBundleAction}>
                  <input type="hidden" name="id" value={bundle.id} />
                  <Button type="submit" variant="ghost" size="sm">
                    Delete
                  </Button>
                </form>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </main>
  );
}
