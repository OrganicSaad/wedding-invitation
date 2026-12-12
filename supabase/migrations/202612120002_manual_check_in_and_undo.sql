begin;

-- Remember the previous request so retrying it cannot undo an undo.
create table public.reversed_check_ins (
  request_id uuid primary key,
  registration_id uuid not null references public.registrations(id) on delete cascade,
  undone_by uuid not null,
  undone_at timestamptz not null default now()
);
create index reversed_check_ins_registration_idx on public.reversed_check_ins (registration_id);
alter table public.reversed_check_ins enable row level security;
revoke all on public.reversed_check_ins from public, anon, authenticated;
grant select, insert on public.reversed_check_ins to service_role;

create or replace function public.process_wedding_pass(p_pass uuid, p_actor uuid, p_request uuid)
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
    if exists (select 1 from public.reversed_check_ins where request_id = p_request) then
      return jsonb_build_object('status', 'undone');
    end if;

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
    'entrance', arrival.entrance, 'checkedAt', arrival.checked_at)
    || case when staff_role = 'admin' then
      jsonb_build_object('registrationId', guest.id, 'checkInId', arrival.request_id)
    else '{}'::jsonb end;
end $$;

create or replace function public.scan_pass(p_pass uuid, p_actor uuid, p_request uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  staff_role public.wedding_role;
begin
  select role into staff_role from public.wedding_staff where user_id = p_actor for share;
  if staff_role is null or staff_role = 'admin' then
    return jsonb_build_object('status', 'forbidden');
  end if;
  if p_request is null then return jsonb_build_object('status', 'invalid'); end if;
  return public.process_wedding_pass(p_pass, p_actor, p_request);
end $$;

create function public.manual_check_in(p_id uuid, p_actor uuid, p_request uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  pass uuid;
begin
  if not exists (select 1 from public.wedding_staff where user_id = p_actor and role = 'admin' for share) then
    return jsonb_build_object('status', 'forbidden');
  end if;
  if p_request is null then return jsonb_build_object('status', 'invalid'); end if;

  select pass_id into pass from public.registrations where id = p_id for update;
  if not found then return jsonb_build_object('status', 'missing'); end if;
  return public.process_wedding_pass(pass, p_actor, p_request);
end $$;

create function public.undo_check_in(p_id uuid, p_actor uuid, p_request uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  guest_name text;
  current_request uuid;
begin
  if not exists (select 1 from public.wedding_staff where user_id = p_actor and role = 'admin' for share) then
    return jsonb_build_object('status', 'forbidden');
  end if;
  if p_request is null then return jsonb_build_object('status', 'invalid'); end if;

  select full_name into guest_name from public.registrations where id = p_id for update;
  if not found then return jsonb_build_object('status', 'missing'); end if;

  select request_id into current_request from public.check_ins where registration_id = p_id;
  if not found then
    if exists (select 1 from public.reversed_check_ins where registration_id = p_id and request_id = p_request) then
      return jsonb_build_object('status', 'undone', 'name', guest_name);
    end if;
    return jsonb_build_object('status', 'stale');
  end if;
  if current_request <> p_request then return jsonb_build_object('status', 'stale'); end if;

  insert into public.reversed_check_ins (request_id, registration_id, undone_by)
    values (p_request, p_id, p_actor);
  delete from public.check_ins where registration_id = p_id and request_id = p_request;
  return jsonb_build_object('status', 'undone', 'name', guest_name);
end $$;

revoke all on function public.manual_check_in(uuid, uuid, uuid),
  public.undo_check_in(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.manual_check_in(uuid, uuid, uuid),
  public.undo_check_in(uuid, uuid, uuid) to service_role;

notify pgrst, 'reload schema';
commit;
