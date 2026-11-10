-- Phase 3: trusted audit recording for sensitive admin ebook actions.

create or replace function public.record_admin_audit(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  if p_action is null or not (char_length(p_action) between 1 and 100) then
    raise exception 'invalid action' using errcode = '22023';
  end if;

  if p_entity_type is null or not (char_length(p_entity_type) between 1 and 50) then
    raise exception 'invalid entity type' using errcode = '22023';
  end if;

  if p_metadata is not null and jsonb_typeof(p_metadata) <> 'object' then
    raise exception 'invalid metadata' using errcode = '22023';
  end if;

  insert into public.admin_audit_logs (
    admin_user_id,
    action,
    entity_type,
    entity_id,
    metadata
  )
  values (
    (select auth.uid()),
    p_action,
    p_entity_type,
    p_entity_id,
    coalesce(p_metadata, '{}'::jsonb)
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.record_admin_audit(text, text, uuid, jsonb) from public;
grant execute on function public.record_admin_audit(text, text, uuid, jsonb) to authenticated;
