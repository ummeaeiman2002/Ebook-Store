import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AlertCircle, ChevronLeft, ExternalLink } from 'lucide-react';
import { z } from 'zod';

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
import { formatDate, formatPkr, formatUsdCents } from '@/features/ebooks/format';
import { isEbookPreorder } from '@/features/ebooks/price';
import { formatOrderAmount } from '@/features/orders/format';
import { LinkStatusBadge } from '@/features/downloads/components/link-status-badge';
import { PdfStatusBadge } from '@/features/downloads/components/pdf-status-badge';
import { ReissueDownloadButton } from '@/features/downloads/components/reissue-download-button';
import { ManualPaymentReview } from '@/features/orders/components/manual-payment-review';
import { AdminMessageTemplates } from '@/features/orders/components/admin-message-templates';
import { getEmailConfig } from '@/backend/config/env';
import { ResendReceiptButton } from '@/features/orders/components/resend-receipt-button';
import { ManualRefundButton } from '@/features/orders/components/manual-refund-button';
import { RefundPendingButton } from '@/features/orders/components/refund-pending-button';
import { OrderStatusBadge } from '@/features/orders/components/order-status-badge';
import { getAdminOrderDetail } from '@/backend/orders/queries';
import { checkManualPaymentMismatch } from '@/backend/payments/manual/mismatch';
import type {
  ManualPaymentMethodId,
  ManualPaymentStatus,
} from '@/types/domain';

export const metadata: Metadata = {
  title: 'Order detail',
};

type AdminOrderDetailPageProps = {
  params: Promise<{ orderId: string }>;
};

