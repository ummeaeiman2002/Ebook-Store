-- Security audit fixes (2026-12-12): refund-pending amounts, stronger
-- payment-reference normalization, and deduped audit queue entries
-- for duplicate/card-disabled payments. Additive only; apply before
-- deploying the matching code.

-- 1. How much the owner still has to return on a cancelled or
-- duplicate-paid order, snapshotted from the buyer's stated amount
-- (or entered by the admin). Null when no amount is known, for
-- example rows flagged before this migration.
alter table public.orders
  add column if not exists refund_pending_amount_pkr integer
    check (refund_pending_amount_pkr is null or refund_pending_amount_pkr > 0),
  add column if not exists refund_pending_amount_usd_cents integer
    check (
      refund_pending_amount_usd_cents is null
      or refund_pending_amount_usd_cents > 0
    );

comment on column public.orders.refund_pending_amount_pkr is
  'PKR amount the owner still has to return while refund_pending is true. Cleared when the refund is marked returned.';
comment on column public.orders.refund_pending_amount_usd_cents is
  'USD amount (cents) the owner still has to return while refund_pending is true. Cleared when the refund is marked returned.';

-- 2. Stronger reference normalization, matching
-- normalizePaymentReference in the app: only [A-Z0-9] kept, leading
-- zeros stripped from purely numeric references. Existing rows are
-- rewritten to the canonical form. If two live proofs would collide
-- after normalization (only possible for rows stored before this
-- rule), the earliest keeps the canonical form and the later row is
-- left untouched for manual review instead of failing the migration;
-- the app-level duplicate check still blocks new submissions against
-- the canonical row. Rejected rows are always normalized so a
-- rejected payment cannot be recycled onto another order.
drop index if exists public.manual_payment_reference_live_idx;

with normalized as (
  select
    id,
    status,
    submitted_at,
    case
      when regexp_replace(upper(reference), '[^A-Z0-9]', '', 'g') ~ '^[0-9]+$'
        then regexp_replace(
          regexp_replace(upper(reference), '[^A-Z0-9]', '', 'g'),
          '^0+(?=[0-9])',
          ''
        )
      else regexp_replace(upper(reference), '[^A-Z0-9]', '', 'g')
    end as norm
  from public.manual_payment_submissions
),
ranked as (
  select
    id,
    status,
    norm,
    row_number() over (
      partition by norm
      order by
        (status in ('pending_review', 'approved')) desc,
        submitted_at asc
    ) as rn
  from normalized
)
update public.manual_payment_submissions s
set reference = r.norm
from ranked r
where s.id = r.id
  and s.reference <> r.norm
  and (r.status = 'rejected' or r.rn = 1);

-- Stored references are canonical, so a plain unique index on the
-- stored value dedupes live proofs (and tolerates any legacy
-- un-normalized collision row left above).
create unique index if not exists manual_payment_reference_live_idx
  on public.manual_payment_submissions (reference)
  where status in ('pending_review', 'approved');

-- 3. One admin-queue/audit entry per duplicate or card-disabled
-- payment event, however many times the webhook or approval retries.
create unique index if not exists admin_audit_card_disabled_payment_idx
  on public.admin_audit_logs ((metadata ->> 'polar_order_id'))
  where action = 'card_disabled_payment_refund_needed';

create unique index if not exists admin_audit_manual_duplicate_idx
  on public.admin_audit_logs ((metadata ->> 'submission_id'))
  where action = 'manual_duplicate_refund_needed';
