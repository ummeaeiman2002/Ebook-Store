import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { AlertCircle, CheckCircle2, Clock } from 'lucide-react';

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
import { getOrderByNumber } from '@/backend/orders/queries';
import { getClientKey } from '@/backend/http/client-ip';
import { rateLimit } from '@/backend/rate-limit/memory';
import { getManualPaymentConfig, getPolarConfig } from '@/backend/config/env';
import {
  canUseManualPayments,
  detectRequestCountry,
} from '@/backend/currency/resolver';
import { formatOrderAmount, orderChargeAmount } from '@/features/orders/format';
import { formatStorePrice } from '@/features/ebooks/format';
import { ReleaseCountdown } from '@/features/ebooks/components/release-countdown';
import { formatReleaseDate, isEbookPreorder } from '@/features/ebooks/price';
import { OrderDeliveryPanel } from '@/features/orders/components/order-delivery-panel';
import { OrderPaymentPanel } from '@/features/orders/components/order-payment-panel';
import { PolarPaymentPanel } from '@/features/orders/components/polar-payment-panel';

type OrderPageProps = {
  params: Promise<{ orderNumber: string }>;
};

export const metadata: Metadata = {
  title: 'Order',
  description: 'Order details.',
  robots: { index: false, follow: false },
};

// The order page is reachable with the order number alone, so buyer
// contact details are masked: enough for the buyer to recognize their
// order, not enough for a stranger holding the link to harvest PII.
function maskEmail(email: string): string {
  const [local, domain] = email.split('@');

  if (!local || !domain) {
    return '•••';
  }

  return `${local.slice(0, 1)}•••@${domain}`;
}

function maskMobile(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');

  return digits.length >= 4 ? `••• ${digits.slice(-4)}` : '•••';
}

function getStatusInfo(status: string) {
  if (status === 'paid') {
    return {
      icon: CheckCircle2,
      label: 'Paid',
      description: 'Payment confirmed. Unlock your ebook below.',
    };
  }

  if (status === 'pending_payment') {
    return {
      icon: Clock,
      label: 'Pending payment',
      description:
        'Complete your payment below. Your download unlocks as soon as the payment is confirmed.',
    };
  }

  if (status === 'refunded') {
    return {
      icon: AlertCircle,
      label: 'Refunded',
      description:
        'This order was refunded. Download access is no longer available. Contact support if you need help.',
    };
  }

  return {
    icon: AlertCircle,
    label: status.replace('_', ' '),
    description: 'Order status as recorded.',
  };
}

