-- Payment proof screenshots: buyers pay from their bank/wallet app and
-- upload a screenshot with their manual payment submission. The admin
-- verifies the screenshot before approving.
--
-- Security model:
--   * Screenshots live in a private bucket. Buyers never get storage
--     credentials; the server uploads with the service role after
--     validating type and size.
--   * Only admins can read screenshots, through short-lived signed URLs.
--   * A screenshot is evidence for review only; it never marks an order
--     paid by itself.

alter table public.manual_payment_submissions
  add column screenshot_path text
    check (
      screenshot_path is null
      or char_length(screenshot_path) between 1 and 300
    );

comment on column public.manual_payment_submissions.screenshot_path is
  'Private payment-proofs storage path of the buyer-uploaded payment screenshot.';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'payment-proofs',
    'payment-proofs',
    false,
    5242880,
    array['image/jpeg', 'image/png', 'image/webp']
  )
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Admins can view payment proof screenshots"
on storage.objects for select to authenticated
using (bucket_id = 'payment-proofs' and public.is_admin());

create policy "Admins can delete payment proof screenshots"
on storage.objects for delete to authenticated
using (bucket_id = 'payment-proofs' and public.is_admin());
