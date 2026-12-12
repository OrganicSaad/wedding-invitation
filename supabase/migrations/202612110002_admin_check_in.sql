begin;

alter table public.check_ins alter column entrance drop not null;

alter table public.registrations
  add column removed_at timestamptz,
  add constraint registrations_removed_pass_is_revoked
    check (removed_at is null or revoked_at is not null);

alter table public.pass_audit drop constraint pass_audit_action_check;
alter table public.pass_audit add constraint pass_audit_action_check
  check (action in ('revoked', 'reissued', 'removed'));

create or replace function public.manage_pass(p_id uuid, p_actor uuid, p_action text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  guest public.registrations%rowtype;
begin
  if not exists (select 1 from public.wedding_staff where user_id = p_actor and role = 'admin' for share) then
    return jsonb_build_object('status', 'forbidden');
  end if;

  select * into guest from public.registrations where id = p_id for update;
  if not found then return jsonb_build_object('status', 'missing'); end if;
  if guest.removed_at is not null then
    return jsonb_build_object('status', case when p_action = 'removed' then 'ok' else 'removed' end);
  end if;
  if exists (select 1 from public.check_ins where registration_id = guest.id) then
    return jsonb_build_object('status', 'used');
  end if;

  if p_action = 'revoked' then
    if guest.revoked_at is not null then return jsonb_build_object('status', 'ok'); end if;
    update public.registrations set revoked_at = now() where id = guest.id;
  elsif p_action = 'removed' then
    if guest.revoked_at is null then return jsonb_build_object('status', 'revokeFirst'); end if;
    update public.registrations set removed_at = now() where id = guest.id;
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

-- A null request ID previews the pass. A confirmation uses a stable ID for safe retries.
create function public.process_wedding_pass(p_pass uuid, p_actor uuid, p_request uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  staff_role public.wedding_role;
  guest public.registrations%rowtype;
  arrival public.check_ins%rowtype;
  outcome text;
begin
  select role into staff_role from public.wedding_staff where user_id = p_actor for share;
  if staff_role is null then return jsonb_build_object('status', 'forbidden'); end if;

  select * into guest from public.registrations where pass_id = p_pass for update;
  if not found then
    if exists (select 1 from public.retired_passes where id = p_pass) then
      return jsonb_build_object('status', 'revoked');
    end if;
    return jsonb_build_object('status', 'invalid');
  end if;
  if guest.revoked_at is not null then return jsonb_build_object('status', 'revoked'); end if;

  if p_request is null then
    select * into arrival from public.check_ins where registration_id = guest.id;
    if not found then return jsonb_build_object('status', 'ready', 'name', guest.full_name); end if;
  else
    insert into public.check_ins (registration_id, request_id, entrance, actor)
      values (guest.id, p_request,
        case when staff_role <> 'admin' then staff_role::text::public.entrance end, p_actor)
      on conflict do nothing returning * into arrival;
    if not found then
      select * into arrival from public.check_ins where registration_id = guest.id;
      if not found then return jsonb_build_object('status', 'invalid'); end if;
    end if;
  end if;

  outcome := case when arrival.request_id = p_request and arrival.actor = p_actor
    then 'accepted' else 'used' end;
  return jsonb_build_object('status', outcome, 'name', guest.full_name,
    'entrance', arrival.entrance, 'checkedAt', arrival.checked_at);
end $$;

revoke all on function public.process_wedding_pass(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.process_wedding_pass(uuid, uuid, uuid) to service_role;
notify pgrst, 'reload schema';
commit;
