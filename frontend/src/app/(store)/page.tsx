import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  BookOpenCheck,
  Download,
  FileCheck2,
  LockKeyhole,
  ShieldCheck,
  TimerReset,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { isCardPaymentsEffectivelyEnabled } from "@/backend/settings/service";

// Card wording follows the admin toggle; never prerender.
export const dynamic = "force-dynamic";

const highlights = [
  {
    icon: ShieldCheck,
    title: "Verified payments",
    description:
      "Orders stay pending until payment is confirmed, so access is only granted after an authoritative payment check.",
  },
  {
    icon: FileCheck2,
    title: "Personalized copy",
    description:
      "Confirmed purchases are prepared with a buyer-specific watermark after explicit acknowledgement.",
  },
  {
    icon: TimerReset,
    title: "Short-lived downloads",
    description:
      "Download access uses private, expiring links instead of permanent public file URLs.",
  },
];

const steps = [
  {
    icon: BookOpenCheck,
    title: "Choose an ebook",
    description: "Browse the catalog and open the ebook you want to buy.",
  },
  {
    icon: LockKeyhole,
    title: "Complete payment",
    description:
      "Create an order, then complete payment through the store's checkout.",
  },
  {
    icon: Download,
    title: "Download after confirmation",
    description:
      "Once payment is confirmed, your personalized copy is prepared and you download it with one tap.",
  },
];

export default async function StoreHomePage() {
  return (
    <main id="main-content">
      <section className="relative overflow-hidden border-b border-border/70">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,var(--color-accent),transparent_65%)]"
        />
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:py-24">
          <div className="space-y-6">
            <Image
              src="/logo-primary.png"
              alt="Huma Qureshi Ebooks"
              width={440}
              height={165}
              className="h-auto w-full max-w-md rounded-xl"
              priority
            />
            <Badge variant="secondary" className="gap-1.5">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              Huma Qureshi Ebooks
            </Badge>
            <div className="space-y-4">
              <h1 className="max-w-2xl text-balance font-serif text-4xl font-bold tracking-tight sm:text-5xl">
                Urdu novels, now as ebooks.
              </h1>
              <p className="max-w-xl text-pretty text-base text-muted-foreground sm:text-lg">
                Buy Huma Qureshi&apos;s complete Urdu novels as ebooks. Pay{" "}
                {(await isCardPaymentsEffectivelyEnabled())
                  ? "securely by card or JazzCash"
                  : "by JazzCash, Easypaisa, or bank transfer"}{" "}
                and receive your own personalized
                PDF, watermarked with your mobile number and email, right
                after payment is
                confirmed.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button
                size="lg"
                className="bg-[#c9a227] font-semibold text-[#0e3b2e] hover:bg-[#b8941f]"
                render={<Link href="/ebooks" />}
              >
                Browse ebooks
                <ArrowRight aria-hidden="true" />
              </Button>
              <Button
                size="lg"
                variant="outline"
                render={<Link href="/terms" />}
              >
                How it works
              </Button>
            </div>
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <LockKeyhole className="size-3.5" aria-hidden="true" />
              Private files, verified payments, and secure one-time downloads.
            </p>
          </div>

          <Card className="shadow-soft">
            <CardHeader>
              <CardTitle>What to expect</CardTitle>
              <CardDescription>
                A transparent purchase flow from order to download.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {steps.map((step, index) => {
                const Icon = step.icon;
                return (
                  <div key={step.title} className="flex gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <div className="space-y-1">
                      <p className="text-sm font-medium">
                        {index + 1}. {step.title}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {step.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
        <div className="space-y-2">
          <h2 className="font-serif text-2xl font-bold tracking-tight">
            Built around buyer privacy
          </h2>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Payment confirmation, watermarking, and download access are handled
            with clear safeguards instead of shortcuts.
          </p>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {highlights.map((highlight) => {
            const Icon = highlight.icon;
            return (
              <Card key={highlight.title}>
                <CardHeader>
                  <span className="mb-2 flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  <CardTitle>{highlight.title}</CardTitle>
                  <CardDescription>{highlight.description}</CardDescription>
                </CardHeader>
              </Card>
            );
          })}
        </div>

        <Separator className="my-12" />

        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold tracking-tight">
              Ready to find your next read?
            </h2>
            <p className="text-sm text-muted-foreground">
              The catalog is the best place to start.
            </p>
          </div>
          <Button render={<Link href="/ebooks" />}>
            View the catalog
            <ArrowRight aria-hidden="true" />
          </Button>
        </div>
      </section>
    </main>
  );
}
