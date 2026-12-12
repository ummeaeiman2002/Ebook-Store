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
import { getOrderByNumber, getOrderItems } from '@/backend/orders/queries';
import { isCardPaymentsEffectivelyEnabled } from '@/backend/settings/service';
import {
  isPendingOrderExpired,
  pendingPaymentDeadline,
} from '@/backend/orders/expiry';
import { getClientKey } from '@/backend/http/client-ip';
import { rateLimit } from '@/backend/rate-limit/memory';
import {
  getManualPaymentConfig,
  getPolarConfig,
} from '@/backend/config/env';
import {
  canUseManualPayments,
  detectRequestCountry,
} from '@/backend/currency/resolver';
import {
  formatKarachiDateTime,
  formatOrderAmount,
  orderChargeAmount,
  orderTotalLabel,
} from '@/features/orders/format';
import {
  maskBuyerEmail,
  maskBuyerMobile,
  maskBuyerName,
} from '@/features/orders/mask';
import { formatStorePrice } from '@/features/ebooks/format';
import { ReleaseCountdown } from '@/features/ebooks/components/release-countdown';
import { formatReleaseDate, isEbookPreorder } from '@/features/ebooks/price';
import { OrderDeliveryPanel } from '@/features/orders/components/order-delivery-panel';
import { OrderPaymentPanel } from '@/features/orders/components/order-payment-panel';
import { PolarPaymentPanel } from '@/features/orders/components/polar-payment-panel';

type OrderPageProps = {
  params: Promise<{ orderNumber: string }>;
};

// Unlocking an ebook runs personalized PDF generation in a server
// action on this page; give it room beyond the default timeout.
export const maxDuration = 60;

