'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Download, RefreshCw, ScanLine, Search } from 'lucide-react';
import Link from 'next/link';
import { errorCode, weddingRequest } from '@/lib/browser';
import { kuwaitDateTime, type EventSettings, type GuestRow } from '@/lib/wedding';
import PassDownload from '../pass-download';

interface DashboardData { event?: EventSettings; guests: GuestRow[] }
interface PassImage { image: string; name: string }
type GuestStatus = 'Confirmed' | 'Checked in' | 'Revoked' | '—';
type GuestAction = 'revoke' | 'undo-revoke' | 'reissue' | 'remove' | 'manual-check-in' | 'undo-check-in';

function status(guest: GuestRow): GuestStatus {
  return guest.check_ins ? 'Checked in' : guest.revoked_at ? 'Revoked' : guest.attending ? 'Confirmed' : '—';
}

function GuestQr({ guest }: { guest: GuestRow }) {
  const [pass, setPass] = useState<PassImage | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    weddingRequest<PassImage>(`guest-pass?id=${encodeURIComponent(guest.id)}`, undefined, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setPass(data); })
      .catch((problem: unknown) => { if (!controller.signal.aborted) setError(errorCode(problem)); });
    return () => controller.abort();
  }, [guest.id]);

  if (error) return <p className="ops-notice" role="alert">{
    error === 'missing' ? 'This guest no longer has an active pass.' :
    error === 'unauthorized' || error === 'forbidden' ? 'Refresh the dashboard and sign in again.' :
    'The QR code could not be loaded. Close this window and try again.'
  }</p>;
  if (!pass) return <p role="status">Loading QR code…</p>;

  return <>
    <img width="480" height="480" src={pass.image} alt="Wedding entry QR code" />
    <PassDownload image={pass.image} name={pass.name} title="Entry pass" label="Download QR image" lang="en" />
  </>;
}

