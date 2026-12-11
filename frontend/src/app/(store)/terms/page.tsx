import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms",
  description: "Terms for buying and downloading ebooks from the store.",
};

const sections = [
  {
    title: "Digital products and licence",
    body: [
      "Ebooks are digital products delivered as personalized PDF files. Your purchase grants you a personal, non-transferable licence to read and store your copy for your own use.",
      "You may not resell, redistribute, publish, or share the file, or remove or alter watermarks and warning notices.",
    ],
  },
  {
    title: "Orders and payment",
    body: [
      "Prices are shown in PKR and are checked on the server when an order is created. An order does not grant access until payment is confirmed by the store's automated payment gateway.",
      "Manual payment submissions are not supported. Orders remain pending until authoritative payment confirmation is received.",
    ],
  },
  {
    title: "Watermarking and consent",
    body: [
      "After payment is confirmed, you must acknowledge a watermark notice before your personalized copy is generated. Your name, mobile number and email address are printed on every page, together with a warning footer.",
      "This helps deter unauthorized sharing. It does not prevent a file that has already been downloaded from being copied.",
    ],
  },
  {
    title: "Delivery and links",
    body: [
      "Delivery uses private, expiring download links. Links are valid for 10 minutes, can be revoked, and are validated on the server for every download.",
      "Expired links cannot be renewed from the order page. Contact the store owner to request a reissue. Reissuing revokes the previous link and is recorded in the audit log.",
    ],
  },
  {
    title: "Refunds and support",
    body: [
      "Because ebooks are digital products, refunds are subject to the store owner's policy and applicable law. Contact the store owner as soon as possible if a file is unavailable or a download link fails.",
      "Do not share your order number publicly; it is used to look up your order.",
    ],
  },
  {
    title: "Acceptable use",
    body: [
      "Do not attempt to bypass payment, access another buyer's order or files, probe private storage, or interfere with the store's security controls. Abuse may result in access being blocked and may be reported.",
    ],
  },
  {
    title: "Availability and changes",
    body: [
      "The store may be unavailable during maintenance or provider outages. These terms may be updated; the current version is always shown on this page.",
    ],
  },
];

export default function TermsPage() {
  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-3xl space-y-8 px-4 py-12 sm:px-6"
    >
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Terms</h1>
        <p className="text-sm text-muted-foreground">
          Terms for buying and downloading ebooks. Last updated 3 November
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
            href="/privacy"
            className="font-medium text-foreground underline underline-offset-4"
          >
            privacy notice
          </Link>
          .
        </p>
      </div>
    </main>
  );
}
