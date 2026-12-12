/**
 * Pending orders expire 7 days after creation: the price snapshot,
 * discount hold, and payment routes all stop being honored so an old
 * order cannot be paid forever at a stale price. Every payment path
 * (Polar checkout creation, Polar webhook, manual submit/approve,
 * discount holds) enforces the same deadline from here.
 */
export const PENDING_ORDER_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function pendingPaymentDeadline(createdAt: string): Date {
  return new Date(new Date(createdAt).getTime() + PENDING_ORDER_TTL_MS);
}

export function isPendingOrderExpired(
  createdAt: string,
  now: Date = new Date(),
): boolean {
  const createdMs = new Date(createdAt).getTime();

  if (!Number.isFinite(createdMs)) {
    return true;
  }

  return now.getTime() - createdMs >= PENDING_ORDER_TTL_MS;
}