export const metadata: Metadata = {
  title: 'Order',
  description: 'Order details.',
  robots: { index: false, follow: false },
};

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

  if (status === 'cancelled') {
    return {
      icon: AlertCircle,
      label: 'Cancelled',
      description:
        'This order was cancelled and the ebook was not issued. Please read the message from the store below.',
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
            <CardTitle>Order page temporarily unavailable</CardTitle>
            <CardDescription>Please try again later, or contact support if the problem continues.</CardDescription>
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

  const { order, ebook, bundle, buyer, delivery, manualPayment } = result;
  const statusInfo = getStatusInfo(order.status);
  const StatusIcon = statusInfo.icon;
  const charge = orderChargeAmount(order);
  const orderCurrency = charge?.currency ?? order.currency;
  const country = detectRequestCountry(await headers());
  // Manual routes: PKR orders pay by JazzCash/Easypaisa from Pakistan
  // only. USD orders pay by card when the card switch is on, otherwise
  // by international bank remittance with screenshot approval
  // (manual-only launch). Server actions enforce the same gates.
  const cardEnabled = await isCardPaymentsEffectivelyEnabled();
  const manualAllowed =
    orderCurrency === 'PKR' && canUseManualPayments(country);
  const intlManualAllowed = orderCurrency === 'USD' && !cardEnabled;
  const manualPaymentConfig = manualAllowed
    ? getManualPaymentConfig('PKR')
    : intlManualAllowed
      ? getManualPaymentConfig('USD')
      : null;
  const polarConfigured = cardEnabled && getPolarConfig() !== null;
  // Pre-orders follow the ebook's current release date; the order
  // snapshot is the fallback if the date was cleared after purchase.
  const releaseAt = ebook?.release_at ?? order.release_at_snapshot;
  const awaitingRelease = isEbookPreorder({ release_at: releaseAt });
  // Bundle orders unlock one ebook at a time; each item follows its
  // own ebook's current release date.
  const orderItems = bundle ? await getOrderItems(order.id) : [];
  const bundleAwaitingItems = orderItems.filter((item) =>
    isEbookPreorder({
      release_at: item.release_at ?? item.release_at_snapshot,
    }),
  );
  const productName = bundle?.name ?? ebook?.title ?? 'Ebook';
  const paymentDeadline = pendingPaymentDeadline(order.created_at);
  const paymentExpired =
    order.status === 'pending_payment' &&
    isPendingOrderExpired(order.created_at);

  return (
    <main id="main-content" className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
      <div className="space-y-6">
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">Order {order.order_number}</h1>
          <p className="text-sm text-muted-foreground">Ordered on {formatKarachiDateTime(order.created_at)}</p>
          {order.status === 'pending_payment' && (
            <p className="text-sm text-muted-foreground">
              {paymentExpired
                ? 'This order has expired because it was not paid within 7 days. Please place a new order. If you already sent a payment, contact the store owner with your transaction ID.'
                : `Please pay by ${formatKarachiDateTime(paymentDeadline)} (within 7 days of ordering). After that this order expires and you will need to place a new one.`}
            </p>
          )}
        </div>

        <Alert>
          <StatusIcon aria-hidden="true" />
          <AlertTitle>{statusInfo.label}</AlertTitle>
          <AlertDescription>{statusInfo.description}</AlertDescription>
        </Alert>

        {order.admin_message && (
          <Alert>
            <AlertCircle aria-hidden="true" />
            <AlertTitle>Message from the store</AlertTitle>
            <AlertDescription>
              <span className="whitespace-pre-line">{order.admin_message}</span>
            </AlertDescription>
          </Alert>
        )}

        {order.status === 'pending_payment' && (
          <Card>
            <CardHeader>
              <CardTitle>Payment</CardTitle>
              <CardDescription>
                {bundle && bundleAwaitingItems.length > 0
                  ? 'This bundle includes pre-order ebooks. Pay now and each ebook unlocks on its own release date.'
                  : awaitingRelease && releaseAt
                    ? `This is a pre-order at the pre-order price. Pay now and your ebook unlocks on ${formatReleaseDate(releaseAt)}.`
                    : orderCurrency === 'USD' && cardEnabled
                      ? 'Pay securely by card. Your download unlocks as soon as the payment is confirmed.'
                      : orderCurrency === 'USD'
                        ? 'Send the amount by bank transfer, then upload your payment screenshot. We unlock your ebook after checking it.'
                        : 'Pay the store owner directly from your bank or wallet app, then upload your payment screenshot for verification.'}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {paymentExpired ? (
                <p className="text-sm text-muted-foreground">
                  Payment for this order is closed. Place a new order from
                  the catalog to buy this ebook at the current price.
                </p>
              ) : orderCurrency === 'USD' && cardEnabled ? (
                <PolarPaymentPanel
                  orderNumber={order.order_number}
                  amount={charge?.amount ?? 0}
                  configured={polarConfigured}
                />
              ) : manualAllowed || intlManualAllowed ? (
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

        {bundle && order.status === 'paid' && (
          <Card>
            <CardHeader>
              <CardTitle>Your ebooks</CardTitle>
              <CardDescription>
                This bundle has {orderItems.length} ebooks. Unlock each
                one below; pre-order ebooks unlock on their release
                dates.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {orderItems.map((item) => {
                const itemReleaseAt =
                  item.release_at ?? item.release_at_snapshot;
                const itemAwaiting = isEbookPreorder({
                  release_at: itemReleaseAt,
                });

                return (
                  <div
                    key={item.ebookId}
                    className="space-y-3 border-b border-border pb-6 last:border-b-0 last:pb-0"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-medium">{item.title}</p>
                      {itemAwaiting ? (
                        <Badge>Pre-booked</Badge>
                      ) : item.delivery.hasDownloadLink ? (
                        <Badge variant="secondary">Unlocked</Badge>
                      ) : (
                        <Badge variant="secondary">Ready to unlock</Badge>
                      )}
                    </div>
                    {itemAwaiting && itemReleaseAt ? (
                      <div className="space-y-1 text-sm text-muted-foreground">
                        <p>
                          Your payment is confirmed. This ebook will unlock
                          on {formatReleaseDate(itemReleaseAt)}.
                        </p>
                        <p>
                          <ReleaseCountdown releaseAt={itemReleaseAt} />
                        </p>
                      </div>
                    ) : item.delivery.hasDownloadLink ? (
                      <Alert
                        variant={
                          item.delivery.hasActiveDownloadLink
                            ? undefined
                            : 'destructive'
                        }
                      >
                        <AlertCircle aria-hidden="true" />
                        <AlertTitle>
                          {item.delivery.hasActiveDownloadLink
                            ? 'Your ebook is unlocked'
                            : 'Your download has expired'}
                        </AlertTitle>
                        <AlertDescription>
                          {item.delivery.hasActiveDownloadLink
                            ? 'Your download was already prepared. Downloads work once and expire in 10 minutes. If it no longer works, sign in to My Library to unlock it again.'
                            : 'This download has expired. Sign in to My Library to unlock your ebook again, or contact the store owner.'}
                        </AlertDescription>
                      </Alert>
                    ) : (
                      <OrderDeliveryPanel
                        orderNumber={order.order_number}
                        buyerName={maskBuyerName(buyer.name)}
                        buyerMobile={maskBuyerMobile(buyer.mobile)}
                        buyerEmail={maskBuyerEmail(buyer.email)}
                        alreadyAcknowledged={Boolean(
                          item.delivery.acknowledgedAt,
                        )}
                        ebookId={item.ebookId}
                        ebookTitle={item.title}
                      />
                    )}
                  </div>
                );
              })}
              {orderItems.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  We could not load the ebooks in this bundle. Please
                  refresh the page or contact the store owner.
                </p>
              ) : null}
            </CardContent>
          </Card>
        )}

        {bundle && order.status === 'refunded' && orderItems.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Your ebooks</CardTitle>
              <CardDescription>
                This bundle order was refunded, so download access for
                every ebook below has been revoked.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm">
                {orderItems.map((item) => (
                  <li
                    key={item.ebookId}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span className="font-medium">{item.title}</span>
                    <Badge variant="destructive">Access revoked</Badge>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}

        {!bundle && order.status === 'paid' && awaitingRelease && releaseAt && (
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
                PDF will be prepared then, ready to download once
                that expires in 10 minutes.
              </p>
            </CardContent>
          </Card>
        )}

        {!bundle && order.status === 'paid' && !awaitingRelease && (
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
                      : 'Your download has expired'}
                  </AlertTitle>
                  <AlertDescription>
                    {delivery.hasActiveDownloadLink
                      ? 'Your download was already prepared. Downloads work once and expire in 10 minutes. If it no longer works, sign in to My Library to unlock it again.'
                      : 'This download has expired. Sign in to My Library to unlock your ebook again, or contact the store owner.'}
                  </AlertDescription>
                </Alert>
              ) : (
                <OrderDeliveryPanel
                  orderNumber={order.order_number}
                  buyerName={maskBuyerName(buyer.name)}
                  buyerMobile={maskBuyerMobile(buyer.mobile)}
                  buyerEmail={maskBuyerEmail(buyer.email)}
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
                <p className="font-medium">{productName}</p>
                <p className="text-sm text-muted-foreground">
                  {bundle ? `Bundle · ${orderItems.length} ebooks` : 'Ebook'}
                </p>
              </div>
              <p className="font-semibold">{formatOrderAmount(order)}</p>
            </div>
            {bundle && orderItems.length > 0 && (
              <ul className="space-y-1 text-sm text-muted-foreground">
                {orderItems.map((item) => (
                  <li key={item.ebookId} className="flex justify-between gap-3">
                    <span>{item.title}</span>
                    {isEbookPreorder({
                      release_at: item.release_at ?? item.release_at_snapshot,
                    }) && (item.release_at ?? item.release_at_snapshot) ? (
                      <span>
                        Unlocks{' '}
                        {formatReleaseDate(
                          (item.release_at ??
                            item.release_at_snapshot) as string,
                        )}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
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
                  <dt>{orderTotalLabel(order.status)}</dt>
                  <dd>{formatOrderAmount(order)}</dd>
                </div>
              </dl>
            )}
            <div className="space-y-1 text-sm">
              <p className="font-medium">Buyer</p>
              <p className="text-muted-foreground">{maskBuyerName(buyer.name)}</p>
              <p className="text-muted-foreground">{maskBuyerEmail(buyer.email)}</p>
              <p className="text-muted-foreground">{maskBuyerMobile(buyer.mobile)}</p>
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
            {orderCurrency === 'USD' && cardEnabled ? (
              <>
                <p>1. Pay by card on the secure checkout page.</p>
                <p>2. Your order is marked paid automatically as soon as the payment is confirmed.</p>
                <p>3. Unlock your ebook: confirm your mobile number and email address for the watermark, and your personalized PDF is prepared and you download it with one tap. The download works once and expires in 10 minutes.</p>
              </>
            ) : (
              <>
                <p>1. Send the exact amount using the bank or wallet details above.</p>
                <p>2. Upload your payment screenshot on this page.</p>
                <p>3. We are checking your payment. This usually takes a few hours. After approval, unlock your ebook here: your mobile number and email address are printed on every page, and your one-time download, which expires in 10 minutes, is ready.</p>
              </>
            )}
          </CardContent>
        </Card>

        <div className="flex gap-3">
          <Button render={<Link href="/ebooks" />}>Back to catalog</Button>
          {bundle ? (
            <Button
              variant="outline"
              render={<Link href={`/bundles/${bundle.slug}`} />}
            >
              View bundle
            </Button>
          ) : ebook ? (
            <Button variant="outline" render={<Link href={`/ebooks/${ebook.slug}`} />}>
              View ebook
            </Button>
          ) : null}
        </div>
      </div>
    </main>
  );
}

