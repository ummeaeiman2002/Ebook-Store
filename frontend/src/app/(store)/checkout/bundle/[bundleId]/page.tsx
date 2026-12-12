import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronRight, ShieldCheck } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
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
  BUNDLE_UNAVAILABLE,
  PKR_ONLY_UNAVAILABLE,
  ProductUnavailable,
} from '@/components/checkout/product-unavailable';
import { EbookCover } from '@/features/ebooks/components/ebook-cover';
import { formatStorePrice } from '@/features/ebooks/format';
import {
  formatReleaseDate,
  isEbookPreorder,
  resolveEbookPrice,
} from '@/features/ebooks/price';
import { resolveBundlePrice } from '@/features/bundles/price';
import { getPublishedBundleById } from '@/backend/bundles/queries';
import { isCardPaymentsEffectivelyEnabled } from '@/backend/settings/service';
import { resolveStoreCurrency } from '@/backend/currency/resolver';
import { buildLocalPriceDisplay } from '@/backend/currency/display';

type BundleCheckoutPageProps = {
  params: Promise<{ bundleId: string }>;
};

export const metadata: Metadata = {
  title: 'Checkout',
  description: 'Complete your bundle order.',
  robots: { index: false, follow: false },
};

export default async function BundleCheckoutPage({
  params,
}: BundleCheckoutPageProps) {
  const { bundleId } = await params;
  const [{ currency, country }, bundle] = await Promise.all([
    resolveStoreCurrency(),
    getPublishedBundleById(bundleId),
  ]);

  if (!bundle) {
    notFound();
  }

  const bundleUnavailable = !bundle.isComplete || bundle.items.length < 2;

  const price = resolveBundlePrice(bundle, bundle.items, currency);
  const localPrice =
    price.currency === 'USD'
      ? await buildLocalPriceDisplay(price.amount, country)
      : null;
  const pkrOnly = price.currency === 'PKR' && currency === 'USD';
  const coverPath = bundle.cover_path ?? bundle.items[0]?.cover_path ?? null;
  const hasPreorderItem = bundle.items.some((item) => isEbookPreorder(item));

  return (
    <main id="main-content" className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
      <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-1.5 text-sm text-muted-foreground">
        <Link href="/ebooks" className="underline-offset-4 transition-colors hover:text-foreground hover:underline">
          Ebooks
        </Link>
        <ChevronRight className="size-3.5" aria-hidden="true" />
        <Link href={`/bundles/${bundle.slug}`} className="underline-offset-4 transition-colors hover:text-foreground hover:underline">
          {bundle.name}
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
              Enter your details to create an order. We need them to prepare your personalized copies after payment confirmation.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {bundleUnavailable ? (
              <ProductUnavailable {...BUNDLE_UNAVAILABLE} />
            ) : pkrOnly ? (
              <ProductUnavailable {...PKR_ONLY_UNAVAILABLE} />
            ) : (
              <CheckoutForm bundleId={bundle.id} isPreorder={hasPreorderItem} />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Order summary</CardTitle>
            <CardDescription>Review the bundle before creating your order.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-4">
              <div className="w-28 shrink-0">
                <EbookCover coverPath={coverPath} title={bundle.name} sizes="112px" className="shadow-soft" />
              </div>
              <div className="space-y-1">
                <p className="font-medium">{bundle.name}</p>
                {price.sumAmount > price.amount ? (
                  <p className="text-xs text-muted-foreground line-through">
                    {formatStorePrice(price.currency, price.sumAmount)}
                  </p>
                ) : null}
                <p className="text-sm text-muted-foreground">
                  {price.currency === 'USD' && localPrice
                    ? localPrice.primary
                    : formatStorePrice(price.currency, price.amount)}
                </p>
                {price.savingsPercent > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    You save {price.savingsPercent}% versus buying separately.
                  </p>
                ) : null}
                {price.currency === 'USD' && localPrice ? (
                  <p className="text-xs text-muted-foreground">
                    {localPrice.note}
                  </p>
                ) : null}
                {pkrOnly ? (
                  <p className="text-xs text-muted-foreground">
                    This bundle is currently available in Pakistan (PKR) only.
                  </p>
                ) : null}
                <Badge variant="secondary" className="mt-2">
                  <ShieldCheck aria-hidden="true" />
                  Personalized PDFs
                </Badge>
              </div>
            </div>
            <ul className="space-y-2 border-t border-border pt-3 text-sm">
              {bundle.items.map((item) => (
                <li key={item.ebook_id} className="flex items-start justify-between gap-3">
                  <span>
                    {item.title}
                    {isEbookPreorder(item) && item.release_at ? (
                      <span className="block text-xs text-muted-foreground">
                        Pre-order · unlocks {formatReleaseDate(item.release_at)}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-muted-foreground">
                    {(() => {
                      const itemPrice = resolveEbookPrice(
                        item,
                        price.currency,
                      );
                      return formatStorePrice(
                        itemPrice.currency,
                        itemPrice.amount,
                      );
                    })()}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">
              {price.currency === 'USD' && (await isCardPaymentsEffectivelyEnabled())
                ? 'After creating your order, you will pay securely by card. Your personalized downloads unlock as soon as the payment is confirmed (pre-order ebooks on their release dates).'
                : price.currency === 'USD'
                  ? 'After creating your order, you will get bank transfer instructions. Send the USD amount by bank transfer, upload the screenshot, and the store owner will verify it before your downloads unlock (pre-order ebooks on their release dates).'
                  : 'After creating your order, you will get bank transfer / JazzCash / Easypaisa instructions. Send the payment from your app, upload the screenshot, and the store owner will verify it before your downloads unlock.'}
            </p>
            <SecurePaymentNote currency={price.currency} />
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
