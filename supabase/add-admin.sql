-- Create the account in Supabase under Authentication > Users first.
-- Replace the email below, then run the whole file in the Supabase SQL Editor.
with input as (
  select lower(trim('new-admin@example.com')) as email
), matching_users as (
  select users.id
  from auth.users as users
  join input on lower(users.email) = input.email
), granted as (
  insert into public.wedding_staff (user_id, role)
  select id, 'admin'
  from matching_users
  where (select count(*) from matching_users) = 1
  on conflict (user_id) do update set role = excluded.role
  returning user_id, role
)
select input.email, granted.user_id, granted.role,
  case
    when granted.user_id is not null then 'Admin access granted'
    when exists (select 1 from matching_users) then 'Multiple Auth users match this email'
    else 'No Auth user found for this email'
  end as result
from input
left join granted on true;
