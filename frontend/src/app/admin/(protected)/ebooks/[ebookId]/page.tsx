import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, ChevronLeft } from "lucide-react";
import { z } from "zod";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EbookForm } from "@/features/ebooks/components/admin/ebook-form";
import { EbookStatusBadge } from "@/features/ebooks/components/admin/ebook-status-badge";
import { getAdminEbookById } from "@/backend/ebooks/queries";

export const metadata: Metadata = {
  title: "Edit ebook",
};

type EditEbookPageProps = {
  params: Promise<{ ebookId: string }>;
  searchParams: Promise<{ created?: string }>;
};

export default async function EditEbookPage({
  params,
  searchParams,
}: EditEbookPageProps) {
  const { ebookId } = await params;
  const parsedId = z.string().uuid().safeParse(ebookId);

  if (!parsedId.success) {
    notFound();
  }

  const ebook = await getAdminEbookById(parsedId.data);

  if (!ebook) {
    notFound();
  }

  const { created } = await searchParams;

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
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {ebook.title}
          </h1>
          <EbookStatusBadge status={ebook.status} />
        </div>
        <p className="text-sm text-muted-foreground">
          Update catalog details, files, and publication status.
        </p>
      </div>

      {created === "1" && (
        <Alert>
          <CheckCircle2 aria-hidden="true" />
          <AlertTitle>Ebook created</AlertTitle>
          <AlertDescription>
            Review the details below, then publish when it is ready.
          </AlertDescription>
        </Alert>
      )}

      <EbookForm mode="edit" ebook={ebook} />
    </div>
  );
}
