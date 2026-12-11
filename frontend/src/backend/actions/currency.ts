'use server';

import { revalidatePath } from 'next/cache';
import { cookies, headers } from 'next/headers';

import {
  allowedCurrenciesForCountry,
  CURRENCY_COOKIE,
  CURRENCY_COOKIE_MAX_AGE_SECONDS,
  detectRequestCountry,
  parseStoreCurrency,
} from '@/backend/currency/resolver';

export async function setStoreCurrencyAction(formData: FormData): Promise<void> {
  const value = formData.get('currency');
  const currency = parseStoreCurrency(
    typeof value === 'string' ? value : null,
  );

  if (!currency) {
    return;
  }

  // Server-side geo gate: a known non-PK visitor can never switch into PKR
  // checkout (Pakistan-only pricing and manual payment route).
  const country = detectRequestCountry(await headers());

  if (!allowedCurrenciesForCountry(country).includes(currency)) {
    return;
  }

  const cookieStore = await cookies();

  cookieStore.set(CURRENCY_COOKIE, currency, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: CURRENCY_COOKIE_MAX_AGE_SECONDS,
    secure: process.env.NODE_ENV === 'production',
  });

  revalidatePath('/', 'layout');
}
