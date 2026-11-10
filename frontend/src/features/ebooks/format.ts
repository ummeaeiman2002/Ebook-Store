import type { StoreCurrency } from "@/types/domain";

const pkrFormatter = new Intl.NumberFormat("en-PK", {
  style: "currency",
  currency: "PKR",
  maximumFractionDigits: 0,
});

const usdFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

const dateFormatter = new Intl.DateTimeFormat("en-PK", {
  dateStyle: "medium",
});

export function formatPkr(amount: number): string {
  return pkrFormatter.format(amount);
}

export function formatUsdCents(cents: number): string {
  return usdFormatter.format(cents / 100);
}

/**
 * Formats an amount in the unit the store stores for that currency:
 * PKR amounts are whole rupees, USD amounts are cents.
 */
export function formatStorePrice(currency: StoreCurrency, amount: number): string {
  return currency === "USD" ? formatUsdCents(amount) : formatPkr(amount);
}

export function formatDate(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }

  return dateFormatter.format(date);
}
