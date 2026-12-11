import type { StoreCurrency } from "@/types/domain";

export type EbookPriceFields = {
  price_pkr: number;
  price_usd_cents: number | null;
  release_at?: string | null;
  preorder_price_pkr?: number | null;
  preorder_price_usd_cents?: number | null;
};

export type ResolvedEbookPrice = {
  currency: StoreCurrency;
  /**
   * Amount in the unit the store stores for this currency:
   * whole rupees for PKR, cents for USD.
   */
  amount: number;
  /** True while the ebook is in its pre-order window. */
  isPreorder: boolean;
  /** Regular (post-release) amount in the same currency, for strikethrough display. */
  regularAmount: number;
  /** ISO release moment while in pre-order, otherwise null. */
  releaseAt: string | null;
};

/**
 * An ebook is in pre-order while its release moment is still ahead.
 * Orders follow the ebook's current release_at, so moving the date in
 * the admin panel moves every pre-order with it.
 */
export function isEbookPreorder(
  ebook: Pick<EbookPriceFields, "release_at">,
  now: Date = new Date(),
): boolean {
  if (!ebook.release_at) {
    return false;
  }

  const release = new Date(ebook.release_at).getTime();
  return Number.isFinite(release) && release > now.getTime();
}

/**
 * Resolves the price an ebook can actually be purchased in for the requested
 * currency. Ebooks without a USD price are PKR-only. During the pre-order
 * window the preorder price applies (falling back to the regular price when
 * no preorder price is set for that currency); at/after release the regular
 * price applies automatically.
 */
export function resolveEbookPrice(
  ebook: EbookPriceFields,
  currency: StoreCurrency,
  now: Date = new Date(),
): ResolvedEbookPrice {
  const preorder = isEbookPreorder(ebook, now);
  const releaseAt = preorder ? (ebook.release_at ?? null) : null;

  if (currency === "USD" && ebook.price_usd_cents !== null) {
    const regular = ebook.price_usd_cents;
    const amount =
      preorder && ebook.preorder_price_usd_cents != null
        ? ebook.preorder_price_usd_cents
        : regular;

    return {
      currency: "USD",
      amount,
      isPreorder: preorder,
      regularAmount: regular,
      releaseAt,
    };
  }

  const regular = ebook.price_pkr;
  const amount =
    preorder && ebook.preorder_price_pkr != null
      ? ebook.preorder_price_pkr
      : regular;

  return {
    currency: "PKR",
    amount,
    isPreorder: preorder,
    regularAmount: regular,
    releaseAt,
  };
}

export function isEbookPurchasableInCurrency(
  ebook: EbookPriceFields,
  currency: StoreCurrency,
): boolean {
  return currency === "PKR" || ebook.price_usd_cents !== null;
}

/** "10 January 2026" style release date for buyer-facing copy. */
export function formatReleaseDate(releaseAt: string): string {
  return new Date(releaseAt).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Karachi",
  });
}
