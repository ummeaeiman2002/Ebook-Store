import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  getAdminBundleById,
  type BundleEbookOption,
} from '@/backend/bundles/service';
import { createSupabaseServiceRoleClient } from '@/backend/supabase/service-role';
import { BundleForm } from '@/features/bundles/components/bundle-form';

export const metadata: Metadata = {
  title: 'Edit bundle',
};

type AdminEditBundlePageProps = {
  params: Promise<{ bundleId: string }>;
};

export default async function AdminEditBundlePage({
  params,
}: AdminEditBundlePageProps) {
  const { bundleId } = await params;
  const parsedId = z.string().uuid().safeParse(bundleId);

  if (!parsedId.success) {
    notFound();
  }

  const supabase = createSupabaseServiceRoleClient();

  if (!supabase) {
    return (
      <div className="mx-auto max-w-3xl">
        <Card>
          <CardHeader>
            <CardTitle>Database is not configured</CardTitle>
            <CardDescription>
              Add the Supabase environment variables and apply the migrations.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" render={<Link href="/admin/bundles" />}>
              Back to bundles
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const [bundle, ebookResult] = await Promise.all([
    getAdminBundleById(supabase, parsedId.data),
    supabase
      .from('ebooks')
      .select('id,title,price_pkr,price_usd_cents,status')
      .order('title', { ascending: true }),
  ]);

  if (!bundle) {
    notFound();
  }

  const ebooks = (ebookResult.data ?? []) as BundleEbookOption[];

  return (
    <main className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          Edit bundle
        </h1>
        <p className="text-sm text-muted-foreground">
          Price changes apply to new orders only. Existing orders keep
          the price they were placed at.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{bundle.name}</CardTitle>
          <CardDescription>
            Update the price, ebooks, or status, then save.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <BundleForm bundle={bundle} ebooks={ebooks} />
        </CardContent>
      </Card>
    </main>
  );
}
