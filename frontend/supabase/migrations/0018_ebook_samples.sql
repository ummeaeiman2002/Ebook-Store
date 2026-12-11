-- Free sample chapters (12 Dec 2026): every published ebook can offer
-- a free sample built server-side from the first pages of its main
-- PDF. The sample is generated on first request, watermarked, and
-- cached in the private 'ebooks' storage bucket; sample_source_key
-- records which source PDF + page count + title the cached file was
-- built from, so replacing the PDF or changing the page count
-- regenerates it automatically.

alter table public.ebooks
  add column if not exists sample_enabled boolean not null default true,
  add column if not exists sample_page_count integer not null default 8,
  add column if not exists sample_path text,
  add column if not exists sample_source_key text;

alter table public.ebooks
  add constraint ebooks_sample_page_count_check
    check (sample_page_count between 1 and 50),
  add constraint ebooks_sample_path_check
    check (sample_path is null or char_length(sample_path) <= 500),
  add constraint ebooks_sample_source_key_check
    check (sample_source_key is null or char_length(sample_source_key) <= 200);

comment on column public.ebooks.sample_enabled is
  'Whether the free sample is offered for this ebook.';
comment on column public.ebooks.sample_page_count is
  'Number of opening pages included in the free sample (1-50).';
comment on column public.ebooks.sample_path is
  'Private storage path of the cached generated sample PDF; null until first generated.';
comment on column public.ebooks.sample_source_key is
  'Cache key of the source the cached sample was built from (source PDF path + page count + title hash).';

-- Public catalog view gains the sample settings the detail page
-- needs. sample_path / sample_source_key stay private (storage
-- internals); sample_available exposes only whether a sample can be
-- served (enabled and a source PDF uploaded), never the PDF path.
-- Drop and recreate (same pattern as 0014).
drop view if exists public.published_ebooks;

create view public.published_ebooks
with (security_invoker = false)
as
select
  id,
  title,
  slug,
  description,
  price_pkr,
  price_usd_cents,
  cover_path,
  created_at,
  updated_at,
  release_at,
  preorder_price_pkr,
  preorder_price_usd_cents,
  sample_enabled,
  sample_page_count,
  (sample_enabled and pdf_path is not null) as sample_available
from public.ebooks
where status = 'published';

revoke all on public.published_ebooks from anon, authenticated;
grant select on public.published_ebooks to anon, authenticated;
