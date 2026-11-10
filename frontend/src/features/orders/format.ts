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
