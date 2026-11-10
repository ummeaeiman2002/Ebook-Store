import { Badge } from '@/components/ui/badge';
import { getLinkStatus } from '@/features/downloads/status';

const config = {
  active: { label: 'Active', variant: 'default' },
  expired: { label: 'Expired', variant: 'secondary' },
  revoked: { label: 'Revoked', variant: 'destructive' },
} as const;

export { getLinkStatus };

export function LinkStatusBadge({
  expiresAt,
  revokedAt,
}: {
  expiresAt: string;
  revokedAt: string | null;
}) {
  const status = getLinkStatus(expiresAt, revokedAt);
  const { label, variant } = config[status];

  return <Badge variant={variant}>{label}</Badge>;
}
