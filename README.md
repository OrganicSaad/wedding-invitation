# Wedding Invitation

A bilingual wedding invitation and guest management web application built with Next.js, React, TypeScript, Tailwind CSS, and Supabase. It brings digital invitations, RSVP registration, QR entry passes, and event check-in together in one mobile-friendly experience.

## Screenshots

The following screenshots show the application using fictional event details and sample guest registrations.

### Event details

| English | Arabic |
| --- | --- |
| ![Wedding event information, venue and countdown in English](docs/screenshots/event-details.png) | ![Wedding event information, venue and countdown in Arabic](docs/screenshots/event-details-ar.png) |

### RSVP registration

| English | Arabic |
| --- | --- |
| ![Guest registration form with attendance selection in English](docs/screenshots/rsvp-registration.png) | ![Guest registration form with attendance selection in Arabic](docs/screenshots/rsvp-registration-ar.png) |

### QR entry pass

| English | Arabic |
| --- | --- |
| ![Personalized QR entry pass issued after registration in English](docs/screenshots/qr-entry-pass.png) | ![Personalized QR entry pass issued after registration in Arabic](docs/screenshots/qr-entry-pass-ar.png) |

### Admin dashboard

![Guest management dashboard with sample registrations and check-in statuses](docs/screenshots/admin-dashboard.png)

## Features

### Guest experience

- Arabic and English invitations with responsive layouts and video playback.
- Event information, countdown, venue, and map directions.
- RSVP registration with attendance confirmation or decline and duplicate detection.
- Downloadable, personalized QR entry passes for confirmed guests.
- Retrieval of active passes from the original browser.

### Guest management

- Staff dashboard with searchable and filterable registrations, attendance totals, and check-in status.
- Configurable event details and RSVP availability.
- Manual check-in and undo check-in for authorized staff.
- Pass revocation, restoration, reissue, and registration removal for administrators.
- CSV export of guest registrations for administrators.

### QR check-in

- Camera-based QR scanning and QR image uploads.
- Guest identity confirmation before recording an arrival.
- Single-use passes with duplicate, revoked, and invalid pass detection.
- Retry support for interrupted check-in requests.
- Role-based access for administrators and scanning staff, with support for multiple entrances.

## Technology stack

| Area | Technology |
| --- | --- |
| Frontend | Next.js, React, TypeScript, Tailwind CSS |
| Backend | Next.js Route Handlers |
| Authentication | Supabase Auth |
| Database | PostgreSQL (Supabase) |
| QR codes | QRCode, ZXing |
| Testing | Node.js test runner, PGlite |
| Deployment | Vercel |

## Getting started

Install Node.js 22 or later and the project dependencies.

```bash
npm ci
```

### Configure Supabase

1. Create a Supabase project and apply the SQL files in [supabase/migrations](supabase/migrations) in filename order. For an existing database, apply only pending migrations.
2. Copy [.env.example](.env.example) to `.env.local` and configure the following environment variables.
3. Create and confirm a staff account in Supabase Auth. Keep public signups disabled because guests register through the RSVP form.

| Environment variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key |
| `SUPABASE_SECRET_KEY` | Supabase server secret key |
| `WEDDING_SECRET` | Random key used to sign QR passes |

Generate a signing key when setting up a fresh environment.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Keep `.env.local` and server secrets private. Preserve the signing key after issuing passes, as changing it invalidates existing QR codes and browser pass retrieval.

### Assign staff roles

Replace `YOUR_USER_UID` with the staff account's Supabase Auth user ID and run the following SQL in the Supabase SQL Editor.

```sql
insert into public.wedding_staff (user_id, role)
values ('YOUR_USER_UID', 'admin')
on conflict (user_id) do update set role = excluded.role;
```

- `admin` grants full dashboard and scanner access.
- `scanner` grants guest lookup, QR pass retrieval, and check-in management access.
- `men` and `women` grant scanning and check-in access with entrance tracking.

### Optional invitation media

To add a video invitation, create a local `public/` directory, place your own video at `public/wedding.mp4` and optionally a poster at `public/wedding-poster.webp`, then set `NEXT_PUBLIC_INVITATION_VIDEO_URL=/wedding.mp4` and, if applicable, `NEXT_PUBLIC_INVITATION_POSTER_URL=/wedding-poster.webp` in `.env.local`. The media directory is excluded from version control.

### Run locally

```bash
npm run dev
```

| Route | Page |
| --- | --- |
| `/` | Invitation and RSVP |
| `/admin` | Guest dashboard and event settings |
| `/scan` | QR scanner |

Open the local address printed by the development server. Camera-based scanning requires a secure browser context, and QR image uploads are available for testing without live camera access.

## Project structure

| Path | Purpose |
| --- | --- |
| [app/invitation.tsx](app/invitation.tsx) | Invitation, bilingual content, and RSVP form |
| [app/pass-download.tsx](app/pass-download.tsx) | Downloadable QR entry pass |
| [app/globals.css](app/globals.css) | Shared styles and responsive layouts |
| [app/admin](app/admin) | Guest dashboard and QR scanner |
| [app/api/wedding](app/api/wedding) | API endpoints |
| [lib/server.ts](lib/server.ts) | Authentication, database access, and QR signing |
| [lib/wedding.ts](lib/wedding.ts) | Shared types and event formatting |
| [supabase/migrations](supabase/migrations) | Database schema and migrations |
| `public/` (optional, local) | User-provided invitation media |
| [tests](tests) | Database and workflow tests |

## Testing and deployment

```bash
npm run typecheck
npm test
npm run build
```

The test suite runs database migrations against embedded PostgreSQL and verifies RSVP registration, pass management, staff permissions, and check-in workflows.

For deployment, connect the repository to Vercel and configure the required environment variables. Apply pending database migrations in Supabase separately. Use a dedicated development or test database when testing changes independently of live registrations.
