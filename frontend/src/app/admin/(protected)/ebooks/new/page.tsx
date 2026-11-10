import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EbookForm } from "@/features/ebooks/components/admin/ebook-form";

export const metadata: Metadata = {
  title: "New ebook",
};

export default function NewEbookPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-3">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2"
          render={<Link href="/admin/ebooks" />}
        >
          <ChevronLeft aria-hidden="true" />
          All ebooks
        </Button>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">New ebook</h1>
          <p className="text-sm text-muted-foreground">
            Add catalog details and upload the files.
          </p>
        </div>
      </div>

      <EbookForm mode="create" />
    </div>
  );
}
