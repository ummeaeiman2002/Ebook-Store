-- Phase 5: Whop checkout and signed-webhook payment confirmation.
-- The order row remains the source of truth. A payment only becomes paid after
-- the server verifies a signed webhook and reconciles it with this row.

alter table public.orders
  add column whop_checkout_configuration_id text
    check (
      whop_checkout_configuration_id is null
      or char_length(whop_checkout_configuration_id) between 1 and 200
    ),
  add column whop_purchase_url text
    check (
      whop_purchase_url is null
      or char_length(whop_purchase_url) between 1 and 1000
    ),
  add column whop_payment_id text
    check (
      whop_payment_id is null
      or char_length(whop_payment_id) between 1 and 200
    ),
  add column paid_at timestamptz;

create unique index orders_whop_payment_id_key
on public.orders (whop_payment_id)
where whop_payment_id is not null;

create index orders_paid_at_idx on public.orders (paid_at desc);

comment on column public.orders.whop_checkout_configuration_id is
  'Whop checkout configuration created server-side for this order.';
comment on column public.orders.whop_purchase_url is
  'Whop-hosted checkout URL for this order.';
comment on column public.orders.whop_payment_id is
  'Verified Whop payment ID. Unique so one payment cannot confirm two orders.';
comment on column public.orders.paid_at is
  'Time payment was confirmed by a verified Whop webhook.';

create table public.payment_webhook_events (
  webhook_id text primary key
    check (char_length(webhook_id) between 1 and 200),
  event_type text not null
    check (char_length(event_type) between 1 and 100),
  payment_id text
    check (payment_id is null or char_length(payment_id) between 1 and 200),
  order_id uuid references public.orders (id) on delete set null,
  processed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index payment_webhook_events_order_id_idx
on public.payment_webhook_events (order_id);
create index payment_webhook_events_created_at_idx
on public.payment_webhook_events (created_at desc);

comment on table public.payment_webhook_events is
  'Processed Whop webhook deliveries, keyed by webhook-id, for idempotency and audit. Stores no buyer PII or full payloads.';

alter table public.payment_webhook_events enable row level security;

create policy "Admins can view payment webhook events"
on public.payment_webhook_events for select to authenticated
using (public.is_admin());
