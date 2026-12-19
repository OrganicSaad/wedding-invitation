export type Entrance = 'men' | 'women';
export type Role = 'admin' | 'scanner' | Entrance;

export function canManageCheckIns(role: Role) {
  return role === 'admin' || role === 'scanner';
}

export interface EventSettings {
  couple_ar: string;
  couple_en: string;
  date: string;
  start_time: string | null;
  venue_ar: string;
  venue_en: string;
  map_url: string;
  registration_open: boolean;
}

export const defaultEvent: EventSettings = {
  couple_ar: '',
  couple_en: '',
  date: '2026-12-17',
  start_time: null,
  venue_ar: '',
  venue_en: '',
  map_url: '',
  registration_open: true,
};

export const eventFields = Object.keys(defaultEvent).join(',');

export interface GuestPass {
  id: string;
  name: string;
  image: string | null;
  status: 'active' | 'used' | 'revoked';
}

export interface GuestRow {
  id: string;
  full_name: string;
  phone: string;
  attending: boolean;
  created_at: string;
  revoked_at: string | null;
  check_ins: { entrance: Entrance | null; checked_at: string; request_id: string } | null;
}

export interface ScanResult {
  status: 'ready' | 'accepted' | 'used' | 'revoked' | 'invalid' | 'undone';
  name?: string;
  requestId?: string;
  registrationId?: string;
  checkInId?: string;
  entrance?: Entrance | null;
  checkedAt?: string;
}

export const kuwaitDateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Kuwait',
});
