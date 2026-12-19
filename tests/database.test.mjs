import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

test('RSVP and check-in rules are enforced in Postgres', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
  `);
  const migration = new URL('../supabase/migrations/202612110001_wedding.sql', import.meta.url);
  await db.exec(await readFile(migration, 'utf8'));
  const admin = randomUUID();
  const men = randomUUID();
  const women = randomUUID();
  for (const [id, role] of [[admin, 'admin'], [men, 'men'], [women, 'women']]) {
    await db.query('insert into auth.users values ($1)', [id]);
    await db.query('insert into public.wedding_staff values ($1, $2)', [id, role]);
  }

  async function call(sql, args) {
    const { rows } = await db.query('select ' + sql + ' as result', args);
    return rows[0].result;
  }

  function rsvp(name, browser) {
    return call('public.register_guest($1,$2,$3,$4)', [name, name.toLowerCase(), '+96550001234', browser]);
  }

  function pass(id, actor, requestId = randomUUID()) {
    return call('public.scan_pass($1,$2,$3)', [id, actor, requestId]);
  }

  function manage(id, actor, operation) {
    return call('public.manage_pass($1,$2,$3)', [id, actor, operation]);
  }

  await db.exec('set role service_role');
  await t.test('shares phone numbers but preserves the original owner of a duplicate RSVP', async () => {
    assert.equal((await rsvp('Guest One', 'browser-one')).status, 'ok');
    assert.equal((await rsvp('Guest One', 'browser-one')).status, 'ok');
    assert.equal((await rsvp('Guest One', 'browser-other')).status, 'duplicate');
    assert.equal((await rsvp('Guest Two', 'browser-one')).status, 'ok');
    assert.equal(await call('(select count(*)::int from public.registrations)', []), 2);
  });

  const { rows: [one, two] } = await db.query('select * from public.registrations order by full_name');
  await t.test('accepts only one check-in across entrances and retries the winning request safely', async () => {
    assert.equal((await pass(one.pass_id, admin)).status, 'forbidden');
    const menRequest = randomUUID();
    const womenRequest = randomUUID();
    const scans = await Promise.all([pass(one.pass_id, men, menRequest), pass(one.pass_id, women, womenRequest)]);
    assert.deepEqual(scans.map(({ status }) => status).sort(), ['accepted', 'used']);
    const winner = scans.find((scan) => scan.status === 'accepted');
    assert.equal(scans[0].entrance, scans[1].entrance);
    assert.equal((await pass(one.pass_id,
      winner.entrance === 'men' ? men : women, winner.entrance === 'men' ? menRequest : womenRequest)).status, 'accepted');
    assert.equal(await call('(select count(*)::int from public.check_ins)', []), 1);
    assert.equal((await manage(one.id, admin, 'reissued')).status, 'used');
  });

  await t.test('revokes, replaces and audits unused passes with admin authorization', async () => {
    assert.equal((await manage(two.id, women, 'revoked')).status, 'forbidden');
    assert.equal((await manage(two.id, admin, 'revoked')).status, 'ok');
    assert.equal((await pass(two.pass_id, men)).status, 'revoked');
    const replacement = await manage(two.id, admin, 'reissued');
    assert.notEqual(replacement.pass_id, two.pass_id);
    assert.equal((await pass(two.pass_id, women)).status, 'revoked');
    assert.equal((await rsvp('Guest Two', 'browser-one')).status, 'duplicate');
    assert.equal((await pass(replacement.pass_id, women)).status, 'accepted');
    assert.equal(await call('(select count(*)::int from public.pass_audit)', []), 2);
  });

  await t.test('closes registration without removing an existing RSVP', async () => {
    await db.exec('update public.event_settings set registration_open = false');
    assert.equal((await rsvp('Guest Three', 'browser-one')).status, 'closed');
    assert.equal((await rsvp('Guest One', 'browser-one')).status, 'ok');
  });

  await t.test('bounds registrations and denies direct access by public API roles', async () => {
    for (let attempt = 1; attempt <= 41; attempt++) {
      assert.equal(await call('public.take_registration_attempt($1)', ['ip-example']), attempt <= 40);
    }
    await db.exec('reset role; set role anon');
    await assert.rejects(db.query('select * from public.registrations'), /permission denied/);
    await assert.rejects(rsvp('Guest Three', 'browser-one'), /permission denied/);
    await db.exec('reset role; set role authenticated');
    await assert.rejects(pass(one.pass_id, men), /permission denied/);
  });

  await db.exec('reset role');
  const update = new URL('../supabase/migrations/202612110002_admin_check_in.sql', import.meta.url);
  await db.exec(await readFile(update, 'utf8'));
  await db.exec('set role service_role; update public.event_settings set registration_open = true');

  function review(id, actor, requestId = null) {
    return call('public.process_wedding_pass($1,$2,$3)', [id, actor, requestId]);
  }

  async function newGuest(name) {
    assert.equal((await rsvp(name, 'browser-new')).status, 'ok');
    const { rows: [guest] } = await db.query('select * from public.registrations where full_name = $1', [name]);
    return guest;
  }

  await t.test('admin scans preview without writing and require a separate confirmation', async () => {
    const guest = await newGuest('Admin Scan Guest');
    assert.equal((await review(guest.pass_id, randomUUID())).status, 'forbidden');
    assert.deepEqual(await review(guest.pass_id, admin), { status: 'ready', name: 'Admin Scan Guest' });
    assert.equal((await review(guest.pass_id, admin)).status, 'ready');
    const count = () => call('(select count(*)::int from public.check_ins where registration_id = $1)', [guest.id]);
    assert.equal(await count(), 0);

    const request = randomUUID();
    const [accepted, duplicate] = await Promise.all([
      review(guest.pass_id, admin, request), review(guest.pass_id, men, randomUUID()),
    ]);
    assert.equal(accepted.status, 'accepted');
    assert.equal(accepted.entrance, null);
    assert.equal(duplicate.status, 'used');
    assert.equal((await review(guest.pass_id, admin, request)).status, 'accepted');
    assert.equal((await review(guest.pass_id, admin)).status, 'used');
    assert.equal(await count(), 1);
    assert.equal((await manage(guest.id, admin, 'removed')).status, 'used');
  });

  await t.test('a revoked or removed registration stays invalid after a scan preview', async () => {
    const guest = await newGuest('Guest To Remove');
    assert.equal((await review(guest.pass_id, admin)).status, 'ready');
    assert.equal((await manage(guest.id, admin, 'removed')).status, 'revokeFirst');
    assert.equal((await manage(guest.id, women, 'removed')).status, 'forbidden');
    assert.equal((await manage(guest.id, admin, 'revoked')).status, 'ok');
    assert.equal((await review(guest.pass_id, admin, randomUUID())).status, 'revoked');
    assert.equal((await manage(guest.id, admin, 'removed')).status, 'ok');
    assert.equal((await manage(guest.id, admin, 'removed')).status, 'ok');
    assert.equal((await review(guest.pass_id, men)).status, 'revoked');
    assert.equal((await manage(guest.id, admin, 'reissued')).status, 'removed');
    assert.equal((await rsvp('Guest To Remove', 'different-browser')).status, 'duplicate');
    assert.equal(await call('(select count(*)::int from public.registrations where id = $1 and removed_at is null)', [guest.id]), 0);
    assert.equal(await call("(select count(*)::int from public.pass_audit where registration_id = $1 and action = 'removed')", [guest.id]), 1);
  });

  const { rows: [archived] } = await db.query(
    'select id, pass_id from public.registrations where full_name = $1', ['Guest To Remove'],
  );
  await db.exec('reset role');
  const deletion = new URL('../supabase/migrations/202612120001_delete_removed_registrations.sql', import.meta.url);
  await db.exec(await readFile(deletion, 'utf8'));
  await db.exec('set role service_role');

  await t.test('cleans up registrations removed before the deletion update', async () => {
    assert.equal(await call('(select count(*)::int from public.registrations where id = $1)', [archived.id]), 0);
    assert.equal(await call('(select count(*)::int from public.pass_audit where registration_id = $1)', [archived.id]), 0);
    assert.equal((await review(archived.pass_id, admin)).status, 'invalid');
    const fresh = await newGuest('Guest To Remove');
    assert.notEqual(fresh.id, archived.id);
    assert.equal((await review(fresh.pass_id, admin)).status, 'ready');
  });

  await t.test('deletes revoked registrations, releases their details, and keeps old QR codes invalid', async () => {
    const guest = await newGuest('Guest To Delete');
    assert.equal((await manage(guest.id, admin, 'removed')).status, 'revokeFirst');
    assert.equal((await manage(guest.id, women, 'removed')).status, 'forbidden');
    assert.equal((await manage(one.id, admin, 'removed')).status, 'used');
    const replacement = await manage(guest.id, admin, 'reissued');
    assert.equal((await review(guest.pass_id, admin)).status, 'revoked');
    assert.equal((await manage(guest.id, admin, 'revoked')).status, 'ok');
    assert.equal((await manage(guest.id, admin, 'removed')).status, 'ok');
    assert.equal((await manage(guest.id, admin, 'removed')).status, 'ok');
    assert.equal(await call('(select count(*)::int from public.registrations where id = $1)', [guest.id]), 0);
    assert.equal(await call('(select count(*)::int from public.retired_passes where registration_id = $1)', [guest.id]), 0);
    assert.equal(await call('(select count(*)::int from public.pass_audit where registration_id = $1)', [guest.id]), 0);
    assert.equal((await review(guest.pass_id, admin)).status, 'invalid');
    assert.equal((await review(replacement.pass_id, admin)).status, 'invalid');
    const fresh = await newGuest('Guest To Delete');
    assert.notEqual(fresh.pass_id, replacement.pass_id);
    assert.equal((await review(fresh.pass_id, admin)).status, 'ready');
  });

  await db.exec('reset role');
  const attendance = new URL('../supabase/migrations/202612120002_manual_check_in_and_undo.sql', import.meta.url);
  await db.exec(await readFile(attendance, 'utf8'));
  await db.exec('set role service_role');

  function manual(id, actor, requestId = randomUUID()) {
    return call('public.manual_check_in($1,$2,$3)', [id, actor, requestId]);
  }

  function undo(id, actor, requestId) {
    return call('public.undo_check_in($1,$2,$3)', [id, actor, requestId]);
  }

  await t.test('admins can manually check in a guest and undo it from a scanned pass', async () => {
    const guest = await newGuest('Manual Arrival');
    assert.equal((await manual(guest.id, men)).status, 'forbidden');
    assert.equal((await undo(guest.id, admin, randomUUID())).status, 'stale');
    const request = randomUUID();
    const checkedIn = await manual(guest.id, admin, request);
    assert.equal(checkedIn.status, 'accepted');
    assert.equal(checkedIn.checkInId, request);
    assert.equal((await manual(guest.id, admin)).status, 'used');

    const alreadyUsed = await review(guest.pass_id, admin);
    assert.equal(alreadyUsed.status, 'used');
    assert.equal(alreadyUsed.registrationId, guest.id);
    assert.equal(alreadyUsed.checkInId, request);
    assert.equal((await review(guest.pass_id, women)).checkInId, undefined);
    assert.equal((await undo(guest.id, women, request)).status, 'forbidden');
    assert.equal((await undo(guest.id, admin, request)).status, 'undone');
    assert.equal((await undo(guest.id, admin, request)).status, 'undone');
    assert.equal((await manual(guest.id, admin, request)).status, 'undone');
    assert.equal((await review(guest.pass_id, admin)).status, 'ready');

    const next = await review(guest.pass_id, women, randomUUID());
    assert.equal(next.status, 'accepted');
    assert.equal((await undo(guest.id, admin, request)).status, 'stale');
    assert.equal((await review(guest.pass_id, admin)).status, 'used');
  });

  await t.test('undo also works on existing arrivals and revoke or deletion still works afterward', async () => {
    const active = await review(one.pass_id, admin);
    assert.equal(active.status, 'used');
    assert.equal((await undo(one.id, admin, active.checkInId)).status, 'undone');
    assert.equal((await pass(one.pass_id, men, active.checkInId)).status, 'undone');
    assert.equal((await manage(one.id, admin, 'revoked')).status, 'ok');
    assert.equal((await manual(one.id, admin)).status, 'revoked');
    assert.equal((await manage(one.id, admin, 'removed')).status, 'ok');
    assert.equal((await manual(one.id, admin)).status, 'missing');
    assert.equal(await call('(select count(*)::int from public.reversed_check_ins where registration_id = $1)', [one.id]), 0);
  });

  await db.exec('reset role');
  const restore = new URL('../supabase/migrations/202612120003_undo_revoke.sql', import.meta.url);
  await db.exec(await readFile(restore, 'utf8'));
  await db.exec('set role service_role');

  await t.test('undo revoke restores the original QR and only applies to the selected revocation', async () => {
    const guest = await newGuest('Restored Pass Guest');
    async function revocation() {
      assert.equal((await manage(guest.id, admin, 'revoked')).status, 'ok');
      return call('(select revoked_at::text from public.registrations where id = $1)', [guest.id]);
    }
    function undoRevoke(actor, timestamp) {
      return call('public.undo_revoke($1,$2,$3)', [guest.id, actor, timestamp]);
    }

    const first = await revocation();
    assert.equal((await undoRevoke(men, first)).status, 'forbidden');
    assert.equal((await review(guest.pass_id, admin)).status, 'revoked');
    assert.equal((await undoRevoke(admin, first)).status, 'ok');
    assert.equal((await review(guest.pass_id, admin)).status, 'ready');
    assert.equal(await call('(select pass_id from public.registrations where id = $1)', [guest.id]), guest.pass_id);
    assert.equal(await call("(select count(*)::int from public.pass_audit where registration_id = $1 and action = 'restored')", [guest.id]), 1);

    const later = await revocation();
    assert.equal((await undoRevoke(admin, first)).status, 'stale');
    assert.equal((await review(guest.pass_id, admin)).status, 'revoked');
    assert.equal((await manage(guest.id, admin, 'removed')).status, 'ok');
    assert.equal((await undoRevoke(admin, later)).status, 'missing');
  });

  await db.exec('reset role');
  const rsvpAttendance = new URL('../supabase/migrations/202612120004_rsvp_attendance.sql', import.meta.url);
  await db.exec(await readFile(rsvpAttendance, 'utf8'));
  await db.exec('set role service_role');

  await t.test('records both RSVP choices and issues a pass only for a Yes response', async () => {
    const register = (name, attending, browser = 'rsvp-browser') => call(
      'public.register_guest($1,$2,$3,$4,$5)', [name, name.toLowerCase(), '+96550001234', browser, attending],
    );
    assert.equal(await call('(select attending from public.registrations where id = $1)', [two.id]), true);
    assert.deepEqual(await register('Yes Guest', true), { status: 'ok', attending: true });
    assert.deepEqual(await register('No Guest', false), { status: 'ok', attending: false });
    assert.deepEqual(await register('No Guest', false), { status: 'ok', attending: false });
    assert.equal((await register('No Guest', true)).status, 'attendanceConflict');
    assert.equal((await register('No Guest', false, 'other-browser')).status, 'duplicate');
    assert.equal((await register('Missing Response Guest', null)).status, 'invalidAttendance');

    const { rows: [yes] } = await db.query("select * from public.registrations where browser_hash = 'rsvp-browser'");
    const { rows: [no] } = await db.query("select * from public.registrations where full_name = 'No Guest'");
    assert.equal(yes.full_name, 'Yes Guest');
    assert.equal((await review(yes.pass_id, admin)).status, 'ready');
    assert.equal(no.pass_id, null);
    assert.equal((await manual(no.id, admin)).status, 'invalid');
    await assert.rejects(manage(no.id, admin, 'reissued'), { code: '23502' });

    const removeDecline = (id) => db.query('delete from public.registrations where id = $1 and attending = false returning id', [id]);
    assert.deepEqual((await removeDecline(yes.id)).rows, []);
    assert.equal((await manage(yes.id, admin, 'removed')).status, 'revokeFirst');
    assert.deepEqual((await removeDecline(no.id)).rows, [{ id: no.id }]);
    assert.equal((await manage(no.id, admin, 'removed')).status, 'ok');
    assert.deepEqual(await register('No Guest', true), { status: 'ok', attending: true });
  });

  await t.test('adds general scanner access without changing existing accounts, passes, or arrivals', async () => {
    async function existingRows() {
      const staff = await db.query('select * from public.wedding_staff order by user_id');
      const guests = await db.query('select * from public.registrations order by id');
      const arrivals = await db.query('select * from public.check_ins order by registration_id');
      return [staff.rows, guests.rows, arrivals.rows];
    }

    const before = await existingRows();
    await db.exec('reset role');
    const scannerMigration = new URL('../supabase/migrations/202612130001_scanner_role.sql', import.meta.url);
    await db.exec(await readFile(scannerMigration, 'utf8'));
    const scanner = randomUUID();
    await db.query('insert into auth.users values ($1)', [scanner]);
    await db.exec('set role service_role');
    assert.deepEqual(await existingRows(), before);
    await db.query("insert into public.wedding_staff values ($1, 'scanner')", [scanner]);

    const guest = await newGuest('Scanner Role Guest');
    assert.equal((await review(guest.pass_id, scanner)).status, 'ready');
    const request = randomUUID();
    const arrival = await review(guest.pass_id, scanner, request);
    assert.equal(arrival.status, 'accepted');
    assert.equal(arrival.entrance, null);
    assert.equal(arrival.registrationId, guest.id);
    assert.equal(arrival.checkInId, request);
    assert.equal((await review(guest.pass_id, men)).checkInId, undefined);
    assert.equal((await undo(guest.id, men, request)).status, 'forbidden');
    assert.equal((await undo(guest.id, scanner, request)).status, 'undone');
    assert.equal((await review(guest.pass_id, scanner, request)).status, 'undone');

    for (const operation of ['revoked', 'removed', 'reissued']) {
      assert.equal((await manage(guest.id, scanner, operation)).status, 'forbidden');
    }
    const manualArrival = await manual(guest.id, scanner);
    assert.equal(manualArrival.status, 'accepted');
    assert.equal((await undo(guest.id, admin, manualArrival.checkInId)).status, 'undone');
    assert.equal((await pass(guest.pass_id, women)).entrance, 'women');
  });
});
