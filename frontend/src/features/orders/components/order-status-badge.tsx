import { Badge } from '@/components/ui/badge';
import type { OrderStatus } from '@/types/domain';
import { ORDER_STATUS_LABELS } from '../constants';

const statusVariants = {
  pending_payment: 'secondary',
  paid: 'default',
  failed: 'destructive',
  cancelled: 'outline',
  refunded: 'outline',
} as const;

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <Badge variant={statusVariants[status]}>{ORDER_STATUS_LABELS[status]}</Badge>
  );
}
