-- Store settings (12 Dec 2026): admin-panel card-payment switch.
--
-- Card payments need BOTH switches on: the CARD_PAYMENTS_ENABLED
-- server setting (master safety, hosting dashboard only) AND this
-- admin-panel toggle. Either one off means manual payments only
-- (JazzCash/Easypaisa/bank transfer) and no card/Polar wording
-- anywhere buyer-facing. Default is OFF for the manual-only launch.
--
-- Single-row table: id is always true. No anon/authenticated
-- policies: read and written only through the service role in
-- server code (gating checks and the admin settings page).

create table if not exists public.store_settings (
  id boolean primary key default true check (id),
  card_payments_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);

comment on table public.store_settings is
  'Single-row store settings. card_payments_enabled is the admin-panel card switch; card checkout also needs the CARD_PAYMENTS_ENABLED server setting. Default off (manual-only launch).';

insert into public.store_settings (id, card_payments_enabled)
values (true, false)
on conflict (id) do nothing;

alter table public.store_settings enable row level security;

revoke all on public.store_settings from anon, authenticated;
