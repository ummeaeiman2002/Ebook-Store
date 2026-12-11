import type { StoreCurrency } from "@/types/domain";

export type BundlePriceFields = {
  price_pkr: number;
  price_usd_cents: number | null;
};

export type BundlePartPriceFields = {
  price_pkr: number;
  price_usd_cents: number | null;
};

export type BundleSavings = {
  /** Sum of the parts' regular prices, in the currency unit. */
  sum: number;
  /** sum - bundle price (positive when the bundle is cheaper). */
  savings: number;
  /** Whole percent saved versus the sum of regular prices. */
  percent: number;
};

export type BundleSavingsResult = {
  pkr: BundleSavings;
  /** Null unless the bundle has a USD price and every part does too. */
  usd: BundleSavings | null;
};

function savingsFor(sum: number, bundlePrice: number): BundleSavings {
  const savings = sum - bundlePrice;
  const percent = sum > 0 ? Math.round((savings / sum) * 100) : 0;
  return { sum, savings, percent };
}

/**
 * Savings versus the sum of the parts' regular prices. Pre-order
 * prices are ignored here: the bundle saving is measured against what
 * the ebooks cost bought separately at their regular prices.
 */
export function computeBundleSavings(
  bundle: BundlePriceFields,
  parts: BundlePartPriceFields[],
): BundleSavingsResult {
  const pkrSum = parts.reduce((total, part) => total + part.price_pkr, 0);

  let usd: BundleSavings | null = null;
  if (
    bundle.price_usd_cents !== null &&
    parts.length > 0 &&
    parts.every((part) => part.price_usd_cents !== null)
  ) {
    const usdSum = parts.reduce(
      (total, part) => total + (part.price_usd_cents ?? 0),
      0,
    );
    usd = savingsFor(usdSum, bundle.price_usd_cents);
  }

  return { pkr: savingsFor(pkrSum, bundle.price_pkr), usd };
}

export type BundlePricingIssue =
  | "too-few-ebooks"
  | "pkr-not-below-sum"
  | "usd-not-below-sum";

/**
 * Bundle pricing rules: at least two ebooks, and the bundle price
 * strictly below the sum of the parts in each currency where prices
 * are set. The USD rule applies only when the bundle has a USD price
 * and every part has one.
 */
export function validateBundlePricing(
  bundle: BundlePriceFields,
  parts: BundlePartPriceFields[],
): BundlePricingIssue[] {
  const issues: BundlePricingIssue[] = [];

  if (parts.length < 2) {
    issues.push("too-few-ebooks");
    return issues;
  }

  const savings = computeBundleSavings(bundle, parts);

  if (savings.pkr.savings <= 0) {
    issues.push("pkr-not-below-sum");
  }

  if (savings.usd !== null && savings.usd.savings <= 0) {
    issues.push("usd-not-below-sum");
  }

  return issues;
}

export function bundlePricingIssueMessage(issue: BundlePricingIssue): string {
  switch (issue) {
    case "too-few-ebooks":
      return "Choose at least two ebooks for the bundle.";
    case "pkr-not-below-sum":
      return "Bundle PKR price must be lower than the total PKR price of the selected ebooks.";
    case "usd-not-below-sum":
      return "Bundle USD price must be lower than the total USD price of the selected ebooks.";
  }
}

export type ResolvedBundlePrice = {
  currency: StoreCurrency;
  /** Amount in the stored unit: whole rupees for PKR, cents for USD. */
  amount: number;
  /** Sum of the parts' regular prices in the same currency. */
  sumAmount: number;
  /** Whole percent saved versus buying the parts separately. */
  savingsPercent: number;
};

/**
 * Resolves the price a bundle can actually be purchased in for the
 * requested currency. Bundles without a USD price are PKR-only.
 */
export function resolveBundlePrice(
  bundle: BundlePriceFields,
  parts: BundlePartPriceFields[],
  currency: StoreCurrency,
): ResolvedBundlePrice {
  const savings = computeBundleSavings(bundle, parts);

  if (currency === "USD" && bundle.price_usd_cents !== null && savings.usd) {
    return {
      currency: "USD",
      amount: bundle.price_usd_cents,
      sumAmount: savings.usd.sum,
      savingsPercent: savings.usd.percent,
    };
  }

  if (currency === "USD" && bundle.price_usd_cents !== null) {
    // Some part has no USD price, so no honest USD sum exists; still
    // sell at the bundle USD price with the PKR saving hidden.
    return {
      currency: "USD",
      amount: bundle.price_usd_cents,
      sumAmount: bundle.price_usd_cents,
      savingsPercent: 0,
    };
  }

  return {
    currency: "PKR",
    amount: bundle.price_pkr,
    sumAmount: savings.pkr.sum,
    savingsPercent: savings.pkr.percent,
  };
}
