-- Backup system (12 Dec 2026): private bucket for daily encrypted
-- backups + a run log so the admin dashboard can show the last backup
-- time and warn when it is missing/stale.
--
-- Security: the bucket is PRIVATE and has no anon/authenticated
-- policies at all, so only the service role (server-side backup code)
-- can read or write it. Backup files are additionally AES-256-GCM
-- encrypted with BACKUP_PASSPHRASE, which is never stored in the
-- database. backup_runs holds no buyer PII (filename/size/source only).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'backups',
  'backups',
  false,
  157286400, -- 150 MB: encrypted payload cap is 100 MB of storage files + tables
  array['application/octet-stream']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.backup_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('admin-download', 'cron')),
  filename text not null check (char_length(filename) between 1 and 300),
  size_bytes bigint not null check (size_bytes >= 0),
  files_included boolean not null default false,
  admin_user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists backup_runs_created_at_idx
  on public.backup_runs (created_at desc);

comment on table public.backup_runs is
  'Encrypted backup run log (manual download + daily cron). No PII; the passphrase is never stored anywhere in the database.';

alter table public.backup_runs enable row level security;

revoke all on public.backup_runs from anon, authenticated;

-- Admins may read the run log with their authenticated session; writes
-- happen only through the service role in server backup code.
create policy "Admins can view backup runs"
on public.backup_runs for select to authenticated
using (public.is_admin());

grant select on public.backup_runs to authenticated;
