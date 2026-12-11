-- Phase 10: dual-currency pricing (PKR for Pakistan, USD international).
--
-- The buyer's chosen currency is resolved server-side (geo header default +
-- validated cookie switch). Prices are always taken from the ebook row, never
-- from the browser, and the order stores a snapshot of the charged amount in
-- the order's currency so later price changes never rewrite history.
--
-- Local-currency display for international buyers (AED/GBP/INR/...) is
-- display-only conversion from USD; the actual charge stays in USD.

-- Optional USD list price in cents (e.g. 499 = $4.99).
-- Null means this ebook cannot be purchased in USD yet.
alter table public.ebooks
  add column if not exists price_usd_cents integer
  check (price_usd_cents is null or price_usd_cents >= 0);

comment on column public.ebooks.price_usd_cents is
  'Optional USD list price in cents. Null disables USD purchases for this ebook.';

-- Orders: allow USD alongside PKR.
alter table public.orders
  add column if not exists amount_usd_cents integer
  check (amount_usd_cents is null or amount_usd_cents >= 0);

-- 0001 created orders.currency with check (currency = 'PKR') as an unnamed
-- column constraint (auto-named orders_currency_check) and amount_pkr as
-- NOT NULL. USD orders must not be forced to carry a fake PKR amount, so the
-- not-null moves into the currency-pairing constraint below.
alter table public.orders
  drop constraint if exists orders_currency_check;

alter table public.orders
  add constraint orders_currency_allowed
  check (currency in ('PKR', 'USD'));

alter table public.orders
  alter column amount_pkr drop not null;

-- Amount snapshot lives in the order's own currency: exactly one amount
-- column is set, matching the currency, and the other stays null.
alter table public.orders
  add constraint orders_amount_matches_currency
  check (
    (
      currency = 'PKR'
      and amount_pkr is not null and amount_pkr >= 0
      and amount_usd_cents is null
    )
    or
    (
      currency = 'USD'
      and amount_usd_cents is not null and amount_usd_cents >= 0
      and amount_pkr is null
    )
  );

comment on column public.orders.amount_usd_cents is
  'Charged amount snapshot in USD cents when currency is USD.';

-- Public catalog view gains the USD price. The new column is inserted in
-- the middle of the column list, which CREATE OR REPLACE VIEW cannot do
-- (Postgres only allows appending columns), so drop and recreate.
drop view if exists public.published_ebooks;

create view public.published_ebooks
with (security_invoker = false)
as
select
  id,
  title,
  slug,
  description,
  price_pkr,
  price_usd_cents,
  cover_path,
  created_at,
  updated_at
from public.ebooks
where status = 'published';

revoke all on public.published_ebooks from anon, authenticated;
grant select on public.published_ebooks to anon, authenticated;

-- Public order lookup returns both amounts plus currency so the buyer's order
-- page can show the exact amount due in the currency the order was created in.
-- The RETURNS TABLE shape changes, which CREATE OR REPLACE FUNCTION cannot
-- do, so drop and recreate (same pattern as 0009).
drop function if exists public.get_public_order(text);

create function public.get_public_order(p_order_number text)
returns table (
  order_id uuid,
  order_number text,
  order_status public.order_status,
  amount_pkr integer,
  amount_usd_cents integer,
  currency text,
  order_created_at timestamptz,
  ebook_id uuid,
  ebook_title text,
  ebook_slug text,
  buyer_name text,
  buyer_email text,
  buyer_mobile text,
  purchase_id uuid,
  pdf_status public.pdf_status,
  watermark_acknowledged_at timestamptz,
  has_download_link boolean,
  has_active_download_link boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    o.id,
    o.order_number,
    o.status,
    o.amount_pkr,
    o.amount_usd_cents,
    o.currency,
    o.created_at,
    e.id,
    e.title,
    e.slug,
    b.name,
    b.email,
    b.mobile,
    p.id,
    p.pdf_status,
    p.watermark_acknowledged_at,
    p.download_issued_at is not null,
    coalesce(
      exists (
        select 1 from public.download_links dl
        where dl.purchase_id = p.id
          and dl.revoked_at is null
          and dl.expires_at > now()
      ),
      false
    )
  from public.orders o
  join public.ebooks e on e.id = o.ebook_id
  join public.buyers b on b.id = o.buyer_id
  left join public.purchases p on p.order_id = o.id
  where o.order_number = upper(trim(p_order_number))
  limit 1;
$$;

revoke all on function public.get_public_order(text) from public;
grant execute on function public.get_public_order(text) to anon, authenticated;

-- Refund audit rows must record the amount in the refunded order's currency.
-- amount_pkr stays for PKR refunds; USD refunds use amount_usd_cents + currency.
alter table public.payment_webhook_events
  add column if not exists currency text
  check (currency is null or currency in ('PKR', 'USD')),
  add column if not exists amount_usd_cents integer
  check (amount_usd_cents is null or amount_usd_cents >= 0);

comment on column public.payment_webhook_events.currency is
  'Currency of the recorded refund amount, when applicable.';
comment on column public.payment_webhook_events.amount_usd_cents is
  'Refund amount in USD cents for USD orders, if applicable.';