function formatDateTime(value: string | null): string {
  if (!value) {
    return '—';
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString();
}

const MANUAL_PAYMENT_METHOD_LABELS: Record<ManualPaymentMethodId, string> = {
  bank_transfer: 'Bank transfer',
  jazzcash: 'JazzCash',
  easypaisa: 'Easypaisa',
};

/** Distinguishes JazzCash / bank-PKR / bank-USD in the approval queue. */
function manualMethodLabel(
  method: ManualPaymentMethodId,
  currency: string,
): string {
  if (method === 'bank_transfer') {
    return currency === 'USD'
      ? 'Bank transfer (USD remittance)'
      : 'Bank transfer (PKR)';
  }
  return MANUAL_PAYMENT_METHOD_LABELS[method];
}

const MANUAL_PAYMENT_STATUS_LABELS: Record<ManualPaymentStatus, string> = {
  pending_review: 'Awaiting review',
  approved: 'Approved',
  rejected: 'Rejected',
};

function manualPaymentBadgeVariant(
  status: ManualPaymentStatus,
): 'secondary' | 'default' | 'destructive' {
  if (status === 'approved') {
    return 'default';
  }

  if (status === 'rejected') {
    return 'destructive';
  }

  return 'secondary';
}

export default async function AdminOrderDetailPage({
  params,
}: AdminOrderDetailPageProps) {
  const { orderId } = await params;
  const parsedId = z.string().uuid().safeParse(orderId);

  if (!parsedId.success) {
    notFound();
  }

  const result = await getAdminOrderDetail(parsedId.data);

  if (result.status === 'not-found') {
    notFound();
  }

  if (result.status === 'unconfigured') {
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
            <Button variant="outline" render={<Link href="/admin/orders" />}>
              Back to orders
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (result.status === 'error') {
    return (
      <div className="mx-auto max-w-3xl">
        <Card>
          <CardHeader>
            <CardTitle>Could not load order</CardTitle>
            <CardDescription>Please try again.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" render={<Link href="/admin/orders" />}>
              Back to orders
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { order, items, manualPayments, audits } = result.detail;

  function reissueBlockedReasonFor(item: (typeof items)[number]) {
    if (order.status !== 'paid') {
      return 'Payment is not confirmed. Download links are locked.';
    }
    if (item.release_at && isEbookPreorder(item)) {
      return `This ebook is still on pre-order. Links unlock on ${formatDate(item.release_at)}.`;
    }
    if (!item.purchase) {
      return null;
    }
    if (!item.purchase.watermark_acknowledged_at) {
      return 'Waiting for the buyer to acknowledge the watermark notice.';
    }
    return undefined;
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2"
          render={<Link href="/admin/orders" />}
        >
          <ChevronLeft aria-hidden="true" />
          All orders
        </Button>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            Order {order.order_number}
          </h1>
          <OrderStatusBadge status={order.status} />
        </div>
        <p className="text-sm text-muted-foreground">
          Created {formatDateTime(order.created_at)}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Order details</CardTitle>
            <CardDescription>
              Amounts are snapshots taken when the order was created.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <span className="text-muted-foreground">
                {order.bundle ? 'Bundle' : 'Ebook'}
              </span>
              <span className="text-right font-medium">
                {order.bundle?.name ?? order.ebook?.title ?? 'Unknown ebook'}
              </span>
            </div>
            {order.bundle && items.length > 0 ? (
              <div className="flex items-start justify-between gap-3">
                <span className="text-muted-foreground">Included ebooks</span>
                <span className="text-right font-medium">
                  {items.map((item) => item.title).join(', ')}
                </span>
              </div>
            ) : null}
            <div className="flex items-start justify-between gap-3">
              <span className="text-muted-foreground">Amount</span>
              <span className="font-medium">{formatOrderAmount(order)}</span>
            </div>
            {order.is_preorder ? (
              <div className="flex items-start justify-between gap-3">
                <span className="text-muted-foreground">Pre-order</span>
                <span className="text-right font-medium">
                  Unlocks{" "}
                  {order.ebook?.release_at
                    ? formatDate(order.ebook.release_at)
                    : order.release_at_snapshot
                      ? formatDate(order.release_at_snapshot)
                      : "on release"}
                </span>
              </div>
            ) : null}
            <div className="flex items-start justify-between gap-3">
              <span className="text-muted-foreground">Order number</span>
              <span className="font-mono text-xs">{order.order_number}</span>
            </div>
            <div className="flex items-start justify-between gap-3">
              <span className="text-muted-foreground">Last updated</span>
              <span>{formatDateTime(order.updated_at)}</span>
            </div>
            <div className="flex items-start justify-between gap-3">
              <span className="text-muted-foreground">Email receipt</span>
              <span className="text-right font-medium">
                {order.receipt_sent_at
                  ? `Sent ${formatDateTime(order.receipt_sent_at)}`
                  : order.status === 'paid'
                    ? 'Not sent yet'
                    : 'Sent after payment'}
              </span>
            </div>
            {order.refund_pending ? (
              <div className="space-y-2 rounded-lg border border-destructive/50 bg-destructive/5 p-3">
                <p className="text-sm font-medium text-destructive">
                  Refund pending: buyer ke paisay wapis karne hain (bank
                  fees kat kar)
                  {order.refund_pending_amount_pkr !== null
                    ? `: ${formatPkr(order.refund_pending_amount_pkr)}`
                    : ''}
                  {order.refund_pending_amount_usd_cents !== null
                    ? `: ${formatUsdCents(order.refund_pending_amount_usd_cents)}`
                    : ''}
                  . Wapis karke neeche wala button dabayein.
                </p>
                <RefundPendingButton orderId={order.id} />
              </div>
            ) : null}
            {order.status === 'paid' ? (
              <ResendReceiptButton orderId={order.id} />
            ) : null}
            {order.status === 'paid' && order.refunded_usd_cents > 0 ? (
              <p className="text-sm text-destructive">
                Partially refunded via Polar:{' '}
                {formatUsdCents(order.refunded_usd_cents)} so far. The buyer
                keeps download access until the refund covers the full
                price.
              </p>
            ) : null}
            {order.status === 'paid' && !order.polar_order_id ? (
              <ManualRefundButton orderId={order.id} />
            ) : null}
            {order.status === 'paid' && order.polar_order_id ? (
              <p className="text-xs text-muted-foreground">
                Paid by card through Polar. Refund from the Polar dashboard;
                this order updates automatically.
              </p>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              render={
                <Link
                  href={`/orders/${order.order_number}`}
                  target="_blank"
                  rel="noreferrer"
                />
              }
            >
              <ExternalLink aria-hidden="true" />
              Buyer order page
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Buyer</CardTitle>
            <CardDescription>
              Contact details collected for fulfilment.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <p className="text-muted-foreground">Name</p>
              <p className="font-medium">{order.buyer?.name ?? 'Unknown'}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Email</p>
              {order.buyer ? (
                <a
                  href={`mailto:${order.buyer.email}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {order.buyer.email}
                </a>
              ) : (
                <p className="font-medium">—</p>
              )}
            </div>
            <div>
              <p className="text-muted-foreground">Mobile</p>
              {order.buyer ? (
                <a
                  href={`tel:${order.buyer.mobile}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {order.buyer.mobile}
                </a>
              ) : (
                <p className="font-medium">—</p>
              )}
            </div>
            <div>
              <p className="text-muted-foreground">Buyer since</p>
              <p className="font-medium">
                {formatDate(order.buyer?.created_at ?? order.created_at)}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Manual payment</CardTitle>
          <CardDescription>
            Buyer-submitted payment proofs. Verify the transfer in your bank or
            wallet account before approving.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {manualPayments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No payment proof has been submitted for this order yet.
            </p>
          ) : (
            <ul className="space-y-3">
              {manualPayments.map((payment) => {
                const mismatch = checkManualPaymentMismatch({
                  order,
                  submission: payment,
                });
                return (
                <li
                  key={payment.id}
                  className="space-y-3 rounded-lg border border-border p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <p className="text-sm font-medium">
                        {manualMethodLabel(payment.payment_method, order.currency)}{' '}
                        <span className="font-mono text-xs text-muted-foreground">
                          {payment.reference}
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Submitted {formatDateTime(payment.submitted_at)}
                      </p>
                    </div>
                    <Badge variant={manualPaymentBadgeVariant(payment.status)}>
                      {MANUAL_PAYMENT_STATUS_LABELS[payment.status]}
                    </Badge>
                  </div>

                  <p className="text-sm">
                    Order country:{' '}
                    <span className="font-semibold">
                      {order.checkout_country ?? 'Unknown'}
                    </span>
                    {' · '}Expected:{' '}
                    <span className="font-semibold">
                      {order.currency === 'USD' &&
                      order.amount_usd_cents !== null
                        ? formatUsdCents(order.amount_usd_cents)
                        : order.amount_pkr !== null
                          ? formatPkr(order.amount_pkr)
                          : formatOrderAmount(order)}
                    </span>
                  </p>

                  {mismatch.mismatch && (
                    <Alert variant="destructive">
                      <AlertCircle aria-hidden="true" />
                      <AlertTitle>
                        Warning: payment does not match this order
                      </AlertTitle>
                      <AlertDescription>
                        <ul className="list-disc space-y-1 pl-5">
                          {mismatch.reasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                        <p className="mt-2">
                          Do not approve unless you have verified this exact
                          payment in your own bank or wallet statement.
                        </p>
                      </AlertDescription>
                    </Alert>
                  )}

                  {payment.note && (
                    <p className="whitespace-pre-line text-sm text-muted-foreground">
                      {payment.note}
                    </p>
                  )}

                  <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3 text-sm">
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        Expected amount
                      </dt>
                      <dd className="font-semibold">
                        {order.currency === 'USD' &&
                        order.amount_usd_cents !== null
                          ? formatUsdCents(order.amount_usd_cents)
                          : order.amount_pkr !== null
                            ? formatPkr(order.amount_pkr)
                            : formatOrderAmount(order)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        Buyer says they sent
                      </dt>
                      <dd
                        className={
                          (payment.stated_amount_pkr !== null &&
                            order.amount_pkr !== null &&
                            payment.stated_amount_pkr !== order.amount_pkr) ||
                          (payment.stated_amount_usd_cents !== null &&
                            order.amount_usd_cents !== null &&
                            payment.stated_amount_usd_cents !==
                              order.amount_usd_cents)
                            ? 'font-semibold text-destructive'
                            : 'font-semibold'
                        }
                      >
                        {[
                          payment.stated_amount_pkr !== null
                            ? formatPkr(payment.stated_amount_pkr)
                            : null,
                          payment.stated_amount_usd_cents !== null
                            ? formatUsdCents(
                                payment.stated_amount_usd_cents,
                              )
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' + ') || 'Not provided'}
                      </dd>
                    </div>
                    {(payment.stated_amount_pkr !== null &&
                      order.amount_pkr !== null &&
                      payment.stated_amount_pkr !== order.amount_pkr) ||
                    (payment.stated_amount_usd_cents !== null &&
                      order.amount_usd_cents !== null &&
                      payment.stated_amount_usd_cents !==
                        order.amount_usd_cents) ? (
                      <p className="col-span-2 text-xs font-medium text-destructive">
                        Amounts do not match. Verify carefully in your wallet
                        or bank statement before approving.
                      </p>
                    ) : null}
                  </dl>

                  {payment.screenshotUrl ? (
                    <div className="space-y-2">
                      <p className="text-sm font-medium">Payment screenshot</p>
                      <a
                        href={payment.screenshotUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="block w-fit"
                      >
                        {/* Signed private-storage URL; plain img avoids
                            next/image remote config for expiring URLs. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={payment.screenshotUrl}
                          alt="Buyer payment screenshot"
                          className="max-h-96 w-auto rounded-lg border border-border object-contain"
                        />
                      </a>
                      <p className="text-xs text-muted-foreground">
                        Verify the amount, account, and transaction ID in
                        this screenshot against your bank or wallet statement
                        before approving.
                      </p>
                    </div>
                  ) : payment.screenshot_path ? (
                    <p className="text-xs text-destructive">
                      The payment screenshot could not be loaded. Refresh the
                      page or check storage before approving.
                    </p>
                  ) : null}

                  {payment.reviewed_at && (
                    <p className="text-xs text-muted-foreground">
                      Reviewed {formatDateTime(payment.reviewed_at)}
                    </p>
                  )}

                  {payment.status === 'rejected' && (
                    <p className="text-xs text-destructive">
                      Reason: {payment.rejection_reason ?? '—'}
                    </p>
                  )}

                  {payment.status === 'pending_review' &&
                    order.status === 'pending_payment' && (
                      <ManualPaymentReview
                        submissionId={payment.id}
                        orderId={order.id}
                        mismatchReasons={
                          mismatch.mismatch ? mismatch.reasons : []
                        }
                      />
                    )}
                </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Buyer ko message (1 click)</CardTitle>
          <CardDescription>
            Fraud ya mismatch par tayyar message email karein, WhatsApp
            ke liye copy karein, ya order reject/cancel karein. Kuch
            likhna nahi parega.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AdminMessageTemplates
            orderId={order.id}
            fields={{
              orderNumber: order.order_number,
              amount:
                order.currency === 'USD'
                  ? ((order.amount_usd_cents ?? 0) / 100).toFixed(2)
                  : String(order.amount_pkr ?? 0),
              currency: order.currency === 'USD' ? 'USD' : 'PKR',
              ebook:
                order.bundle?.name ?? order.ebook?.title ?? 'your ebook',
            }}
            canReject={order.status === 'pending_payment'}
            emailConfigured={getEmailConfig() !== null}
            hasProofEvidence={manualPayments.length > 0}
            defaultRefundAmount={(() => {
              const latest = manualPayments[0];
              if (!latest) return '';
              if (order.currency === 'USD') {
                return latest.stated_amount_usd_cents !== null
                  ? (latest.stated_amount_usd_cents / 100).toFixed(2)
                  : '';
              }
              return latest.stated_amount_pkr !== null
                ? String(latest.stated_amount_pkr)
                : '';
            })()}
          />
          {order.admin_message ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Aakhri message buyer ke order page par laga hai
              {order.admin_message_at
                ? ` (${formatDateTime(order.admin_message_at)})`
                : ''}
              .
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Delivery</CardTitle>
          <CardDescription>
            Personalized PDF status and secure download links.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {items.length === 0 ? (
            <Alert>
              <AlertCircle aria-hidden="true" />
              <AlertTitle>No delivery items found</AlertTitle>
              <AlertDescription>
                This order has no ebook items recorded. Contact support if
                this looks wrong.
              </AlertDescription>
            </Alert>
          ) : (
            items.map((item) => {
              const purchase = item.purchase;
              const blockedReason = reissueBlockedReasonFor(item);

              return (
                <div
                  key={item.ebookId}
                  className="space-y-4 border-b border-border pb-6 last:border-b-0 last:pb-0"
                >
                  {order.bundle ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold">{item.title}</h3>
                      {item.release_at && isEbookPreorder(item) ? (
                        <Badge variant="secondary">
                          Pre-order · unlocks {formatDate(item.release_at)}
                        </Badge>
                      ) : null}
                      {order.status === 'refunded' ? (
                        <Badge variant="destructive">Access revoked</Badge>
                      ) : null}
                    </div>
                  ) : null}

                  {!purchase ? (
                    <Alert>
                      <AlertCircle aria-hidden="true" />
                      <AlertTitle>No purchase record yet</AlertTitle>
                      <AlertDescription>
                        After payment is confirmed, the buyer must open their order page
                        and acknowledge the watermark notice. A purchase record is
                        created at that point, and you can reset the buyer download here.
                      </AlertDescription>
                    </Alert>
                  ) : (
                    <>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="rounded-lg border border-border p-3">
                          <p className="text-xs tracking-wide text-muted-foreground uppercase">
                            PDF status
                          </p>
                          <div className="mt-1">
                            <PdfStatusBadge status={purchase.pdf_status} />
                          </div>
                        </div>
                        <div className="rounded-lg border border-border p-3">
                          <p className="text-xs tracking-wide text-muted-foreground uppercase">
                            Watermark acknowledgement
                          </p>
                          <p className="mt-1 text-sm font-medium">
                            {purchase.watermark_acknowledged_at
                              ? formatDateTime(purchase.watermark_acknowledged_at)
                              : 'Not acknowledged yet'}
                          </p>
                        </div>
                      </div>

                      {blockedReason ? (
                        <Alert>
                          <AlertCircle aria-hidden="true" />
                          <AlertTitle>Link actions are locked</AlertTitle>
                          <AlertDescription>{blockedReason}</AlertDescription>
                        </Alert>
                      ) : (
                        <div className="space-y-2">
                          <ReissueDownloadButton purchaseId={purchase.id} />
                          <p className="text-xs text-muted-foreground">
                            Resetting cancels the previous download and lets the
                            buyer unlock again. No link is created or shown. The
                            action is recorded in the audit log.
                          </p>
                        </div>
                      )}

                      <div className="space-y-2">
                        <h3 className="text-sm font-medium">Download history</h3>
                        {item.links.length === 0 ? (
                          <p className="text-sm text-muted-foreground">
                            No downloads have been prepared for this purchase yet.
                          </p>
                        ) : (
                          <div className="overflow-x-auto rounded-lg border border-border">
                            <table className="w-full min-w-[560px] text-left text-sm">
                              <caption className="sr-only">
                                Download link history for {item.title}
                              </caption>
                              <thead className="border-b border-border bg-muted/50 text-xs tracking-wide text-muted-foreground uppercase">
                                <tr>
                                  <th scope="col" className="px-3 py-2 font-medium">
                                    Issued
                                  </th>
                                  <th scope="col" className="px-3 py-2 font-medium">
                                    Expires
                                  </th>
                                  <th scope="col" className="px-3 py-2 font-medium">
                                    Status
                                  </th>
                                  <th scope="col" className="px-3 py-2 font-medium">
                                    Downloaded
                                  </th>
                                  <th scope="col" className="px-3 py-2 font-medium">
                                    IP address
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border">
                                {item.links.map((link) => (
                                  <tr key={link.id}>
                                    <td className="px-3 py-2 whitespace-nowrap">
                                      {formatDateTime(link.created_at)}
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap">
                                      {formatDateTime(link.expires_at)}
                                    </td>
                                    <td className="px-3 py-2">
                                      <LinkStatusBadge
                                        expiresAt={link.expires_at}
                                        revokedAt={link.revoked_at}
                                      />
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                                      {formatDateTime(link.downloaded_at ?? link.last_used_at)}
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                                      {link.downloaded_ip ?? '—'}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Audit history</CardTitle>
          <CardDescription>
            Sensitive admin actions for this order and its purchase.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {audits.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No audit entries for this order or purchase yet.
            </p>
          ) : (
            <ul className="space-y-3">
              {audits.map((audit) => (
                <li
                  key={audit.id}
                  className="rounded-lg border border-border p-3 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {audit.action.replaceAll('_', ' ')}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(audit.created_at)}
                    </p>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {audit.entity_type} · {audit.entity_id}
                  </p>
                  {Object.keys(audit.metadata).length > 0 && (
                    <pre className="mt-2 overflow-x-auto rounded bg-muted/60 p-2 text-xs text-muted-foreground">
                      {JSON.stringify(audit.metadata, null, 2)}
                    </pre>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
