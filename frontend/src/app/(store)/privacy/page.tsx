import type { Metadata } from "next";
import Link from "next/link";

import { isCardPaymentsEffectivelyEnabled } from "@/backend/settings/service";

// Card wording follows the admin toggle; never prerender.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "How Huma Qureshi Ebooks collects, uses, and protects buyer information.",
};

function buildSections(cardEnabled: boolean) {
  return [
  {
    title: "What we collect",
    body: [
      "When you place an order, we collect your name, email address, and mobile number. Your email address and mobile number are printed as a watermark on every page of your personalized PDF, after you confirm them at unlock.",
      "We record order details such as the order number, ebook or bundle bought, amount, currency, payment status, and timestamps. For JazzCash, Easypaisa, or bank transfer orders, we also store the transaction number and payment screenshot you upload, so the store owner can verify your payment.",
      "For security, we record download activity such as when a file was downloaded, the IP address, and the browser type. We do not store raw download tokens; only a one-way hash is kept.",
    ],
  },
  {
    title: cardEnabled
      ? "Payments and card details"
      : "Payments",
    body: [
      ...(cardEnabled
        ? [
            "Card payments are processed by Polar, our Merchant of Record. Your card details are entered on Polar's secure checkout and never touch our store. We do not receive or store your full card number.",
            "Polar shares with us the payment confirmation we need to unlock your order, such as the payment status and amount. Polar handles applicable taxes for card sales.",
          ]
        : [
            "Buyers in Pakistan pay by JazzCash, Easypaisa, or bank transfer in PKR, and buyers outside Pakistan pay by international bank transfer in USD.",
          ]),
      "For JazzCash, Easypaisa, or bank transfer, you pay from your own app. We only see the screenshot and transaction number you submit for verification.",
    ],
  },
  {
    title: "How we use your information",
    body: [
      "We use your information to process your order, verify payment, generate your personalized watermarked copy, send your email receipt, provide your library, answer support requests, and protect the store and our books from piracy and abuse.",
      "If a copy of an ebook is found being shared, the watermark and download records may be used to identify the order it came from.",
      "We do not sell your personal information, and we do not send marketing email unless you ask us to.",
    ],
  },
  {
    title: "Email receipts and library sign-in",
    body: [
      "After payment we email a receipt with your order number to your checkout email. The receipt contains no download link.",
      "My Library uses a sign-in link sent to your email. There is no library password to remember or leak.",
    ],
  },
  {
    title: "Storage and security",
    body: [
      "Store data and private files are held with our managed database and storage provider, Supabase. Original and personalized PDFs and payment screenshots are kept in private storage, access is restricted by database policies, and admin actions are audit logged.",
      "No system is perfectly secure. Keep your order number and email account safe, and contact us if you believe your order has been compromised.",
    ],
  },
  {
    title: "Sharing",
    body: [
      cardEnabled
        ? "Information is shared only with the service providers needed to run the store, such as hosting, database and storage, email delivery, and Polar for card payments, or where required by law."
        : "Information is shared only with the service providers needed to run the store, such as hosting, database and storage, and email delivery, or where required by law.",
    ],
  },
  {
    title: "Retention and your choices",
    body: [
      "Order, payment, and audit records are kept for accounting, security, and dispute purposes. Download links expire within minutes.",
      "You can email humaqureshinovels@gmail.com to request access to, correction of, or deletion of your buyer information, subject to legal and operational requirements. Deleting buyer information may remove your access to purchased ebooks.",
    ],
  },
  {
    title: "Cookies",
    body: [
      "The storefront does not use advertising cookies. Sign-in for My Library and the admin area uses secure authentication cookies.",
    ],
  },
  {
    title: "Contact",
    body: [
      "For privacy questions, email humaqureshinovels@gmail.com or use the contact page.",
    ],
  },
];
}

export default async function PrivacyPage() {
  const sections = buildSections((await isCardPaymentsEffectivelyEnabled()));
  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-3xl space-y-8 px-4 py-12 sm:px-6"
    >
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">
          Privacy Policy
        </h1>
        <p className="text-sm text-muted-foreground">
          How buyer information is handled. Last updated 12 December 2026.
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
          </Link>
          ,{" "}
          <Link
            href="/refund-policy"
            className="font-medium text-foreground underline underline-offset-4"
          >
            refund policy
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
