import { CurrencySwitcher } from "@/components/layout/currency-switcher";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { WhatsAppSupportButton } from "@/components/layout/whatsapp-support-button";
import { getWhatsAppSupportNumber } from "@/backend/config/env";
import {
  allowedCurrenciesForCountry,
  resolveStoreCurrency,
} from "@/backend/currency/resolver";

export default async function StoreLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { currency, country } = await resolveStoreCurrency();

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader
        actions={
          <CurrencySwitcher
            current={currency}
            options={allowedCurrenciesForCountry(country)}
          />
        }
      />
      <div className="flex-1">{children}</div>
      <SiteFooter />
      <WhatsAppSupportButton number={getWhatsAppSupportNumber()} />
    </div>
  );
}