export default function Dashboard({ isAdmin }: { isAdmin: boolean }) {
  const [guests, setGuests] = useState<GuestRow[] | null>(null);
  const [event, setEvent] = useState<EventSettings | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [replacement, setReplacement] = useState<PassImage | null>(null);
  const [qrGuest, setQrGuest] = useState<GuestRow | null>(null);
  const qrDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = () => weddingRequest<DashboardData>('dashboard', undefined, controller.signal).then((data) => {
      setEvent((current) => current ?? data.event ?? null);
      setGuests(data.guests);
      setError((current) => current === 'unavailable' ? '' : current);
    }).catch((problem: unknown) => {
      if (!controller.signal.aborted) setError(errorCode(problem));
    });
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 15000);
    return () => { controller.abort(); clearInterval(timer); };
  }, []);

  async function refresh() {
    const data = await weddingRequest<DashboardData>('dashboard');
    setEvent((current) => current ?? data.event ?? null);
    setGuests(data.guests);
  }

  async function updateEvent(submission: FormEvent<HTMLFormElement>) {
    submission.preventDefault();
    if (!event) return;
    setBusy(true);
    setError('');
    setSaved('');
    try {
      const data = await weddingRequest<{ event: EventSettings }>('event', event);
      setEvent(data.event);
      setSaved('Event settings saved.');
    } catch (problem) {
      setError(errorCode(problem));
    } finally {
      setBusy(false);
    }
  }

  async function changeGuest(guest: GuestRow, action: GuestAction) {
    const message = {
      revoke: 'Revoke this pass?',
      'undo-revoke': null,
      reissue: 'Replace this pass? The previous QR will stop working.',
      remove: 'Permanently remove this registration from the guest list?',
      'manual-check-in': null,
      'undo-check-in': null,
    }[action];
    if (message && !window.confirm(`${guest.full_name}\n\n${message}`)) return;
    setBusy(true);
    setError('');
    setSaved('');
    setReplacement(null);
    try {
      const result = await weddingRequest<PassImage>(action, {
        id: guest.id, checkInId: action === 'undo-check-in' ? guest.check_ins?.request_id : undefined,
        revokedAt: action === 'undo-revoke' ? guest.revoked_at : undefined,
      });
      if (action === 'reissue') setReplacement(result);
      setSaved({
        revoke: 'Pass revoked.', reissue: 'Replacement pass issued.', remove: 'Guest removed from the list.',
        'undo-revoke': 'Original pass restored.',
        'manual-check-in': 'Guest checked in.', 'undo-check-in': 'Check-in undone.',
      }[action]);
      await refresh();
    } catch (problem) {
      setError(errorCode(problem));
    } finally {
      setBusy(false);
    }
  }

  const guestRows = guests ?? [];
  const checkedIn = guestRows.filter((guest) => guest.check_ins).length;
  const pending = guestRows.filter((guest) => status(guest) === 'Confirmed').length;
  const normalizedQuery = query.trim().toLowerCase();
  const phoneQuery = normalizedQuery.replace(/[^\d+]/g, '');
  const visible = guestRows.filter((guest) =>
    (filter === 'All' || status(guest) === filter || filter === (guest.attending ? 'Coming' : 'Not coming')) &&
    (guest.full_name.toLowerCase().includes(normalizedQuery) || (phoneQuery && guest.phone.includes(phoneQuery))));
  const errorText = error === 'used' ? 'This guest has already checked in.' :
    error === 'invalidEvent' ? 'Check the date, time, and HTTPS map link.' :
    error === 'revoked' ? 'This guest’s pass was revoked.' :
    error === 'stale' ? 'This guest’s status has changed. Refresh the list and try again.' :
    error === 'attendanceUpdateRequired' ? 'Apply the attendance controls update in Supabase to use this action.' :
    error === 'revokeUpdateRequired' ? 'Apply the undo-revoke update in Supabase to restore a pass.' :
    error === 'revokeFirst' ? 'Revoke this guest’s pass before removing the registration.' :
    error === 'removed' ? 'This guest has already been removed from the list.' :
    error === 'migrationRequired' ? 'Apply the admin check-in database update in Supabase to remove registrations.' :
    error === 'unauthorized' || error === 'forbidden' ? 'Your staff session has ended. Refresh and sign in again.' :
    'The latest request could not be completed. Try again.';

  return <>
    <div className="ops-title"><div>{isAdmin && <p className="eyebrow">Wedding administration</p>}<h1>Guest dashboard</h1></div>
      <div className="scan-actions">
        <Link href="/scan" className="button primary"><ScanLine size={17} /> Scan</Link>
        {isAdmin && <a href="/api/wedding/export" className="button secondary"><Download size={16} /> Export guest list</a>}
      </div>
    </div>
    {error && <p className="ops-notice" role="alert">{errorText}</p>}
    {saved && <p className="ops-status" role="status">{saved}</p>}
    <dialog ref={qrDialog} className="ops-card guest-qr" aria-labelledby="guest-qr-title" onClose={() => setQrGuest(null)}>
      <h2 id="guest-qr-title">Guest QR pass</h2>
      {qrGuest && <><p dir="auto">{qrGuest.full_name}</p><GuestQr key={qrGuest.id} guest={qrGuest} /></>}
      <form method="dialog"><button className="button secondary" autoFocus>Close</button></form>
    </dialog>
    {replacement && <section className="ops-card replacement">
      <div><h2>Replacement pass</h2><p>{replacement.name}</p>
        <PassDownload image={replacement.image} name={replacement.name} title="Entry pass" label="Download QR image" lang="en" />
        <button type="button" className="button secondary" onClick={() => setReplacement(null)}>Done</button>
      </div>
      <img width="140" height="140" src={replacement.image} alt="Replacement QR pass" />
    </section>}
    <div className="stat-grid">
      {[
        ['Registered', guestRows.length], ['Checked in', checkedIn], ['Yet to check in', pending],
      ].map(([label, value]) => <div className="ops-card stat" key={label}><p>{label}</p><strong>{value}</strong></div>)}
    </div>
    <section className="ops-card guest-register">
      <div className="table-toolbar">
        <h2>Registrations</h2>
        <div className="table-controls">
          <label className="search-box"><Search size={16} /><input aria-label="Search guests" placeholder="Name or phone" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <select aria-label="Filter by status" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="All">All statuses</option><option>Coming</option><option>Not coming</option>
            <option>Confirmed</option><option>Checked in</option><option>Revoked</option>
          </select>
          <button className="button secondary" disabled={busy} onClick={() => {
            setError('');
            void refresh().catch((problem) => setError(errorCode(problem)));
          }} aria-label="Refresh registrations"><RefreshCw size={17} /></button>
        </div>
      </div>
      <div className="table-scroll"><table>
        <thead><tr><th>Name</th><th>Phone</th><th>RSVP</th><th>Status</th><th>Check-in (Kuwait)</th><th>Actions</th></tr></thead>
        <tbody>{visible.length ? visible.map((guest) => <tr key={guest.id}>
          <td dir="auto">{guest.full_name}</td><td>{guest.phone}</td>
          <td><span className={'status-pill ' + (guest.attending ? 'checked' : 'revoked')}>
            {guest.attending ? 'Coming' : 'Not coming'}
          </span></td>
          <td>{guest.attending ? <span className={'status-pill ' + ({
            Confirmed: 'confirmed', 'Checked in': 'checked', Revoked: 'revoked',
            '—': '',
          })[status(guest)]}>{status(guest)}</span> : '—'}</td>
          <td>{guest.check_ins ? kuwaitDateTime.format(new Date(guest.check_ins.checked_at)) : '—'}</td>
          <td>{guest.attending ? <div className="table-actions">
            {guest.check_ins ? <button disabled={busy} className="text-link"
              onClick={() => void changeGuest(guest, 'undo-check-in')}>Undo check-in</button> : <>
              {guest.revoked_at ? isAdmin && <>
                <button disabled={busy} className="text-link"
                  onClick={() => void changeGuest(guest, 'undo-revoke')}>Undo revoke</button>
                <button disabled={busy} className="text-link danger"
                  onClick={() => void changeGuest(guest, 'remove')}>Remove</button>
              </> : <>
                <button type="button" disabled={busy} className="text-link" onClick={() => {
                  setQrGuest(guest);
                  qrDialog.current?.showModal();
                }}>View QR</button>
                <button disabled={busy} className="text-link"
                  onClick={() => void changeGuest(guest, 'manual-check-in')}>Check in</button>
                {isAdmin && <button disabled={busy} className="text-link danger"
                  onClick={() => void changeGuest(guest, 'revoke')}>Revoke</button>}
              </>}
              {isAdmin && <button disabled={busy} className="text-link" onClick={() => void changeGuest(guest, 'reissue')}>Reissue</button>}
            </>}
          </div> : isAdmin && <div className="table-actions">
            <button disabled={busy} className="text-link danger"
              onClick={() => void changeGuest(guest, 'remove')}>Remove</button>
          </div>}</td>
        </tr>) : <tr><td colSpan={6}>{guests ? 'No matching registrations.' : 'Waiting for registrations…'}</td></tr>}</tbody>
      </table></div>
    </section>
    {isAdmin && event && <details className="ops-card event-card">
      <summary>Event settings</summary>
      <form className="field-stack" onSubmit={updateEvent}>
        <div className="settings-grid">
          <label>Couple’s names (Arabic)<input dir="rtl" value={event.couple_ar} maxLength={150} onChange={(e) => setEvent({ ...event, couple_ar: e.target.value })} /></label>
          <label>Couple’s names (English)<input value={event.couple_en} maxLength={150} onChange={(e) => setEvent({ ...event, couple_en: e.target.value })} /></label>
          <label>Wedding date<input type="date" required value={event.date} onChange={(e) => setEvent({ ...event, date: e.target.value })} /></label>
          <label>Start time (Kuwait)<input type="time" value={event.start_time?.slice(0, 5) ?? ''} onChange={(e) => setEvent({ ...event, start_time: e.target.value || null })} /></label>
          <label>Venue (Arabic)<input dir="rtl" value={event.venue_ar} maxLength={150} onChange={(e) => setEvent({ ...event, venue_ar: e.target.value })} /></label>
          <label>Venue (English)<input value={event.venue_en} maxLength={150} onChange={(e) => setEvent({ ...event, venue_en: e.target.value })} /></label>
        </div>
        <label>Map link<input type="url" value={event.map_url} placeholder="https://…" onChange={(e) => setEvent({ ...event, map_url: e.target.value })} /></label>
        <label className="checkbox"><input type="checkbox" checked={event.registration_open} onChange={(e) => setEvent({ ...event, registration_open: e.target.checked })} />Accept new registrations</label>
        <button className="button primary" disabled={busy}>Save event settings</button>
      </form>
    </details>}
  </>;
}