export default async function OrderPage({ params }: OrderPageProps) {
  const { orderNumber } = await params;

  const clientKey = getClientKey(await headers());
  const lookupLimit = rateLimit(
    `order-page:ip:${clientKey}`,
    60,
    10 * 60 * 1000,
  );

  if (!lookupLimit.ok) {
    return (
      <main id="main-content" className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle>Too many order lookups</CardTitle>
            <CardDescription>
              For security, order pages are rate limited. Please wait a few
              minutes and try again.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button render={<Link href="/ebooks" />}>Back to catalog</Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  const result = await getOrderByNumber(orderNumber);

  if (result.status === 'unconfigured') {
    return (
      <main id="main-content" className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle>Store not configured</CardTitle>
            <CardDescription>Set Supabase environment variables.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button render={<Link href="/ebooks" />}>Back to catalog</Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (result.status === 'error') {
    return (
      <main id="main-content" className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle>Could not load order</CardTitle>
            <CardDescription>Please try again later.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button render={<Link href="/ebooks" />}>Back to catalog</Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (result.status === 'not-found') {
    notFound();
  }

  const { order, ebook, buyer, delivery, manualPayment } = result;
  const statusInfo = getStatusInfo(order.status);
  const StatusIcon = statusInfo.icon;
  const charge = orderChargeAmount(order);
  const orderCurrency = charge?.currency ?? order.currency;
  const country = detectRequestCountry(await headers());
  // Pakistan-only manual route: international visitors only ever see card
  // payment, and the server actions enforce the same gate.
  const manualAllowed =
    orderCurrency === 'PKR' && canUseManualPayments(country);
  const manualPaymentConfig = manualAllowed
    ? getManualPaymentConfig('PKR')
    : null;
  const polarConfigured = getPolarConfig() !== null;
  // Pre-orders follow the ebook's current release date; the order
  // snapshot is the fallback if the date was cleared after purchase.
  const releaseAt = ebook.release_at ?? order.release_at_snapshot;
  const awaitingRelease = isEbookPreorder({ release_at: releaseAt });

  return (
    <main id="main-content" className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
      <div className="space-y-6">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">Order {order.order_number}</h1>
          <p className="text-sm text-muted-foreground">Created {new Date(order.created_at).toLocaleString()}</p>
        </div>

        <Alert>
          <StatusIcon aria-hidden="true" />
          <AlertTitle>{statusInfo.label}</AlertTitle>
          <AlertDescription>{statusInfo.description}</AlertDescription>
        </Alert>

        {order.status === 'pending_payment' && (
          <Card>
            <CardHeader>
              <CardTitle>Payment</CardTitle>
              <CardDescription>
                {awaitingRelease && releaseAt
                  ? `This is a pre-order at the pre-order price. Pay now and your ebook unlocks on ${formatReleaseDate(releaseAt)}.`
                  : orderCurrency === 'USD'
                    ? 'Pay securely by card. Your download unlocks as soon as the payment is confirmed.'
                    : 'Pay the store owner directly from your bank or wallet app, then upload your payment screenshot for verification.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {orderCurrency === 'USD' ? (
                <PolarPaymentPanel
                  orderNumber={order.order_number}
                  amount={charge?.amount ?? 0}
                  configured={polarConfigured}
                />
              ) : manualAllowed ? (
                <OrderPaymentPanel
                  orderNumber={order.order_number}
                  currency={orderCurrency}
                  amount={charge?.amount ?? 0}
                  config={charge === null ? null : manualPaymentConfig}
                  submission={manualPayment}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  This order can only be paid from Pakistan. Please open this
                  page from Pakistan, or contact the store owner for help.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        {order.status === 'paid' && awaitingRelease && releaseAt && (
          <Card>
            <CardHeader>
              <CardTitle>Pre-booked</CardTitle>
              <CardDescription>
                Your payment is confirmed. Your ebook will unlock on{' '}
                {formatReleaseDate(releaseAt)}.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-muted-foreground">
              <p>
                <ReleaseCountdown releaseAt={releaseAt} />
              </p>
              <p>
                On the release date, come back to this page and confirm
                your mobile number and email address. Your personalized
                PDF will be prepared then, with a one-time download link
                that expires in 10 minutes.
              </p>
            </CardContent>
          </Card>
        )}

        {order.status === 'paid' && !awaitingRelease && (
          <Card>
            <CardHeader>
              <CardTitle>Your ebook</CardTitle>
              <CardDescription>
                Unlock your personalized copy below.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {delivery.hasDownloadLink ? (
                <Alert
                  variant={
                    delivery.hasActiveDownloadLink ? undefined : 'destructive'
                  }
                >
                  <AlertCircle aria-hidden="true" />
                  <AlertTitle>
                    {delivery.hasActiveDownloadLink
                      ? 'Your ebook is unlocked'
                      : 'Your download link has expired'}
                  </AlertTitle>
                  <AlertDescription>
                    {delivery.hasActiveDownloadLink
                      ? 'Your download link was already issued. This link works once and expires in 10 minutes. If it no longer works, contact the store owner to request a new one.'
                      : 'This link has expired. For security, expired links cannot be renewed from this page. Contact the store owner to request a new link.'}
                  </AlertDescription>
                </Alert>
              ) : (
                <OrderDeliveryPanel
                  orderNumber={order.order_number}
                  buyerName={buyer.name}
                  buyerMobile={maskMobile(buyer.mobile)}
                  buyerEmail={maskEmail(buyer.email)}
                  alreadyAcknowledged={Boolean(delivery.acknowledgedAt)}
                />
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Order details</CardTitle>
            <CardDescription>Summary of your purchase.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="font-medium">{ebook.title}</p>
                <p className="text-sm text-muted-foreground">Ebook</p>
              </div>
              <p className="font-semibold">{formatOrderAmount(order)}</p>
            </div>
            {order.discount_code && (
              <dl className="space-y-1 text-sm text-muted-foreground">
                <div className="flex justify-between">
                  <dt>Price before discount</dt>
                  <dd>
                    {formatStorePrice(
                      order.currency,
                      (order.currency === 'USD'
                        ? order.amount_before_discount_usd_cents
                        : order.amount_before_discount_pkr) ?? 0,
                    )}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>
                    Discount {order.discount_code}
                    {order.discount_percent ? ` (${order.discount_percent}% off)` : ''}
                  </dt>
                  <dd>
                    -{' '}
                    {formatStorePrice(
                      order.currency,
                      (order.currency === 'USD'
                        ? order.discount_amount_usd_cents
                        : order.discount_amount_pkr) ?? 0,
                    )}
                  </dd>
                </div>
                <div className="flex justify-between font-medium text-foreground">
                  <dt>Total paid</dt>
                  <dd>{formatOrderAmount(order)}</dd>
                </div>
              </dl>
            )}
            <div className="space-y-1 text-sm">
              <p className="font-medium">Buyer</p>
              <p className="text-muted-foreground">{buyer.name}</p>
              <p className="text-muted-foreground">{maskEmail(buyer.email)}</p>
              <p className="text-muted-foreground">{maskMobile(buyer.mobile)}</p>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="outline">Status: {order.status.replace('_', ' ')}</Badge>
              <Badge variant="secondary">Currency: {order.currency}</Badge>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>What happens next</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            {orderCurrency === 'USD' ? (
              <>
                <p>1. Pay by card on the secure checkout page.</p>
                <p>2. Your order is marked paid automatically as soon as the payment is confirmed.</p>
                <p>3. Unlock your ebook: confirm your mobile number and email address for the watermark, and your personalized PDF is prepared with a one-time download link that expires in 10 minutes.</p>
              </>
            ) : (
              <>
                <p>1. Transfer the exact amount using any listed bank or wallet account, then upload your payment screenshot on this page.</p>
                <p>2. The store owner verifies the payment. Only then is the order marked paid and your personalized PDF prepared.</p>
                <p>3. After approval, unlock your ebook: your mobile number and email address are printed on every page, and a one-time download link that expires in 10 minutes is issued.</p>
              </>
            )}
          </CardContent>
        </Card>

        <div className="flex gap-3">
          <Button render={<Link href="/ebooks" />}>Back to catalog</Button>
          <Button variant="outline" render={<Link href={`/ebooks/${ebook.slug}`} />}>
            View ebook
          </Button>
        </div>
      </div>
    </main>
  );
}

