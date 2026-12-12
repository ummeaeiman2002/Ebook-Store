-- One-click admin buyer messages (owner request 2026-12-12): the
-- latest preset message the admin sent/copied for an order (fraud or
-- mismatch templates) is stored on the order so the buyer order page
-- shows the same plain status + message, and a cancelled
-- wrong-amount order records that the owner still has to return the
-- money herself (refund_pending; the refund itself stays manual).
-- get_public_order is recreated with the three new fields (same
-- drop/recreate pattern as 0015/0019, service-role only).

alter table public.orders
  add column if not exists admin_message text
    check (admin_message is null or char_length(admin_message) <= 2000),
  add column if not exists admin_message_at timestamptz,
  add column if not exists refund_pending boolean not null default false;

comment on column public.orders.admin_message is
  'Latest preset admin message shown to the buyer on the order page.';
comment on column public.orders.refund_pending is
  'True when a cancelled order still needs the owner to return the money manually.';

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
  bundle_slug text,
  order_admin_message text,
  order_admin_message_at timestamptz,
  order_refund_pending boolean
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
    bu.slug,
    o.admin_message,
    o.admin_message_at,
    o.refund_pending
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
