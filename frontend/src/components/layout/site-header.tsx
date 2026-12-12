"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const navigation = [
  { href: "/", label: "Home" },
  { href: "/ebooks", label: "Ebooks" },
  { href: "/library", label: "My Library" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
];

function isActivePath(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

export function SiteHeader({ actions }: { actions?: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b-2 border-b-[#c9a227] bg-card/90 backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6">
        <Link
          href="/"
          className="flex shrink-0 items-center gap-2 rounded-lg font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          aria-label="Huma Qureshi Ebooks home"
        >
          <Image
            src="/logo-mark.png"
            alt=""
            width={40}
            height={40}
            className="size-10 rounded-full"
            priority
          />
          <span className="leading-tight">
            <span className="block font-serif text-base font-bold">
              Huma Qureshi
            </span>
            <span className="block text-[0.65rem] font-semibold tracking-[0.3em] text-primary">
              EBOOKS
            </span>
          </span>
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
          {/* Hidden on small screens: the mobile nav below already
              links to /ebooks, and logo + currency switcher + this
              CTA overflow a ~320px viewport. */}
          <Button
            size="sm"
            className="hidden sm:inline-flex"
            render={<Link href="/ebooks" />}
          >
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
