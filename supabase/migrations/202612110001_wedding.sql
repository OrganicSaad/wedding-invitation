begin;

create type public.wedding_role as enum ('admin', 'men', 'women');
create type public.entrance as enum ('men', 'women');

create table public.event_settings (
  id boolean primary key default true check (id),
  couple_ar text not null default '',
  couple_en text not null default '',
  date date not null default '2026-12-17',
  start_time time,
  venue_ar text not null default '',
  venue_en text not null default '',
  map_url text not null default '',
  registration_open boolean not null default true
);
insert into public.event_settings default values;

create table public.wedding_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role public.wedding_role not null
);

create table public.registrations (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(full_name) between 2 and 100),
  name_key text not null,
  phone text not null check (phone ~ '^\+[1-9][0-9]{5,14}$'),
  browser_hash text,
  pass_id uuid not null unique default gen_random_uuid(),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (name_key, phone)
);
create index registrations_browser_idx on public.registrations (browser_hash);
create index registrations_created_idx on public.registrations (created_at desc, id);

create table public.check_ins (
  registration_id uuid primary key references public.registrations(id),
  request_id uuid unique not null,
  entrance public.entrance not null,
  actor uuid not null,
  checked_at timestamptz not null default now()
);

create table public.pass_audit (
  id bigint generated always as identity primary key,
  registration_id uuid not null references public.registrations(id),
  actor uuid not null,
  action text not null check (action in ('revoked', 'reissued')),
  created_at timestamptz not null default now()
);

create table public.retired_passes (
  id uuid primary key,
  registration_id uuid not null references public.registrations(id)
);

create table public.registration_limits (
  key text not null,
  hour timestamptz not null,
  attempts integer not null,
  primary key (key, hour)
);
create index registration_limits_hour_idx on public.registration_limits (hour);

alter table public.event_settings enable row level security;
alter table public.wedding_staff enable row level security;
alter table public.registrations enable row level security;
alter table public.check_ins enable row level security;
alter table public.pass_audit enable row level security;
alter table public.retired_passes enable row level security;
alter table public.registration_limits enable row level security;

revoke all on public.event_settings, public.wedding_staff, public.registrations,
  public.check_ins, public.pass_audit, public.registration_limits, public.retired_passes from public, anon, authenticated;
grant select, insert, update, delete on public.event_settings, public.wedding_staff,
  public.registrations, public.check_ins, public.pass_audit, public.registration_limits to service_role;
grant usage, select on sequence public.pass_audit_id_seq to service_role;
grant select, insert on public.retired_passes to service_role;

create function public.take_registration_attempt(p_key text)
returns boolean language plpgsql set search_path = '' as $$
declare
  current_hour timestamptz := date_trunc('hour', now());
  source_count integer;
  total_count integer;
begin
  delete from public.registration_limits as rl where rl.hour < current_hour - interval '1 day';

  insert into public.registration_limits as rl (key, hour, attempts)
  values (p_key, current_hour, 1)
  on conflict (key, hour) do update set attempts = rl.attempts + 1
    where rl.attempts < 40
  returning attempts into source_count;
  if source_count is null then return false; end if;

  insert into public.registration_limits as rl (key, hour, attempts)
  values ('global', current_hour, 1)
  on conflict (key, hour) do update set attempts = rl.attempts + 1
    where rl.attempts < 600
  returning attempts into total_count;
  return total_count is not null;
end $$;

create function public.register_guest(
  p_name text, p_name_key text, p_phone text, p_browser_hash text
) returns jsonb language plpgsql set search_path = '' as $$
declare
  guest public.registrations%rowtype;
  is_open boolean;
begin
  select registration_open into is_open from public.event_settings where id for share;
  select * into guest from public.registrations where name_key = p_name_key and phone = p_phone;
  if guest.id is null then
    if not is_open then return jsonb_build_object('status', 'closed'); end if;
    insert into public.registrations (full_name, name_key, phone, browser_hash)
      values (p_name, p_name_key, p_phone, p_browser_hash)
      on conflict (name_key, phone) do nothing
      returning * into guest;
    if guest.id is null then
      select * into guest from public.registrations where name_key = p_name_key and phone = p_phone;
    end if;
  end if;
  if guest.browser_hash is distinct from p_browser_hash then
    return jsonb_build_object('status', 'duplicate');
  end if;
  return jsonb_build_object('status', 'ok');
end $$;

create function public.manage_pass(p_id uuid, p_actor uuid, p_action text)
returns jsonb language plpgsql set search_path = '' as $$
declare
  guest public.registrations%rowtype;
begin
  if not exists (select 1 from public.wedding_staff where user_id = p_actor and role = 'admin' for share) then
    return jsonb_build_object('status', 'forbidden');
  end if;
  select * into guest from public.registrations where id = p_id for update;
  if not found then return jsonb_build_object('status', 'missing'); end if;
  if exists (select 1 from public.check_ins where registration_id = guest.id) then
    return jsonb_build_object('status', 'used');
  end if;
  if p_action = 'revoked' then
    if guest.revoked_at is not null then return jsonb_build_object('status', 'ok'); end if;
    update public.registrations set revoked_at = now() where id = guest.id;
  elsif p_action = 'reissued' then
    -- Keep old pass IDs for revocation lookups after reissue.
    insert into public.retired_passes (id, registration_id) values (guest.pass_id, guest.id);
    update public.registrations set pass_id = gen_random_uuid(), revoked_at = null, browser_hash = null
      where id = guest.id returning * into guest;
  else
    return jsonb_build_object('status', 'invalid');
  end if;
  insert into public.pass_audit (registration_id, actor, action) values (guest.id, p_actor, p_action);
  return jsonb_build_object('status', 'ok', 'pass_id', guest.pass_id, 'full_name', guest.full_name);
end $$;

create function public.scan_pass(p_pass uuid, p_actor uuid, p_request uuid)
returns jsonb language plpgsql set search_path = '' as $$
declare
  staff_role public.wedding_role;
  guest public.registrations%rowtype;
  arrival public.check_ins%rowtype;
  outcome text;
begin
  select role into staff_role from public.wedding_staff where user_id = p_actor for share;
  if staff_role is null or staff_role = 'admin' then
    return jsonb_build_object('status', 'forbidden');
  end if;
  select * into guest from public.registrations where pass_id = p_pass for update;
  if not found then
    if exists (select 1 from public.retired_passes where id = p_pass) then
      return jsonb_build_object('status', 'revoked');
    end if;
    return jsonb_build_object('status', 'invalid');
  end if;
  if guest.revoked_at is not null then return jsonb_build_object('status', 'revoked'); end if;

  insert into public.check_ins (registration_id, request_id, entrance, actor)
    values (guest.id, p_request, staff_role::text::public.entrance, p_actor)
    on conflict do nothing returning * into arrival;
  if not found then
    select * into arrival from public.check_ins where registration_id = guest.id;
    if not found then return jsonb_build_object('status', 'invalid'); end if;
  end if;
  outcome := case when arrival.request_id = p_request and arrival.actor = p_actor
    then 'accepted' else 'used' end;
  return jsonb_build_object('status', outcome, 'name', guest.full_name,
    'entrance', arrival.entrance, 'checkedAt', arrival.checked_at);
end $$;

revoke all on function public.take_registration_attempt(text),
  public.register_guest(text,text,text,text), public.manage_pass(uuid,uuid,text),
  public.scan_pass(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.take_registration_attempt(text),
  public.register_guest(text,text,text,text), public.manage_pass(uuid,uuid,text),
  public.scan_pass(uuid,uuid,uuid) to service_role;
commit;
