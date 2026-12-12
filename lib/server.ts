import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import QRCode from 'qrcode';
import { defaultEvent, eventFields, type EventSettings, type GuestRow, type Role } from './wedding';

export function configured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY &&
    process.env.SUPABASE_SECRET_KEY && (process.env.WEDDING_SECRET?.length ?? 0) >= 32);
}

export function database() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function authClient() {
  const jar = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookieOptions: { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' },
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (values) => {
        for (const { name, value, options } of values) jar.set(name, value, options);
      },
    },
  });
}

export async function getStaff() {
  const { data: { user } } = await (await authClient()).auth.getUser();
  if (!user) return null;
  const { data, error } = await database().from('wedding_staff').select('role').eq('user_id', user.id).maybeSingle();
  if (error) throw error;
  return data ? { id: user.id, role: data.role as Role } : null;
}

export async function readEvent(): Promise<EventSettings> {
  const { data, error } = await database().from('event_settings').select(eventFields).eq('id', true).single();
  if (error) throw error;
  const event = data as unknown as EventSettings;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(event.date) ||
    !Number.isFinite(Date.parse(event.date + 'T00:00:00Z')) ||
    (event.start_time && !/^([01]\d|2[0-3]):[0-5]\d/.test(event.start_time))) {
    throw new Error('Invalid wedding date or time');
  }
  return event;
}

export async function publicEvent() {
  if (!configured()) return { event: defaultEvent, available: false };
  try {
    return { event: await readEvent(), available: true };
  } catch {
    return { event: defaultEvent, available: false };
  }
}

export async function readGuests(includeRemoved = false, hasAttendance = true): Promise<GuestRow[]> {
  const guests: GuestRow[] = [];
  const db = database();
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const query = db.from('registrations')
      .select(`id,full_name,phone,created_at,revoked_at,check_ins(entrance,checked_at,request_id)${hasAttendance ? ',attending' : ''}`);
    if (!includeRemoved) query.is('removed_at', null);
    const { data, error } = await query
      .order('created_at', { ascending: false }).order('id').range(offset, offset + pageSize - 1);
    if (error?.code === '42703') {
      if (hasAttendance && error.message.includes('attending')) return readGuests(includeRemoved, false);
      if (!includeRemoved && error.message.includes('removed_at')) return readGuests(true, hasAttendance);
    }
    if (error) throw error;
    const rows = data as unknown as GuestRow[];
    guests.push(...(hasAttendance ? rows : rows.map((row) => ({ ...row, attending: true }))));
    if (data.length < pageSize) return guests;
  }
}

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function digest(purpose: string, value: string) {
  return createHmac('sha256', process.env.WEDDING_SECRET!).update(purpose).update(':').update(value).digest('base64url');
}

export function readQr(value: string) {
  const [version, id, signature, extra] = value.split('.');
  if (version !== 'W1' || !uuidPattern.test(id ?? '') || !/^[\w-]{43}$/.test(signature ?? '') || extra !== undefined) {
    return null;
  }
  return timingSafeEqual(Buffer.from(digest('pass', id)), Buffer.from(signature)) ? id : null;
}

const qrOptions = { width: 480, margin: 4, errorCorrectionLevel: 'M' } as const;

function passPayload(id: string) {
  return `W1.${id}.${digest('pass', id)}`;
}

export function qrImage(id: string) {
  return QRCode.toDataURL(passPayload(id), qrOptions);
}

export function qrPng(id: string) {
  return QRCode.toBuffer(passPayload(id), { ...qrOptions, type: 'png' });
}
