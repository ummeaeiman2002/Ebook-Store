import {
  COVER_EXTENSIONS,
  PDF_MIME_TYPE,
} from "@/features/ebooks/constants";
import { uploadSignSchema } from "@/backend/ebooks/validation";
import { checkAdminApi } from "@/backend/auth/admin";
import { isCrossOriginRequest } from "@/backend/http/origin";
import { logError } from "@/backend/lib/logger";
import { rateLimit } from "@/backend/rate-limit/memory";
import { createSupabaseServerClient } from "@/backend/supabase/server";

export async function POST(request: Request) {
  if (isCrossOriginRequest(request)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const auth = await checkAdminApi();

  if (!auth.ok) {
    return Response.json({ error: "Unauthorized" }, { status: auth.status });
  }

  const limit = rateLimit(`admin:upload-sign:${auth.user.id}`, 30, 60_000);

  if (!limit.ok) {
    return Response.json(
      { error: "Too many upload requests. Please wait and try again." },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)),
        },
      },
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid upload request." }, { status: 400 });
  }

  const parsed = uploadSignSchema.safeParse(body);

  if (!parsed.success) {
    return Response.json({ error: "Invalid upload request." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();

  if (!supabase) {
    return Response.json(
      { error: "Storage is not configured." },
      { status: 503 },
    );
  }

  const { kind, contentType } = parsed.data;
  const bucket = kind === "cover" ? "covers" : "ebooks";
  const extension =
    kind === "cover"
      ? COVER_EXTENSIONS[contentType as keyof typeof COVER_EXTENSIONS]
      : "pdf";

  if (!extension || (kind === "pdf" && contentType !== PDF_MIME_TYPE)) {
    return Response.json({ error: "Invalid upload request." }, { status: 400 });
  }

  const path = `${crypto.randomUUID()}.${extension}`;
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUploadUrl(path);

  if (error || !data) {
    logError("Signed upload creation failed", { bucket });

    return Response.json(
      { error: "Could not start the upload. Try again." },
      { status: 500 },
    );
  }

  return Response.json(
    { path: data.path, token: data.token },
    { headers: { "Cache-Control": "no-store" } },
  );
}
