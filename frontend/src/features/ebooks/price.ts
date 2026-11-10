import type { StoreCurrency } from "@/types/domain";

export type EbookPriceFields = {
  price_pkr: number;
  price_usd_cents: number | null;
};

export type ResolvedEbookPrice = {
  currency: StoreCurrency;
  /**
   * Amount in the unit the store stores for this currency:
   * whole rupees for PKR, cents for USD.
   */
  amount: number;
};

/**
 * Resolves the price an ebook can actually be purchased in for the requested
 * currency. Ebooks without a USD price are PKR-only.
 */
export function resolveEbookPrice(
  ebook: EbookPriceFields,
  currency: StoreCurrency,
): ResolvedEbookPrice {
  if (currency === "USD" && ebook.price_usd_cents !== null) {
    return { currency: "USD", amount: ebook.price_usd_cents };
  }

  return { currency: "PKR", amount: ebook.price_pkr };
}

export function isEbookPurchasableInCurrency(
  ebook: EbookPriceFields,
  currency: StoreCurrency,
): boolean {
  return currency === "PKR" || ebook.price_usd_cents !== null;
}
