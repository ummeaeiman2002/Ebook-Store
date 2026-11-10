import Image from "next/image";
import { BookOpen } from "lucide-react";

import { getPublicCoverUrl } from "@/lib/supabase/storage";
import { cn } from "@/lib/utils";

type EbookCoverProps = {
  coverPath: string | null;
  title: string;
  className?: string;
  imageClassName?: string;
  sizes?: string;
  priority?: boolean;
};

export function EbookCover({
  coverPath,
  title,
  className,
  imageClassName,
  sizes = "(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw",
  priority = false,
}: EbookCoverProps) {
  const coverUrl = getPublicCoverUrl(coverPath);

  return (
    <div
      className={cn(
        "relative aspect-[2/3] overflow-hidden rounded-lg bg-muted",
        className,
      )}
    >
      {coverUrl ? (
        <Image
          src={coverUrl}
          alt={`Cover of ${title}`}
          fill
          sizes={sizes}
          priority={priority}
          unoptimized
          className={cn("object-cover", imageClassName)}
        />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground">
          <BookOpen className="size-8" aria-hidden="true" />
          <span className="text-xs font-medium">{title}</span>
        </div>
      )}
    </div>
  );
}
