import Link from "next/link";
import { LockKeyhole } from "lucide-react";

/**
 * Short trust note shown near buy buttons. Card wording for USD /
 * Polar checkout, manual-verification wording for PKR checkout.
 */
export function SecurePaymentNote({
  currency,
}: {
  currency: "PKR" | "USD";
}) {
  return (
    <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
      <LockKeyhole className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>
        {currency === "USD" ? (
          <>
            Secure payment by Polar. Your card details never touch our
            store.
          </>
        ) : (
          <>
            JazzCash and Easypaisa payments are verified manually. Your
            ebook unlocks after approval.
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
