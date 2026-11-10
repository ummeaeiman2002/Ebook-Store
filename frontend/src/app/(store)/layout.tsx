import { CurrencySwitcher } from "@/components/layout/currency-switcher";
import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { resolveStoreCurrency } from "@/backend/currency/resolver";

export default async function StoreLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { currency } = await resolveStoreCurrency();

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader actions={<CurrencySwitcher current={currency} />} />
      <div className="flex-1">{children}</div>
      <SiteFooter />
    </div>
  );
}
