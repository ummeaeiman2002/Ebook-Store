-- Phase 2: core schema for the single-author ebook store.
-- Payments are intentionally out of scope until an automated gateway is added.

create extension if not exists pgcrypto;

create type public.ebook_status as enum ('draft', 'published', 'archived');
create type public.order_status as enum (
  'pending_payment',
  'paid',
  'failed',
  'cancelled',
  'refunded'
);
create type public.pdf_status as enum ('pending', 'generating', 'ready', 'failed');

create table public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

comment on table public.admin_users is
  'Allowlist of Supabase Auth users allowed to administer the store. Managed server-side only.';

create table public.ebooks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text not null default '' check (char_length(description) <= 5000),
  price_pkr integer not null check (price_pkr >= 0),
  cover_path text check (cover_path is null or char_length(cover_path) <= 500),
  pdf_path text check (pdf_path is null or char_length(pdf_path) <= 500),
  status public.ebook_status not null default 'draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ebooks_status_idx on public.ebooks (status);
create index ebooks_created_at_idx on public.ebooks (created_at desc);

create table public.buyers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  email text not null unique check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  mobile text not null check (mobile ~ '^[0-9+\-\s()]{7,20}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique check (char_length(order_number) between 16 and 64),
  ebook_id uuid not null references public.ebooks (id) on delete restrict,
  buyer_id uuid not null references public.buyers (id) on delete restrict,
  amount_pkr integer not null check (amount_pkr >= 0),
  currency text not null default 'PKR' check (currency = 'PKR'),
  status public.order_status not null default 'pending_payment',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index orders_buyer_id_idx on public.orders (buyer_id);
create index orders_ebook_id_idx on public.orders (ebook_id);
create index orders_status_idx on public.orders (status);
create index orders_created_at_idx on public.orders (created_at desc);

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id) on delete restrict,
  ebook_id uuid not null references public.ebooks (id) on delete restrict,
  buyer_id uuid not null references public.buyers (id) on delete restrict,
  pdf_path text check (pdf_path is null or char_length(pdf_path) <= 500),
  pdf_status public.pdf_status not null default 'pending',
  watermark_acknowledged_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index purchases_buyer_id_idx on public.purchases (buyer_id);
create index purchases_ebook_id_idx on public.purchases (ebook_id);
create index purchases_pdf_status_idx on public.purchases (pdf_status);

create table public.download_links (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases (id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at > created_at)
);

create index download_links_purchase_id_idx on public.download_links (purchase_id);
create index download_links_expires_at_idx on public.download_links (expires_at);

create table public.admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_user_id uuid references auth.users (id) on delete set null,
  action text not null check (char_length(action) between 1 and 100),
  entity_type text not null check (char_length(entity_type) between 1 and 50),
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now()
);

create index admin_audit_logs_created_at_idx on public.admin_audit_logs (created_at desc);
create index admin_audit_logs_admin_user_id_idx on public.admin_audit_logs (admin_user_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger ebooks_set_updated_at
before update on public.ebooks
for each row execute function public.set_updated_at();

create trigger buyers_set_updated_at
before update on public.buyers
for each row execute function public.set_updated_at();

create trigger orders_set_updated_at
before update on public.orders
for each row execute function public.set_updated_at();

create trigger purchases_set_updated_at
before update on public.purchases
for each row execute function public.set_updated_at();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_users where user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

alter table public.admin_users enable row level security;
alter table public.ebooks enable row level security;
alter table public.buyers enable row level security;
alter table public.orders enable row level security;
alter table public.purchases enable row level security;
alter table public.download_links enable row level security;
alter table public.admin_audit_logs enable row level security;

create policy "Admins can view their own admin record"
on public.admin_users for select to authenticated
using (user_id = (select auth.uid()));

create policy "Admins can manage ebooks"
on public.ebooks for all to authenticated
using (public.is_admin())
with check (public.is_admin());

-- Public catalog reads a safe projection so private storage paths never leak.
create view public.published_ebooks
with (security_invoker = false)
as
select
  id,
  title,
  slug,
  description,
  price_pkr,
  cover_path,
  created_at,
  updated_at
from public.ebooks
where status = 'published';

comment on view public.published_ebooks is
  'Published ebook catalog fields safe for anonymous read. Excludes private PDF paths.';

revoke all on public.published_ebooks from anon, authenticated;
grant select on public.published_ebooks to anon, authenticated;

create policy "Admins can view buyers"
on public.buyers for select to authenticated
using (public.is_admin());

create policy "Admins can view orders"
on public.orders for select to authenticated
using (public.is_admin());

create policy "Admins can view purchases"
on public.purchases for select to authenticated
using (public.is_admin());

create policy "Admins can view download links"
on public.download_links for select to authenticated
using (public.is_admin());

create policy "Admins can view audit logs"
on public.admin_audit_logs for select to authenticated
using (public.is_admin());
