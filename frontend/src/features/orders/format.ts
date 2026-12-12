import { formatStorePrice } from "@/features/ebooks/format";
import type { StoreCurrency } from "@/types/domain";

export type OrderAmountFields = {
  amount_pkr: number | null;
  amount_usd_cents: number | null;
  currency: string;
};

/** Amount the order will be charged in, or null for a corrupted snapshot. */
export function orderChargeAmount(
  order: OrderAmountFields,
): { currency: StoreCurrency; amount: number } | null {
  const currency: StoreCurrency | null =
    order.currency === "USD" || order.currency === "PKR"
      ? order.currency
      : null;

  if (!currency) {
    return null;
  }

  const amount =
    currency === "USD" ? order.amount_usd_cents : order.amount_pkr;

  if (amount === null || amount === undefined) {
    return null;
  }

  return { currency, amount };
}

export function formatOrderAmount(order: OrderAmountFields): string {
  const charge = orderChargeAmount(order);

  if (!charge) {
    return "—";
  }

  return formatStorePrice(charge.currency, charge.amount);
}

/** Total-row label that matches the order state (never "paid" early). */
export function orderTotalLabel(status: string): string {
  switch (status) {
    case "paid":
      return "Total paid";
    case "refunded":
      return "Total refunded";
    case "pending_payment":
      return "Total due";
    default:
      return "Order total";
  }
}

const karachiDateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Karachi",
});

/** "12 December 2026, 9:15 pm (Pakistan time)" — store-local time. */
export function formatKarachiDateTime(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }

  return `${karachiDateTimeFormatter.format(date)} (Pakistan time)`;
}
