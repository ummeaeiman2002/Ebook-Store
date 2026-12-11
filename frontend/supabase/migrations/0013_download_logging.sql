-- Download activity logging (12 Dec 2026): when a one-time download
-- link is consumed, record when and from which IP address, so the
-- store owner can spot suspicious download patterns in the admin
-- panel. Admin-only visibility through existing RLS on download_links.

alter table public.download_links
  add column if not exists downloaded_at timestamptz,
  add column if not exists downloaded_ip text,
  add column if not exists downloaded_user_agent text;

comment on column public.download_links.downloaded_at is
  'When the one-time link was consumed by a successful download.';
comment on column public.download_links.downloaded_ip is
  'Client IP at download time (platform edge header), admin-visible only.';
comment on column public.download_links.downloaded_user_agent is
  'Browser user agent at download time, truncated, admin-visible only.';
