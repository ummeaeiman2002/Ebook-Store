-- Phase 6: capability-based public order lookup.
-- The order number is a non-guessable secret held by the buyer. This
-- SECURITY DEFINER function exposes only the fields needed to render the
-- buyer's own order page and delivery state, without granting anon table read
-- access to orders, buyers, purchases, or download_links.

create or replace function public.get_public_order(p_order_number text)
returns table (
  order_id uuid,
  order_number text,
  order_status public.order_status,
  amount_pkr integer,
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
    coalesce(
      exists (
        select 1 from public.download_links dl
        where dl.purchase_id = p.id
      ),
      false
    ),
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

comment on function public.get_public_order(text) is
  'Public order page lookup. Requires the non-guessable order number and returns only buyer-relevant fields.';

-- Enforce at most one non-revoked download link per purchase. Admin reissues
-- revoke the previous link before inserting a replacement.
create unique index if not exists download_links_one_unrevoked_per_purchase
on public.download_links (purchase_id)
where revoked_at is null;
