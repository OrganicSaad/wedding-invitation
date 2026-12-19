# Kuwait Wedding Invitation

A bilingual wedding invitation and guest check-in app for **December 17, 2026, in Kuwait**. It uses Next.js, React, TypeScript, Tailwind CSS, Supabase Auth and Postgres, and Vercel Hobby. Guests all receive the same invitation link through WhatsApp.

| Page | Live URL |
| --- | --- |
| Invitation and RSVP | [Open invitation](https://wedding-invitation-flame-chi-65.vercel.app/) |
| Guest dashboard | [Open admin dashboard](https://wedding-invitation-flame-chi-65.vercel.app/admin) |
| QR scanner | [Open scanner](https://wedding-invitation-flame-chi-65.vercel.app/scan) |

## Resume development

Open the project folder in VS Code. If dependencies are installed and `.env.local` is already configured, run this in the terminal.

```powershell
npm run dev -- --port 3001
```

Open [the local invitation](http://localhost:3001/), [the local dashboard](http://localhost:3001/admin), or [the local scanner](http://localhost:3001/scan). Most code changes refresh automatically. Restart the server after editing `.env.local`.

If dependencies are missing, install Node.js 22 or later and run `npm ci` from the project folder. Press **Ctrl+C** in the dev server terminal when you’re done. The live Vercel app keeps running while your local server or computer is off.

- **Preview on a phone.** Connect both devices to the same Wi‑Fi and open `http://<computer-ip>:3001/` on the phone. On Windows, run `ipconfig` to find the Wi‑Fi adapter’s IPv4 address. Use **Scan QR photo** for local HTTP testing and the live HTTPS URL for the continuous camera feed.
- **Know which database you’re editing.** If local and deployed environment variables point to the same Supabase project, event settings, registrations, and check-ins are shared immediately. Use a separate Supabase project to isolate development or sample data.

## Guest and admin workflows

### Invitation and RSVP

Guests can switch between Arabic and English. The page opens at the video, which starts with sound when they tap **Play**. The event date, countdown, venue, and directions appear below.

Submitting a full name and phone number confirms attendance. **Download QR image** saves an entry-pass PNG with a check mark, the guest’s name, and their QR code. The original browser can reopen active passes. Family members can share a number when they register under different names. The same name and number combination is treated as a duplicate.

### Admin dashboard

- Edit the couple’s names, date and start time, venue, and map link under **Event settings**. The start time is Kuwait time.
- Use **Accept new registrations** to open or close RSVPs. Closing registration leaves existing passes and check-in available.
- Search and filter the guest list, review attendance totals, and select **Export guest list** for a CSV.
- Use **Check in** on a known guest’s row if they lost their QR. Use **Undo check-in** if someone was checked in by mistake. The guest can then check in again.
- **Revoke** blocks the current QR. **Undo revoke** restores that QR. **Reissue** creates a replacement and invalidates the previous image. **Remove** permanently deletes a revoked registration and its pass history, so the person can register again.

### Scanner

1. Sign in to the dashboard with the scanner or admin account and select **Scan**. Both accounts also work at `/scan`.
2. Tap **Start camera** and allow access on the HTTPS site, or use **Scan QR photo**. The photo is decoded on the device.
3. Check the guest’s name, then choose **Check in** or **Cancel**. Admit the guest after the scanner shows **Guest checked in**.
4. A second scan shows **Pass already used**. The scanner and admin accounts can select **Undo check-in** from that screen. Revoked and invalid passes are rejected.

If connectivity drops while recording an arrival, select **Retry check-in** when the connection returns to verify the same check-in. The database allows one active check-in per guest.

## Set up a fresh Supabase environment

1. Create a Supabase project. Run the SQL files in [supabase/migrations](supabase/migrations) in filename order in **SQL Editor → New query**. Apply each file once. On an existing database, run only the new migration files. The registration deletion migration also deletes entries that admins had already removed.
2. Open the project’s **Connect** panel for its URL and publishable key. Get the server secret key from **Settings → API Keys**. If `.env.local` is missing, run `Copy-Item .env.example .env.local` in PowerShell and fill in the values. [.env.example](.env.example)
3. In **Authentication → Users**, create and confirm an account. Copy its **User UID** and run the role assignment SQL below. Keep public signups disabled in Supabase Auth. Guests register through the RSVP form.

| Environment variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key |
| `SUPABASE_SECRET_KEY` | Supabase server secret key |
| `WEDDING_SECRET` | Fixed random key used to sign QR passes |

Generate a signing key only when setting up a fresh environment.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Keep `.env.local` and the server secrets private. Keep the existing production `WEDDING_SECRET` after passes are issued. Changing it invalidates previously issued QR codes and browser pass retrieval.

```sql
insert into public.wedding_staff (user_id, role)
values ('YOUR_USER_UID', 'admin')
on conflict (user_id) do update set role = excluded.role;
```

The `admin` role grants full dashboard and scanner access. The `men` and `women` roles can scan and check guests in, with each arrival tagged by entrance.

### Set up the scanner account

Follow the [scanner setup guide](SCANNER-SETUP.md) to create the login, assign the role, and verify access on your phone.

## Where to make changes

| Area | Files |
| --- | --- |
| Invitation layout, Arabic and English wording, RSVP form, and video controls | [app/invitation.tsx](app/invitation.tsx) |
| Downloaded entry pass design | [app/pass-download.tsx](app/pass-download.tsx) |
| Shared styles and mobile layouts | [app/globals.css](app/globals.css) |
| Guest dashboard and scanner | [app/admin](app/admin) |
| API, authentication, and pass signing | [app/api/wedding](app/api/wedding) and [lib/server.ts](lib/server.ts) |
| Database behavior | [supabase/migrations](supabase/migrations) |
| Invitation video and poster | [public/wedding.mp4](public/wedding.mp4) and [public/wedding-poster.webp](public/wedding-poster.webp) |

Change event details in the dashboard. Edit the files for layout, wording, or behavior changes. For database changes, add a new numbered migration. The website serves the optimized MP4, and Vercel’s upload excludes the original MOV.

## Verify and deploy

```powershell
npm run typecheck
npm test
npm run build
```

`npm test` runs the migrations against embedded PostgreSQL. It covers registration, pass revocation and restoration, permanent deletion, manual check-in, undo, and single-use scanning.

This workspace is already linked to the Vercel project. Run the following command to publish tested code changes to the same public URL.

```powershell
npx vercel deploy --prod --yes
```

On a fresh workspace, run `npx vercel login` and `npx vercel link`, then select the existing `wedding-invitation` project. Set the four environment variables on Vercel for any new deployment environment. Code deploys through Vercel. Database migrations run separately in Supabase and need to be applied before using a feature that depends on them.

Before sharing the link or starting check-in, test on the phone you’ll use at the wedding. Create a test RSVP, save the PNG, and scan it. Try **Cancel**, then scan again and choose **Check in**. Verify that a second scan shows the pass as used and that **Undo check-in** lets you scan it again.

Vercel Hobby production deployments have unlimited retention by default, subject to the plan’s usage limits. Supabase Free can pause a project after a week of low activity. If the invitation loads but registration or check-in fails, check the Supabase project’s status. [Vercel Hobby limits](https://vercel.com/docs/plans/hobby) · [Supabase project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)
