# Wedding scanner account setup

Use the Supabase project connected to the live wedding site. You’ll create one scanner login and assign it the `scanner` role.

## 1. Apply the Scanner role migration

If the [Scanner role migration](supabase/migrations/202612130001_scanner_role.sql) is still pending, open **SQL Editor → New query**, paste the entire file, and click **Run**. The migration assumes the earlier wedding migrations have already been applied. Wait for it to finish before assigning the role.

## 2. Create the scanner login

1. In the same Supabase project, open **Authentication → Users**, click **Add user**, and choose **Create new user**.
2. Enter the email address you’ll use for the scanner login and set a unique password for the wedding site. Enable **Auto Confirm User** so the account can sign in immediately, then create the user. You can use an existing inbox with an email address that’s available in this Supabase project. [Supabase Auth user creation](https://supabase.com/docs/reference/javascript/auth-admin-createuser)
3. Copy the new account’s **User UID** from the users list.

## 3. Assign and verify the Scanner role

Open a new query in **SQL Editor**. Replace both occurrences of `SCANNER_USER_UID` with the same User UID, keeping the single quotes, then click **Run**.

```sql
insert into public.wedding_staff (user_id, role)
values ('SCANNER_USER_UID', 'scanner')
on conflict (user_id) do nothing;

select user_id, role
from public.wedding_staff
where user_id = 'SCANNER_USER_UID';
```

The result should show one row with `role` set to `scanner`. If it shows a different role, double-check that you copied the new account’s UID. The query preserves any role already assigned to that UID.

## 4. Sign in and check access

1. On the phone you’ll use for check-in, open the [guest dashboard](https://wedding-invitation-flame-chi-65.vercel.app/admin) in a private browser tab and sign in with the new email and password. Confirm that the guest list loads and **Export guest list** and **Event settings** are hidden.
2. Tap **Scan**, then **Start camera**, and allow camera access. You can also sign in directly on the [scanner page](https://wedding-invitation-flame-chi-65.vercel.app/scan).
3. If you have a test pass, scan it, confirm the guest name, and tap **Check in**. Verify that **Guest checked in** appears, then tap **Undo check-in** to reset the test pass.

The scanner account can search registrations, scan QR codes, check guests in manually, undo check-ins, and view or download active QR passes. Its check-ins record the account without assigning an entrance. Changing or removing passes, exporting the guest list, and editing event settings require an admin account.
