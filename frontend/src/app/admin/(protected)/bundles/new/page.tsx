import type { Metadata } from 'next';

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import type { BundleEbookOption } from '@/backend/bundles/service';
import { BundleForm } from '@/features/bundles/components/bundle-form';

export const metadata: Metadata = {
  title: 'New bundle',
};

export default async function AdminNewBundlePage() {
  const supabase = createSupabaseServiceRoleClient();

  const { data } = supabase
    ? await supabase
        .from('ebooks')
        .select('id,title,price_pkr,price_usd_cents,status')
        .order('title', { ascending: true })
    : { data: [] };

  const ebooks = (data ?? []) as BundleEbookOption[];

  return (
    <main className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">New bundle</h1>
        <p className="text-sm text-muted-foreground">
          Name the bundle, set a price below the total of the selected
          ebooks, and publish. The saving is calculated automatically.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Bundle details</CardTitle>
          <CardDescription>
            Example: three novels at Rs 500 each, bundled for Rs 999
            (Save 33%).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <BundleForm ebooks={ebooks} />
        </CardContent>
      </Card>
    </main>
  );
}
