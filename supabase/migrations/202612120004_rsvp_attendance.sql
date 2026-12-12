begin;

alter table public.registrations
  add column attending boolean not null default true,
  alter column pass_id drop not null,
  add constraint registrations_attendance_pass_check check (
    (attending and pass_id is not null) or
    (not attending and pass_id is null and revoked_at is null)
  );

create function public.register_guest(
  p_name text, p_name_key text, p_phone text, p_browser_hash text, p_attending boolean
) returns jsonb language plpgsql set search_path = '' as $$
declare
  guest public.registrations%rowtype;
  is_open boolean;
  declined_browser_hash text := 'declined:' || p_browser_hash;
begin
  if p_attending is null then return jsonb_build_object('status', 'invalidAttendance'); end if;

  select registration_open into is_open from public.event_settings where id for share;
  select * into guest from public.registrations where name_key = p_name_key and phone = p_phone;
  if guest.id is null then
    if not is_open then return jsonb_build_object('status', 'closed'); end if;

    -- Keep declines out of browser pass lookups, including those from earlier app versions.
    insert into public.registrations (full_name, name_key, phone, browser_hash, attending, pass_id)
      values (p_name, p_name_key, p_phone,
        case when p_attending then p_browser_hash else declined_browser_hash end,
        p_attending, case when p_attending then gen_random_uuid() end)
      on conflict (name_key, phone) do nothing
      returning * into guest;
    if guest.id is null then
      select * into guest from public.registrations where name_key = p_name_key and phone = p_phone;
    end if;
  end if;

  if guest.browser_hash is distinct from
      (case when guest.attending then p_browser_hash else declined_browser_hash end) then
    return jsonb_build_object('status', 'duplicate');
  end if;
  if guest.attending is distinct from p_attending then
    return jsonb_build_object('status', 'attendanceConflict');
  end if;
  return jsonb_build_object('status', 'ok', 'attending', guest.attending);
end $$;

revoke all on function public.register_guest(text,text,text,text,boolean) from public, anon, authenticated;
grant execute on function public.register_guest(text,text,text,text,boolean) to service_role;

notify pgrst, 'reload schema';
commit;
