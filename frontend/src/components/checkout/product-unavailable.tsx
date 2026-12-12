import Link from "next/link";
import { AlertCircle } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

type ProductUnavailableProps = {
  title: string;
  description: string;
};

/**
 * Shown instead of a checkout CTA/form when the buyer cannot buy this
 * product right now (PKR-only product viewed from outside Pakistan,
 * or a bundle with an ebook that is no longer published). Rendering
 * the form anyway would only fail at order creation.
 */
export function ProductUnavailable({
  title,
  description,
}: ProductUnavailableProps) {
  return (
    <div className="space-y-4">
      <Alert>
        <AlertCircle aria-hidden="true" />
        <AlertTitle>{title}</AlertTitle>
        <AlertDescription>{description}</AlertDescription>
      </Alert>
      <Button
        variant="outline"
        className="min-h-10"
        render={<Link href="/ebooks" />}
      >
        Browse other ebooks
      </Button>
    </div>
  );
}

export const PKR_ONLY_UNAVAILABLE = {
  title: "Not available in your country yet",
  description:
    "This title is currently sold in Pakistan (PKR) only, so it cannot be bought from your country yet. Please check back later, or contact support if you need help.",
} as const;

export const BUNDLE_UNAVAILABLE = {
  title: "This bundle is temporarily unavailable",
  description:
    "One of the ebooks in this bundle is not available right now, so the bundle cannot be purchased until it is fixed. Please check back later, or contact support if you need help.",
} as const;
