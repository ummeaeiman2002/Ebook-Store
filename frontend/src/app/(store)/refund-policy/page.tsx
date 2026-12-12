import type { Metadata } from "next";
import Link from "next/link";

import { isCardPaymentsEffectivelyEnabled } from "@/backend/settings/service";

// Card wording follows the admin toggle; never prerender.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Refund Policy",
  description:
    "Refund rules for digital ebooks bought from Huma Qureshi Ebooks.",
};

function buildSections(cardEnabled: boolean) {
  return [
  {
    title: "Digital products",
    body: [
      "All products in this store are digital ebooks delivered as personalized PDF files. There is no physical shipment.",
      "Because a delivered ebook cannot be returned, refunds are limited to the cases below. Please read the free sample, where available, before you buy.",
    ],
  },
  {
    title: "When a refund is given",
    body: [
      "A refund is given only if the file you received is defective or unreadable and we cannot provide a working copy.",
      "A refund is given only if you received the wrong ebook and we cannot deliver the correct one.",
      "A refund is given only if your paid order was never delivered and we cannot fix the delivery.",
      "Pre-orders can be refunded any time before the release date shown on the ebook page. After release, the normal digital product rules apply.",
    ],
  },
  {
    title: "When a refund is not given",
    body: [
      "No refund is given after the ebook has been downloaded, except for a defective file, the wrong file, or non-delivery as described above.",
      "No refund is given for change of mind, buying the same ebook twice by mistake after downloading both copies, or not liking the story. If you paid twice for the same order by error, contact us and we will help.",
      "Sharing your personalized copy with others breaks our terms. Orders involved in sharing or piracy are not refundable and access may be revoked.",
    ],
  },
  {
    title: "Wrong amount payments",
    body: [
      "Each order must be paid with the exact amount and currency shown on the order page, using the payment method shown for your country. Payments sent in a different currency, for a different amount, or through someone else in another country cannot be accepted for that order.",
      "An order paid with the wrong amount may be cancelled and the ebook will not be issued. The amount sent will be returned to the same account or wallet it was paid from, minus any bank fees. Please allow a few working days for the return.",
      "If you still want the ebook, place a new order and send the correct amount. Repeated wrong-amount payments may be blocked.",
    ],
  },
  {
    title: "Problems with your ebook",
    body: [
      "If your ebook file is defective, the wrong ebook was delivered, or your paid order was never delivered, email humaqureshinovels@gmail.com with your order number and a short description of the problem. Your order number is in your email receipt and on your order page. Completed purchases cannot be cancelled by the buyer.",
      "We reply as soon as we can and may first try to fix the problem, for example by issuing a fresh download from your library.",
    ],
  },
  {
    title: "How refunds are paid",
    body: [
      ...(cardEnabled
        ? [
            "Card payments are processed by Polar, our Merchant of Record. Approved card refunds are returned by Polar to the original payment method. Taxes collected by Polar are handled by Polar as part of the refund.",
          ]
        : []),
      "JazzCash, Easypaisa, and bank transfer payments are verified manually by the store owner. Approved refunds for these payments are sent back to the same account or wallet number you paid from, minus any bank fees.",
      "When a refund is completed, access to the ebook is revoked and downloads stop working.",
    ],
  },
  {
    title: "Chargebacks",
    body: [
      "Please contact us before opening a chargeback or payment dispute. Most problems, such as a failed download, can be fixed quickly from your library.",
      "If a chargeback is opened, access to the ebook may be suspended while the dispute is reviewed.",
    ],
  },
];
}

export default async function RefundPolicyPage() {
  const sections = buildSections((await isCardPaymentsEffectivelyEnabled()));
  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-3xl space-y-8 px-4 py-12 sm:px-6"
    >
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Refund Policy
        </h1>
        <p className="text-sm text-muted-foreground">
          Refund rules for digital ebooks. Last updated 12 December 2026.
        </p>
      </div>

      <div className="space-y-8">
        {sections.map((section) => (
          <section key={section.title} className="space-y-3">
            <h2 className="text-lg font-semibold tracking-tight">
              {section.title}
            </h2>
            {section.body.map((paragraph) => (
              <p
                key={paragraph}
                className="text-sm leading-6 text-muted-foreground"
              >
                {paragraph}
              </p>
            ))}
          </section>
        ))}

        <p className="text-sm text-muted-foreground">
          See also our{" "}
          <Link
            href="/terms"
            className="font-medium text-foreground underline underline-offset-4"
          >
            terms of service
          </Link>{" "}
          and{" "}
          <Link
            href="/contact"
            className="font-medium text-foreground underline underline-offset-4"
          >
            contact page
          </Link>
          .
        </p>
      </div>
    </main>
  );
}
