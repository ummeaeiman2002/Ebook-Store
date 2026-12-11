-- Discount codes (12 Dec 2026): percent-off codes the owner creates
-- for offers (e.g. EID20 = 20% off). Codes are validated server-side
-- at checkout and snapshot onto the order; the order amount columns
-- always hold the final amount actually charged, so Polar
-- reconciliation and JazzCash proof amounts use the discounted total.

create table if not exists public.discount_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  percent_off integer not null check (percent_off between 1 and 90),
  ebook_id uuid references public.ebooks (id) on delete set null,
  expires_at timestamptz,
  max_uses integer check (max_uses is null or max_uses > 0),
  uses_count integer not null default 0 check (uses_count >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Codes are stored normalized to upper case; enforce uniqueness
-- case-insensitively at the database level too.
create unique index if not exists discount_codes_code_upper_idx
  on public.discount_codes (upper(code));

comment on table public.discount_codes is
  'Percent-off discount codes. ebook_id null means the code applies to every ebook.';
comment on column public.discount_codes.uses_count is
  'Incremented atomically when an order using this code is paid.';

alter table public.discount_codes enable row level security;

-- No anon/authenticated policies: codes are read and written only
-- through the service role (server-side validation and admin panel).
revoke all on public.discount_codes from anon, authenticated;

-- Order snapshot of the discount applied at checkout.
alter table public.orders
  add column if not exists discount_code_id uuid
    references public.discount_codes (id) on delete set null,
  add column if not exists discount_code text,
  add column if not exists discount_percent integer,
  add column if not exists amount_before_discount_pkr integer,
  add column if not exists amount_before_discount_usd_cents integer,
  add column if not exists discount_amount_pkr integer,
  add column if not exists discount_amount_usd_cents integer;

comment on column public.orders.discount_code is
  'Discount code text snapshot; amount_* columns hold the final charged amount.';

-- Atomic usage increment: returns true only when a use was recorded.
-- A code at its max_uses stops counting, so paid orders racing for
-- the last use cannot overshoot.
create or replace function public.increment_discount_use(p_code_id uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  update public.discount_codes
  set uses_count = uses_count + 1,
      updated_at = now()
  where id = p_code_id
    and (max_uses is null or uses_count < max_uses)
  returning true;
$$;

revoke all on function public.increment_discount_use(uuid) from public;
revoke all on function public.increment_discount_use(uuid) from anon, authenticated;
grant execute on function public.increment_discount_use(uuid) to service_role;

-- Public order lookup gains the discount snapshot so the order page
-- can show the price breakdown. Drop and recreate (same pattern as
-- 0012/0014).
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
  order_discount_amount_usd_cents integer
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
    o.discount_amount_usd_cents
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
