"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const navigation = [
  { href: "/", label: "Home" },
  { href: "/ebooks", label: "Ebooks" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
];

function isActivePath(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

export function SiteHeader({ actions }: { actions?: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-border/80 bg-background/85 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 rounded-lg font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          aria-label="Ebook Store home"
        >
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <BookOpen className="size-5" aria-hidden="true" />
          </span>
          <span className="text-base">Ebook Store</span>
        </Link>

        <nav aria-label="Main navigation" className="hidden items-center gap-1 md:flex">
          {navigation.map((item) => {
            const active = isActivePath(pathname, item.href);

            return (
              <Button
                key={item.href}
                variant={active ? "secondary" : "ghost"}
                size="sm"
                aria-current={active ? "page" : undefined}
                render={<Link href={item.href} />}
              >
                {item.label}
              </Button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          {actions}
          <Button
            variant="outline"
            size="sm"
            className="hidden lg:inline-flex"
            render={<Link href="/privacy" />}
          >
            <ShieldCheck aria-hidden="true" />
            Buyer protections
          </Button>
          <Button size="sm" render={<Link href="/ebooks" />}>
            Browse ebooks
          </Button>
        </div>
      </div>

      <nav
        aria-label="Mobile navigation"
        className="flex items-center gap-1 overflow-x-auto border-t border-border/60 px-4 py-2 md:hidden"
      >
        {navigation.map((item) => {
          const active = isActivePath(pathname, item.href);

          return (
            <Button
              key={item.href}
              variant={active ? "secondary" : "ghost"}
              size="sm"
              className={cn("shrink-0")}
              aria-current={active ? "page" : undefined}
              render={<Link href={item.href} />}
            >
              {item.label}
            </Button>
          );
        })}
      </nav>
    </header>
  );
}
