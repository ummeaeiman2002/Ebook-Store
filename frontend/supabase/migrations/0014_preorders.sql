-- Pre-orders (12 Dec 2026): an ebook with a future release_at is sold
-- at its preorder price until release; paid preorder orders unlock
-- only at/after release_at. Orders snapshot the preorder flag and the
-- release date known at purchase time.

alter table public.ebooks
  add column if not exists release_at timestamptz,
  add column if not exists preorder_price_pkr integer,
  add column if not exists preorder_price_usd_cents integer;

alter table public.ebooks
  add constraint ebooks_preorder_price_pkr_check
    check (
      preorder_price_pkr is null
      or (preorder_price_pkr >= 0 and preorder_price_pkr < price_pkr)
    ),
  add constraint ebooks_preorder_price_usd_check
    check (
      preorder_price_usd_cents is null
      or (
        price_usd_cents is not null
        and preorder_price_usd_cents >= 50
        and preorder_price_usd_cents < price_usd_cents
      )
    );

comment on column public.ebooks.release_at is
  'Release moment for pre-orders; null means already released.';
comment on column public.ebooks.preorder_price_pkr is
  'PKR price charged while release_at is in the future.';
comment on column public.ebooks.preorder_price_usd_cents is
  'USD price (cents) charged while release_at is in the future.';

alter table public.orders
  add column if not exists is_preorder boolean not null default false,
  add column if not exists release_at_snapshot timestamptz;

comment on column public.orders.is_preorder is
  'True when the order was placed while the ebook was in pre-order.';
comment on column public.orders.release_at_snapshot is
  'Ebook release date known when the order was placed.';

-- Public catalog view gains the pre-order fields so cards and detail
-- pages can show the badge, prices and release date. Drop and
-- recreate (same pattern as 0008).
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
  updated_at,
  release_at,
  preorder_price_pkr,
  preorder_price_usd_cents
from public.ebooks
where status = 'published';

revoke all on public.published_ebooks from anon, authenticated;
grant select on public.published_ebooks to anon, authenticated;

-- Public order lookup gains the pre-order state: the order snapshot
-- flag/date plus the ebook's current release date (orders follow the
-- ebook's current release_at if the owner moves it). The RETURNS
-- TABLE shape changes, so drop and recreate (same pattern as 0012).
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
  has_active_download_link boolean,
  manual_payment_status text,
  manual_payment_reference text,
  manual_payment_submitted_at timestamptz,
  manual_payment_rejection_reason text,
  order_is_preorder boolean,
  order_release_at_snapshot timestamptz,
  ebook_release_at timestamptz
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
    coalesce(o.buyer_name_snapshot, b.name),
    b.email,
    coalesce(o.buyer_mobile_snapshot, b.mobile),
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
    ),
    mp.status::text,
    mp.reference,
    mp.submitted_at,
    mp.rejection_reason,
    o.is_preorder,
    o.release_at_snapshot,
    e.release_at
  from public.orders o
  join public.ebooks e on e.id = o.ebook_id
  join public.buyers b on b.id = o.buyer_id
  left join public.purchases p on p.order_id = o.id
  left join lateral (
    select s.status, s.reference, s.submitted_at, s.rejection_reason
    from public.manual_payment_submissions s
    where s.order_id = o.id
    order by s.submitted_at desc
    limit 1
  ) mp on true
  where o.order_number = upper(trim(p_order_number))
  limit 1;
$$;

revoke all on function public.get_public_order(text) from public;
revoke all on function public.get_public_order(text) from anon, authenticated;
grant execute on function public.get_public_order(text) to service_role;
