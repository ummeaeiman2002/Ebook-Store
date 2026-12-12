-- Manual-only launch (owner decision 2026-12-12): international buyers
-- pay by bank remittance in USD and upload a screenshot, exactly like
-- the Pakistan JazzCash/Easypaisa manual flow. The stated amount for
-- USD proofs is stored in cents next to the existing PKR column so
-- the admin can compare expected vs sent in either currency.

alter table public.manual_payment_submissions
  add column if not exists stated_amount_usd_cents integer
    check (stated_amount_usd_cents is null or stated_amount_usd_cents > 0);

comment on column public.manual_payment_submissions.stated_amount_usd_cents is
  'Amount the buyer says they sent for a USD bank-remittance order, in cents. Null for PKR proofs and older rows.';
