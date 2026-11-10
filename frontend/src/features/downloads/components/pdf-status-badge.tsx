import { Badge } from '@/components/ui/badge';
import type { PdfStatus } from '@/types/domain';

const config = {
  pending: { label: 'Pending', variant: 'secondary' },
  generating: { label: 'Generating', variant: 'secondary' },
  ready: { label: 'Ready', variant: 'default' },
  failed: { label: 'Failed', variant: 'destructive' },
} as const;

export function PdfStatusBadge({ status }: { status: PdfStatus }) {
  const { label, variant } = config[status];

  return <Badge variant={variant}>{label}</Badge>;
}
