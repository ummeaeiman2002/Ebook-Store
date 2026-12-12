import Link from "next/link";
import { LockKeyhole } from "lucide-react";

import { isCardPaymentsEffectivelyEnabled } from "@/backend/settings/service";

/**
 * Short trust note shown near buy buttons. Wording follows the live
 * payment routes: card wording only when the card switch is on;
 * manual-verification wording otherwise (JazzCash/Easypaisa/bank in
 * Pakistan, bank remittance abroad).
 */
export async function SecurePaymentNote({
  currency,
}: {
  currency: "PKR" | "USD";
}) {
  const cardEnabled = await isCardPaymentsEffectivelyEnabled();

  return (
    <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
      <LockKeyhole className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>
        {currency === "USD" && cardEnabled ? (
          <>
            Secure payment by Polar. Your card details never touch our
            store.
          </>
        ) : currency === "USD" ? (
          <>
            Pay by bank transfer and upload your payment screenshot. Your
            ebook unlocks after we check it, usually within a few hours.
          </>
        ) : (
          <>
            JazzCash, Easypaisa and bank transfer payments are verified
            manually. Your ebook unlocks after approval.
          </>
        )}{" "}
        See our{" "}
        <Link
          href="/refund-policy"
          className="font-medium text-foreground underline underline-offset-4"
        >
          refund policy
        </Link>
        .
      </span>
    </p>
  );
}
