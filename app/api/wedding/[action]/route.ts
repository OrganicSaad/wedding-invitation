import { randomBytes, randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import {
  authClient, configured, database, digest, getStaff, qrImage, qrPng, readEvent, readGuests, readQr, uuidPattern,
} from '@/lib/server';
import { canManageCheckIns, type EventSettings, type GuestPass } from '@/lib/wedding';

type Context = { params: Promise<{ action: string }> };
const guestCookie = 'wedding-browser';
const browserPattern = /^[A-Za-z0-9_-]{43}$/;
const privateHeaders = { 'Cache-Control': 'private, no-store' };

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: privateHeaders });
}

function failure(code: string, status: number) {
  return json({ code }, status);
}

function clean(value: unknown) {
  return typeof value === 'string' ? value.normalize('NFKC').replace(/\s+/gu, ' ').trim() : '';
}

function safeOrigin(request: Request) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host') ?? new URL(request.url).host;
  if (!origin) return false;
  try {
    const url = new URL(origin);
    return url.host === host && (url.protocol === 'https:' || process.env.NODE_ENV !== 'production' ||
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  } catch {
    return false;
  }
}

async function passes(browser: string): Promise<GuestPass[]> {
  const { data, error } = await database().from('registrations')
    .select('id,full_name,pass_id,revoked_at,check_ins(checked_at)')
    .eq('browser_hash', digest('browser', browser)).order('created_at', { ascending: false });
  if (error) throw error;
  return Promise.all(data.map(async (guest) => {
    const status = guest.revoked_at ? 'revoked' : guest.check_ins ? 'used' : 'active';
    return { id: guest.id, name: guest.full_name, status,
      image: status === 'active' ? await qrImage(guest.pass_id) : null };
  }));
}

function csvField(value: string) {
  const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export async function GET(request: Request, { params }: Context) {
  if (!configured()) return failure('unavailable', 503);
  const { action } = await params;
  try {
    if (action === 'passes') {
      const jar = await cookies();
      const existing = jar.get(guestCookie)?.value ?? '';
      if (browserPattern.test(existing)) return json({ passes: await passes(existing) });
      const response = json({ passes: [] });
      response.cookies.set(guestCookie, randomBytes(32).toString('base64url'), {
        httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax',
        path: '/', maxAge: 60 * 60 * 24 * 30,
      });
      return response;
    }
    if (action === 'pass-image') {
      const id = new URL(request.url).searchParams.get('id') ?? '';
      const browser = (await cookies()).get(guestCookie)?.value ?? '';
      if (!uuidPattern.test(id) || !browserPattern.test(browser)) return failure('missing', 404);

      const { data: pass, error } = await database().from('registrations')
        .select('pass_id,revoked_at,check_ins(checked_at)')
        .eq('id', id).eq('browser_hash', digest('browser', browser)).maybeSingle();
      if (error) throw error;
      if (!pass || pass.revoked_at || pass.check_ins) return failure('missing', 404);

      return new Response(new Uint8Array(await qrPng(pass.pass_id)), {
        headers: { ...privateHeaders, 'Content-Type': 'image/png',
          'Content-Disposition': 'attachment; filename="wedding-qr-pass.png"' },
      });
    }

    const staff = await getStaff();
    if (!staff) return failure('unauthorized', 401);
    if (action === 'session') return json({ role: staff.role });
    if (action === 'dashboard') {
      if (!canManageCheckIns(staff.role)) return failure('forbidden', 403);
      if (staff.role === 'scanner') return json({ guests: await readGuests() });
      const [event, guests] = await Promise.all([readEvent(), readGuests()]);
      return json({ event, guests });
    }
    if (action === 'guest-pass') {
      if (!canManageCheckIns(staff.role)) return failure('forbidden', 403);
      const id = new URL(request.url).searchParams.get('id') ?? '';
      if (!uuidPattern.test(id)) return failure('missing', 404);

      const { data: pass, error } = await database().from('registrations')
        .select('full_name,pass_id,revoked_at,check_ins(checked_at)').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!pass?.pass_id || pass.revoked_at || pass.check_ins) return failure('missing', 404);

      return json({ name: pass.full_name, image: await qrImage(pass.pass_id) });
    }
    if (action === 'export') {
      if (staff.role !== 'admin') return failure('forbidden', 403);
      const rows = await readGuests();
      const lines = rows.map((guest) => [
        guest.full_name, guest.phone, guest.created_at,
        guest.attending ? 'Coming' : 'Not coming',
        guest.check_ins ? 'Checked in' : guest.revoked_at ? 'Revoked' : guest.attending ? 'Confirmed' : '',
        guest.check_ins?.entrance ?? '', guest.check_ins?.checked_at ?? '',
      ].map(csvField).join(','));
      const csv = ['Full name,Phone,Registered (UTC),RSVP,Status,Entrance,Checked in (UTC)', ...lines].join('\r\n');
      return new Response('\uFEFF' + csv, { headers: {
        ...privateHeaders, 'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="wedding-guests.csv"',
      } });
    }
    return failure('missing', 404);
  } catch {
    return failure('unavailable', 503);
  }
}

