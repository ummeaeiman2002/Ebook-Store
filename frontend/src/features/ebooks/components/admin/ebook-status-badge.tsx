import { Badge } from "@/components/ui/badge";
import type { EbookStatus } from "@/types/domain";

const statusConfig = {
  draft: { label: "Draft", variant: "secondary" },
  published: { label: "Published", variant: "default" },
  archived: { label: "Archived", variant: "outline" },
} as const;

export function EbookStatusBadge({ status }: { status: EbookStatus }) {
  const config = statusConfig[status];

  return <Badge variant={config.variant}>{config.label}</Badge>;
}
