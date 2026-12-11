"use client";

import type { ChangeEvent } from "react";
import { useActionState, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2 } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { Ebook, EbookStatus } from "@/types/domain";
import { createEbookAction, updateEbookAction } from "@/backend/ebooks/actions";
import {
  initialEbookFormState,
  type EbookFormState,
} from "../../form-state";
import { slugify } from "@/backend/ebooks/validation";
import { UploadField } from "./upload-field";

type EbookFormProps = {
  mode: "create" | "edit";
  ebook?: Ebook;
};

const initialState: EbookFormState = initialEbookFormState;

export function EbookForm({ mode, ebook }: EbookFormProps) {
  const [title, setTitle] = useState(ebook?.title ?? "");
  const [slug, setSlug] = useState(ebook?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(Boolean(ebook));
  const [status, setStatus] = useState<EbookStatus>(ebook?.status ?? "draft");
  const [coverPath, setCoverPath] = useState<string | null>(
    ebook?.cover_path ?? null,
  );
  const [pdfPath, setPdfPath] = useState<string | null>(
    ebook?.pdf_path ?? null,
  );

  const action = mode === "create" ? createEbookAction : updateEbookAction;
  const [state, formAction, pending] = useActionState(action, initialState);

  function handleTitleChange(event: ChangeEvent<HTMLInputElement>): void {
    const value = event.target.value;
    setTitle(value);

    if (!slugEdited) {
      setSlug(slugify(value));
    }
  }

  function handleSlugChange(event: ChangeEvent<HTMLInputElement>): void {
    setSlugEdited(true);
    setSlug(event.target.value);
  }

  return (
    <form action={formAction} className="space-y-6">
      {mode === "edit" && ebook && (
        <input type="hidden" name="id" value={ebook.id} />
      )}
      <input type="hidden" name="cover_path" value={coverPath ?? ""} />
      <input type="hidden" name="pdf_path" value={pdfPath ?? ""} />

      {state.message && (
        <Alert variant={state.status === "error" ? "destructive" : "default"}>
          {state.status === "error" ? (
            <AlertCircle aria-hidden="true" />
          ) : (
            <CheckCircle2 aria-hidden="true" />
          )}
          <AlertTitle>
            {state.status === "error" ? "Could not save" : "Saved"}
          </AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
          <CardDescription>
            Public catalog information for this ebook.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              name="title"
              value={title}
              onChange={handleTitleChange}
              required
              maxLength={200}
              aria-invalid={Boolean(state.fieldErrors.title)}
              aria-describedby={
                state.fieldErrors.title ? "title-error" : undefined
              }
            />
            {state.fieldErrors.title && (
              <p id="title-error" className="text-xs text-destructive">
                {state.fieldErrors.title}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="slug">Slug</Label>
            <Input
              id="slug"
              name="slug"
              value={slug}
              onChange={handleSlugChange}
              required
              maxLength={120}
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={Boolean(state.fieldErrors.slug)}
              aria-describedby={
                state.fieldErrors.slug ? "slug-error" : "slug-hint"
              }
            />
            {state.fieldErrors.slug ? (
              <p id="slug-error" className="text-xs text-destructive">
                {state.fieldErrors.slug}
              </p>
            ) : (
              <p id="slug-hint" className="text-xs text-muted-foreground">
                /ebooks/{slug || "your-ebook"}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              name="description"
              defaultValue={ebook?.description ?? ""}
              rows={8}
              maxLength={5000}
              aria-invalid={Boolean(state.fieldErrors.description)}
              aria-describedby={
                state.fieldErrors.description
                  ? "description-error"
                  : "description-hint"
              }
            />
            {state.fieldErrors.description ? (
              <p id="description-error" className="text-xs text-destructive">
                {state.fieldErrors.description}
              </p>
            ) : (
              <p id="description-hint" className="text-xs text-muted-foreground">
                Shown on the catalog and ebook detail page.
              </p>
            )}
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="price_pkr">Price (PKR)</Label>
              <Input
                id="price_pkr"
                name="price_pkr"
                type="number"
                inputMode="numeric"
                min={0}
                max={1_000_000}
                step={1}
                defaultValue={ebook?.price_pkr ?? 0}
                required
                aria-invalid={Boolean(state.fieldErrors.price_pkr)}
                aria-describedby={
                  state.fieldErrors.price_pkr
                    ? "price-error"
                    : "price-hint"
                }
              />
              {state.fieldErrors.price_pkr ? (
                <p id="price-error" className="text-xs text-destructive">
                  {state.fieldErrors.price_pkr}
                </p>
              ) : (
                <p id="price-hint" className="text-xs text-muted-foreground">
                  Whole rupees only.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="price_usd">Price (USD, optional)</Label>
              <Input
                id="price_usd"
                name="price_usd"
                type="number"
                inputMode="decimal"
                min={0.5}
                max={1000}
                step={0.01}
                placeholder="e.g. 4.99"
                defaultValue={
                  ebook?.price_usd_cents != null
                    ? (ebook.price_usd_cents / 100).toFixed(2)
                    : ""
                }
                aria-invalid={Boolean(state.fieldErrors.price_usd)}
                aria-describedby={
                  state.fieldErrors.price_usd
                    ? "price-usd-error"
                    : "price-usd-hint"
                }
              />
              {state.fieldErrors.price_usd ? (
                <p id="price-usd-error" className="text-xs text-destructive">
                  {state.fieldErrors.price_usd}
                </p>
              ) : (
                <p
                  id="price-usd-hint"
                  className="text-xs text-muted-foreground"
                >
                  International buyers pay this USD price. Leave empty to make
                  the ebook PKR-only.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="release_at">Release date (pre-order, optional)</Label>
              <Input
                id="release_at"
                name="release_at"
                type="datetime-local"
                defaultValue={
                  ebook?.release_at
                    ? new Date(ebook.release_at)
                        .toISOString()
                        .slice(0, 16)
                    : ""
                }
                aria-invalid={Boolean(state.fieldErrors.release_at)}
                aria-describedby={
                  state.fieldErrors.release_at
                    ? "release-at-error"
                    : "release-at-hint"
                }
              />
              {state.fieldErrors.release_at ? (
                <p id="release-at-error" className="text-xs text-destructive">
                  {state.fieldErrors.release_at}
                </p>
              ) : (
                <p
                  id="release-at-hint"
                  className="text-xs text-muted-foreground"
                >
                  Set a future date to sell this ebook as a pre-order.
                  Buyers unlock it on this date. Clear it after release.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="preorder_price_pkr">
                Pre-order price (PKR, optional)
              </Label>
              <Input
                id="preorder_price_pkr"
                name="preorder_price_pkr"
                type="number"
                inputMode="numeric"
                min={0}
                max={1_000_000}
                step={1}
                placeholder="e.g. 600"
                defaultValue={ebook?.preorder_price_pkr ?? ""}
                aria-invalid={Boolean(state.fieldErrors.preorder_price_pkr)}
                aria-describedby={
                  state.fieldErrors.preorder_price_pkr
                    ? "preorder-pkr-error"
                    : "preorder-pkr-hint"
                }
              />
              {state.fieldErrors.preorder_price_pkr ? (
                <p
                  id="preorder-pkr-error"
                  className="text-xs text-destructive"
                >
                  {state.fieldErrors.preorder_price_pkr}
                </p>
              ) : (
                <p
                  id="preorder-pkr-hint"
                  className="text-xs text-muted-foreground"
                >
                  Lower than the regular PKR price. Applies until release.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="preorder_price_usd">
                Pre-order price (USD, optional)
              </Label>
              <Input
                id="preorder_price_usd"
                name="preorder_price_usd"
                type="number"
                inputMode="decimal"
                min={0.5}
                max={1000}
                step={0.01}
                placeholder="e.g. 2.99"
                defaultValue={
                  ebook?.preorder_price_usd_cents != null
                    ? (ebook.preorder_price_usd_cents / 100).toFixed(2)
                    : ""
                }
                aria-invalid={Boolean(state.fieldErrors.preorder_price_usd)}
                aria-describedby={
                  state.fieldErrors.preorder_price_usd
                    ? "preorder-usd-error"
                    : "preorder-usd-hint"
                }
              />
              {state.fieldErrors.preorder_price_usd ? (
                <p
                  id="preorder-usd-error"
                  className="text-xs text-destructive"
                >
                  {state.fieldErrors.preorder_price_usd}
                </p>
              ) : (
                <p
                  id="preorder-usd-hint"
                  className="text-xs text-muted-foreground"
                >
                  Lower than the regular USD price. Applies until release.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="status">Publication status</Label>
              <Select
                id="status"
                name="status"
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as EbookStatus)
                }
                aria-invalid={Boolean(state.fieldErrors.status)}
                aria-describedby={
                  state.fieldErrors.status
                    ? "status-error"
                    : "status-hint"
                }
              >
                <option value="draft">Draft</option>
                <option value="published">Published</option>
                <option value="archived">Archived</option>
              </Select>
              {state.fieldErrors.status ? (
                <p id="status-error" className="text-xs text-destructive">
                  {state.fieldErrors.status}
                </p>
              ) : (
                <p id="status-hint" className="text-xs text-muted-foreground">
                  Only published ebooks appear in the public catalog.
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Files</CardTitle>
          <CardDescription>
            Uploads go directly to Supabase Storage. The PDF stays private.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-8 lg:grid-cols-2">
          <UploadField
            kind="cover"
            label="Cover image"
            description="Optional. JPEG, PNG, or WebP up to 5 MB."
            path={coverPath}
            onPathChange={setCoverPath}
          />

          <UploadField
            kind="pdf"
            label="Original PDF"
            description="Required before publishing. PDF up to 50 MB."
            path={pdfPath}
            onPathChange={setPdfPath}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Free sample</CardTitle>
          <CardDescription>
            Readers can open the opening pages of the PDF for free before
            buying. The sample is generated automatically from the
            original PDF and watermarked; replacing the PDF or changing
            the page count regenerates it.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2">
          <div className="flex items-end gap-2 pb-1">
            <input
              id="sample_enabled"
              name="sample_enabled"
              type="checkbox"
              defaultChecked={ebook?.sample_enabled ?? true}
              className="size-4 accent-emerald-700"
            />
            <Label htmlFor="sample_enabled">Offer a free sample</Label>
          </div>

          <div className="space-y-2">
            <Label htmlFor="sample_page_count">Sample pages</Label>
            <Input
              id="sample_page_count"
              name="sample_page_count"
              type="number"
              inputMode="numeric"
              min={1}
              max={50}
              step={1}
              defaultValue={ebook?.sample_page_count ?? 8}
              aria-invalid={Boolean(state.fieldErrors.sample_page_count)}
              aria-describedby={
                state.fieldErrors.sample_page_count
                  ? "sample-pages-error"
                  : "sample-pages-hint"
              }
            />
            {state.fieldErrors.sample_page_count ? (
              <p id="sample-pages-error" className="text-xs text-destructive">
                {state.fieldErrors.sample_page_count}
              </p>
            ) : (
              <p
                id="sample-pages-hint"
                className="text-xs text-muted-foreground"
              >
                First pages shown in the sample, from 1 to 50. Default 8.
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {state.fieldErrors.pdf_path && (
        <p className="text-xs text-destructive">{state.fieldErrors.pdf_path}</p>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          render={<Link href="/admin/ebooks" />}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending
            ? mode === "create"
              ? "Creating..."
              : "Saving..."
            : mode === "create"
              ? "Create ebook"
              : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
