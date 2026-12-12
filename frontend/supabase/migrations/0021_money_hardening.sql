-- Money hardening (12 Dec 2026 pre-launch audit, batch A).
-- Apply this migration BEFORE deploying the matching code: the app
-- reads/writes the new columns and calls the new functions.
--
-- 1. Cumulative Polar refunds per order (partial refunds add up).
-- 2. Discount use counting becomes claim-based and idempotent, and
--    discount capacity is reserved atomically at order creation.
-- 3. Manual payment proofs capture the buyer-stated amount and the
--    transaction reference is stored normalized (no spaces/dashes,
--    upper case) so dedupe cannot be dodged by reformatting.
-- 4. Audit-log uniqueness for refund/duplicate-payment queue entries
--    so webhook retries cannot create duplicate admin work.

-- 1. Cumulative refunded USD cents (includes any tax portion Polar
--    refunded on top of the ebook subtotal).
alter table public.orders
  add column if not exists refunded_usd_cents integer not null default 0
    check (refunded_usd_cents >= 0);

comment on column public.orders.refunded_usd_cents is
  'Cumulative USD cents refunded via Polar (partial refunds add up).';

-- 2a. Discount counting claim. Set exactly once per paid order, so
--     duplicate webhooks/approvals can safely re-drive counting.
alter table public.orders
  add column if not exists discount_counted_at timestamptz;

comment on column public.orders.discount_counted_at is
  'When this order''s discount use was claimed for counting (idempotency).';

-- Orders already paid before this migration were counted under the
-- old flow; mark them claimed so a re-drive cannot double-count.
update public.orders
set discount_counted_at = coalesce(paid_at, now())
where discount_code_id is not null
  and status in ('paid', 'refunded')
  and discount_counted_at is null;

-- 2b. Atomic discount reservation at order creation. The order row is
--     inserted first (pending), then this function decides under an
--     advisory lock whether it fits the cap: paid uses plus unexpired
--     pending holds created no later than this order. First-come
--     wins; a refused order is deleted by the app and the buyer sees
--     the code as exhausted. Pending orders expire after 7 days, so
--     stale holds stop counting on their own.
create or replace function public.reserve_discount_use(
  p_code_id uuid,
  p_order_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_max_uses integer;
  v_uses_count integer;
  v_order_created_at timestamptz;
  v_pending_holds integer;
begin
  perform pg_advisory_xact_lock(hashtext('discount-reserve:' || p_code_id::text));

  select max_uses, uses_count
    into v_max_uses, v_uses_count
    from public.discount_codes
   where id = p_code_id;

  if not found then
    return false;
  end if;

  if v_max_uses is null then
    return true;
  end if;

  select created_at
    into v_order_created_at
    from public.orders
   where id = p_order_id
     and discount_code_id = p_code_id;

  if not found then
    return false;
  end if;

  select count(*)
    into v_pending_holds
    from public.orders
   where discount_code_id = p_code_id
     and status = 'pending_payment'
     and created_at > now() - interval '7 days'
     and (created_at, id) <= (v_order_created_at, p_order_id);

  return v_uses_count + v_pending_holds <= v_max_uses;
end;
$$;

revoke all on function public.reserve_discount_use(uuid, uuid) from public;
revoke all on function public.reserve_discount_use(uuid, uuid) from anon, authenticated;
grant execute on function public.reserve_discount_use(uuid, uuid) to service_role;

-- 2c. Cumulative refund recording, deduped by Polar refund id. The
--     audit row is the dedupe marker; inserting it and adding to the
--     cumulative total happen in one transaction, so a duplicate
--     delivery (refund.created + refund.updated, or a retry) can
--     never add the same refund twice.
create or replace function public.record_polar_refund(
  p_order_id uuid,
  p_polar_order_id text,
  p_polar_refund_id text,
  p_amount_usd_cents integer
)
returns table (cumulative_usd_cents integer, duplicate boolean)
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    insert into public.admin_audit_logs (
      admin_user_id, action, entity_type, entity_id, metadata
    ) values (
      null,
      'polar_refund_recorded',
      'order',
      p_order_id,
      jsonb_build_object(
        'polar_order_id', p_polar_order_id,
        'polar_refund_id', p_polar_refund_id,
        'refund_amount_usd_cents', p_amount_usd_cents
      )
    );
  exception
    when unique_violation then
      return query
        select o.refunded_usd_cents, true
          from public.orders o
         where o.id = p_order_id;
      return;
  end;

  return query
    update public.orders o
       set refunded_usd_cents = o.refunded_usd_cents + p_amount_usd_cents
     where o.id = p_order_id
    returning o.refunded_usd_cents, false;
end;
$$;

revoke all on function public.record_polar_refund(uuid, text, text, integer) from public;
revoke all on function public.record_polar_refund(uuid, text, text, integer) from anon, authenticated;
grant execute on function public.record_polar_refund(uuid, text, text, integer) to service_role;

-- 2d. Sync the cumulative total from Polar's own refunded_amount
--     (order.updated). Only ever raises the stored total.
create or replace function public.sync_polar_refunded_amount(
  p_order_id uuid,
  p_refunded_usd_cents integer
)
returns integer
language sql
security definer
set search_path = public
as $$
  update public.orders
     set refunded_usd_cents = greatest(refunded_usd_cents, p_refunded_usd_cents)
   where id = p_order_id
  returning refunded_usd_cents;
$$;

revoke all on function public.sync_polar_refunded_amount(uuid, integer) from public;
revoke all on function public.sync_polar_refunded_amount(uuid, integer) from anon, authenticated;
grant execute on function public.sync_polar_refunded_amount(uuid, integer) to service_role;

-- 3. Buyer-stated amount on manual payment proofs (whole PKR).
alter table public.manual_payment_submissions
  add column if not exists stated_amount_pkr integer
    check (stated_amount_pkr is null or stated_amount_pkr > 0);

comment on column public.manual_payment_submissions.stated_amount_pkr is
  'Amount the buyer says they sent (PKR); admin compares it with the order amount.';

-- Normalize existing references, then dedupe on the normalized form.
update public.manual_payment_submissions
set reference = upper(regexp_replace(reference, '[\s-]', '', 'g'))
where reference <> upper(regexp_replace(reference, '[\s-]', '', 'g'));

drop index if exists public.manual_payment_reference_live_idx;

create unique index manual_payment_reference_live_idx
  on public.manual_payment_submissions
    (upper(regexp_replace(reference, '[\s-]', '', 'g')))
  where status in ('pending_review', 'approved');

-- 4. One admin-queue/audit entry per external payment event, however
--    many times Polar retries the webhook.
create unique index if not exists admin_audit_polar_refund_recorded_idx
  on public.admin_audit_logs ((metadata ->> 'polar_refund_id'))
  where action = 'polar_refund_recorded';

create unique index if not exists admin_audit_polar_refund_confirmed_idx
  on public.admin_audit_logs ((metadata ->> 'polar_order_id'))
  where action = 'polar_refund_confirmed';

create unique index if not exists admin_audit_duplicate_payment_idx
  on public.admin_audit_logs ((metadata ->> 'polar_order_id'))
  where action = 'duplicate_payment_refund_needed';

create unique index if not exists admin_audit_expired_payment_idx
  on public.admin_audit_logs ((metadata ->> 'polar_order_id'))
  where action = 'expired_order_payment_refund_needed';

create unique index if not exists admin_audit_manual_refund_idx
  on public.admin_audit_logs (entity_id)
  where action = 'order.manual_refund';
