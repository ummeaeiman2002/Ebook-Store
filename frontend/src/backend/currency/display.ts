import 'server-only';

import { convertUsdCents } from './rates';

/**
 * Mapping of common buyer countries to their local currency for the
 * approximate local-currency price display. Unlisted countries show the
 * USD price directly. This is display-only; charging always stays in USD.
 */
const COUNTRY_CURRENCIES: Readonly<Record<string, string>> = {
  AE: 'AED',
  AU: 'AUD',
  BD: 'BDT',
  BH: 'BHD',
  CA: 'CAD',
  DE: 'EUR',
  EG: 'EGP',
  ES: 'EUR',
  FR: 'EUR',
  GB: 'GBP',
  IE: 'EUR',
  IN: 'INR',
  IT: 'EUR',
  KE: 'KES',
  KW: 'KWD',
  LK: 'LKR',
  MY: 'MYR',
  NL: 'EUR',
  NP: 'NPR',
  NZ: 'NZD',
  OM: 'OMR',
  PK: 'PKR',
  QA: 'QAR',
  SA: 'SAR',
  SG: 'SGD',
  TR: 'TRY',
  US: 'USD',
  ZA: 'ZAR',
};

const formatterCache = new Map<string, Intl.NumberFormat>();

export function localCurrencyForCountry(country: string | null): string | null {
  if (!country) {
    return null;
  }

  return COUNTRY_CURRENCIES[country.toUpperCase()] ?? null;
}

function formatLocalAmount(
  currencyCode: string,
  amount: number,
  zeroFraction: boolean,
): string {
  const key = `${currencyCode}:${zeroFraction}`;

  let formatter = formatterCache.get(key);

  if (!formatter) {
    formatter = new Intl.NumberFormat('en', {
      style: 'currency',
      currency: currencyCode,
      maximumFractionDigits: zeroFraction ? 0 : 2,
    });
    formatterCache.set(key, formatter);
  }

  return formatter.format(amount);
}

/**
 * Display price for an international buyer: the approximate amount in their
 * local currency as the primary price plus the exact USD charge as a note.
 * Returns null when the country is unknown, already USD, or has no rate.
 * Display-only; charging always stays in USD.
 */
export interface LocalPriceDisplay {
  /** Formatted local-currency price, e.g. "£3.94". */
  primary: string;
  /** Exact charge clarification, e.g. "Charged in USD ($5.00)". */
  note: string;
}

export async function buildLocalPriceDisplay(
  usdCents: number,
  country: string | null,
): Promise<LocalPriceDisplay | null> {
  const code = localCurrencyForCountry(country);

  if (!code || code === 'USD') {
    return null;
  }

  const localAmount = await convertUsdCents(usdCents, code);

  if (localAmount === null) {
    return null;
  }

  return {
    primary: formatLocalAmount(code, localAmount, localAmount >= 20),
    note: `Charged in USD (${formatLocalAmount('USD', usdCents / 100, false)})`,
  };
}
