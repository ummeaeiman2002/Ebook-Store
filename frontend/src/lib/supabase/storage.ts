import { getSupabasePublicConfig } from "@/lib/env";

export function getPublicCoverUrl(path: string | null): string | null {
  const trimmedPath = path?.trim();

  if (!trimmedPath) {
    return null;
  }

  const config = getSupabasePublicConfig();

  if (!config) {
    return null;
  }

  const encodedPath = trimmedPath
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  return `${config.url}/storage/v1/object/public/covers/${encodedPath}`;
}
