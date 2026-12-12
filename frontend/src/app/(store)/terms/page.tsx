import type { Metadata } from "next";
import Link from "next/link";

import { isCardPaymentsEffectivelyEnabled } from "@/backend/settings/service";

// Card wording follows the admin toggle; never prerender.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Terms for buying and downloading ebooks from Huma Qureshi Ebooks.",
};

function buildSections(cardEnabled: boolean) {
  return [
  {
    title: "About this store",
    body: [
      "Huma Qureshi Ebooks sells digital ebooks written by Huma Qureshi. By placing an order you agree to these terms.",
      "All products are digital PDF ebooks. No physical item is shipped.",
    ],
  },
  {
    title: "Digital products and licence",
    body: [
      "Your purchase grants you a personal, non-transferable licence to read and store your personalized copy for your own use.",
      "You may not resell, redistribute, publish, upload, or share the file, and you may not remove or alter watermarks, licence pages, or warning notices.",
    ],
  },
  {
    title: "Prices, currency, and discount codes",
    body: [
      cardEnabled
        ? "Prices are checked on the server when your order is created. Buyers in Pakistan see PKR prices. Buyers outside Pakistan see USD prices and pay by card."
        : "Prices are checked on the server when your order is created. Buyers in Pakistan see PKR prices. Buyers outside Pakistan see USD prices and pay by international bank transfer.",
      "Discount codes, where offered, apply at checkout under the conditions shown with the code, such as an expiry date or a limited number of uses. A code cannot be added after payment.",
      "Pre-order prices apply only until the release date. After release, the regular price applies to new orders.",
    ],
  },
  ...(cardEnabled
    ? [
        {
          title: "Card payments through Polar",
          body: [
            "Card payments are processed by Polar, which acts as the Merchant of Record for those sales. Polar handles the payment, applicable taxes, and card refunds.",
            "Your card details are entered on Polar's secure checkout. They never touch our store, and we never see or store your full card number.",
            "Your ebook unlocks after Polar confirms the payment to our store.",
          ],
        },
      ]
    : [
        {
          title: "International bank transfer (USD)",
          body: [
            "Buyers outside Pakistan pay the USD price by bank transfer to the account shown on the order page, then upload a payment screenshot with the transaction number. Bank fees are paid by the sender, so please send the full amount.",
            "These payments are verified manually by the store owner. Your ebook unlocks only after approval. Submitting a screenshot does not by itself confirm payment.",
            "Each order must be paid in its own currency. A payment sent in a different currency, or through someone else in another country, cannot be accepted for that order.",
          ],
        },
      ]),
  {
    title: "JazzCash, Easypaisa, and bank transfer",
    body: [
      "Buyers in Pakistan may pay by JazzCash, Easypaisa, or bank transfer where offered. You send the payment from your own app and upload a payment screenshot with the transaction number.",
      "These payments are verified manually by the store owner. Your ebook unlocks only after approval. Submitting a screenshot does not by itself confirm payment.",
      "Keep your transaction number until your order is approved.",
    ],
  },
  {
    title: "Pre-orders",
    body: [
      "A pre-order is paid now and delivered on the release date shown on the ebook page. Until that date, the ebook cannot be unlocked or downloaded.",
      "If a release date changes, your order page and library will show the new date. Pre-orders can be refunded before release under our refund policy.",
    ],
  },
  {
    title: "Watermarking and consent",
    body: [
      "Every copy is personalized. Before your PDF is generated, you confirm your email address and mobile number and acknowledge the watermark notice.",
      "Your email address and mobile number are printed on every page, together with a licence page and a warning footer. This identifies your copy and helps deter unauthorized sharing.",
    ],
  },
  {
    title: "Delivery, downloads, and your library",
    body: [
      "Delivery happens on the store, not by email. After payment, open your order page and tap Unlock Your Ebook to get your personalized PDF.",
      "Downloads work once and expire after 10 minutes. There is no download link to copy or share. If a download expires or was already used, sign in to My Library with your checkout email to unlock it again.",
      "We also email you a receipt with your order number. The receipt does not contain a download link.",
    ],
  },
  {
    title: "Bundles",
    body: [
      "A bundle contains several ebooks at one price. Each ebook in the bundle unlocks on its own release date and is downloaded separately.",
    ],
  },
  {
    title: "Refunds",
    body: [
      "Refunds follow our refund policy. In short: no refund after download except for a defective file, the wrong file, or non-delivery; pre-orders are refundable before release.",
      "When a refund is completed, access to the ebook is revoked and downloads stop working.",
    ],
  },
  {
    title: "Reviews",
    body: [
      "Only buyers with a paid order can review an ebook. Reviews are checked before they appear on the store. Please keep reviews honest and respectful.",
    ],
  },
  {
    title: "Acceptable use",
    body: [
      "Do not attempt to bypass payment, access another buyer's order or files, share your personalized copy, or interfere with the store's security controls.",
      "Abuse may result in access being blocked, orders being cancelled, and, where needed, a report to the payment provider or authorities.",
    ],
  },
  {
    title: "Availability and changes",
    body: [
      "The store may be unavailable during maintenance or provider outages. These terms may be updated; the current version is always shown on this page.",
    ],
  },
  {
    title: "Contact",
    body: [
      "For order help, email humaqureshinovels@gmail.com with your order number, or use the contact page.",
    ],
  },
];
}

export default async function TermsPage() {
  const sections = buildSections((await isCardPaymentsEffectivelyEnabled()));
  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-3xl space-y-8 px-4 py-12 sm:px-6"
    >
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Terms of Service
        </h1>
        <p className="text-sm text-muted-foreground">
          Terms for buying and downloading ebooks. Last updated 12 December
          2026.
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
            href="/refund-policy"
            className="font-medium text-foreground underline underline-offset-4"
          >
            refund policy
          </Link>
          ,{" "}
          <Link
            href="/privacy"
            className="font-medium text-foreground underline underline-offset-4"
          >
            privacy policy
          </Link>
          , and{" "}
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
