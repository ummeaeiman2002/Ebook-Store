import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  ),
  title: {
    default: "Huma Qureshi Ebooks",
    template: "%s | Huma Qureshi Ebooks",
  },
  description:
    "Buy Huma Qureshi's Urdu novels as ebooks. Secure payments, personalized watermarked PDF downloads, delivered instantly after payment confirmation.",
  keywords: [
    "Urdu novels",
    "Urdu ebooks",
    "Huma Qureshi",
    "romance novels",
    "ebook store",
  ],
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/icon.png", sizes: "512x512" }],
  },
  openGraph: {
    type: "website",
    siteName: "Huma Qureshi Ebooks",
    title: "Huma Qureshi Ebooks",
    description:
      "Urdu novels as ebooks by Huma Qureshi. Secure payments and personalized watermarked downloads.",
    images: [{ url: "/og-image.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Huma Qureshi Ebooks",
    description:
      "Urdu novels as ebooks by Huma Qureshi. Secure payments and personalized watermarked downloads.",
    images: ["/og-image.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-soft focus:ring-3 focus:ring-ring/50"
        >
          Skip to main content
        </a>
        {children}
      </body>
    </html>
  );
}
