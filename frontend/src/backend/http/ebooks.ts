import { getPublishedEbooks } from "@/backend/ebooks/queries";
import { getClientKey } from "@/backend/http/client-ip";
import { rateLimit } from "@/backend/rate-limit/memory";

export async function GET(request: Request) {
  const clientKey = getClientKey(request.headers);
  const limit = rateLimit(`catalog:ip:${clientKey}`, 60, 10 * 60 * 1000);

  if (!limit.ok) {
    return Response.json(
      { error: "Too many catalog requests. Please try again later." },
      {
        status: 429,
        headers: {
          "Cache-Control": "no-store",
          "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)),
        },
      },
    );
  }

  const { searchParams } = new URL(request.url);
  const result = await getPublishedEbooks(searchParams.get("page") ?? undefined);

  if (result.status === "unconfigured") {
    return Response.json(
      { error: "Catalog is not available." },
      { status: 503 },
    );
  }

  if (result.status === "error") {
    return Response.json(
      { error: "Could not load the catalog." },
      { status: 500 },
    );
  }

  return Response.json(
    {
      ebooks: result.ebooks,
      page: result.page,
      total: result.total,
      totalPages: result.totalPages,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
