import 'server-only';

import { formatDate, formatStorePrice } from '@/features/ebooks/format';
import type { StoreCurrency } from '@/types/domain';

export type ReceiptItem = {
  title: string;
  /** Release moment when this item is a pre-order, else null. */
  releaseAt: string | null;
};

export type ReceiptData = {
  orderNumber: string;
  buyerName: string;
  /** Bundle name for bundle orders, null for single-ebook orders. */
  bundleName: string | null;
  items: ReceiptItem[];
  currency: StoreCurrency;
  /** Amount in the stored unit: whole rupees for PKR, cents for USD. */
  amount: number;
  paidAt: string;
  /** Store origin without trailing slash, e.g. https://store.example.com */
  appUrl: string;
  /** Effective card state; Polar tax wording only when true. */
  cardEnabled?: boolean;
};

export type ReceiptEmail = {
  subject: string;
  html: string;
  text: string;
};

const STORE_NAME = 'Huma Qureshi Ebooks';
const EMERALD = '#0E3B2E';
const GOLD = '#C9A227';
const CREAM = '#F0F5F2';
const INK = '#1c2b25';
const MUTED = '#4A5D55';

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Builds the order receipt email. The receipt carries the order
 * number, what was bought, the amount paid, and links back to the
 * order page and My Library. It never contains a download link:
 * delivery stays on the store, where the buyer unlocks the ebook.
 */
export function buildReceiptEmail(data: ReceiptData): ReceiptEmail {
  const orderUrl = `${data.appUrl}/orders/${encodeURIComponent(data.orderNumber)}`;
  const libraryUrl = `${data.appUrl}/library`;
  const amountText = formatStorePrice(data.currency, data.amount);
  const paidDateText = formatDate(data.paidAt);
  const productName =
    data.bundleName ??
    data.items[0]?.title ??
    'Your ebook';
  const preorders = data.items.filter((item) => item.releaseAt !== null);

  const subject = `Your receipt from ${STORE_NAME}: order ${data.orderNumber}`;

  const itemLines = data.items.map((item) =>
    item.releaseAt
      ? `${item.title} (pre-order, unlocks on ${formatDate(item.releaseAt)})`
      : item.title,
  );

  const text = [
    `Assalam-o-Alaikum ${data.buyerName},`,
    '',
    `Thank you for your order at ${STORE_NAME}. Your payment is confirmed.`,
    '',
    `Order number: ${data.orderNumber}`,
    data.bundleName ? `Bundle: ${data.bundleName}` : `Ebook: ${productName}`,
    ...(data.bundleName
      ? ['Included ebooks:', ...itemLines.map((line) => `  - ${line}`)]
      : []),
    data.currency === 'USD'
      ? `Ebook price: ${amountText}`
      : `Amount paid: ${amountText}`,
    ...(data.currency === 'USD' && data.cardEnabled === true
      ? [
          'Tax, if applicable, is calculated and handled by Polar (our payment provider) at checkout; the amount above is the ebook price.',
        ]
      : []),
    `Date: ${paidDateText}`,
    ...(preorders.length > 0 && !data.bundleName
      ? [
          `This is a pre-order. Your ebook will unlock on ${formatDate(preorders[0].releaseAt as string)}.`,
        ]
      : []),
    '',
    'To read your ebook, open your order page and tap "Unlock Your Ebook":',
    orderUrl,
    '',
    'You can also find all your ebooks in My Library:',
    libraryUrl,
    '',
    'Please keep this email safe. Your order number is your proof of purchase.',
    '',
    STORE_NAME,
  ].join('\n');

  const itemRows = itemLines
    .map(
      (line) =>
        `<li style="margin:0 0 4px 0;">${escapeHtml(line)}</li>`,
    )
    .join('');

  const html = `<!doctype html>
<html lang="en">
<body style="margin:0;padding:0;background:${CREAM};font-family:Georgia,'Times New Roman',serif;color:${INK};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${CREAM};padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #D8E2DC;border-top:4px solid ${GOLD};border-radius:12px;overflow:hidden;">
          <tr>
            <td style="background:${EMERALD};padding:20px 28px;">
              <p style="margin:0;font-size:22px;color:#ffffff;">${STORE_NAME}</p>
              <p style="margin:4px 0 0 0;font-size:13px;color:${GOLD};letter-spacing:2px;">ORDER RECEIPT</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 12px 0;font-size:16px;">Assalam-o-Alaikum ${escapeHtml(data.buyerName)},</p>
              <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:${MUTED};">
                Thank you for your order. Your payment is confirmed.
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px;line-height:1.7;">
                <tr>
                  <td style="padding:6px 0;color:${MUTED};">Order number</td>
                  <td style="padding:6px 0;text-align:right;font-weight:bold;">${escapeHtml(data.orderNumber)}</td>
                </tr>
                <tr>
                  <td style="padding:6px 0;color:${MUTED};">${data.bundleName ? 'Bundle' : 'Ebook'}</td>
                  <td style="padding:6px 0;text-align:right;font-weight:bold;">${escapeHtml(productName)}</td>
                </tr>
                <tr>
                  <td style="padding:6px 0;color:${MUTED};">${data.currency === 'USD' ? 'Ebook price' : 'Amount paid'}</td>
                  <td style="padding:6px 0;text-align:right;font-weight:bold;">${escapeHtml(amountText)}</td>
                </tr>
                ${
                  data.currency === 'USD' && data.cardEnabled === true
                    ? `<tr><td colspan="2" style="padding:6px 0;font-size:13px;color:${MUTED};">Tax, if applicable, is calculated and handled by Polar (our payment provider) at checkout; the amount above is the ebook price.</td></tr>`
                    : ''
                }
                <tr>
                  <td style="padding:6px 0;color:${MUTED};">Date</td>
                  <td style="padding:6px 0;text-align:right;">${escapeHtml(paidDateText)}</td>
                </tr>
              </table>
              ${
                data.bundleName
                  ? `<p style="margin:16px 0 6px 0;font-size:14px;color:${MUTED};">Included ebooks:</p>
                     <ul style="margin:0;padding-left:20px;font-size:15px;line-height:1.6;">${itemRows}</ul>`
                  : ''
              }
              ${
                preorders.length > 0 && !data.bundleName
                  ? `<p style="margin:16px 0 0 0;padding:12px 16px;background:${CREAM};border-radius:8px;font-size:14px;line-height:1.6;">
                       This is a pre-order. Your ebook will unlock on
                       <strong>${escapeHtml(formatDate(preorders[0].releaseAt as string))}</strong>.
                     </p>`
                  : ''
              }
              <p style="margin:24px 0 8px 0;font-size:15px;line-height:1.6;">
                To read your ebook, open your order page and tap
                <strong>Unlock Your Ebook</strong>.
              </p>
              <p style="margin:16px 0;">
                <a href="${escapeHtml(orderUrl)}" style="display:inline-block;background:${EMERALD};color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:8px;font-size:15px;">Open my order</a>
                <a href="${escapeHtml(libraryUrl)}" style="display:inline-block;margin-left:8px;color:${EMERALD};text-decoration:underline;padding:12px 4px;font-size:15px;">My Library</a>
              </p>
              <p style="margin:20px 0 0 0;font-size:13px;line-height:1.6;color:${MUTED};">
                Please keep this email safe. Your order number is your proof of purchase.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, text };
}
