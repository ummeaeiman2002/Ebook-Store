import Link from "next/link";
import { BookOpen, LockKeyhole } from "lucide-react";

import { Separator } from "@/components/ui/separator";

const links = [
  { href: "/ebooks", label: "Ebooks" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
];

export function SiteFooter() {
  return (
    <footer className="border-t border-border/80 bg-muted/40">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-sm space-y-3">
            <div className="flex items-center gap-2 font-semibold">
              <BookOpen className="size-4 text-primary" aria-hidden="true" />
              <span>Ebook Store</span>
            </div>
            <p className="text-sm text-muted-foreground">
              Direct, secure ebook sales with verified payments and
              personalized, watermarked downloads.
            </p>
          </div>

          <nav aria-label="Footer navigation" className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
              >
                {link.label}
              </Link>
            ))}
          </nav>
        </div>

        <Separator className="my-6" />

        <div className="flex flex-col gap-2 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>&copy; {new Date().getFullYear()} Ebook Store. All rights reserved.</p>
          <p className="flex items-center gap-1.5">
            <LockKeyhole className="size-3.5" aria-hidden="true" />
            Private files and secure, expiring download links.
          </p>
        </div>
      </div>
    </footer>
  );
}
