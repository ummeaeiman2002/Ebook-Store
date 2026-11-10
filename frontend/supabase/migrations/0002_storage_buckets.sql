-- Phase 2: private ebook storage, private generated purchase files, public covers.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('ebooks', 'ebooks', false, 52428800, array['application/pdf']),
  ('purchases', 'purchases', false, 52428800, array['application/pdf']),
  ('covers', 'covers', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Public can view covers"
on storage.objects for select to anon, authenticated
using (bucket_id = 'covers');

create policy "Admins can manage covers"
on storage.objects for all to authenticated
using (bucket_id = 'covers' and public.is_admin())
with check (bucket_id = 'covers' and public.is_admin());

create policy "Admins can manage ebook files"
on storage.objects for all to authenticated
using (bucket_id = 'ebooks' and public.is_admin())
with check (bucket_id = 'ebooks' and public.is_admin());

create policy "Admins can view purchase files"
on storage.objects for select to authenticated
using (bucket_id = 'purchases' and public.is_admin());
