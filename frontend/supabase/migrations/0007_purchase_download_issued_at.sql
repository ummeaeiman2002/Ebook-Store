-- Phase 9 / B2: remember download-link issuance on the purchase itself.
--
-- Retention cleanup (see /api/cron/cleanup) deletes expired download_links
-- rows. A link-row count can therefore no longer be the source of truth for
-- "a link was already issued": after cleanup, buyer self-service would
-- silently become available again. The constitution (§6) requires that
-- expired links are never renewable by the buyer through a public endpoint.
--
-- purchases.download_issued_at records the first issuance and survives link
-- cleanup. Buyer self-service delivery is only allowed while it is null;
-- admin reissue remains available at any time.

alter table public.purchases
  add column if not exists download_issued_at timestamptz;

comment on column public.purchases.download_issued_at is
  'Timestamp of the first download-link issuance for this purchase. Buyer self-service delivery is only allowed while null; admin reissue is unaffected.';

-- Backfill from existing link history so deployments with prior data keep
-- the "already issued" state once cleanup starts removing old link rows.
update public.purchases as p
set download_issued_at = (
  select min(dl.created_at)
  from public.download_links as dl
  where dl.purchase_id = p.id
)
where p.download_issued_at is null
  and exists (
    select 1 from public.download_links as dl where dl.purchase_id = p.id
  );

-- has_download_link must survive retention cleanup of download_links rows,
-- so it is now derived from purchases.download_issued_at instead of counting
-- link rows. has_active_download_link still reflects live links.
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
