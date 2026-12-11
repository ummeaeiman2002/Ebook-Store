import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy",
  description:
    "How the ebook store collects, uses, and protects buyer information.",
};

const sections = [
  {
    title: "What we collect",
    body: [
      "When you create an order, we collect your name, email address, and mobile number. These details are used to identify your order; your mobile number and email address are used to prepare your personalized, watermarked PDF.",
      "We also record order, purchase, and download-link metadata such as order numbers, timestamps, PDF status, and link expiry. We do not store raw download tokens; only a one-way hash is kept.",
    ],
  },
  {
    title: "How we use it",
    body: [
      "Your information is used to process orders, confirm payment through the automated gateway when it is enabled, generate your personalized copy, provide support, and protect the store from abuse.",
      "Download links are short-lived and private. Your mobile number and email address are printed on every page of your personalized copy after you acknowledge the watermark notice.",
    ],
  },
  {
    title: "Storage and security",
    body: [
      "Data and private files are stored with our managed database and storage provider (Supabase). Row Level Security restricts access, private buckets are used for original and personalized PDFs, and administrative actions are audit logged.",
      "No system is perfectly secure. Please use accurate contact details and contact the store owner if you believe your order or download link has been compromised.",
    ],
  },
  {
    title: "Sharing",
    body: [
      "We do not sell buyer data. Information is shared only with service providers needed to run the store, such as hosting, database, storage, and payment providers, or where required by law.",
      "Payment card or wallet details are handled by the payment provider once an automated gateway is enabled. The store does not receive or store full payment credentials.",
    ],
  },
  {
    title: "Retention and your choices",
    body: [
      "Order, purchase, and audit records may be retained for accounting, security, and dispute-resolution purposes. Download-link records expire quickly.",
      "You can contact the store owner to request access, correction, or deletion of your buyer information, subject to legal and operational requirements.",
    ],
  },
  {
    title: "Cookies",
    body: [
      "The storefront does not use advertising or analytics cookies. Administrative sessions use secure authentication cookies managed by Supabase Auth.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-3xl space-y-8 px-4 py-12 sm:px-6"
    >
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Privacy</h1>
        <p className="text-sm text-muted-foreground">
          How buyer information is handled. Last updated 3 November 2026.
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

        <section className="space-y-3">
          <h2 className="text-lg font-semibold tracking-tight">Contact</h2>
          <p className="text-sm leading-6 text-muted-foreground">
            Contact the store owner using the support details provided with
            your order confirmation for privacy questions or data requests.
          </p>
        </section>
      </div>
    </main>
  );
}
