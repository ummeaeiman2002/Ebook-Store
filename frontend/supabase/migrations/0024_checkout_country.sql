-- Fraud check on manual approvals (owner request 2026-12-12): record
-- the buyer's IP-geo country at checkout so the admin approval screen
-- can flag mismatches, for example an international (USD) order whose
-- proof was paid in PKR by someone in Pakistan, or a non-PK checkout
-- claiming a JazzCash payment. Country is best-effort geo from the
-- trusted edge header, never used for authorization.

alter table public.orders
  add column if not exists checkout_country text
    check (checkout_country is null or checkout_country ~ '^[A-Z]{2}$');

comment on column public.orders.checkout_country is
  'Buyer IP-geo country (ISO 3166-1 alpha-2) at checkout, from the trusted edge header. Null when unknown or for orders placed before migration 0024.';
