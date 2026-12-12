import Image from "next/image";
import Link from "next/link";
import { LockKeyhole, Mail } from "lucide-react";

import { Separator } from "@/components/ui/separator";

const links = [
  { href: "/ebooks", label: "Ebooks" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/refund-policy", label: "Refund Policy" },
  { href: "/contact", label: "Contact" },
  { href: "https://humaqureshinovels.com", label: "Read on the website" },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-border/80 bg-muted/40">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-sm space-y-3">
            <div className="flex items-center gap-2.5 font-semibold">
              <Image
                src="/logo-mark.png"
                alt=""
                width={36}
                height={36}
                className="size-9 rounded-full"
              />
              <span className="leading-tight">
                <span className="block font-serif font-bold">Huma Qureshi</span>
                <span className="block text-[0.6rem] font-semibold tracking-[0.3em] text-primary">
                  EBOOKS
                </span>
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Urdu novels as ebooks, sold directly by the author with secure
              payments and personalized, watermarked downloads.
            </p>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Mail className="size-3.5" aria-hidden="true" />
              <a
                href="mailto:humaqureshinovels@gmail.com"
                className="underline-offset-4 transition-colors hover:text-foreground hover:underline"
              >
                humaqureshinovels@gmail.com
              </a>
            </p>
          </div>

          <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="inline-flex min-h-10 items-center text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </div>

        <Separator className="my-6" />

        <div className="flex flex-col gap-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            &copy; {new Date().getFullYear()} Huma Qureshi Ebooks. All rights
            reserved.
          </p>
          <p className="flex items-center gap-1.5">
            <LockKeyhole className="size-3.5" aria-hidden="true" />
            Private files and secure, expiring download links.
          </p>
        </div>
      </div>
    </footer>
  );
}
