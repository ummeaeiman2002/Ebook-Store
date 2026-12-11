-- Security audit fix (12 Dec 2026): the public read policy on
-- reviews exposed every column (including buyer_id and order_id) to
-- anon/authenticated through PostgREST. Restrict the public grant to
-- the columns the storefront actually shows; ids stay server-side.

revoke select on public.reviews from anon, authenticated;
grant select (id, ebook_id, rating, body, display_name, status, created_at)
  on public.reviews to anon, authenticated;
