begin;

-- A removed registration owns its retired passes and pass audit records.
-- Check-ins keep their existing foreign key, which blocks deleting an arrival.
alter table public.retired_passes
  drop constraint retired_passes_registration_id_fkey,
  add constraint retired_passes_registration_id_fkey
    foreign key (registration_id) references public.registrations(id) on delete cascade;

alter table public.pass_audit
  drop constraint pass_audit_registration_id_fkey,
  add constraint pass_audit_registration_id_fkey
    foreign key (registration_id) references public.registrations(id) on delete cascade;

create or replace function public.manage_pass(p_id uuid, p_actor uuid, p_action text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  guest public.registrations%rowtype;
begin
  if not exists (select 1 from public.wedding_staff where user_id = p_actor and role = 'admin' for share) then
    return jsonb_build_object('status', 'forbidden');
  end if;

  select * into guest from public.registrations where id = p_id for update;
  if not found then
    return jsonb_build_object('status', case when p_action = 'removed' then 'ok' else 'missing' end);
  end if;
  if exists (select 1 from public.check_ins where registration_id = guest.id) then
    return jsonb_build_object('status', 'used');
  end if;

  if p_action = 'removed' then
    if guest.revoked_at is null then return jsonb_build_object('status', 'revokeFirst'); end if;
    delete from public.registrations where id = guest.id;
    return jsonb_build_object('status', 'ok');
  end if;
  if guest.removed_at is not null then
    return jsonb_build_object('status', 'removed');
  end if;

  if p_action = 'revoked' then
    if guest.revoked_at is not null then return jsonb_build_object('status', 'ok'); end if;
    update public.registrations set revoked_at = now() where id = guest.id;
  elsif p_action = 'reissued' then
    insert into public.retired_passes (id, registration_id) values (guest.pass_id, guest.id);
    update public.registrations set pass_id = gen_random_uuid(), revoked_at = null, browser_hash = null
      where id = guest.id returning * into guest;
  else
    return jsonb_build_object('status', 'invalid');
  end if;

  insert into public.pass_audit (registration_id, actor, action) values (guest.id, p_actor, p_action);
  return jsonb_build_object('status', 'ok', 'pass_id', guest.pass_id, 'full_name', guest.full_name);
end $$;

-- Finish the removals already requested under the earlier archive behavior.
delete from public.registrations as guest
where guest.removed_at is not null
  and guest.revoked_at is not null
  and not exists (select 1 from public.check_ins where registration_id = guest.id);

notify pgrst, 'reload schema';
commit;
