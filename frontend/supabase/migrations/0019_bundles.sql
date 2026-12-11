-- Bundles (12 Dec 2026): sell several ebooks together at one bundle
-- price that is strictly below the sum of the parts. A bundle order
-- carries bundle_id (ebook_id null) plus one order_items row per
-- included ebook; each item unlocks on its own release date and gets
-- its own purchase + one-time download link.

create table if not exists public.bundles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text not null default '' check (char_length(description) <= 5000),
  price_pkr integer not null check (price_pkr >= 0),
  price_usd_cents integer check (price_usd_cents is null or price_usd_cents >= 0),
  cover_path text check (cover_path is null or char_length(cover_path) <= 500),
  status public.ebook_status not null default 'draft',
  polar_product_id text,
  polar_price_id text,
  polar_price_amount_cents integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bundles_status_idx on public.bundles (status);
create index if not exists bundles_created_at_idx on public.bundles (created_at desc);

comment on table public.bundles is
  'Ebook bundles sold at one price below the sum of the parts.';

create trigger bundles_set_updated_at
before update on public.bundles
for each row execute function public.set_updated_at();

create table if not exists public.bundle_ebooks (
  bundle_id uuid not null references public.bundles (id) on delete cascade,
  ebook_id uuid not null references public.ebooks (id) on delete restrict,
  sort_order integer not null default 0,
  primary key (bundle_id, ebook_id)
);

create index if not exists bundle_ebooks_ebook_id_idx
  on public.bundle_ebooks (ebook_id);

comment on table public.bundle_ebooks is
  'Ebooks included in a bundle, in display order.';

-- Orders: a bundle order sets bundle_id and leaves ebook_id null.
alter table public.orders
  add column if not exists bundle_id uuid
    references public.bundles (id) on delete restrict;

alter table public.orders alter column ebook_id drop not null;

alter table public.orders
  add constraint orders_product_check
  check (ebook_id is not null or bundle_id is not null);

create index if not exists orders_bundle_id_idx on public.orders (bundle_id);

-- One row per ebook inside a bundle order, snapshotting that ebook's
-- pre-order state at purchase time. Delivery follows the ebook's
-- current release_at, same as single-ebook pre-orders.
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  ebook_id uuid not null references public.ebooks (id) on delete restrict,
  is_preorder boolean not null default false,
  release_at_snapshot timestamptz,
  unique (order_id, ebook_id)
);

create index if not exists order_items_order_id_idx
  on public.order_items (order_id);
create index if not exists order_items_ebook_id_idx
  on public.order_items (ebook_id);

comment on table public.order_items is
  'Per-ebook rows of a bundle order with the pre-order snapshot.';

-- Purchases: one purchase per (order, ebook) instead of one per order,
-- so each bundle item gets its own personalized PDF and one-time link.
alter table public.purchases
  drop constraint if exists purchases_order_id_key;

alter table public.purchases
  add constraint purchases_order_ebook_key unique (order_id, ebook_id);

create index if not exists purchases_order_id_idx
  on public.purchases (order_id);

-- Reviews: a bundle buyer may review each included ebook once.
alter table public.reviews
  drop constraint if exists reviews_order_id_key;

alter table public.reviews
  add constraint reviews_order_ebook_key unique (order_id, ebook_id);

-- RLS: service-role only for writes; admins may read/manage through
-- their authenticated session (same pattern as ebooks). No anon
-- policies: the storefront reads the published views below.
alter table public.bundles enable row level security;
alter table public.bundle_ebooks enable row level security;
alter table public.order_items enable row level security;

revoke all on public.bundles from anon, authenticated;
revoke all on public.bundle_ebooks from anon, authenticated;
revoke all on public.order_items from anon, authenticated;

create policy "Admins can manage bundles"
on public.bundles for all to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "Admins can manage bundle ebooks"
on public.bundle_ebooks for all to authenticated
using (public.is_admin())
with check (public.is_admin());

create policy "Admins can view order items"
on public.order_items for select to authenticated
using (public.is_admin());

-- Table privileges for the admin session (RLS above still gates every
-- row to admins; anon keeps no access at all).
grant select, insert, update, delete on public.bundles to authenticated;
grant select, insert, update, delete on public.bundle_ebooks to authenticated;
grant select on public.order_items to authenticated;

-- Public catalog projections (same pattern as published_ebooks): only
-- published bundles and their published ebooks, no private paths.
create view public.published_bundles
with (security_invoker = false)
as
select
  id,
  name,
  slug,
  description,
  price_pkr,
  price_usd_cents,
  cover_path,
  created_at,
  updated_at
from public.bundles
where status = 'published';

comment on view public.published_bundles is
  'Published bundle catalog fields safe for anonymous read.';

revoke all on public.published_bundles from anon, authenticated;
grant select on public.published_bundles to anon, authenticated;

create view public.published_bundle_items
with (security_invoker = false)
as
select
  be.bundle_id,
  be.sort_order,
  e.id as ebook_id,
  e.title,
  e.slug,
  e.description,
  e.price_pkr,
  e.price_usd_cents,
  e.cover_path,
  e.release_at,
  e.preorder_price_pkr,
  e.preorder_price_usd_cents,
  e.sample_enabled,
  e.sample_page_count,
  (e.sample_enabled and e.pdf_path is not null) as sample_available
from public.bundle_ebooks be
join public.bundles b on b.id = be.bundle_id
join public.ebooks e on e.id = be.ebook_id
where b.status = 'published'
  and e.status = 'published';

comment on view public.published_bundle_items is
  'Published ebooks inside published bundles, safe for anonymous read.';

revoke all on public.published_bundle_items from anon, authenticated;
grant select on public.published_bundle_items to anon, authenticated;

-- Public order lookup: ebook fields become nullable (bundle orders
-- have no single ebook), bundle identity is added, and the purchase
-- lateral keeps single-ebook behavior (first purchase by created_at).
-- The bundle order page fetches per-item delivery server-side.
-- Drop and recreate (same pattern as 0015).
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
  ebook_release_at timestamptz,
  order_discount_code text,
  order_discount_percent integer,
  order_amount_before_discount_pkr integer,
  order_amount_before_discount_usd_cents integer,
  order_discount_amount_pkr integer,
  order_discount_amount_usd_cents integer,
  bundle_id uuid,
  bundle_name text,
  bundle_slug text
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
    e.release_at,
    o.discount_code,
    o.discount_percent,
    o.amount_before_discount_pkr,
    o.amount_before_discount_usd_cents,
    o.discount_amount_pkr,
    o.discount_amount_usd_cents,
    bu.id,
    bu.name,
    bu.slug
  from public.orders o
  left join public.ebooks e on e.id = o.ebook_id
  left join public.bundles bu on bu.id = o.bundle_id
  join public.buyers b on b.id = o.buyer_id
  left join lateral (
    select pu.id, pu.pdf_status, pu.watermark_acknowledged_at,
      pu.download_issued_at
    from public.purchases pu
    where pu.order_id = o.id
    order by pu.created_at asc
    limit 1
  ) p on true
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
