-- Order email receipts (12 Dec 2026): after an order is paid (Polar
-- webhook or JazzCash/manual approval) the buyer gets one email
-- receipt with the order number and a link back to the store. The
-- download link itself is never emailed; delivery stays on the store.
-- receipt_sent_at makes sending idempotent: the sender claims the
-- row by setting this timestamp only while it is still null, so
-- duplicate webhooks or double approvals cannot send two receipts.
-- An admin can resend from the order page, which updates the stamp.

alter table public.orders
  add column if not exists receipt_sent_at timestamptz;

comment on column public.orders.receipt_sent_at is
  'When the order email receipt was sent (null = not sent yet).';

-- Sales summary reads paid/refunded orders by paid_at; the paid_at and
-- refunded_at indexes already exist (0005/0006). Add a composite for
-- the status + paid_at filter the dashboard aggregation uses.
create index if not exists orders_status_paid_at_idx
  on public.orders (status, paid_at desc);
