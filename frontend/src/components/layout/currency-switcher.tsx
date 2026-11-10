import { setStoreCurrencyAction } from "@/backend/actions/currency";
import { cn } from "@/lib/utils";
import type { StoreCurrency } from "@/types/domain";

const CURRENCY_OPTIONS: StoreCurrency[] = ["PKR", "USD"];

/**
 * Buyer-facing currency switch. Persists a cookie that the server-side
 * resolver honors; geo is only the initial default, so this stays
 * VPN-proof.
 */
export function CurrencySwitcher({ current }: { current: StoreCurrency }) {
  return (
    <form action={setStoreCurrencyAction} aria-label="Store currency">
      <div className="flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
        {CURRENCY_OPTIONS.map((option) => {
          const active = current === option;

          return (
            <button
              key={option}
              type="submit"
              name="currency"
              value={option}
              aria-pressed={active}
              className={cn(
                "rounded-md px-2 py-1 text-xs font-semibold tracking-wide transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                active
                  ? "bg-secondary text-secondary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option}
            </button>
          );
        })}
      </div>
    </form>
  );
}
