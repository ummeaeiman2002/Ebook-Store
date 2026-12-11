-- Polar automatic card payments (Merchant of Record).
-- The order row remains the source of truth. An order only becomes paid
-- after the server verifies a signed Polar webhook and reconciles the
-- paid amount with the order snapshot.
--
-- Security model:
--   * Polar product/checkout ids are created server-side only.
--   * polar_order_id is unique so one Polar payment cannot confirm two
--     orders, and webhook redelivery is idempotent.
--   * payment_webhook_events gains a provider column; Polar deliveries are
--     recorded with a "polar:" prefixed webhook id.

alter table public.ebooks
  add column polar_product_id text
    check (
      polar_product_id is null
      or char_length(polar_product_id) between 1 and 200
    ),
  add column polar_price_id text
    check (
      polar_price_id is null
      or char_length(polar_price_id) between 1 and 200
    ),
  add column polar_price_amount_cents integer
    check (
      polar_price_amount_cents is null
      or polar_price_amount_cents > 0
    );

comment on column public.ebooks.polar_product_id is
  'Polar product mirroring this ebook USD price. Created server-side on demand; Polar prices are immutable, so a price change creates a new product.';
comment on column public.ebooks.polar_price_amount_cents is
  'USD cents of the Polar price currently stored for this ebook.';

alter table public.orders
  add column polar_checkout_id text
    check (
      polar_checkout_id is null
      or char_length(polar_checkout_id) between 1 and 200
    ),
  add column polar_checkout_url text
    check (
      polar_checkout_url is null
      or char_length(polar_checkout_url) between 1 and 1000
    ),
  add column polar_checkout_expires_at timestamptz,
  add column polar_order_id text
    check (
      polar_order_id is null
      or char_length(polar_order_id) between 1 and 200
    );

create unique index orders_polar_order_id_key
on public.orders (polar_order_id)
where polar_order_id is not null;

create index orders_polar_checkout_id_idx
on public.orders (polar_checkout_id)
where polar_checkout_id is not null;

comment on column public.orders.polar_checkout_id is
  'Polar checkout session created server-side for this order.';
comment on column public.orders.polar_order_id is
  'Verified Polar order ID. Unique so one payment cannot confirm two orders.';

alter table public.payment_webhook_events
  add column provider text not null default 'whop'
    check (provider in ('whop', 'polar'));

comment on column public.payment_webhook_events.provider is
  'Payment provider that delivered the webhook event.';
