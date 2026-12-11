-- Reviews (12 Dec 2026): only buyers with a paid (not refunded)
-- order for the ebook can review it, verified by order number +
-- checkout email. One review per order. New reviews wait in
-- 'pending' until the owner approves them in the admin panel.

create type public.review_status as enum ('pending', 'approved', 'hidden');

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id) on delete cascade,
  ebook_id uuid not null references public.ebooks (id) on delete cascade,
  buyer_id uuid not null references public.buyers (id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  body text not null default '' check (char_length(body) <= 500),
  display_name text not null check (char_length(trim(display_name)) between 1 and 80),
  status public.review_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists reviews_ebook_status_idx
  on public.reviews (ebook_id, status, created_at desc);

comment on table public.reviews is
  'Buyer reviews. One per paid order; approved reviews are public.';

alter table public.reviews enable row level security;

-- The public may read approved reviews only. Writes go through the
-- service role after order+email verification.
drop policy if exists reviews_public_read_approved on public.reviews;
create policy reviews_public_read_approved
  on public.reviews
  for select
  to anon, authenticated
  using (status = 'approved');

revoke all on public.reviews from anon, authenticated;
grant select on public.reviews to anon, authenticated;
