"use client";

import { useId, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, FileText, UploadCloud } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  COVER_MIME_TYPES,
  MAX_COVER_BYTES,
  MAX_PDF_BYTES,
  PDF_MIME_TYPE,
} from "../../constants";
import { EbookCover } from "../ebook-cover";

type UploadFieldProps = {
  kind: "cover" | "pdf";
  label: string;
  description: string;
  path: string | null;
  onPathChange: (path: string | null) => void;
};

type SignResponse = {
  path?: string;
  token?: string;
  error?: string;
};

export function UploadField({
  kind,
  label,
  description,
  path,
  onPathChange,
}: UploadFieldProps) {
  const inputId = useId();
  const descriptionId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedName, setSelectedName] = useState<string | null>(null);

  const isCover = kind === "cover";
  const maxBytes = isCover ? MAX_COVER_BYTES : MAX_PDF_BYTES;
  const accept = isCover ? COVER_MIME_TYPES.join(",") : PDF_MIME_TYPE;
  const maxSizeLabel = isCover ? "5 MB" : "50 MB";

  async function handleFileChange(
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    setError(null);

    const allowedTypes = isCover
      ? (COVER_MIME_TYPES as readonly string[])
      : [PDF_MIME_TYPE];

    if (!allowedTypes.includes(file.type)) {
      setError(
        isCover
          ? "Choose a JPEG, PNG, or WebP image."
          : "Choose a PDF file.",
      );
      return;
    }

    if (file.size <= 0) {
      setError("The selected file is empty.");
      return;
    }

    if (file.size > maxBytes) {
      setError(`Choose a file smaller than ${maxSizeLabel}.`);
      return;
    }

    setUploading(true);

    try {
      const response = await fetch("/api/admin/uploads/sign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          kind,
          filename: file.name,
          contentType: file.type,
          size: file.size,
        }),
      });

      const payload = (await response.json().catch(() => null)) as
        | SignResponse
        | null;

      if (!response.ok || !payload?.path || !payload.token) {
        throw new Error(payload?.error ?? "Could not start the upload.");
      }

      const supabase = createSupabaseBrowserClient();

      if (!supabase) {
        throw new Error("Storage is not configured.");
      }

      const { error: uploadError } = await supabase.storage
        .from(isCover ? "covers" : "ebooks")
        .uploadToSignedUrl(payload.path, payload.token, file, {
          contentType: file.type,
          cacheControl: "3600",
        });

      if (uploadError) {
        throw new Error("The upload failed. Try again.");
      }

      onPathChange(payload.path);
      setSelectedName(file.name);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "The upload failed. Try again.",
      );
    } finally {
      setUploading(false);
    }
  }

  function handleRemove(): void {
    onPathChange(null);
    setSelectedName(null);
    setError(null);

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Label htmlFor={inputId}>{label}</Label>
        <p id={descriptionId} className="text-xs text-muted-foreground">
          {description}
        </p>
      </div>

      {isCover && path && (
        <EbookCover
          coverPath={path}
          title="Cover preview"
          className="w-24"
          sizes="96px"
        />
      )}

      {!isCover && path && (
        <p className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm">
          <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
          <FileText className="size-4" aria-hidden="true" />
          PDF uploaded
        </p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          ref={fileInputRef}
          id={inputId}
          type="file"
          accept={accept}
          onChange={handleFileChange}
          disabled={uploading}
          aria-describedby={descriptionId}
          aria-invalid={Boolean(error)}
          className="h-auto py-2"
        />

        {path && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRemove}
            disabled={uploading}
          >
            Remove
          </Button>
        )}
      </div>

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <UploadCloud className="size-3.5" aria-hidden="true" />
        {uploading
          ? "Uploading..."
          : selectedName
            ? `Selected: ${selectedName}`
            : `Accepted up to ${maxSizeLabel}.`}
      </div>

      {error && (
        <p
          role="alert"
          className="flex items-center gap-1.5 text-xs text-destructive"
        >
          <AlertCircle className="size-3.5" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}
