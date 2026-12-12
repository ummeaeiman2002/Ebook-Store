import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronRight, ShieldCheck } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { CheckoutForm } from '@/components/checkout/checkout-form';
import { SecurePaymentNote } from '@/components/checkout/secure-payment-note';
import {
  PKR_ONLY_UNAVAILABLE,
  ProductUnavailable,
} from '@/components/checkout/product-unavailable';
import { EbookCover } from '@/features/ebooks/components/ebook-cover';
import { formatStorePrice } from '@/features/ebooks/format';
import { formatReleaseDate, resolveEbookPrice } from '@/features/ebooks/price';
import { createSupabaseServerClient } from '@/backend/supabase/server';
import { isCardPaymentsEffectivelyEnabled } from '@/backend/settings/service';
import { resolveStoreCurrency } from '@/backend/currency/resolver';
import { buildLocalPriceDisplay } from '@/backend/currency/display';
import { logError } from '@/backend/lib/logger';

type CheckoutPageProps = {
  params: Promise<{ ebookId: string }>;
};

export const metadata: Metadata = {
  title: 'Checkout',
  description: 'Complete your order.',
  robots: { index: false, follow: false },
};

export default async function CheckoutPage({ params }: CheckoutPageProps) {
  const { ebookId } = await params;
  const [{ currency, country }, supabase] = await Promise.all([
    resolveStoreCurrency(),
    createSupabaseServerClient(),
  ]);

  if (!supabase) {
    return (
      <main id="main-content" className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle>Checkout unavailable</CardTitle>
            <CardDescription>Checkout is temporarily unavailable. Please try again later, or contact support if the problem continues.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button render={<Link href="/ebooks" />}>Back to catalog</Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  const { data: ebook, error } = await supabase
    .from('ebooks')
    .select('id,title,slug,description,price_pkr,price_usd_cents,cover_path,release_at,preorder_price_pkr,preorder_price_usd_cents,status')
    .eq('id', ebookId)
    .maybeSingle();

  if (error) {
    logError('Checkout ebook lookup failed', { code: error.code });
    return (
      <main id="main-content" className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle>Checkout unavailable</CardTitle>
            <CardDescription>We could not load this ebook right now.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button render={<Link href="/ebooks" />}>Back to catalog</Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (!ebook || ebook.status !== 'published') {
    notFound();
  }

  const price = resolveEbookPrice(ebook, currency);
  const localPrice =
    price.currency === 'USD'
      ? await buildLocalPriceDisplay(price.amount, country)
      : null;
  const pkrOnly = price.currency === 'PKR' && currency === 'USD';

  return (
    <main id="main-content" className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
      <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-1.5 text-sm text-muted-foreground">
        <Link href="/ebooks" className="underline-offset-4 transition-colors hover:text-foreground hover:underline">
          Ebooks
        </Link>
        <ChevronRight className="size-3.5" aria-hidden="true" />
        <Link href={`/ebooks/${ebook.slug}`} className="underline-offset-4 transition-colors hover:text-foreground hover:underline">
          {ebook.title}
        </Link>
        <ChevronRight className="size-3.5" aria-hidden="true" />
        <span aria-current="page" className="truncate text-foreground">
          Checkout
        </span>
      </nav>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-start">
        <Card>
          <CardHeader>
            <CardTitle>Your details</CardTitle>
            <CardDescription>
              Enter your details to create an order. We need them to prepare your personalized copy after payment confirmation.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {pkrOnly ? (
              <ProductUnavailable {...PKR_ONLY_UNAVAILABLE} />
            ) : (
              <CheckoutForm ebookId={ebook.id} isPreorder={price.isPreorder} />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Order summary</CardTitle>
            <CardDescription>Review the ebook before creating your order.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-4">
              <div className="w-28 shrink-0">
                <EbookCover coverPath={ebook.cover_path} title={ebook.title} sizes="112px" className="shadow-soft" />
              </div>
              <div className="space-y-1">
                <p className="font-medium">{ebook.title}</p>
                {price.isPreorder && price.regularAmount > price.amount ? (
                  <p className="text-xs text-muted-foreground line-through">
                    {formatStorePrice(price.currency, price.regularAmount)}
                  </p>
                ) : null}
                <p className="text-sm text-muted-foreground">
                  {price.currency === 'USD' && localPrice
                    ? localPrice.primary
                    : formatStorePrice(price.currency, price.amount)}
                </p>
                {price.isPreorder && price.releaseAt ? (
                  <p className="text-xs text-muted-foreground">
                    Pre-order price. Your ebook unlocks on{' '}
                    {formatReleaseDate(price.releaseAt)}.
                  </p>
                ) : null}
                {price.currency === 'USD' && localPrice ? (
                  <p className="text-xs text-muted-foreground">
                    {localPrice.note}
                  </p>
                ) : null}
                {pkrOnly ? (
                  <p className="text-xs text-muted-foreground">
                    This ebook is currently available in Pakistan (PKR) only.
                  </p>
                ) : null}
                <Badge variant="secondary" className="mt-2">
                  <ShieldCheck aria-hidden="true" />
                  Personalized PDF
                </Badge>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {price.currency === 'USD' && (await isCardPaymentsEffectivelyEnabled())
                ? 'After creating your order, you will pay securely by card. Your personalized download unlocks as soon as the payment is confirmed.'
                : price.currency === 'USD'
                  ? 'After creating your order, you will get bank transfer instructions. Send the USD amount by bank transfer, upload the screenshot, and the store owner will verify it before your download unlocks.'
                  : 'After creating your order, you will get bank transfer / JazzCash / Easypaisa instructions. Send the payment from your app, upload the screenshot, and the store owner will verify it before your download unlocks.'}
            </p>
            <SecurePaymentNote currency={price.currency} />
          </CardContent>
        </Card>
      </div>
    </main>
  );
}

