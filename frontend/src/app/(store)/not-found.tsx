import Link from "next/link";
import { BookOpen, SearchX } from "lucide-react";

import { Button } from "@/components/ui/button";

export default function StoreNotFound() {
  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-[60vh] w-full max-w-xl flex-col items-center justify-center gap-4 px-4 py-16 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <SearchX className="size-6" aria-hidden="true" />
      </span>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          We could not find that page
        </h1>
        <p className="text-sm text-muted-foreground">
          The ebook or page you are looking for may be unpublished, moved, or no
          longer available.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button render={<Link href="/ebooks" />}>
          <BookOpen aria-hidden="true" />
          Browse ebooks
        </Button>
        <Button variant="outline" render={<Link href="/" />}>
          Home
        </Button>
      </div>
    </main>
  );
}
