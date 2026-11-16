-- Manual payments: buyers pay the store owner directly (bank transfer,
-- JazzCash, Easypaisa) and submit a transaction reference for review.
--
-- Security model:
--   * Buyers can only create a pending submission for their own order number.
--   * Submissions are never trusted to mark an order paid.
--   * Only an authenticated admin action can approve a submission, which is
--     the only path that moves an order from pending_payment to paid.
--   * At most one pending submission may exist per order so reviews cannot
--     pile up and confuse fulfilment.

create table public.manual_payment_submissions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  payment_method text not null
    check (payment_method in ('bank_transfer', 'jazzcash', 'easypaisa')),
  reference text not null
    check (char_length(reference) between 1 and 200),
  note text
    check (note is null or char_length(note) <= 1000),
  status text not null default 'pending_review'
    check (status in ('pending_review', 'approved', 'rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null,
  rejection_reason text
    check (rejection_reason is null or char_length(rejection_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint manual_payment_submissions_review_state check (
    (
      status = 'pending_review'
      and reviewed_at is null
      and reviewed_by is null
      and rejection_reason is null
    )
    or
    (
      status = 'approved'
      and reviewed_at is not null
      and rejection_reason is null
    )
    or
    (
      status = 'rejected'
      and reviewed_at is not null
      and rejection_reason is not null
    )
  )
);

create index manual_payment_submissions_order_id_idx
on public.manual_payment_submissions (order_id);

create index manual_payment_submissions_status_idx
on public.manual_payment_submissions (status);

create unique index manual_payment_submissions_one_pending_per_order
on public.manual_payment_submissions (order_id)
where status = 'pending_review';

create trigger manual_payment_submissions_set_updated_at
before update on public.manual_payment_submissions
for each row execute function public.set_updated_at();

comment on table public.manual_payment_submissions is
  'Buyer-submitted manual payment proofs. Only an admin approval marks the order paid.';

alter table public.manual_payment_submissions enable row level security;

create policy "Admins can view manual payment submissions"
on public.manual_payment_submissions for select to authenticated
using (public.is_admin());

-- The public order page needs the latest submission state so buyers can see
-- "awaiting review" / rejection reasons. Recreate the RPC with four extra
-- columns at the end (existing callers keep working).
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
    ),
    mps.status,
    mps.reference,
    mps.submitted_at,
    mps.rejection_reason
  from public.orders o
  join public.ebooks e on e.id = o.ebook_id
  join public.buyers b on b.id = o.buyer_id
  left join public.purchases p on p.order_id = o.id
  left join lateral (
    select
      m.status,
      m.reference,
      m.submitted_at,
      m.rejection_reason
    from public.manual_payment_submissions m
    where m.order_id = o.id
    order by m.submitted_at desc
    limit 1
  ) mps on true
  where o.order_number = upper(trim(p_order_number))
  limit 1;
$$;

revoke all on function public.get_public_order(text) from public;
grant execute on function public.get_public_order(text) to anon, authenticated;

comment on function public.get_public_order(text) is
  'Public order page lookup. Requires the non-guessable order number and returns only buyer-relevant fields plus latest manual payment state.';
