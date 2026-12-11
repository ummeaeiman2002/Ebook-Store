-- Security hardening (2026-12-11 audit fixes):
-- 1. Refunds must be recordable for Polar/manual payments, not only Whop.
-- 2. Orders snapshot the buyer's name/mobile so a later unverified checkout
--    can never rewrite the watermark identity of an earlier paid order.
-- 3. Manual payment proofs are deduplicated by transaction reference and
--    screenshot hash so one real payment cannot "pay" many orders.
-- 4. get_public_order is no longer callable directly with the public anon
--    key; the app calls it with the service role behind its rate limiter.

-- 1. Relax the Whop-only refund constraint from 0006. A refunded order must
-- have been paid and carry a refund timestamp, whatever the provider.
alter table public.orders
  drop constraint if exists orders_refund_requires_payment;

alter table public.orders
  add constraint orders_refund_requires_payment
  check (
    status <> 'refunded'
    or (
      paid_at is not null
      and refunded_at is not null
    )
  );

-- 2. Buyer identity snapshot on the order. The watermark is generated from
-- the snapshot taken at checkout, never from a later-mutated buyer row.
alter table public.orders
  add column if not exists buyer_name_snapshot text,
  add column if not exists buyer_mobile_snapshot text;

comment on column public.orders.buyer_name_snapshot is
  'Buyer name captured at checkout; used for the PDF watermark.';
comment on column public.orders.buyer_mobile_snapshot is
  'Buyer mobile captured at checkout; used for the PDF watermark.';

update public.orders o
set
  buyer_name_snapshot = b.name,
  buyer_mobile_snapshot = b.mobile
from public.buyers b
where b.id = o.buyer_id
  and o.buyer_name_snapshot is null;

-- 3. Proof deduplication. The same transaction reference or the same
-- screenshot bytes may not back two live (pending or approved) proofs.
alter table public.manual_payment_submissions
  add column if not exists screenshot_sha256 text
  check (screenshot_sha256 is null or screenshot_sha256 ~ '^[0-9a-f]{64}$');

comment on column public.manual_payment_submissions.screenshot_sha256 is
  'SHA-256 of the screenshot bytes, used to detect reused payment proofs.';

create unique index if not exists manual_payment_reference_live_idx
  on public.manual_payment_submissions (upper(btrim(reference)))
  where status in ('pending_review', 'approved');

create unique index if not exists manual_payment_screenshot_live_idx
  on public.manual_payment_submissions (screenshot_sha256)
  where screenshot_sha256 is not null
    and status in ('pending_review', 'approved');

-- 4. Public order lookup: server-side only. The order page resolves orders
-- through the service-role client behind the app rate limiter, so direct
-- PostgREST calls with the anon key can no longer bypass throttling.
-- The function also returns the checkout snapshot identity when present.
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
  manual_payment_rejection_reason text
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
    mp.rejection_reason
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
