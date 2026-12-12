import type { Metadata } from "next";
import Link from "next/link";
import { Mail, MessageCircle } from "lucide-react";

import { getWhatsAppSupportNumber } from "@/backend/config/env";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Contact",
  description:
    "Contact Huma Qureshi Ebooks for order help, payment questions, and refunds.",
};

export default function ContactPage() {
  const whatsapp = getWhatsAppSupportNumber();

  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-3xl space-y-8 px-4 py-12 sm:px-6"
    >
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Contact us</h1>
        <p className="text-sm leading-6 text-muted-foreground">
          Huma Qureshi Ebooks is run directly by the author. For order help,
          payment questions, download problems, or refund requests, contact
          us with your order number and we will help you.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Mail className="size-4" aria-hidden="true" />
              Email support
            </CardTitle>
            <CardDescription>
              Best for refund requests and anything that needs your order
              number.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              render={
                <a href="mailto:humaqureshinovels@gmail.com" />
              }
            >
              humaqureshinovels@gmail.com
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MessageCircle className="size-4" aria-hidden="true" />
              WhatsApp support
            </CardTitle>
            <CardDescription>
              Quick questions about your order or payment approval.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {whatsapp ? (
              <Button
                variant="outline"
                render={
                  <a
                    href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(
                      "Assalam-o-Alaikum, I need help with my ebook order.",
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                  />
                }
              >
                Chat on WhatsApp
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">
                Please use email support. We reply as soon as we can.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight">
          Before you write
        </h2>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
          <li>
            Keep your order number ready. It is in your email receipt and on
            your order page.
          </li>
          <li>
            If your download link expired, sign in to{" "}
            <Link
              href="/library"
              className="font-medium text-foreground underline underline-offset-4"
            >
              My Library
            </Link>{" "}
            to request a fresh one.
          </li>
          <li>
            JazzCash and Easypaisa payments are verified manually, so your
            ebook unlocks after approval, not instantly.
          </li>
          <li>
            For refund rules, see our{" "}
            <Link
              href="/refund-policy"
              className="font-medium text-foreground underline underline-offset-4"
            >
              refund policy
            </Link>
            .
          </li>
        </ul>
      </section>
    </main>
  );
}
