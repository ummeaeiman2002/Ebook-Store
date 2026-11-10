-- Phase B1: reflect full Whop refunds in the order lifecycle.
-- Partial refunds are recorded in payment_webhook_events but keep the order
-- paid, because the buyer retains access to the delivered ebook.

alter table public.orders
  add column refunded_at timestamptz;

comment on column public.orders.refunded_at is
  'Time a full refund was confirmed by a verified Whop webhook.';

create index orders_refunded_at_idx on public.orders (refunded_at desc);

alter table public.payment_webhook_events
  add column refund_id text
    check (refund_id is null or char_length(refund_id) between 1 and 200),
  add column amount_pkr numeric(12, 2)
    check (amount_pkr is null or amount_pkr >= 0);

comment on column public.payment_webhook_events.refund_id is
  'Whop refund ID for refund events, if applicable.';
comment on column public.payment_webhook_events.amount_pkr is
  'Refund amount in PKR for refund events, if applicable.';

-- A refunded order must have a paid timestamp and a Whop payment reference.
alter table public.orders
  add constraint orders_refund_requires_payment
  check (
    status <> 'refunded'
    or (
      whop_payment_id is not null
      and paid_at is not null
      and refunded_at is not null
    )
  ) not valid;