function eventUpdate(body: Record<string, unknown>): EventSettings | null {
  const date = clean(body.date);
  const dateValue = new Date(date + 'T00:00:00Z');
  const startTime = clean(body.start_time);
  const map = clean(body.map_url);
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(dateValue.getTime()) ||
    dateValue.toISOString().slice(0, 10) !== date ||
    (startTime && !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?$/.test(startTime)) ||
    typeof body.registration_open !== 'boolean') return null;
  try {
    if (map && (map.length > 2048 || new URL(map).protocol !== 'https:')) return null;
  } catch {
    return null;
  }
  const names = { couple_ar: clean(body.couple_ar), couple_en: clean(body.couple_en),
    venue_ar: clean(body.venue_ar), venue_en: clean(body.venue_en) };
  if (Object.values(names).some((name) => name.length > 150)) return null;
  return { ...names, date, start_time: startTime || null, map_url: map, registration_open: body.registration_open };
}

export async function POST(request: Request, { params }: Context) {
  if (!safeOrigin(request)) return failure('forbidden', 403);
  if (!configured()) return failure('unavailable', 503);
  const { action } = await params;
  let body: Record<string, unknown>;
  try {
    if (!request.headers.get('content-type')?.startsWith('application/json')) return failure('invalid', 415);
    const raw = await request.text();
    if (raw.length > 4096) return failure('invalid', 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) return failure('invalid', 400);
  } catch {
    return failure('invalid', 400);
  }

  try {
    if (action === 'login') {
      const email = clean(body.email);
      const password = typeof body.password === 'string' ? body.password : '';
      if (!email || !password) return failure('credentials', 400);
      const auth = await authClient();
      const { error } = await auth.auth.signInWithPassword({ email, password });
      if (error) return failure(error.status === 429 ? 'rate' : 'credentials', error.status === 429 ? 429 : 401);
      const staff = await getStaff();
      if (!staff) {
        await auth.auth.signOut({ scope: 'local' });
        return failure('credentials', 401);
      }
      return json({ role: staff.role });
    }
    if (action === 'logout') {
      await (await authClient()).auth.signOut({ scope: 'local' });
      return json({ ok: true });
    }

    const db = database();
    if (action === 'register') {
      const browser = (await cookies()).get(guestCookie)?.value ?? '';
      if (!browserPattern.test(browser)) return failure('browser', 400);
      if (typeof body.attending !== 'boolean') return failure('invalidAttendance', 400);
      const name = clean(body.name);
      const phoneInput = clean(body.phone).replace(/[٠-٩۰-۹]/gu, (digit) => String(digit.charCodeAt(0) & 15))
        .replace(/^00/, '+');
      const phone = phoneInput.length <= 32 ? parsePhoneNumberFromString(phoneInput, { defaultCountry: 'KW', extract: false }) : undefined;
      if (name.length < 2 || name.length > 100 || !/\p{L}/u.test(name) ||
        /[\p{Cc}\p{Cf}]/u.test(name) || !phone?.isValid() || phone.ext) {
        return failure('invalidDetails', 400);
      }
      const ip = (request.headers.get('x-vercel-forwarded-for') ?? request.headers.get('x-forwarded-for') ?? 'local')
        .split(',')[0].trim();
      const limit = await db.rpc('take_registration_attempt', { p_key: digest('rate', ip) });
      if (limit.error) throw limit.error;
      if (!limit.data) return failure('rate', 429);
      const { data, error } = await db.rpc('register_guest', {
        p_name: name, p_name_key: name.toLowerCase(), p_phone: phone.number, p_browser_hash: digest('browser', browser),
        p_attending: body.attending,
      });
      if (error) throw error;
      if (data.status !== 'ok') return failure(data.status, 409);
      return json({ passes: await passes(browser), attending: data.attending });
    }

    const staff = await getStaff();
    if (!staff) return failure('unauthorized', 401);
    if (action === 'scan') {
      if (body.mode !== 'inspect' && body.mode !== 'check-in') return failure('invalid', 400);
      const requestId = body.mode === 'check-in' ? body.requestId : null;
      if (body.mode === 'check-in' && (typeof requestId !== 'string' || !uuidPattern.test(requestId))) {
        return failure('invalid', 400);
      }
      const pass = typeof body.qr === 'string' && body.qr.length < 100 ? readQr(body.qr) : null;
      if (!pass) return json({ status: 'invalid' });
      const { data, error } = await db.rpc('process_wedding_pass', {
        p_pass: pass, p_actor: staff.id, p_request: requestId,
      });
      if (error?.code === 'PGRST202') return failure('migrationRequired', 503);
      if (error) throw error;
      if (data.status === 'forbidden') return failure('forbidden', 403);
      return json(data.status === 'ready' ? { ...data, requestId: randomUUID() } : data);
    }
    if (action === 'manual-check-in' || action === 'undo-check-in') {
      if (!canManageCheckIns(staff.role)) return failure('forbidden', 403);
      if (typeof body.id !== 'string' || !uuidPattern.test(body.id)) return failure('invalid', 400);
      const undo = action === 'undo-check-in';
      const requestId = undo ? body.checkInId : randomUUID();
      if (typeof requestId !== 'string' || !uuidPattern.test(requestId)) return failure('invalid', 400);
      const { data, error } = await db.rpc(undo ? 'undo_check_in' : 'manual_check_in', {
        p_id: body.id, p_actor: staff.id, p_request: requestId,
      });
      if (error?.code === 'PGRST202') return failure('attendanceUpdateRequired', 503);
      if (error) throw error;
      if (data.status === (undo ? 'undone' : 'accepted')) return json(data);
      return failure(data.status, data.status === 'forbidden' ? 403 : 409);
    }
    if (staff.role !== 'admin') return failure('forbidden', 403);
    if (action === 'event') {
      const event = eventUpdate(body);
      if (!event) return failure('invalidEvent', 400);
      const { error } = await db.from('event_settings').update(event).eq('id', true);
      if (error) throw error;
      return json({ event });
    }
    if (action === 'undo-revoke') {
      if (typeof body.id !== 'string' || !uuidPattern.test(body.id) ||
        typeof body.revokedAt !== 'string' || !Number.isFinite(Date.parse(body.revokedAt))) {
        return failure('invalid', 400);
      }
      const { data, error } = await db.rpc('undo_revoke', {
        p_id: body.id, p_actor: staff.id, p_revoked_at: body.revokedAt,
      });
      if (error?.code === 'PGRST202') return failure('revokeUpdateRequired', 503);
      if (error) throw error;
      if (data.status !== 'ok') return failure(data.status, data.status === 'forbidden' ? 403 : 409);
      return json({ ok: true });
    }
    if (action === 'revoke' || action === 'reissue' || action === 'remove') {
      if (typeof body.id !== 'string' || !uuidPattern.test(body.id)) return failure('invalid', 400);
      if (action === 'remove') {
        const { data: declined, error } = await db.from('registrations').delete()
          .eq('id', body.id).eq('attending', false).select('id').maybeSingle();
        if (error && !(error.code === '42703' && error.message.includes('attending'))) throw error;
        if (declined) return json({ ok: true });
      }
      const { data, error } = await db.rpc('manage_pass', {
        p_id: body.id, p_actor: staff.id, p_action: {
          revoke: 'revoked', reissue: 'reissued', remove: 'removed',
        }[action],
      });
      if (error) throw error;
      if (action === 'remove' && data.status === 'invalid') return failure('migrationRequired', 503);
      if (data.status !== 'ok') return failure(data.status, data.status === 'forbidden' ? 403 : 409);
      return action === 'reissue'
        ? json({ image: await qrImage(data.pass_id), name: data.full_name })
        : json({ ok: true });
    }
    return failure('missing', 404);
  } catch {
    return failure('unavailable', 503);
  }
}
