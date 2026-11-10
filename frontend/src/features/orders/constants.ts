import type { OrderStatus } from '@/types/domain';

export const ADMIN_ORDERS_PAGE_SIZE = 20;

export const ORDER_STATUSES = [
  'pending_payment',
  'paid',
  'failed',
  'cancelled',
  'refunded',
] as const;

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: 'Pending payment',
  paid: 'Paid',
  failed: 'Failed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};
