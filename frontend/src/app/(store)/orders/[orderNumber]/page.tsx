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
import { getWhopApiConfig } from '@/backend/config/env';
import { formatOrderAmount, orderChargeAmount } from '@/features/orders/format';
import { OrderDeliveryPanel } from '@/features/orders/components/order-delivery-panel';
import { OrderPaymentPanel } from '@/features/orders/components/order-payment-panel';

type OrderPageProps = {
  params: Promise<{ orderNumber: string }>;
};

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
      description: 'Payment confirmed. Prepare your personalized copy below.',
    };
  }

  if (status === 'pending_payment') {
    return {
      icon: Clock,
      label: 'Pending payment',
      description:
        'Awaiting payment confirmation. If you just completed payment, refresh this page in a few seconds.',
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

  const { order, ebook, buyer, delivery } = result;
  const statusInfo = getStatusInfo(order.status);
  const StatusIcon = statusInfo.icon;
  const paymentConfigured = getWhopApiConfig() !== null;
  const charge = orderChargeAmount(order);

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
                Complete checkout to unlock your personalized copy.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <OrderPaymentPanel
                orderNumber={order.order_number}
                currency={charge?.currency ?? order.currency}
                amount={charge?.amount ?? 0}
                paymentConfigured={paymentConfigured && charge !== null}
              />
            </CardContent>
          </Card>
        )}

        {order.status === 'paid' && (
          <Card>
            <CardHeader>
              <CardTitle>Your download</CardTitle>
              <CardDescription>
                Securely get your personalized copy.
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
                      ? 'A download link was already issued'
                      : 'Your download link has expired'}
                  </AlertTitle>
                  <AlertDescription>
                    {delivery.hasActiveDownloadLink
                      ? 'Download links expire 10 minutes after they are issued. If your link no longer works, contact the store owner to request a new one.'
                      : 'For security, expired links cannot be renewed from this page. Contact the store owner to request a new link.'}
                  </AlertDescription>
                </Alert>
              ) : (
                <OrderDeliveryPanel
                  orderNumber={order.order_number}
                  buyerName={buyer.name}
                  buyerMobile={buyer.mobile}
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
            <div className="space-y-1 text-sm">
              <p className="font-medium">Buyer</p>
              <p className="text-muted-foreground">{buyer.name}</p>
              <p className="text-muted-foreground">{buyer.email}</p>
              <p className="text-muted-foreground">{buyer.mobile}</p>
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
            <p>1. Pay securely through Whop. Payment is confirmed on our server by a signed notification from Whop.</p>
            <p>2. After confirmation, your name and mobile number will be printed on every page of a personalized PDF.</p>
            <p>3. A secure, 10-minute download link will be issued. If it expires, contact the store owner for reissue.</p>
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

