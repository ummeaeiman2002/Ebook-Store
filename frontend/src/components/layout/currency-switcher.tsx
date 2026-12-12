import { setStoreCurrencyAction } from "@/backend/actions/currency";
import { cn } from "@/lib/utils";
import type { StoreCurrency } from "@/types/domain";

/**
 * Buyer-facing currency switch. Persists a cookie that the server-side
 * resolver honors within the currencies allowed for the visitor's country:
 * PKR checkout is Pakistan-only, so international visitors only ever see
 * USD here. The server action enforces the same gate.
 */
export function CurrencySwitcher({
  current,
  options = ["PKR", "USD"],
}: {
  current: StoreCurrency;
  options?: StoreCurrency[];
}) {
  return (
    <form action={setStoreCurrencyAction} aria-label="Store currency">
      <div className="flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
        {options.map((option) => {
          const active = current === option;

          return (
            <button
              key={option}
              type="submit"
              name="currency"
              value={option}
              aria-pressed={active}
              className={cn(
                "flex min-h-10 min-w-11 items-center justify-center rounded-md px-2.5 py-1 text-xs font-semibold tracking-wide transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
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
