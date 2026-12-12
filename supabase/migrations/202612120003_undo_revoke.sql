begin;

alter table public.pass_audit drop constraint pass_audit_action_check;
alter table public.pass_audit add constraint pass_audit_action_check
  check (action in ('revoked', 'reissued', 'removed', 'restored'));

create function public.undo_revoke(p_id uuid, p_actor uuid, p_revoked_at timestamptz)
returns jsonb language plpgsql set search_path = '' as $$
declare
  guest public.registrations%rowtype;
begin
  if not exists (select 1 from public.wedding_staff where user_id = p_actor and role = 'admin' for share) then
    return jsonb_build_object('status', 'forbidden');
  end if;
  if p_revoked_at is null then return jsonb_build_object('status', 'invalid'); end if;

  select * into guest from public.registrations where id = p_id for update;
  if not found or guest.removed_at is not null then
    return jsonb_build_object('status', 'missing');
  end if;
  if guest.revoked_at is distinct from p_revoked_at then
    return jsonb_build_object('status', 'stale');
  end if;
  if exists (select 1 from public.check_ins where registration_id = guest.id) then
    return jsonb_build_object('status', 'used');
  end if;

  update public.registrations set revoked_at = null where id = guest.id;
  insert into public.pass_audit (registration_id, actor, action) values (guest.id, p_actor, 'restored');
  return jsonb_build_object('status', 'ok');
end $$;

revoke all on function public.undo_revoke(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.undo_revoke(uuid, uuid, timestamptz) to service_role;

notify pgrst, 'reload schema';
commit;
