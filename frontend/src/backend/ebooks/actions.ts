"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { checkAdminApi } from "@/backend/auth/admin";
import { logError } from "@/backend/lib/logger";
import { createSupabaseServerClient } from "@/backend/supabase/server";
import type { EbookFormState } from "@/features/ebooks/form-state";
import { getAdminEbookById } from "./queries";
import {
  ebookInputSchema,
  extractEbookFieldErrors,
  normalizeOptionalPath,
} from "./validation";

const ebookIdSchema = z.string().uuid();

type AuditMetadata = Record<string, string | number | boolean | null>;

function parseEbookForm(formData: FormData) {
  return ebookInputSchema.safeParse({
    title: formData.get("title"),
    slug: formData.get("slug"),
    description: formData.get("description") ?? "",
    price_pkr: formData.get("price_pkr"),
    price_usd: formData.get("price_usd") ?? "",
    status: formData.get("status"),
    cover_path: normalizeOptionalPath(formData.get("cover_path")),
    pdf_path: normalizeOptionalPath(formData.get("pdf_path")),
    release_at: formData.get("release_at") ?? "",
    preorder_price_pkr: formData.get("preorder_price_pkr") ?? "",
    preorder_price_usd: formData.get("preorder_price_usd") ?? "",
    // An unchecked checkbox sends nothing at all.
    sample_enabled: formData.get("sample_enabled") !== null,
    sample_page_count: formData.get("sample_page_count") ?? "",
  });
}

/** Maps validated form values to the ebooks row shape. */
function toEbookRow(input: z.infer<typeof ebookInputSchema>) {
  const { price_usd, preorder_price_usd, ...rest } = input;

  return {
    ...rest,
    price_usd_cents: price_usd,
    preorder_price_usd_cents: preorder_price_usd,
  };
}

function unauthorizedState(): EbookFormState {
  return {
    status: "error",
    message: "You are not authorized to manage ebooks.",
    fieldErrors: {},
  };
}

async function removeUploads(
  supabase: SupabaseClient,
  bucket: "covers" | "ebooks",
  paths: Array<string | null | undefined>,
): Promise<void> {
  const objectPaths = paths.filter((path): path is string => Boolean(path));

  if (objectPaths.length === 0) {
    return;
  }

  const { error } = await supabase.storage.from(bucket).remove(objectPaths);

  if (error) {
    logError("Ebook upload cleanup failed", { bucket });
  }
}

async function recordEbookAudit(
  supabase: SupabaseClient,
  action: string,
  ebookId: string,
  metadata: AuditMetadata,
): Promise<void> {
  const { error } = await supabase.rpc("record_admin_audit", {
    p_action: action,
    p_entity_type: "ebook",
    p_entity_id: ebookId,
    p_metadata: metadata,
  });

  if (error) {
    logError("Admin audit write failed", { code: error.code });
  }
}

function duplicateSlugState(): EbookFormState {
  return {
    status: "error",
    message: "That slug is already in use.",
    fieldErrors: { slug: "Choose a different slug." },
  };
}

export async function createEbookAction(
  _previousState: EbookFormState,
  formData: FormData,
): Promise<EbookFormState> {
  const auth = await checkAdminApi();

  if (!auth.ok) {
    return unauthorizedState();
  }

  const parsed = parseEbookForm(formData);

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please fix the highlighted fields.",
      fieldErrors: extractEbookFieldErrors(parsed.error),
    };
  }

  // A pre-order ebook may be published before its PDF is ready; the
  // delivery guard blocks unlocking until release, by which time the
  // PDF must be uploaded.
  const inPreorder =
    parsed.data.release_at !== null &&
    new Date(parsed.data.release_at).getTime() > Date.now();

  if (parsed.data.status === "published" && !parsed.data.pdf_path && !inPreorder) {
    return {
      status: "error",
      message: "Upload the PDF before publishing.",
      fieldErrors: { pdf_path: "Upload the PDF before publishing." },
    };
  }

  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return {
      status: "error",
      message: "The database is not configured.",
      fieldErrors: {},
    };
  }

  const { data, error } = await supabase
    .from("ebooks")
    .insert(toEbookRow(parsed.data))
    .select("id")
    .single();

  if (error || !data) {
    await Promise.all([
      removeUploads(supabase, "covers", [parsed.data.cover_path]),
      removeUploads(supabase, "ebooks", [parsed.data.pdf_path]),
    ]);

    if (error?.code === "23505") {
      return duplicateSlugState();
    }

    logError("Ebook create failed", { code: error?.code });

    return {
      status: "error",
      message: "Could not create the ebook. Try again.",
      fieldErrors: {},
    };
  }

  const ebookId = (data as { id: string }).id;

  await recordEbookAudit(supabase, "ebook.created", ebookId, {
    title: parsed.data.title,
    status: parsed.data.status,
  });

  revalidatePath("/ebooks");
  revalidatePath("/admin/ebooks");
  revalidatePath("/admin/dashboard");

  redirect(`/admin/ebooks/${ebookId}?created=1`);
}

export async function updateEbookAction(
  _previousState: EbookFormState,
  formData: FormData,
): Promise<EbookFormState> {
  const auth = await checkAdminApi();

  if (!auth.ok) {
    return unauthorizedState();
  }

  const parsedId = ebookIdSchema.safeParse(formData.get("id"));

  if (!parsedId.success) {
    return {
      status: "error",
      message: "Invalid ebook reference.",
      fieldErrors: {},
    };
  }

  const ebookId = parsedId.data;
  const parsed = parseEbookForm(formData);

  if (!parsed.success) {
    return {
      status: "error",
      message: "Please fix the highlighted fields.",
      fieldErrors: extractEbookFieldErrors(parsed.error),
    };
  }

  // A pre-order ebook may be published before its PDF is ready; the
  // delivery guard blocks unlocking until release, by which time the
  // PDF must be uploaded.
  const inPreorder =
    parsed.data.release_at !== null &&
    new Date(parsed.data.release_at).getTime() > Date.now();

  if (parsed.data.status === "published" && !parsed.data.pdf_path && !inPreorder) {
    return {
      status: "error",
      message: "Upload the PDF before publishing.",
      fieldErrors: { pdf_path: "Upload the PDF before publishing." },
    };
  }

  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return {
      status: "error",
      message: "The database is not configured.",
      fieldErrors: {},
    };
  }

  const existing = await getAdminEbookById(ebookId);

  if (!existing) {
    return {
      status: "error",
      message: "Ebook not found.",
      fieldErrors: {},
    };
  }

  const { data, error } = await supabase
    .from("ebooks")
    .update(toEbookRow(parsed.data))
    .eq("id", ebookId)
    .select("id")
    .maybeSingle();

  if (error || !data) {
    const newCover =
      parsed.data.cover_path !== existing.cover_path
        ? parsed.data.cover_path
        : null;
    const newPdf =
      parsed.data.pdf_path !== existing.pdf_path ? parsed.data.pdf_path : null;

    await Promise.all([
      removeUploads(supabase, "covers", [newCover]),
      removeUploads(supabase, "ebooks", [newPdf]),
    ]);

    if (error?.code === "23505") {
      return duplicateSlugState();
    }

    logError("Ebook update failed", { code: error?.code });

    return {
      status: "error",
      message: "Could not save changes. Try again.",
      fieldErrors: {},
    };
  }

  const replacedCover =
    existing.cover_path !== parsed.data.cover_path ? existing.cover_path : null;
  const replacedPdf =
    existing.pdf_path !== parsed.data.pdf_path ? existing.pdf_path : null;
  // A replaced PDF invalidates the cached sample (its cache key no
  // longer matches); remove the stale file now. Page-count or title
  // changes leave the file for the sample service to supersede.
  const staleSample = replacedPdf ? existing.sample_path : null;

  await Promise.all([
    removeUploads(supabase, "covers", [replacedCover]),
    removeUploads(supabase, "ebooks", [replacedPdf, staleSample]),
  ]);

  await recordEbookAudit(supabase, "ebook.updated", ebookId, {
    title: parsed.data.title,
    status: parsed.data.status,
    slug_changed: existing.slug !== parsed.data.slug,
    files_changed: Boolean(replacedCover || replacedPdf),
  });

  revalidatePath("/ebooks");
  revalidatePath(`/ebooks/${existing.slug}`);

  if (existing.slug !== parsed.data.slug) {
    revalidatePath(`/ebooks/${parsed.data.slug}`);
  }

  revalidatePath("/admin/ebooks");
  revalidatePath(`/admin/ebooks/${ebookId}`);
  revalidatePath("/admin/dashboard");

  return {
    status: "success",
    message: "Changes saved.",
    fieldErrors: {},
  };
}
