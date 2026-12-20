import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo, seedDemoExtras, DEMO_PASSWORD } from '../lib/db.js';
import { createApp } from '../lib/app.js';
import { fits } from '../lib/market.js';
import { setMailer } from '../lib/mail.js';
import { signup, requestReset } from '../lib/accounts.js';
import { project } from '../lib/matching.js';
import { buildIndex, searchIndex } from '../lib/schools.js';
import { isSchoolEmail } from '../lib/teachers.js';
import { stripPrivate } from '../lib/security.js';
import { parseWhere } from '../lib/geo.js';

async function start(t) {
  const db = openDb();
  seedDemo(db);
  const server = createApp(db, { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  globalThis.__base = base;

  function client() {
    let cookie = '';
    return async (path, body, headers) => {
      const res = await fetch(`${base}/api${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { cookie, ...(body && { 'Content-Type': 'application/json' }), ...headers },
        body: body && JSON.stringify(body),
      });
      cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      return { status: res.status, data: await res.json() };
    };
  }
  async function as(email) {
    const c = client();
    assert.equal((await c('/login', { email, password: DEMO_PASSWORD })).status, 200);
    return c;
  }
  const credits = async (c) => (await c('/me')).data.user.credits;
  return { db, client, as, credits };
}


async function startWithBase(t) {
  const ctx = await start(t);
  const server = [...(globalThis.__servers ?? [])].at(-1);
  return { ...ctx, base: globalThis.__base };
}

const swap = { recipientId: 3, wantListing: 2, giveListing: 1, credits: 0, spot: 'library' };

test('under 16 is rejected, 16+ verifies and trades without any group, guests only browse', async (t) => {
  const { client } = await start(t);
  const c = client();
  const guest = await c('/listings');
  assert.equal(guest.status, 200);
  assert.ok(guest.data.every((l) => l.owner === null && l.area === null));
  const year = new Date().getUTCFullYear();
  const base = { password: 'long-enough-pass', firstName: 'Kim', lastInitial: 'D' };
  assert.equal((await c('/signup', { ...base, email: 'kid@demo.test', dob: `${year - 15}-01-01` })).status, 403);
  const made = await c('/signup', { ...base, email: 'new@demo.test', dob: `${year - 17}-01-01` });
  const login = { email: 'new@demo.test', password: base.password };
  assert.equal((await c('/login', login)).status, 403);
  assert.equal((await c('/verify', { email: login.email, code: made.data.devCode })).status, 200);
  assert.equal((await c('/login', login)).status, 200);
  assert.equal((await c('/trades', { recipientId: 3, wantListing: 2, credits: 2, spot: 'library' })).status, 200);
  const seen = await c('/listings');
  // Check field names, since photo data can contain any letters.
  assert.ok(seen.data.every((l) => !('dob' in l) && !('email' in l)));
  assert.equal((await c('/listings?q=rope&sort=credits')).data[0].title, 'Cotton rope');
  assert.equal((await c('/listings/2')).data.item.owner, 'Riley C.');
});

test('chat shows Seen only to the sender, and only for their last message', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', swap);
  await riley(`/trades/${id}/accept`, {});
  await sam(`/trades/${id}/messages`, { body: 'First' });
  await sam(`/trades/${id}/messages`, { body: 'Second' });
  // Sam opening the chat does not make it seen: Riley has not read it.
  let mine = (await sam(`/trades/${id}/messages`)).data;
  assert.deepEqual(mine.map((m) => m.seen), [undefined, false]);
  // Riley sees no flag at all on messages they did not send.
  const theirs = (await riley(`/trades/${id}/messages`)).data;
  assert.ok(theirs.every((m) => !('seen' in m)));
  mine = (await sam(`/trades/${id}/messages`)).data;
  assert.deepEqual(mine.map((m) => m.seen), [undefined, true]);
  // A newer message is unseen again until Riley reopens the chat.
  await sam(`/trades/${id}/messages`, { body: 'Third' });
  assert.equal((await sam(`/trades/${id}/messages`)).data.at(-1).seen, false);
  await riley(`/trades/${id}/messages`);
  assert.equal((await sam(`/trades/${id}/messages`)).data.at(-1).seen, true);
});

test('item trade needs both sides, locks items, and completes on two confirmations', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', swap);
  assert.equal((await sam(`/trades/${id}/accept`, {})).status, 403);
  assert.equal((await sam(`/trades/${id}/messages`)).status, 403);
  assert.equal((await riley(`/trades/${id}/accept`, {})).status, 200);
  assert.ok((await sam('/listings')).data.filter((l) => l.id <= 2).every((l) => l.status === 'locked'));
  assert.equal((await sam(`/trades/${id}/messages`, { body: 'Friday at the lobby?' })).status, 200);
  await sam(`/trades/${id}/received`, {});
  assert.equal((await riley(`/trades/${id}/cancel`, {})).status, 409);
  await riley(`/trades/${id}/received`, {});
  assert.equal((await sam('/trades')).data[0].status, 'completed');
  assert.deepEqual((await sam('/impact')).data, { trades: 1, items: 2, pounds: 1.5, saved: 10, open: 6, sample: 0 });
});

test('counter flips the turn', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', swap);
  assert.equal((await riley(`/trades/${id}/counter`, { credits: 2 })).status, 200);
  assert.equal((await riley(`/trades/${id}/accept`, {})).status, 403);
  assert.equal((await sam(`/trades/${id}/accept`, {})).status, 200);
});

test('credits are held, refunded on cancel, paid on completion, never sent alone', async (t) => {
  const { as, credits } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const gift = { recipientId: 3, credits: 3, spot: 'library' };
  assert.equal((await sam('/trades', gift)).status, 400);
  const claim = { ...gift, wantListing: 2 };
  let { data: { id } } = await sam('/trades', claim);
  await riley(`/trades/${id}/accept`, {});
  assert.equal(await credits(sam), 2);
  assert.equal(await credits(riley), 5);
  await sam(`/trades/${id}/cancel`, {});
  assert.equal(await credits(sam), 5);
  ({ data: { id } } = await sam('/trades', claim));
  await riley(`/trades/${id}/accept`, {});
  await sam(`/trades/${id}/received`, {});
  await riley(`/trades/${id}/received`, {});
  assert.equal(await credits(sam), 2);
  assert.equal(await credits(riley), 8);
});

test('overspending and the weekly pair cap are refused', async (t) => {
  const { db, as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const claim = { recipientId: 3, wantListing: 2, credits: 12, spot: 'library' };
  let { data: { id } } = await sam('/trades', claim);
  assert.match((await riley(`/trades/${id}/accept`, {})).data.error, /Not enough credits/);
  db.exec('UPDATE users SET credits = 100');
  ({ data: { id } } = await sam('/trades', { ...claim, credits: 20, giveListing: 1 }));
  assert.equal((await riley(`/trades/${id}/accept`, {})).status, 200);
  const { data: l } = await riley('/listings', {
    title: 'Fabric roll', material: 'fabric', length: 30, width: 20, condition: 'good', pounds: 1, newValue: 5, creditPrice: 1, wants: 'Offers', area: 'Downtown',
  });
  ({ data: { id } } = await sam('/trades', { ...claim, wantListing: l.id, credits: 1 }));
  assert.match((await riley(`/trades/${id}/accept`, {})).data.error, /per week/);
});

test('money talk and banned items are refused', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const item = { title: 'Spare board', material: 'wood', length: 10, condition: 'good', pounds: 1, newValue: 5, creditPrice: 1, wants: 'Offers', area: 'Downtown' };
  assert.equal((await sam('/listings', item)).status, 200);
  assert.equal((await sam('/listings', { ...item, description: 'or $5 on venmo' })).status, 400);
  assert.equal((await sam('/listings', { ...item, title: 'Old battery pack' })).status, 400);
});

test('listing titles are capped at 60 characters', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const item = { title: 'Spare board', material: 'wood', length: 10, condition: 'good', pounds: 1, newValue: 5, creditPrice: 1, wants: 'Offers', area: 'Downtown' };
  assert.equal((await sam('/listings', { ...item, title: 'W'.repeat(60) })).status, 200);
  assert.equal((await sam('/listings', { ...item, title: 'W'.repeat(61) })).status, 400);
});

test('decline presets: only the four listed keys are stored, shown to the proposer, never from the proposer', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  for (const reason of ['already_promised', 'not_needed', 'too_far', 'different_size']) {
    const { data: { id } } = await sam('/trades', swap);
    assert.equal((await riley(`/trades/${id}/decline`, { reason })).status, 200);
    assert.equal((await sam('/trades')).data.find((x) => x.id === id).decline_reason, reason);
  }
  const { data: { id } } = await sam('/trades', swap);
  assert.equal((await riley(`/trades/${id}/decline`, { reason: 'Too far for me' })).status, 400);
  assert.equal((await riley(`/trades/${id}/decline`, { reason: '<b>x</b>' })).status, 400);
  assert.equal((await sam(`/trades/${id}/withdraw`, { reason: 'too_far' })).status, 200);
  assert.equal((await sam('/trades')).data.find((x) => x.id === id).decline_reason ?? null, null);
});

test('outsiders, blocked users and cross-site form posts are refused', async (t) => {
  const { as, client } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const admin = await as('admin@demo.test');
  const { data: { id } } = await sam('/trades', swap);
  assert.equal((await admin(`/trades/${id}/accept`, {})).status, 404);
  assert.equal((await sam('/admin')).status, 403);
  assert.equal((await client()('/trades')).status, 401);
  assert.equal((await sam(`/trades/${id}/decline`, {}, { 'Content-Type': 'text/plain' })).status, 415);
  // Decline reasons: allowlist only, stored on the trade, visible to the proposer.
  assert.equal((await riley(`/trades/${id}/decline`, { reason: 'free text here' })).status, 400);
  assert.equal((await riley(`/trades/${id}/decline`, { reason: 'more_credits' })).status, 200);
  assert.equal((await sam('/trades')).data.find((x) => x.id === id).decline_reason, 'more_credits');
  await riley('/users/2/block', {});
  assert.equal((await sam('/trades', swap)).status, 403);
  assert.ok((await sam('/listings')).data.every((l) => l.owner_id !== 3));
  assert.deepEqual((await riley('/blocked')).data.map((b) => b.id), [2]);
  await riley('/users/2/unblock', {});
  assert.equal((await riley('/blocked')).data.length, 0);
  assert.notEqual((await sam('/trades', swap)).status, 403);
});

test('admin sees chat only for reported trades and a ban refunds', async (t) => {
  const { as, credits } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const admin = await as('admin@demo.test');
  const { data: { id } } = await sam('/trades', { recipientId: 3, wantListing: 2, credits: 2, spot: 'library' });
  await riley(`/trades/${id}/accept`, {});
  await riley(`/trades/${id}/messages`, { body: 'See you there' });
  assert.equal((await admin(`/trades/${id}/messages`)).status, 404);
  assert.equal((await admin('/admin')).data.reports.length, 0);
  await sam('/reports', { kind: 'trade', targetId: id, reason: 'No show' });
  assert.equal((await admin('/admin')).data.reports[0].chat[0].body, 'See you there');
  await admin('/admin/users/3', { banned: true });
  assert.equal(await credits(sam), 5);
  assert.equal((await riley('/trades')).status, 401);
});

test('wanted ad size tolerance widens the match only by the chosen percent', async (t) => {
  const item = { material: 'wood', length: 12, width: 8 };
  const need = { material: 'wood', length: 12, width: 8 };
  assert.ok(fits(item, need));
  assert.ok(fits(item, { ...need, tolerance: 0 }));
  assert.ok(!fits(item, { ...need, length: 13 }));
  assert.ok(fits(item, { ...need, length: 13, tolerance: 10 }));
  assert.ok(!fits(item, { ...need, length: 17, width: 11, tolerance: 25 }));
  assert.ok(fits(item, { ...need, length: 17, width: 11, tolerance: 50 }));
  assert.ok(!fits(item, { ...need, length: 13, tolerance: 7 }));
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  assert.equal((await sam('/needs', { material: 'wood', length: 5, tolerance: 33 })).status, 400);
  assert.equal((await sam('/needs', { material: 'wood', length: 5, tolerance: 25 })).status, 200);
  assert.equal((await sam('/needs', { material: 'wood', length: 6 })).status, 200);
  const mine = (await sam('/needs')).data.filter((n) => n.note === '' || n.length === 5 || n.length === 6);
  assert.ok(mine.some((n) => n.length === 5 && n.tolerance === 25));
  assert.ok(mine.some((n) => n.length === 6 && n.tolerance === 0));
});

test('a report can carry a private proof photo that only admins see and account deletion removes', async (t) => {
  const { db, as, client } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const admin = await as('admin@demo.test');
  const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
  assert.equal((await sam('/reports', { kind: 'listing', targetId: 4, reason: 'Not as described', photo: 'http://x.test/a.jpg' })).status, 400);
  assert.equal((await sam('/reports', { kind: 'listing', targetId: 4, reason: 'Not as described', photo: `data:image/jpeg;base64,${'A'.repeat(400_000)}` })).status, 400);
  assert.equal((await sam('/reports', { kind: 'listing', targetId: 4, reason: 'Not as described', photo })).status, 200);
  assert.equal((await admin('/admin')).data.reports[0].photo, photo);
  for (const who of [sam, riley, client()]) {
    for (const path of ['/listings', '/listings/4', '/users/3/listings', '/trades', '/me']) {
      assert.ok(!JSON.stringify((await who(path)).data ?? '').includes(photo), `${path} leaked the report photo`);
    }
  }
  assert.equal((await sam('/admin')).status, 403);
  assert.equal((await sam('/account/delete', { password: DEMO_PASSWORD })).status, 200);
  assert.equal(db.prepare('SELECT photo FROM reports').get().photo, null);
});

test('fit matching allows rotation and checks thickness', () => {
  const item = { material: 'wood', length: 12, width: 8, thickness: 0.5 };
  assert.ok(fits(item, { material: 'wood', length: 7, width: 11 }));
  assert.ok(!fits(item, { material: 'wood', length: 13 }));
  assert.ok(!fits(item, { material: 'wood', length: 6, thickness: 1 }));
  assert.ok(!fits(item, { material: 'rope', length: 6 }));
});

test('a listing keeps several photos in order, with the first as cover', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const photo = (c) => `data:image/jpeg;base64,${c.repeat(200_000)}`;
  const item = { title: 'Spare board', material: 'wood', length: 10, condition: 'good', pounds: 1, newValue: 5, creditPrice: 1, wants: 'Offers', area: 'Downtown' };
  const made = await sam('/listings', { ...item, photos: ['A', 'B', 'C'].map(photo) });
  assert.equal(made.status, 200);
  const { item: saved } = (await sam(`/listings/${made.data.id}`)).data;
  assert.deepEqual(saved.photos.map((p) => p.at(-1)), ['A', 'B', 'C']);
  assert.equal(saved.photo, saved.photos[0]);
  const row = (await sam('/listings')).data.find((l) => l.id === made.data.id);
  assert.equal(row.photo_count, 3);
  assert.equal((await sam('/listings', { ...item, photos: Array(9).fill('data:image/jpeg;base64,AAAA') })).status, 400);
  assert.equal((await sam('/listings', { ...item, photos: ['data:text/html;base64,AAAA'] })).status, 400);
});

test('matches and project mode find the right listings', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const picks = (await sam('/matches')).data;
  assert.ok(picks.some((l) => l.title === 'Cotton rope' && l.yours === 'Plywood offcut'));
  assert.ok(picks.every((l) => l.owner_id !== 2));
  const plan = (await sam('/project', { pieces: [{ material: 'wood', length: 6, count: 2 }] })).data;
  assert.equal(plan.total, 2);
  assert.equal(plan.found, 1); // only the oak board is another person's wood
  assert.equal((await sam('/project', { pieces: [{ material: 'wood', length: 6, count: 13 }] })).status, 400);
  // The 30 x 5 oak board has room for five 6 x 5 pieces, so one listing supplies several.
  const share = (await sam('/project', { pieces: [{ material: 'wood', length: 6, width: 5, count: 6 }] })).data;
  assert.equal(share.found, 5);
  assert.equal(new Set(share.pieces.filter((p) => p.listing).map((p) => p.listing.id)).size, 1);
});

test('a listing needs only a title, material, length and area', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const made = await sam('/listings', { title: 'Short board', material: 'wood', length: 9, area: 'Downtown' });
  assert.equal(made.status, 200);
  const { item } = (await sam(`/listings/${made.data.id}`)).data;
  assert.equal(item.wants, 'Open to offers');
  assert.equal(item.new_value, 0);
});

test('only an approved teacher can wish, and a gift rewards the donor after both confirm', async (t) => {
  const { as, credits } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const admin = await as('admin@demo.test');
  const wish = { material: 'wood', length: 6, note: 'Class bird feeders' };
  assert.equal((await riley('/wishes', wish)).status, 403);
  const details = { schoolEmail: 'riley@example.k12.nc.us', school: 'Example School', staffPage: 'https://school.test/staff' };
  for (const schoolEmail of ['riley@gmail.com', 'riley@mycompany.com', 'riley@k12.nc.us.fake.com', 'riley@school.org']) {
    assert.equal((await riley('/teacher/apply', { ...details, schoolEmail })).status, 400, schoolEmail);
  }
  const { devCode } = (await riley('/teacher/apply', details)).data;
  assert.equal((await riley('/teacher/confirm', { code: devCode })).status, 200);
  assert.equal((await riley('/wishes', wish)).status, 403);
  assert.equal((await sam('/admin/teachers/3', { approve: true })).status, 403);
  assert.equal((await admin('/admin/teachers/3', { approve: true })).status, 200);
  assert.equal((await riley('/wishes', wish)).status, 200);
  const [open] = (await sam('/wishes')).data;
  assert.equal(open.yours[0].id, 1);
  assert.equal((await sam(`/wishes/${open.id}/give`, { listingId: 2, spot: 'school' })).status, 400);
  assert.equal((await sam(`/wishes/${open.id}/give`, { listingId: 1, spot: 'school' })).status, 200);
  const [gift] = (await riley('/trades')).data;
  assert.equal((await riley(`/trades/${gift.id}/counter`, { credits: 1 })).status, 409);
  assert.equal((await riley(`/trades/${gift.id}/accept`, {})).status, 200);
  await sam(`/trades/${gift.id}/received`, {});
  assert.equal(await credits(sam), 5);
  await riley(`/trades/${gift.id}/received`, {});
  assert.equal(await credits(sam), 8);
  assert.equal((await sam('/wishes')).data.length, 0);
});

test('school emails: rules, swot list, and admin-approved requests', async (t) => {
  const { db, as } = await start(t);
  const riley = await as('riley@demo.test');
  const admin = await as('admin@demo.test');
  for (const ok of ['a@ucps.k12.nc.us', 'a@unc.edu', 'a@ox.ac.uk', 'a@mail.ox.ac.uk']) assert.ok(isSchoolEmail(db, ok), ok);
  for (const no of ['a@gmail.com', 'a@company.com', 'a@k12.nc.us.evil.com', 'a@oakprivate.org']) assert.ok(!isSchoolEmail(db, no), no);
  const request = { schoolEmail: 'riley@oakprivate.org', school: 'Oak Private School', website: 'https://oakprivate.org' };
  assert.equal((await riley('/teacher/school', { ...request, schoolEmail: 'riley@gmail.com' })).status, 400);
  assert.equal((await riley('/teacher/school', request)).status, 200);
  assert.ok(!isSchoolEmail(db, request.schoolEmail));
  const [pending] = (await admin('/admin/schools')).data;
  assert.equal((await riley(`/admin/schools/${pending.id}`, { approve: true })).status, 403);
  assert.equal((await admin(`/admin/schools/${pending.id}`, { approve: true })).status, 200);
  assert.ok(isSchoolEmail(db, 'someoneelse@oakprivate.org'));
});

test('school search forgives spelling mistakes', () => {
  const index = buildIndex('Marvin Ridge High\tWaxhaw\tNC\nMarshall Middle\tAustin\tTX\nRiver Ridge Elementary\tOrlando\tFL');
  assert.equal(searchIndex(index, 'marvin ridge')[0].name, 'Marvin Ridge High');
  assert.equal(searchIndex(index, 'marvn rige hgh')[0]?.name, 'Marvin Ridge High');
  assert.equal(searchIndex(index, 'zzzzqqq').length, 0);
});

test('password reset: code needed, old password and sessions stop working, no account lookup', async (t) => {
  const { client, as } = await start(t);
  const old = await as('riley@demo.test').catch(() => null);
  const c = client();
  const none = await c('/reset-request', { email: 'nobody@demo.test' });
  assert.equal(none.status, 200);
  assert.equal(none.data.devCode, undefined);
  const asked = await c('/reset-request', { email: 'riley@demo.test' });
  assert.match(asked.data.devCode, /^\d{6}$/);
  const pw = 'a-brand-new-pass';
  assert.equal((await c('/reset', { email: 'riley@demo.test', code: '000000' === asked.data.devCode ? '111111' : '000000', password: pw })).status, 400);
  assert.equal((await c('/reset', { email: 'riley@demo.test', code: asked.data.devCode, password: 'short' })).status, 400);
  assert.equal((await c('/reset', { email: 'riley@demo.test', code: asked.data.devCode, password: pw })).status, 200);
  assert.equal((await c('/reset', { email: 'riley@demo.test', code: asked.data.devCode, password: pw })).status, 400);
  assert.equal((await c('/login', { email: 'riley@demo.test', password: DEMO_PASSWORD })).status, 401);
  assert.equal((await c('/login', { email: 'riley@demo.test', password: pw })).status, 200);
  if (old) assert.equal((await old('/me')).data.user, null);
});

test('account deletion needs the password, blocks while a trade is accepted, then removes the person', async (t) => {
  const { as, client } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', swap);
  await riley(`/trades/${id}/accept`, {});
  assert.equal((await riley('/account/delete', { password: 'wrong-password-1' })).status, 401);
  assert.equal((await riley('/account/delete', { password: DEMO_PASSWORD })).status, 409);
  await riley(`/trades/${id}/cancel`, {});
  assert.equal((await riley('/account/delete', { password: DEMO_PASSWORD })).status, 200);
  assert.equal((await riley('/me')).data.user, null);
  const c = client();
  assert.equal((await c('/login', { email: 'riley@demo.test', password: DEMO_PASSWORD })).status, 401);
  assert.ok((await sam('/listings')).data.every((l) => l.owner_id !== 3));
});

test('ratings: only after completion, once each, 1 to 5, average shown from 3 ratings', async (t) => {
  const { as, db } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', swap);
  await riley(`/trades/${id}/accept`, {});
  assert.equal((await sam(`/trades/${id}/rate`, { stars: 5 })).status, 409);
  await sam(`/trades/${id}/received`, {});
  await riley(`/trades/${id}/received`, {});
  assert.equal((await sam(`/trades/${id}/rate`, { stars: 6 })).status, 400);
  assert.equal((await sam(`/trades/${id}/rate`, { stars: 4 })).status, 200);
  assert.equal((await sam(`/trades/${id}/rate`, { stars: 5 })).status, 409);
  assert.equal((await sam('/trades')).data[0].myRating, 4);
  assert.equal((await riley('/listings/6')).data.ownerRating, null);
  assert.equal((await riley('/listings/6')).data.ownerVerified, true);
  const jordan = await as('jordan@demo.test');
  assert.equal((await jordan(`/trades/${id}/rate`, { stars: 5 })).status, 404);
  const add = db.prepare("INSERT INTO ratings (trade_id, rater_id, ratee_id, stars, created) VALUES (?, 3, 2, 5, 0)");
  assert.equal((await riley('/listings/6')).data.ownerRating, null);
  add.run(901); add.run(902);
  db.prepare('INSERT INTO ratings (trade_id, rater_id, ratee_id, stars, created) VALUES (903, 4, 2, 4, 0)').run();
  // Not revealed yet: the other side has not rated these trades and they never completed 14 days ago.
  assert.equal((await riley('/listings/6')).data.ownerRating, null);
  const back = db.prepare('INSERT INTO ratings (trade_id, rater_id, ratee_id, stars, created) VALUES (?, 2, ?, 3, 0)');
  back.run(901, 3); back.run(902, 3); back.run(903, 4);
  assert.deepEqual((await riley('/listings/6')).data.ownerRating, { average: 4.7, count: 3 });
});

test('demo extras: every project preset finds all its pieces for each demo account', () => {
  const db = openDb();
  seedDemo(db);
  seedDemoExtras(db);
  seedDemoExtras(db);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM listings').get().n, 22);
  const presets = [[['wood', 8, 5, 4], ['wood', 6, 5, 2]], [['wood', 18, 5, 1], ['wood', 6, 5, 2]], [['rope', 80, null, 1], ['wood', 6, 6, 1]], [['fabric', 20, 16, 2], ['rope', 24, null, 2]]];
  for (const id of [1, 2, 3, 4]) {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    for (const preset of presets) {
      const plan = project(db, user, { pieces: preset.map(([material, length, width, count]) => ({ material, length, width, count })) });
      assert.equal(plan.found, plan.total, `user ${id}`);
    }
  }
});

test('a completed trade still shows what was traded', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', swap);
  await riley(`/trades/${id}/accept`, {});
  await sam(`/trades/${id}/received`, {});
  await riley(`/trades/${id}/received`, {});
  const [done] = (await sam('/trades')).data;
  assert.equal(done.status, 'completed');
  assert.deepEqual([done.giveLook.material, done.wantLook.material], ['wood', 'rope']);
});

test('near me: only listings inside the radius show, coordinates stay private, far away still reachable', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const base = { material: 'wood', length: 10, area: 'Test' };
  const near = (await riley('/listings', { ...base, title: 'Near board', lat: 35.2301, lng: -80.8402 })).data.id;
  const far = (await riley('/listings', { ...base, title: 'Far board', lat: 38.72, lng: -9.14 })).data.id;
  await riley('/listings', { ...base, title: 'No place board' });
  assert.equal((await riley('/listings', { ...base, title: 'Half', lat: 35 })).status, 400);
  const here = { 'x-where': '35.23,-80.84' };
  const get = async (path, headers) => (await sam(path, undefined, headers)).data;
  const names = (rows) => rows.filter((l) => ['Near board', 'Far board', 'No place board'].includes(l.title)).map((l) => l.title).sort();
  assert.deepEqual(names(await get('/listings')), ['Far board', 'Near board', 'No place board']);
  assert.deepEqual(names(await get('/listings', here)), ['Near board']);
  assert.deepEqual(names(await get('/listings?radius=any', here)), ['Far board', 'Near board', 'No place board']);
  assert.deepEqual(names(await get('/listings?radius=20000', here)), ['Far board', 'Near board']);
  const [first] = (await get('/listings?radius=any&sort=near', here));
  assert.equal(first.title, 'Near board');
  assert.equal(first.distance_km, 5);
  const everything = JSON.stringify(await get('/listings?radius=any', here));
  assert.ok(!/"lat"|"lng"/.test(everything), 'coordinates must not be sent to other people');
  assert.ok(!/"lat"|"lng"/.test(JSON.stringify(await get(`/users/3/listings`))));
  assert.equal((await get(`/listings/${far}`, here)).item.title, 'Far board');
  // Similar row: open, same category, never the viewer's own, nearby only, no coordinates.
  const sim = await get(`/listings/${near}`, here);
  assert.ok(sim.similar.length <= 4 && sim.similar.every((l) => l.status === 'open' && l.material === 'wood' && l.id !== near && l.title !== 'Far board'));
  assert.ok(!/"lat"|"lng"/.test(JSON.stringify(sim.similar)));
  assert.ok(!(await riley(`/listings/${near}`)).data.similar.some((l) => ['Far board', 'No place board'].includes(l.title)), 'own listings are left out');
  assert.equal((await sam('/listings', undefined, { 'x-where': 'garbage' })).status, 200);
  assert.ok(near);
});

test('a listing can be posted with no typed area at all', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const made = await sam('/listings', { title: 'Device placed', material: 'wood', length: 8, lat: 35.2301, lng: -80.8402 });
  assert.equal(made.status, 200);
  const { item } = (await sam(`/listings/${made.data.id}`, undefined, { 'x-where': '35.23,-80.84' })).data;
  assert.equal(item.area, '');
  assert.equal(item.distance_km, 5);
});

test('matches stay inside the distance; project mode prefers nearby and says when it had to look further', async (t) => {
  const { db, as } = await start(t);
  db.exec('UPDATE listings SET lat = 41.12, lng = -73.76');
  const sam = await as('sam@demo.test');
  const near = { 'x-where': '41.12,-73.76' };
  const far = { 'x-where': '-33.87,151.21' }; // Sydney
  const piece = { pieces: [{ material: 'wood', length: 6 }] };
  assert.ok((await sam('/matches', undefined, near)).data.length > 0);
  assert.equal((await sam('/matches', undefined, far)).data.length, 0);
  const nearPlan = (await sam('/project', piece, near)).data;
  assert.equal(nearPlan.found, 1);
  assert.equal(nearPlan.widened, false);
  const farPlan = (await sam('/project', piece, far)).data; // nothing near Sydney: filled from anywhere, and flagged
  assert.equal(farPlan.found, 1);
  assert.equal(farPlan.widened, true);
});

const LOCATION_KEYS = /"(?:lat|lng)"\s*:/;

test('no endpoint that returns listing data ever sends lat or lng, to anyone', async (t) => {
  const { db, as, client } = await start(t);
  db.exec('UPDATE listings SET lat = 41.12, lng = -73.76');
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const admin = await as('admin@demo.test');
  const guest = client();
  const here = { 'x-where': '41.12,-73.76' };
  // Something in every place a listing can show up: a trade, a wish, a need, a report on a listing, a new listing.
  const { data: { id } } = await sam('/trades', swap);
  await riley(`/trades/${id}/accept`, {});
  await sam(`/trades/${id}/messages`, { body: 'Friday?' });
  const details = { schoolEmail: 'riley@example.k12.nc.us', school: 'Example School', staffPage: 'https://school.test/staff' };
  const { devCode } = (await riley('/teacher/apply', details)).data;
  await riley('/teacher/confirm', { code: devCode });
  await admin('/admin/teachers/3', { approve: true });
  await riley('/wishes', { material: 'wood', length: 6, note: 'Bird feeders' });
  await sam('/needs', { material: 'rope', length: 10, note: 'Need rope' });
  await sam('/reports', { kind: 'listing', targetId: 4, reason: 'Looks wrong' });
  const mine = (await sam('/listings', { title: 'Mine', material: 'wood', length: 8, lat: 41.12, lng: -73.76 })).data.id;
  const calls = [
    ['guest list', guest, '/listings'], ['guest list near', guest, '/listings?radius=any&sort=near'], ['guest detail', guest, '/listings/4'],
    ['sam list', sam, '/listings?radius=any&sort=near'], ['sam own detail', sam, `/listings/${mine}`], ['sam detail', sam, '/listings/2'],
    ['sam own list', sam, '/users/2/listings'], ['sam sees riley list', sam, '/users/3/listings'],
    ['matches', sam, '/matches'], ['needs', sam, '/needs'], ['trades', sam, '/trades'], ['trades riley', riley, '/trades'],
    ['messages', sam, `/trades/${id}/messages`], ['wishes', sam, '/wishes'], ['wishes riley', riley, '/wishes'],
    ['admin view', admin, '/admin'], ['admin teachers', admin, '/admin/teachers'], ['impact', guest, '/impact'], ['me', sam, '/me'],
  ];
  for (const [name, who, path] of calls) {
    const res = await who(path, undefined, here);
    assert.equal(res.status, 200, name);
    const json = JSON.stringify(res.data);
    assert.ok(!LOCATION_KEYS.test(json), `${name} leaked lat/lng`);
    assert.ok(!json.includes('41.12') && !json.includes('73.76'), `${name} leaked a coordinate value`);
  }
  for (const body of [{ pieces: [{ material: 'wood', length: 2 }] }, { pieces: [{ material: 'rope', length: 5, count: 3 }] }]) {
    const res = await sam('/project', body, here);
    assert.equal(res.status, 200);
    assert.ok(!LOCATION_KEYS.test(JSON.stringify(res.data)), 'project leaked lat/lng');
  }
});

test('stripPrivate removes lat and lng at any depth', () => {
  const out = stripPrivate({ a: [{ lat: 1, lng: 2, ok: 3 }], b: { c: { lat: 4 } }, lng: 5, keep: 'lat' });
  assert.deepEqual(out, { a: [{ ok: 3 }], b: { c: {} }, keep: 'lat' });
});

test('deleting an account wipes the exact location of every listing it owned', async (t) => {
  const { db, as } = await start(t);
  db.exec('UPDATE listings SET lat = 41.12, lng = -73.76');
  const riley = await as('riley@demo.test');
  assert.equal((await riley('/account/delete', { password: DEMO_PASSWORD })).status, 200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM listings WHERE owner_id = 3 AND (lat IS NOT NULL OR lng IS NOT NULL)').get().n, 0);
  assert.ok(db.prepare('SELECT COUNT(*) n FROM listings WHERE owner_id != 3 AND lat IS NOT NULL').get().n > 0);
});

test('academic school emails: ac.xx, edu.xx, sch.uk accepted, look-alikes and personal providers refused', async (t) => {
  const { db } = await start(t);
  const ok = ['a@ox.ac.uk', 'a@cs.ox.ac.uk', 'a@uni.edu.au', 'a@mail.uni.edu.au', 'a@u-tokyo.ac.jp', 'a@oakfield.sch.uk', 'a@unc.edu',
    'a@ucps.k12.nc.us', 'A@Ox.Ac.UK', 'a@school.edu.mx', 'a@uni.ac.nz'];
  for (const email of ok) assert.ok(isSchoolEmail(db, email), email);
  const no = ['a@ac.uk.evil.com', 'a@ox.ac.uk.evil.com', 'a@ac.uk', 'a@edu.au', 'a@sch.uk', 'a@evilac.uk', 'a@ox-ac.uk', 'a@ox.ac.uk.com',
    'a@ox.ac.uk.', 'a@oxac.uk', 'a@ox.ac.uka', 'a@ox.ac.ukk', 'a@ox.ac', 'a@evil.com/ox.ac.uk', 'a@sch.uk.evil.org', 'a@gmail.ac.uk',
    'a@yahoo.edu.au', 'a@outlook.sch.uk', 'a@ox.edu.evil.com', 'a@ox.ac.uk@evil.com', 'a@gmail.com', 'a@yahoo.co.uk', 'a@hotmail.com',
    'a@outlook.com', 'a@icloud.com', 'a@mail.ru', 'a@gmx.de', 'a@proton.me', 'a@ox.ac.us1'];
  for (const email of no) assert.ok(!isSchoolEmail(db, email), email);
  assert.ok(!isSchoolEmail(db, ''));
  assert.ok(!isSchoolEmail(db, undefined));
});

test('teacher applications and codes are rate limited so a code cannot be brute forced', async (t) => {
  const { as } = await start(t);
  const riley = await as('riley@demo.test');
  const details = { schoolEmail: 'riley@ox.ac.uk', school: 'Oxford', staffPage: 'https://school.test/staff' };
  const statuses = [];
  for (let i = 0; i < 7; i += 1) statuses.push((await riley('/teacher/apply', details)).status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429, 429]);
  const codes = [];
  for (let i = 0; i < 12; i += 1) codes.push((await riley('/teacher/confirm', { code: '000000' })).status);
  assert.equal(codes[11], 429);
  const blocked = await riley('/teacher/confirm', { code: '000000' });
  assert.equal(blocked.status, 429);
  assert.ok(blocked.data.retry_after > 0 && blocked.data.retry_after <= 900, 'says how many seconds to wait');
});

test('write endpoints are rate limited per user', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const results = [];
  for (let i = 0; i < 22; i += 1) results.push((await sam('/reports', { kind: 'listing', targetId: 2, reason: `Spam ${i}` })).status);
  assert.equal(results.filter((s) => s === 200).length, 20);
  assert.equal(results[21], 429);
  const posts = [];
  for (let i = 0; i < 32; i += 1) posts.push((await sam('/listings', { title: `Board ${i}`, material: 'wood', length: 3 })).status);
  assert.equal(posts.filter((s) => s === 200).length, 30);
  assert.equal(posts[31], 429);
});

test('admin and account routes refuse guests and ordinary members, and the static route only serves known files', async (t) => {
  const { as, client } = await start(t);
  const guest = client();
  const sam = await as('sam@demo.test');
  for (const path of ['/admin', '/admin/teachers', '/admin/schools', '/trades', '/needs', '/matches', '/wishes', '/blocked', '/users/3/listings']) {
    assert.equal((await guest(path)).status, 401, path);
  }
  for (const path of ['/admin', '/admin/teachers', '/admin/schools']) assert.equal((await sam(path)).status, 403, path);
  for (const [path, body] of [['/admin/users/3', { banned: true }], ['/admin/teachers/3', { approve: true }], ['/admin/schools/1', { approve: true }], ['/reports/1/resolve', { action: 'dismiss' }]]) {
    assert.equal((await sam(path, body)).status, 403, path);
  }
  // Someone else's trade is invisible, and so is its chat.
  assert.equal((await as('admin@demo.test').then((a) => a('/trades/999/messages'))).status, 404);
});

test('static files: only the listed paths are served, no traversal', async (t) => {
  const db = openDb();
  const server = createApp(db, { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const port = server.address().port;
  const raw = (path) => new Promise((resolve, reject) => {
    import('node:http').then(({ request }) => {
      const req = request({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', reject);
      req.end();
    });
  });
  assert.equal(await raw('/lang/es.js'), 200);
  for (const path of ['/lang/', '/lang/xx.js', '/lang/../../server.js', '/lang/%2e%2e/%2e%2e/server.js', '/lang/es.js/..%2f..%2fserver.js', '/../server.js', '/lang/__proto__', '/constructor', '/toString']) {
    assert.equal(await raw(path), 404, path);
  }
});

test('x-where only accepts a plain "lat,lng" pair', () => {
  assert.deepEqual(parseWhere('35.23,-80.84'), { lat: 35.23, lng: -80.84 });
  for (const bad of ['', 'garbage', '91,0', '0,181', '1e2,3', '35.23;drop', "1,2'--", `${'1'.repeat(5000)},1`, '35.23,-80.84,1', ['1,2', '3,4'], undefined]) {
    assert.equal(parseWhere(bad), null, String(bad).slice(0, 20));
  }
});

test('codes are emailed through the mail account and never returned to the page', async () => {
  const sent = [];
  const old = setMailer(async (m) => { sent.push(m); return true; });
  try {
    const db = openDb();
    const body = { email: 'mailtest@example.org', password: 'long-enough-pass', firstName: 'Mia', lastInitial: 'T', dob: '2000-01-01' };
    assert.deepEqual(signup(db, body, { demo: false }), {});
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'mailtest@example.org');
    const code = /\b(\d{6})\b/.exec(sent[0].text)[1];
    assert.equal(db.prepare('SELECT code FROM users WHERE email = ?').get('mailtest@example.org').code, code);
    db.prepare('UPDATE users SET verified = 1 WHERE email = ?').run('mailtest@example.org');
    assert.deepEqual(requestReset(db, { email: 'mailtest@example.org' }, { demo: false }), {});
    assert.deepEqual(requestReset(db, { email: 'nobody@example.org' }, { demo: false }), {});
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(sent.length, 2);
    assert.match(sent[1].subject, /reset/i);
  } finally { setMailer(old); }
});

test('the Gmail sender speaks SMTP correctly and cannot be given a header-injecting address', async () => {
  const net = await import('node:net');
  const seen = [];
  const server = net.createServer((socket) => {
    let mode = 'cmd';
    let data = '';
    socket.write('220 fake ready\r\n');
    socket.on('data', (chunk) => {
      data += chunk.toString();
      if (mode === 'body') {
        if (!data.endsWith('\r\n.\r\n')) return;
        seen.push(['BODY', data]);
        data = ''; mode = 'cmd'; socket.write('250 queued\r\n'); return;
      }
      for (const line of data.split('\r\n').slice(0, -1)) {
        seen.push([line]);
        if (line.startsWith('EHLO')) socket.write('250 hello\r\n');
        else if (line.startsWith('AUTH')) socket.write('235 ok\r\n');
        else if (line.startsWith('MAIL') || line.startsWith('RCPT')) socket.write('250 ok\r\n');
        else if (line === 'DATA') { socket.write('354 go\r\n'); mode = 'body'; }
        else if (line === 'QUIT') socket.end('221 bye\r\n');
      }
      data = '';
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { smtpSend } = await import('../lib/smtp.js');
  try {
    const ok = await smtpSend({ host: '127.0.0.1', port: server.address().port, secure: false, user: 'sender@example.org', pass: 'app-password', to: 'kid@example.org', subject: 'Your code', text: 'Your SwapYard code is 123456.\n.hidden dot line' });
    assert.equal(ok, true);
    const lines = seen.map((s) => s[0]);
    assert.ok(lines.includes('MAIL FROM:<sender@example.org>'));
    assert.ok(lines.includes('RCPT TO:<kid@example.org>'));
    const body = seen.find((s) => s[0] === 'BODY')[1];
    assert.match(Buffer.from(body.split('\r\n\r\n')[1].replace(/\r\n\.\r\n$/, '').replace(/\r\n/g, ''), 'base64').toString(), /123456/);
    await assert.rejects(() => smtpSend({ host: '127.0.0.1', port: server.address().port, secure: false, user: 'a@b.co', pass: 'x', to: 'x@y.co\r\nBcc: z@z.co', subject: 's', text: 't' }), /bad recipient/);
  } finally { server.close(); }
});

test('industries: 10 lists of 25 items, filter by industry or item, seller can pick the item kind', async (t) => {
  const { as, client } = await start(t);
  const guest = client();
  const list = (await guest('/industries')).data;
  assert.equal(list.length, 10);
  assert.ok(list.every((i) => i.items.length === 25));
  assert.ok(list.some((i) => i.name.startsWith('Education')));
  assert.ok(!JSON.stringify(list).includes('"words"'));
  const sam = await as('sam@demo.test');
  const titles = async (q) => (await sam(`/listings?${q}`)).data.map((l) => l.title);
  assert.ok((await titles('item=construction-1')).includes('Plywood offcut'));
  assert.ok(!(await titles('industry=agriculture')).includes('Plywood offcut'));
  assert.ok((await titles('industry=construction')).includes('Plywood offcut'));
  assert.deepEqual(await titles('item=not-real'), []);
  const base = { title: 'Odd thing', material: 'craft', length: 5 };
  assert.equal((await sam('/listings', { ...base, kind: 'nope' })).status, 400);
  assert.equal((await sam('/listings', { ...base, kind: 'agriculture-20' })).status, 200);
  assert.ok((await titles('item=agriculture-20')).includes('Odd thing'));
  assert.ok(!(await titles('item=education-1')).includes('Odd thing'));
});

test('credit lots: free credits go first, only purchased credits become cashable after the hold, cancel restores', async (t) => {
  const { db, as } = await start(t);
  const { addBought, balances, spend, takeCashable } = await import('../lib/credits.js');
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  db.exec('UPDATE users SET credits = 5'); // five free credits each
  addBought(db, 2, 10); // sam now has 15: 5 free + 10 bought
  assert.deepEqual(balances(db, 2), { total: 15, free: 5, bought: 10, earnedWaiting: 0, nextRelease: null, cashable: 0 });

  // Sam pays 8 credits for Riley's rope. 5 free + 3 bought are used.
  const claim = { recipientId: 3, wantListing: 2, credits: 8, spot: 'library' };
  const { data: { id } } = await sam('/trades', claim);
  assert.equal((await riley(`/trades/${id}/accept`, {})).status, 200);
  assert.deepEqual(balances(db, 2), { total: 7, free: 0, bought: 7, earnedWaiting: 0, nextRelease: null, cashable: 0 });
  assert.equal(db.prepare('SELECT backed FROM trades WHERE id = ?').get(id).backed, 3);

  // Cancelling puts everything back where it was.
  assert.equal((await sam(`/trades/${id}/cancel`, {})).status, 200);
  assert.deepEqual(balances(db, 2), { total: 15, free: 5, bought: 10, earnedWaiting: 0, nextRelease: null, cashable: 0 });

  // Do it again and finish it. Riley earns 8 credits but only 3 are cash-backed, and they wait.
  const again = (await sam('/trades', claim)).data.id;
  await riley(`/trades/${again}/accept`, {});
  await sam(`/trades/${again}/received`, {});
  await riley(`/trades/${again}/received`, {});
  const early = balances(db, 3);
  assert.equal(early.total, 13);
  assert.equal(early.free, 10);
  assert.equal(early.earnedWaiting, 3);
  assert.equal(early.cashable, 0);
  assert.equal(takeCashable(db, 3, 1), null, 'nothing is cashable during the hold');

  // After the hold, only the 3 cash-backed credits can be cashed out, never the 10 free ones.
  db.exec('UPDATE credit_lots SET release_at = 1');
  assert.equal(balances(db, 3).cashable, 3);
  assert.equal(takeCashable(db, 3, 4), null);
  assert.equal(takeCashable(db, 3, 3).length, 1);
  assert.equal(balances(db, 3).total, 10);
  assert.equal(balances(db, 3).cashable, 0);
  assert.ok(spend);
});

test('credits from free sources never become cashable', async (t) => {
  const { db, as } = await start(t);
  const { balances } = await import('../lib/credits.js');
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', { recipientId: 3, wantListing: 2, credits: 4, spot: 'library' });
  await riley(`/trades/${id}/accept`, {});
  await sam(`/trades/${id}/received`, {});
  await riley(`/trades/${id}/received`, {});
  db.exec('UPDATE credit_lots SET release_at = 1');
  assert.equal(balances(db, 3).cashable, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM credit_lots').get().n, 0);
});

test('buying credits: bundles, test-key rule, signed idempotent webhook, refund takes them back', async (t) => {
  const crypto = await import('node:crypto');
  const payments = await import('../lib/payments.js');
  const { balances } = await import('../lib/credits.js');
  const { db, base, as } = await startWithBase(t);
  const sam = await as('sam@demo.test');
  assert.deepEqual(payments.priceOf(10), { credits: 10, baseCents: 500, feeCents: 50, totalCents: 550 });
  const wallet = (await sam('/wallet')).data;
  assert.equal(wallet.cardsOn, false);
  assert.deepEqual(wallet.bundles.map((b) => b.credits), [10, 25, 50, 100]);
  assert.equal((await sam('/wallet/checkout', { credits: 10 })).status, 503);

  process.env.STRIPE_SECRET_KEY = 'sk_live_not_allowed';
  assert.equal(payments.paymentsConfigured(), false, 'live keys are refused');
  process.env.STRIPE_SECRET_KEY = 'sk_test_fake';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  const calls = [];
  const old = payments.setStripe(async (method, path, params) => { calls.push({ method, path, params }); return { id: 'cs_test_1', url: 'https://stripe.test/pay' }; });
  try {
    assert.equal((await sam('/wallet/checkout', { credits: 7 })).status, 400);
    const made = await sam('/wallet/checkout', { credits: 10 });
    assert.equal(made.data.url, 'https://stripe.test/pay');
    const items = calls[0].params.line_items;
    assert.equal(items[0].price_data.unit_amount, 500);
    assert.equal(items[1].price_data.unit_amount, 50);
    assert.equal(calls[0].params.metadata.user_id, '2');

    const send = (event, signed = true, secret = 'whsec_test') => {
      const raw = JSON.stringify(event);
      const ts = Math.floor(Date.now() / 1000);
      const sig = crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
      return fetch(`${base}/api/stripe/webhook`, { method: 'POST', headers: { 'stripe-signature': signed ? `t=${ts},v1=${sig}` : 'junk' }, body: raw });
    };
    const paid = { id: 'evt_1', type: 'checkout.session.completed', data: { object: { id: 'cs_test_1', payment_status: 'paid', payment_intent: 'pi_1', currency: 'eur', metadata: { user_id: '2', credits: '10' } } } };
    assert.equal((await send(paid, false)).status, 400);
    assert.equal((await send(paid, true, 'whsec_wrong')).status, 400);
    assert.equal((await send(paid)).status, 200);
    assert.equal(balances(db, 2).bought, 10);
    assert.equal(balances(db, 2).total, 15);
    assert.equal((await send(paid)).status, 200);
    assert.equal(balances(db, 2).total, 15, 'the same event never credits twice');
    // An event that says something different from our own record is ignored.
    db.prepare("INSERT INTO purchases (session_id, user_id, credits, cents, status, created) VALUES ('cs_test_2', 2, 10, 550, 'pending', 1)").run();
    await send({ ...paid, id: 'evt_2', data: { object: { ...paid.data.object, id: 'cs_test_2', metadata: { user_id: '2', credits: '100' } } } });
    assert.equal(balances(db, 2).total, 15);

    // Refund: unspent credits are taken back.
    await send({ id: 'evt_3', type: 'charge.refunded', data: { object: { payment_intent: 'pi_1' } } });
    assert.equal(balances(db, 2).bought, 0);
    assert.equal(balances(db, 2).total, 5);
    assert.equal(db.prepare('SELECT cashout_blocked FROM users WHERE id = 2').get().cashout_blocked, 0);
  } finally {
    payments.setStripe(old);
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
  }
});

test('a refund after the credits were spent blocks cash-out for that person', async (t) => {
  const payments = await import('../lib/payments.js');
  const crypto = await import('node:crypto');
  const { db, base } = await startWithBase(t);
  const { addBought } = await import('../lib/credits.js');
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  try {
    db.prepare("INSERT INTO purchases (session_id, user_id, credits, cents, status, payment_intent, created) VALUES ('cs_x', 2, 10, 550, 'paid', 'pi_x', 1)").run();
    addBought(db, 2, 10, Date.now(), 'cs_x');
    db.prepare('UPDATE credit_lots SET amount_left = 4 WHERE purchase_id = ?').run('cs_x'); // 6 already spent
    const raw = JSON.stringify({ id: 'evt_9', type: 'charge.dispute.created', data: { object: { payment_intent: 'pi_x' } } });
    const ts = Math.floor(Date.now() / 1000);
    const sig = crypto.createHmac('sha256', 'whsec_test').update(`${ts}.${raw}`).digest('hex');
    assert.equal((await fetch(`${base}/api/stripe/webhook`, { method: 'POST', headers: { 'stripe-signature': `t=${ts},v1=${sig}` }, body: raw })).status, 200);
    assert.equal(db.prepare('SELECT cashout_blocked FROM users WHERE id = 2').get().cashout_blocked, 1);
    assert.equal(db.prepare('SELECT status FROM purchases WHERE session_id = ?').get('cs_x').status, 'reversed');
  } finally { delete process.env.STRIPE_WEBHOOK_SECRET; }
  assert.ok(payments);
});

test('the demo-only buy route does not exist when demo mode is off', async (t) => {
  const db = openDb();
  seedDemo(db);
  const server = createApp(db, { demo: false });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'sam@demo.test', password: DEMO_PASSWORD }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const res = await fetch(`${base}/api/wallet/demo-buy`, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify({ credits: 10 }) });
  assert.equal(res.status, 404);
  assert.equal(db.prepare('SELECT credits FROM users WHERE id = 2').get().credits, 5);
});

async function startReal(t, who = 'sam@demo.test') {
  const db = openDb();
  seedDemo(db);
  const server = createApp(db, { demo: false });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: who, password: DEMO_PASSWORD }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const call = async (path, body) => {
    const res = await fetch(`${base}/api${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    return { status: res.status, data: await res.json() };
  };
  return { db, call };
}

test('cash-out: 18 and older, credits ready only, minimum, rolls back when Stripe says no', async (t) => {
  const payments = await import('../lib/payments.js');
  const { balances } = await import('../lib/credits.js');
  const { db, call } = await startReal(t);
  const ready = (credits) => {
    db.prepare('UPDATE users SET credits = credits + ? WHERE id = 2').run(credits);
    db.prepare("INSERT INTO credit_lots (user_id, kind, amount_left, release_at, created) VALUES (2, 'earned', ?, 1, 1)").run(credits);
  };
  process.env.STRIPE_SECRET_KEY = 'sk_test_fake';
  const calls = [];
  let account = { payouts_enabled: true, details_submitted: true };
  let failTransfer = false;
  const old = payments.setStripe(async (method, path, params, options) => {
    calls.push({ method, path, params, options });
    if (path === 'accounts') return { id: 'acct_1' };
    if (path === 'account_links') return { url: 'https://stripe.test/onboard' };
    if (path.startsWith('accounts/')) return account;
    if (failTransfer) throw new Error('Stripe is down');
    return { id: 'tr_1' };
  });
  try {
    ready(25);
    assert.equal((await call('/wallet/cashout', { credits: 10 })).status, 400, 'below the minimum');
    assert.equal((await call('/wallet/cashout', { credits: 20 })).status, 409, 'payouts not set up yet');
    assert.equal((await call('/wallet/connect', {})).data.url, 'https://stripe.test/onboard');
    assert.equal(db.prepare('SELECT stripe_account FROM users WHERE id = 2').get().stripe_account, 'acct_1');
    assert.equal(calls.find((c) => c.path === 'accounts').params.capabilities.transfers.requested, 'true');

    account = { payouts_enabled: false, details_submitted: true };
    assert.equal((await call('/wallet/cashout', { credits: 20 })).status, 409, 'Stripe has not finished checking');
    account = { payouts_enabled: true, details_submitted: true };

    assert.equal((await call('/wallet/cashout', { credits: 30 })).status, 409, 'more than is ready');
    failTransfer = true;
    assert.equal((await call('/wallet/cashout', { credits: 20 })).status, 502);
    assert.equal(balances(db, 2).cashable, 25, 'a failed payout puts the same credits back');
    assert.equal(db.prepare("SELECT status FROM payouts ORDER BY id DESC").get().status, 'failed');
    failTransfer = false;

    const ok = await call('/wallet/cashout', { credits: 20 });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.cents, 1000);
    const transfer = calls.filter((c) => c.path === 'transfers').at(-1);
    assert.equal(transfer.params.amount, 1000);
    assert.equal(transfer.params.destination, 'acct_1');
    assert.match(transfer.options.idempotencyKey, /^payout-\d+$/);
    assert.equal(balances(db, 2).cashable, 5);

    db.prepare('UPDATE users SET dob = ? WHERE id = 2').run(`${new Date().getUTCFullYear() - 17}-01-01`);
    ready(20);
    assert.equal((await call('/wallet/cashout', { credits: 20 })).status, 403, 'under 18');
    db.prepare('UPDATE users SET dob = ?, cashout_blocked = 1 WHERE id = 2').run('2000-01-01');
    assert.equal((await call('/wallet/cashout', { credits: 20 })).status, 403, 'blocked after a dispute');
  } finally {
    payments.setStripe(old);
    delete process.env.STRIPE_SECRET_KEY;
  }
});

test('demo cash-out and demo buying work without Stripe, and only in demo mode', async (t) => {
  const { balances } = await import('../lib/credits.js');
  const { db, as } = await start(t);
  const sam = await as('sam@demo.test');
  assert.equal((await sam('/wallet/demo-buy', { credits: 25 })).status, 200);
  assert.equal(balances(db, 2).bought, 25, 'bought credits are spendable but not cashable');
  assert.equal(balances(db, 2).cashable, 0);
  assert.equal((await sam('/wallet/cashout', { credits: 20 })).status, 409);
  db.prepare("INSERT INTO credit_lots (user_id, kind, amount_left, release_at, created) VALUES (2, 'earned', 20, 1, 1)").run();
  db.prepare('UPDATE users SET credits = credits + 20 WHERE id = 2').run();
  const out = await sam('/wallet/cashout', { credits: 20 });
  assert.equal(out.status, 200);
  assert.equal(db.prepare('SELECT status FROM payouts').get().status, 'demo paid');
});

test('no secret file is tracked by Git and no key-like value sits in tracked files', async () => {
  const { execFileSync } = await import('node:child_process');
  const { readFileSync } = await import('node:fs');
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  const bad = files.filter((f) => /(^|\/)\.env/.test(f) && f !== '.env.example');
  assert.deepEqual(bad, [], 'secret files must stay out of Git');
  for (const f of files.filter((x) => /\.(js|json|md|html|css|txt|svg)$/.test(x) && !x.startsWith('public/vendor/') && !x.startsWith('public/lang/'))) {
    const text = readFileSync(f, 'utf8');
    assert.ok(!/sk_(live|test)_[A-Za-z0-9]{16,}/.test(text), `${f} looks like it holds a Stripe key`);
    assert.ok(!/GMAIL_APP_PASSWORD=[a-z]{16}\b/.test(text), `${f} looks like it holds a Gmail app password`);
  }
});

test('hosting: health check, Netlify files, sample data is locked on a public site', async (t) => {
  const { readFileSync } = await import('node:fs');
  const { seedSamples } = await import('../lib/db.js');
  const db = openDb();
  seedSamples(db, { lock: true });
  const server = createApp(db);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.deepEqual(await (await fetch(`${base}/api/health`)).json(), { ok: true });
  assert.ok((await (await fetch(`${base}/api/listings`)).json()).length > 0, 'sample listings load');
  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'sam@demo.test', password: DEMO_PASSWORD }) });
  assert.equal(login.status, 401, 'sample accounts cannot sign in on a public site');
  seedSamples(db, { lock: true });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM users').get().n, 4, 'seeding twice adds nothing');
  assert.equal((await fetch(`${base}/_redirects`)).status, 404, 'Netlify files are not served by Node');
  const redirects = readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8');
  assert.match(redirects, /^\/api\/\*\s+https:\/\/\S+\/api\/:splat\s+200$/m);
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.ok(headers.includes("default-src 'self'; img-src 'self' data:; frame-ancestors 'none'"));
});

test('metric users see size limits in cm and kg', async () => {
  const i18n = await import('../public/i18n.js');
  i18n.useMetric(true);
  try {
    assert.equal(i18n.translate('Length (in) must be from 0.1 to 1000.'), 'Length (cm) must be from 0.254 to 2540.');
    assert.equal(i18n.translate('Weight (lb) must be from 0.01 to 500.'), 'Weight (kg) must be from 0.005 to 226.796.');
  } finally { i18n.useMetric(false); }
  assert.equal(i18n.translate('Length (in) must be from 0.1 to 1000.'), 'Length (in) must be from 0.1 to 1000.');
});

test('trader profile shows name, trades, rating and open listings, never private data', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const res = await sam('/users/3/profile');
  assert.equal(res.status, 200);
  const text = JSON.stringify(res.data);
  assert.match(res.data.trader.name, /^\S+ \S\.$/);
  assert.ok(Array.isArray(res.data.listings));
  assert.ok(res.data.listings.every((l) => l.owner_id === 3 && l.status === 'open'));
  assert.ok(!/"lat"|"lng"|email|dob|password/.test(text), 'no private fields');
  assert.equal((await sam('/users/9999/profile')).status, 404);
  assert.ok([null, 'today', 'week', 'month', 'older'].includes(res.data.active));
});

test('last active is a coarse bucket, never an exact time', async () => {
  const { activityBucket } = await import('../lib/market.js');
  const now = Date.UTC(2026, 11, 11, 12), h = 3600000, d = 24 * h;
  assert.equal(activityBucket(now - 2 * h, now), 'today');
  assert.equal(activityBucket(now - 3 * d, now), 'week');
  assert.equal(activityBucket(now - 15 * d, now), 'month');
  assert.equal(activityBucket(now - 45 * d, now), 'older');
  assert.equal(activityBucket(null, now), null);
});

test('newMember is true with no completed trades or a fresh account, and false for an old active one', async (t) => {
  const { as, db } = await start(t);
  const sam = await as('sam@demo.test');
  const ids = db.prepare('SELECT id FROM users WHERE id > 1').all().map((u) => u.id);
  for (const id of ids) {
    const r = (await sam(`/users/${id}/profile`)).data;
    assert.equal(r.newMember, r.completed === 0, 'created is 0 for demo accounts, so trades decide');
    db.prepare('UPDATE users SET created = ? WHERE id = ?').run(Date.now() - 3 * 86400000, id);
    assert.equal((await sam(`/users/${id}/profile`)).data.newMember, true, 'under 14 days');
    db.prepare('UPDATE users SET created = ? WHERE id = ?').run(Date.now() - 30 * 86400000, id);
    assert.equal((await sam(`/users/${id}/profile`)).data.newMember, r.completed === 0);
  }
});

test('trader profile shows only an email-verified level, never the address or domain', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const res = await sam('/users/3/profile');
  assert.equal(res.data.trader.verifiedLevel, 'basic');
  assert.ok(!/demo\.test|@/.test(JSON.stringify(res.data)), 'no email or domain');
});

test('saved items are private, can be removed, and never leak coordinates', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const all = (await sam('/listings')).data;
  const target = all.find((l) => l.owner_id !== 2);
  assert.equal((await sam(`/listings/${target.id}/save`, { saved: true })).status, 200);
  await sam(`/listings/${target.id}/save`, { saved: true });
  let list = (await sam('/saved')).data;
  assert.deepEqual(list.map((l) => l.id), [target.id]);
  assert.ok(!/"lat"|"lng"/.test(JSON.stringify(list)));
  assert.deepEqual((await (await as('riley@demo.test'))('/saved')).data, []);
  assert.equal((await sam('/listings/999999/save', { saved: true })).status, 404);
  await sam(`/listings/${target.id}/save`, { saved: false });
  assert.deepEqual((await sam('/saved')).data, []);
  const guest = await fetch(`${globalThis.__base}/api/saved`);
  assert.equal(guest.status, 401);
});

test('saved listings that closed stay in the list with their status and can be unsaved', async (t) => {
  const { as, db } = await start(t);
  const sam = await as('sam@demo.test');
  const target = (await sam('/listings')).data.find((l) => l.owner_id !== 2);
  await sam(`/listings/${target.id}/save`, { saved: true });
  db.prepare("UPDATE listings SET status = 'traded' WHERE id = ?").run(target.id);
  const list = (await sam('/saved')).data;
  assert.deepEqual(list.map((l) => [l.id, l.status]), [[target.id, 'traded']]);
  assert.ok(!/"lat"|"lng"/.test(JSON.stringify(list)));
  assert.equal((await sam(`/listings/${target.id}/save`, { saved: true })).status, 404);
  assert.equal((await sam(`/listings/${target.id}/save`, { saved: false })).status, 200);
  assert.deepEqual((await sam('/saved')).data, []);
});

test('owner can refresh an open listing older than 30 days, once per 7 days', async (t) => {
  const { as, db } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const own = (await sam('/users/2/listings')).data.find((l) => l.status === 'open');
  assert.ok(own, 'sam has an open listing');
  const DAY = 86_400_000;
  assert.equal((await sam(`/listings/${own.id}/refresh`, {})).status, 400, 'too new');
  db.prepare('UPDATE listings SET created = ? WHERE id = ?').run(Date.now() - 40 * DAY, own.id);
  assert.equal((await riley(`/listings/${own.id}/refresh`, {})).status, 404, 'not the owner');
  assert.equal((await sam(`/listings/${own.id}/refresh`, {})).status, 200);
  const after = (await sam('/users/2/listings')).data.find((l) => l.id === own.id);
  assert.ok(after.refreshed > Date.now() - 60_000);
  assert.equal((await sam(`/listings/${own.id}/refresh`, {})).status, 400, 'too early');
  db.prepare('UPDATE listings SET refreshed = ? WHERE id = ?').run(Date.now() - 8 * DAY, own.id);
  assert.equal((await sam(`/listings/${own.id}/refresh`, {})).status, 200, 'a week later');
  await sam(`/listings/${own.id}/remove`, {});
  assert.equal((await sam(`/listings/${own.id}/refresh`, {})).status, 409, 'removed');
});

test('sample trades: demo only, labelled, counted as sample, added once', async () => {
  const { seedSamples, seedDemoTrades } = await import('../lib/db.js');
  const { impact } = await import('../lib/market.js');
  const pub = openDb();
  seedSamples(pub, { lock: true });
  assert.equal(impact(pub).trades, 0, 'public sample data adds no trades');
  const db = openDb();
  seedSamples(db);
  seedDemoTrades(db);
  seedDemoTrades(db);
  const s = impact(db);
  assert.equal(s.trades, 12);
  assert.equal(s.sample, 12);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM listings WHERE status = 'traded' AND description NOT LIKE 'Sample listing. Sample trade%'").get().n, 0);
});

test('password needs 8+ characters and a special character', async () => {
  const { signup } = await import('../lib/accounts.js');
  const db = openDb();
  const base = { email: 'pw@example.com', firstName: 'Pat', lastInitial: 'Q', dob: '2000-01-01' };
  assert.throws(() => signup(db, { ...base, password: 'abc!123' }, { demo: true }), /8 or more characters/);
  assert.throws(() => signup(db, { ...base, password: 'abcdefgh123' }, { demo: true }), /special character/);
  assert.doesNotThrow(() => signup(db, { ...base, password: 'abcdef1!' }, { demo: true }));
});

test('backup: encrypted copy to storage, restore when the disk is empty, newest good copy wins', async (t) => {
  const { createServer: makeHttp } = await import('node:http');
  const { mkdtempSync, rmSync, existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { seal, open, backupConfig, snapshot, restoreIfMissing, startBackups } = await import('../lib/backup.js');
  const { DatabaseSync } = await import('node:sqlite');

  // A tiny fake of Supabase Storage: POST stores, GET returns, 404 when missing, checks the key.
  const objects = new Map();
  const storage = makeHttp((req, res) => {
    if (req.headers.authorization !== 'Bearer service-key') { res.writeHead(401).end(); return; }
    const name = req.url.split('/').pop();
    if (req.method === 'POST') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => { objects.set(name, Buffer.concat(chunks)); res.writeHead(200).end('{}'); });
    } else if (objects.has(name)) res.writeHead(200).end(objects.get(name));
    else res.writeHead(404).end('{}');
  });
  await new Promise((r) => storage.listen(0, '127.0.0.1', r));
  const dir = mkdtempSync(join(tmpdir(), 'swapyard-test-'));
  t.after(() => { storage.close(); rmSync(dir, { recursive: true, force: true }); });
  const cfg = backupConfig({ SUPABASE_URL: `http://127.0.0.1:${storage.address().port}`, SUPABASE_SERVICE_KEY: 'service-key', BACKUP_SECRET: 'a-test-secret' });
  assert.equal(backupConfig({ SUPABASE_URL: 'x' }), null, 'off unless all three settings exist');
  const messy = backupConfig({ SUPABASE_URL: ' https://x.supabase.co/\n', SUPABASE_SERVICE_KEY: 'sb_secret_abc\n', BACKUP_SECRET: 's\n' });
  assert.equal(messy.url, 'https://x.supabase.co');
  assert.equal(messy.key, 'sb_secret_abc', 'trailing newline and spaces are stripped');

  // Sealing hides the content and detects a wrong secret or damage.
  const sealed = seal(Buffer.from('hello database'), 'a-test-secret', 1234);
  assert.ok(!sealed.includes('hello database'));
  assert.equal(open(sealed, 'a-test-secret').database.toString(), 'hello database');
  assert.equal(open(sealed, 'wrong'), null);
  const damaged = Buffer.from(sealed); damaged[damaged.length - 1] ^= 1;
  assert.equal(open(damaged, 'a-test-secret'), null);

  // Save, lose the disk, restore.
  const file = join(dir, 'market.db');
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE t (n INTEGER); INSERT INTO t VALUES (41)');
  const state = { slot: 0 };
  await snapshot(db, cfg, state);
  db.exec('INSERT INTO t VALUES (42)');
  await snapshot(db, cfg, state);
  assert.equal(objects.size, 2, 'two alternating slots');
  db.close();
  rmSync(file); rmSync(`${file}-wal`, { force: true }); rmSync(`${file}-shm`, { force: true });
  const logs = [];
  assert.equal(await restoreIfMissing(file, cfg, (m) => logs.push(m)), true);
  assert.deepEqual(new DatabaseSync(file).prepare('SELECT n FROM t ORDER BY n').all().map((r) => r.n), [41, 42], 'newest copy has both rows');
  assert.equal(await restoreIfMissing(file, cfg, () => {}), false, 'never overwrites an existing database');

  // A broken newest copy falls back to the older good one.
  objects.set('snapshot-b.bin', Buffer.from('garbage'));
  rmSync(file); rmSync(`${file}-wal`, { force: true }); rmSync(`${file}-shm`, { force: true });
  assert.equal(await restoreIfMissing(file, cfg, () => {}), true);
  assert.deepEqual(new DatabaseSync(file).prepare('SELECT n FROM t').all().map((r) => r.n), [41]);

  // Nothing saved at all: starts empty, no crash.
  objects.clear();
  rmSync(file); rmSync(`${file}-wal`, { force: true }); rmSync(`${file}-shm`, { force: true });
  assert.equal(await restoreIfMissing(file, cfg, () => {}), false);
  assert.ok(!existsSync(file));

  // The timer saves only when data changed; flush always saves.
  const live = new DatabaseSync(join(dir, 'live.db'));
  live.exec('CREATE TABLE t (n INTEGER)');
  const b = startBackups(live, cfg, { everyMs: 20, log: () => {} });
  t.after(() => b.stop());
  await b.flush();
  const before = objects.size;
  objects.clear();
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(objects.size, 0, 'no change, no upload');
  live.exec('INSERT INTO t VALUES (1)');
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(before >= 1 && objects.size, 1, 'a change is uploaded');
});

test('fresh=1 keeps only listings from the last 7 days, and /me flags 16-17 year olds without sending a birth date', async (t) => {
  const { client, db } = await start(t);
  const all = (await client()('/listings')).data;
  assert.ok(all.length > 1);
  db.prepare('UPDATE listings SET created = ? WHERE id = ?').run(Date.now() - 8 * 24 * 3600 * 1000, all[0].id);
  db.prepare('UPDATE listings SET created = ? WHERE id = ?').run(Date.now() - 1000, all[1].id);
  const fresh = (await client()('/listings?fresh=1')).data;
  assert.ok(!fresh.some((l) => l.id === all[0].id));
  assert.ok(fresh.some((l) => l.id === all[1].id));
  const c = client();
  const year = new Date().getUTCFullYear();
  const base = { password: 'long-enough-pass', firstName: 'Teen', lastInitial: 'T' };
  const made = await c('/signup', { ...base, email: 'teen@demo.test', dob: `${year - 17}-01-01` });
  await c('/verify', { email: 'teen@demo.test', code: made.data.devCode });
  await c('/login', { email: 'teen@demo.test', password: base.password });
  const me = (await c('/me')).data;
  assert.equal(me.user.teen, true);
  assert.ok(!JSON.stringify(me).includes('dob'));
});

test('trades list counts unread chat messages per person and opening the chat clears them', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', swap);
  await riley(`/trades/${id}/accept`, {});
  const unread = async (c) => (await c('/trades')).data.find((x) => x.id === id).unread;
  assert.equal(await unread(riley), 0);
  await sam(`/trades/${id}/messages`, { body: 'One' });
  await sam(`/trades/${id}/messages`, { body: 'Two' });
  assert.equal(await unread(riley), 2);
  assert.equal(await unread(sam), 0, 'own messages are never unread');
  await riley(`/trades/${id}/messages`);
  assert.equal(await unread(riley), 0);
  await sam(`/trades/${id}/messages`, { body: 'Three' });
  assert.equal(await unread(riley), 1);
  assert.equal(await unread(sam), 0);
});

test('only the proposer can withdraw a pending offer', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', swap);
  assert.equal((await riley(`/trades/${id}/withdraw`, {})).status, 403);
  assert.equal((await sam(`/trades/${id}/withdraw`, {})).status, 200);
  assert.equal((await sam(`/trades/${id}/withdraw`, {})).status, 409);
  assert.equal((await riley(`/trades/${id}/accept`, {})).status, 409);
  const { data: { id: id2 } } = await sam('/trades', swap);
  assert.equal((await riley(`/trades/${id2}/accept`, {})).status, 200);
  assert.equal((await sam(`/trades/${id2}/withdraw`, {})).status, 409);
});

test('language file loading retries once and then gives up quietly', async () => {
  const { loadDict } = await import('../public/i18n.js');
  let calls = 0;
  const flaky = async () => { if (++calls < 2) throw new Error('network'); return { default: { Hello: 'Hallo' } }; };
  assert.deepEqual(await loadDict('de', flaky), { Hello: 'Hallo' });
  assert.equal(calls, 2);
  calls = 0;
  assert.equal(await loadDict('de', async () => { calls++; throw new Error('down'); }), null);
  assert.equal(calls, 2);
});

test('wallet lists earned credits still on hold with their release dates, soonest first', async (t) => {
  const { db, call } = await startReal(t);
  const now = Date.now();
  const ins = db.prepare("INSERT INTO credit_lots (user_id, kind, amount_left, release_at, created) VALUES (2, ?, ?, ?, ?)");
  ins.run('earned', 4, now + 10 * 864e5, now);
  ins.run('earned', 3, now + 2 * 864e5, now);
  ins.run('earned', 5, now - 864e5, now); // already released: not pending
  ins.run('earned', 0, now + 5 * 864e5, now); // spent: not pending
  ins.run('bought', 9, now + 5 * 864e5, now); // bought lots are never held
  const { data } = await call('/wallet');
  assert.deepEqual(data.pending.map((p) => p.credits), [3, 4]);
  assert.ok(data.pending[0].releaseAt < data.pending[1].releaseAt);
});

test('away mode hides open listings from Home and flags the profile, trades unaffected', async (t) => {
  const { as, db } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const sid = (await sam('/me')).data.user.id;
  const ownersOf = async (c) => (await c('/listings')).data.filter((l) => l.status === 'open').map((l) => l.owner_id);
  assert.ok((await ownersOf(riley)).includes(sid));
  assert.equal((await riley('/away', { away: true })).status, 200);
  assert.equal((await riley('/away', { away: true })).status, 200); // idempotent
  assert.equal((await sam('/away', { away: true })).data.away, true);
  assert.ok(!(await ownersOf(riley)).includes(sid));
  assert.equal((await riley(`/users/${sid}/profile`)).data.away, true);
  assert.equal((await riley(`/users/${sid}/profile`)).data.listings.length, 0);
  // The owner still sees their own listings, and /me reports the flag.
  assert.ok((await sam(`/users/${sid}/listings`)).data.length > 0);
  assert.equal((await sam('/me')).data.user.away, 1);
  assert.equal((await sam('/away', { away: false })).data.away, false);
  assert.ok((await ownersOf(riley)).includes(sid));
  assert.equal((await riley(`/users/${sid}/profile`)).data.away, false);
});

test('away column is added to an existing database without it', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const file = `${mkdtempSync(`${tmpdir()}/away-`)}/old.db`;
  const first = openDb(file);
  first.exec('ALTER TABLE users DROP COLUMN away');
  first.close();
  const again = openDb(file);
  assert.ok(again.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'away'));
  again.close();
});

test('on my way / arrived is info only, parties only, accepted trades only', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', swap);
  assert.equal((await sam(`/trades/${id}/status`, { status: 'onway' })).status, 409);
  await riley(`/trades/${id}/accept`, {});
  assert.equal((await sam(`/trades/${id}/status`, { status: 'teleported' })).status, 400);
  assert.equal((await sam(`/trades/${id}/status`, { status: 'onway' })).status, 200);
  const theirs = (await riley('/trades')).data.find((x) => x.id === id);
  assert.equal(theirs.theirStatus, 'onway');
  assert.equal(theirs.myStatus, null);
  assert.ok(theirs.theirStatusAt > 0);
  assert.equal((await sam(`/trades/${id}/status`, { status: 'arrived' })).status, 200);
  assert.equal((await riley('/trades')).data.find((x) => x.id === id).theirStatus, 'arrived');
  // Not a confirmation: the trade is still accepted and nothing was received.
  const row = (await sam('/trades')).data.find((x) => x.id === id);
  assert.equal(row.status, 'accepted');
  assert.equal(row.proposer_received + row.recipient_received, 0);
  const outsider = await as('admin@demo.test');
  assert.equal((await outsider(`/trades/${id}/status`, { status: 'onway' })).status, 404);
  await sam(`/trades/${id}/received`, {});
  await riley(`/trades/${id}/received`, {});
  assert.equal((await sam(`/trades/${id}/status`, { status: 'arrived' })).status, 409);
});

test('wanted ads expire after 30 days, vanish for others, and Still looking? renews them', async (t) => {
  const { db, as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const id = (await sam('/needs', { material: 'rope', length: 10, note: 'Fresh ad' })).data.id
    ?? db.prepare('SELECT MAX(id) AS id FROM needs').get().id;
  const ids = async (c) => (await c('/needs')).data.map((n) => n.id);
  assert.ok((await ids(riley)).includes(id));
  db.prepare('UPDATE needs SET created = ? WHERE id = ?').run(Date.now() - 31 * 24 * 60 * 60 * 1000, id);
  assert.ok(!(await ids(riley)).includes(id), 'others no longer see it');
  const own = (await sam('/needs')).data.find((n) => n.id === id);
  assert.equal(own.expired, true);
  assert.deepEqual(own.matches, []);
  assert.equal((await riley(`/needs/${id}/renew`, {})).status, 404, 'only the owner can renew');
  assert.equal((await sam(`/needs/${id}/renew`, {})).status, 200);
  assert.ok((await ids(riley)).includes(id));
  assert.equal((await sam('/needs')).data.find((n) => n.id === id).expired, false);
});

test('wanted ads close with one of three reasons, owner only, bad reasons refused', async (t) => {
  const { db, as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  await sam('/needs', { material: 'rope', length: 10, note: 'Close me' });
  const id = db.prepare('SELECT MAX(id) AS id FROM needs').get().id;
  assert.equal((await sam(`/needs/${id}/close`, { reason: 'bogus' })).status, 400);
  assert.equal((await riley(`/needs/${id}/close`, { reason: 'found_here' })).status, 404, 'only the owner can close');
  assert.equal(db.prepare('SELECT active FROM needs WHERE id = ?').get(id).active, 1);
  assert.equal((await sam(`/needs/${id}/close`, { reason: 'found_elsewhere' })).status, 200);
  const row = db.prepare('SELECT active, close_reason FROM needs WHERE id = ?').get(id);
  assert.equal(row.active, 0);
  assert.equal(row.close_reason, 'found_elsewhere');
  assert.ok(!(await sam('/needs')).data.some((n) => n.id === id));
  assert.equal((await sam(`/needs/${id}/close`, { reason: 'not_needed' })).status, 404, 'already closed');
});

test('wanted ads can stay up for 7, 14 or 30 days and expire on their own clock', async (t) => {
  const { db, as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  assert.equal((await sam('/needs', { material: 'rope', length: 10, days: 5 })).status, 400);
  const post = async (days) => {
    assert.equal((await sam('/needs', { material: 'rope', length: 10, note: `For ${days}`, ...(days ? { days } : {}) })).status, 200);
    return db.prepare('SELECT MAX(id) AS id FROM needs').get().id;
  };
  const week = await post(7), fortnight = await post(14), dflt = await post(null);
  assert.equal(db.prepare('SELECT days FROM needs WHERE id = ?').get(dflt).days, 30);
  const DAY = 24 * 60 * 60 * 1000;
  for (const id of [week, fortnight, dflt]) db.prepare('UPDATE needs SET created = ? WHERE id = ?').run(Date.now() - 10 * DAY, id);
  const seen = async (c) => (await c('/needs')).data.map((n) => n.id);
  const others = await seen(riley);
  assert.ok(!others.includes(week) && others.includes(fortnight) && others.includes(dflt));
  assert.equal((await sam('/needs')).data.find((n) => n.id === week).expired, true);
  assert.equal((await sam(`/needs/${week}/renew`, {})).status, 200);
  assert.ok((await seen(riley)).includes(week), 'renewing restarts the 7-day clock');
  assert.equal(db.prepare('SELECT days FROM needs WHERE id = ?').get(week).days, 7);
});

test('undo accept: only the accepter, within 10 minutes, before the handoff; credits come back', async (t) => {
  const { db, as, credits } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', { recipientId: 3, credits: 3, spot: 'library', wantListing: 2 });
  await riley(`/trades/${id}/accept`, {});
  assert.equal(await credits(sam), 2);
  assert.equal((await sam(`/trades/${id}/undo`, {})).status, 403);
  assert.equal((await riley(`/trades/${id}/undo`, {})).status, 200);
  assert.equal(await credits(sam), 5);
  assert.equal(await credits(riley), 5);
  const row = () => db.prepare('SELECT status, turn_id FROM trades WHERE id = ?').get(id);
  assert.equal(row().status, 'pending');
  assert.equal(db.prepare("SELECT status FROM listings WHERE id = 2").get().status, 'open');
  assert.equal((await riley(`/trades/${id}/undo`, {})).status, 409);
  // Both sides must still accept and confirm.
  assert.equal((await riley(`/trades/${id}/accept`, {})).status, 200);
  assert.equal(await credits(sam), 2);
  await riley(`/trades/${id}/received`, {});
  assert.equal(db.prepare('SELECT status FROM trades WHERE id = ?').get(id).status, 'accepted');
  assert.equal((await riley(`/trades/${id}/undo`, {})).status, 409);
  await sam(`/trades/${id}/received`, {});
  assert.equal(row().status, 'completed');
  assert.equal(await credits(riley), 8);
  // After the window the undo is refused but cancel still works.
  const { data: { id: id2 } } = await sam('/trades', { recipientId: 3, credits: 1, spot: 'library', wantListing: 4 });
  await riley(`/trades/${id2}/accept`, {});
  db.prepare('UPDATE trades SET accepted_at = ? WHERE id = ?').run(Date.now() - 11 * 60 * 1000, id2);
  assert.equal((await riley(`/trades/${id2}/undo`, {})).status, 409);
});

test('calendar file escapes text, folds lines and rejects bad times', async () => {
  const { buildIcs, icsEscape } = await import('../public/ics.js');
  assert.equal(icsEscape('a,b;c\\d\ne'), 'a\\,b\;c\\\\d\\ne');
  const ics = buildIcs({ id: 7, local: '2026-12-18T15:30', summary: 'Meetup', location: 'Library, Main St; door', description: 'x'.repeat(200) + 'é', now: new Date('2026-12-16T10:00:00Z') });
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /DTSTART:20261218T153000\r\n/);
  assert.match(ics, /DTEND:20261218T163000\r\n/);
  assert.match(ics, /LOCATION:Library\\, Main St\; door\r\n/);
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75);
  assert.equal(buildIcs({ id: 1, local: '2026-02-31T10:00', summary: 's' }), null);
  assert.equal(buildIcs({ id: 1, local: '', summary: 's' }), null);
});

test('closing a listing with a reason declines open offers with a note; bad reasons are refused', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', swap);
  assert.equal((await riley('/listings/2/remove', { reason: 'bogus' })).status, 400);
  assert.equal((await sam('/listings/2/remove', { reason: 'taken' })).status, 404, 'only the owner can close');
  assert.equal((await riley('/listings/2/remove', { reason: 'elsewhere' })).status, 200);
  const trades = (await sam('/trades')).data;
  const t1 = (Array.isArray(trades) ? trades : trades.trades).find((x) => x.id === id);
  assert.equal(t1.status, 'declined');
  assert.equal(t1.decline_reason, 'item_gone');
  assert.ok(!(await sam('/listings')).data.some((l) => l.id === 2), 'closed listing leaves Home');
});

// ---- bug check (bugcheck/cloud-1) ----

test('signup: an email that never verified can sign up again and gets a fresh code (no permanent lockout)', async (t) => {
  await start(t);
  const post = async (path, body) => {
    const res = await fetch(`${globalThis.__base}/api${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json() };
  };
  const form = { email: 'lost@example.test', password: 'first-pass!', firstName: 'Lo', lastInitial: 'S', dob: '2000-01-01' };
  const first = await post('/signup', form);
  assert.equal(first.status, 200);
  // Five wrong guesses lock the first code.
  for (let i = 0; i < 5; i++) await post('/verify', { email: form.email, code: '000000' });
  assert.equal((await post('/verify', { email: form.email, code: first.data.devCode })).status, 400, 'locked out');
  // Signing up again starts over.
  const again = await post('/signup', { ...form, password: 'second-pass!' });
  assert.equal(again.status, 200);
  assert.equal((await post('/verify', { email: form.email, code: again.data.devCode })).status, 200);
  assert.equal((await post('/login', { email: form.email, password: 'first-pass!' })).status, 401, 'old password no longer works');
  assert.equal((await post('/login', { email: form.email, password: 'second-pass!' })).status, 200);
  // A verified email is still taken.
  assert.equal((await post('/signup', { ...form, password: 'third-pass!' })).status, 409);
});

test('backup restore: storage errors or a wrong secret refuse to start empty (so the good copy is not overwritten)', async (t) => {
  const { createServer: makeHttp } = await import('node:http');
  const { mkdtempSync, rmSync, existsSync, readdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { seal, backupConfig, restoreIfMissing } = await import('../lib/backup.js');
  let mode = 'down';
  const storage = makeHttp((req, res) => {
    if (mode === 'down') res.writeHead(503).end('{"message":"unavailable"}');
    else if (mode === 'sealed-with-other-secret' && req.url.endsWith('snapshot-a.bin')) res.writeHead(200).end(seal(Buffer.from('x'), 'some-other-secret'));
    else res.writeHead(404).end('{}');
  });
  await new Promise((r) => storage.listen(0, '127.0.0.1', r));
  const dir = mkdtempSync(join(tmpdir(), 'swapyard-test-'));
  t.after(() => { storage.close(); rmSync(dir, { recursive: true, force: true }); });
  const cfg = backupConfig({ SUPABASE_URL: `http://127.0.0.1:${storage.address().port}`, SUPABASE_SERVICE_KEY: 'service-key-secret', BACKUP_SECRET: 'a-test-secret' });
  const file = join(dir, 'market.db');
  const logs = [];
  const opts = { retries: 2, retryMs: 0 };
  for (const m of ['down', 'sealed-with-other-secret']) {
    mode = m;
    await assert.rejects(restoreIfMissing(file, cfg, (x) => logs.push(x), opts), /Not starting with an empty database/, m);
    assert.ok(!existsSync(file), 'no empty database is created');
  }
  assert.ok(!logs.join('\n').includes('service-key-secret') && !logs.join('\n').includes('a-test-secret'), 'secrets never logged');
  // Really nothing saved: starting empty is fine.
  mode = 'empty';
  assert.equal(await restoreIfMissing(file, cfg, () => {}, opts), false);
  assert.deepEqual(readdirSync(dir), [], 'no temp files left behind');
});

test('every plain server error message has a translation key', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const keys = new Set(JSON.parse(readFileSync(new URL('../i18n/keys.json', import.meta.url), 'utf8')));
  const missing = [];
  for (const f of readdirSync(new URL('../lib/', import.meta.url)).filter((n) => n.endsWith('.js'))) {
    const source = readFileSync(new URL(`../lib/${f}`, import.meta.url), 'utf8');
    for (const m of source.matchAll(/fail\(\s*'((?:\\.|[^'\\])*)'/g)) {
      const message = m[1].replaceAll("\\'", "'");
      if (!keys.has(message)) missing.push(`${f}: ${message}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('static page text in index.html (skip link) has a translation key', async () => {
  const { readFileSync } = await import('node:fs');
  const keys = new Set(JSON.parse(readFileSync(new URL('../i18n/keys.json', import.meta.url), 'utf8')));
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const skip = />([^<]+)<\/a>/.exec(/<a class="skip"[^>]*>[^<]*<\/a>/.exec(html)[0])[1];
  assert.ok(keys.has(skip), `missing key: ${skip}`);
});

test('item page: the owner line wraps long unbroken text (no sideways scrolling on phones)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const rule = /^\.trader \{[^}]*\}/m.exec(css)?.[0] ?? '';
  assert.match(rule, /overflow-wrap:\s*anywhere/);
});

test('the server-written no-show chat note is translatable (the page must not mark it as typed text)', async () => {
  const { readFileSync } = await import('node:fs');
  const server = readFileSync(new URL('../lib/trades.js', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const note = /'(No-show reported\.[^']*)'/.exec(server)[1];
  assert.ok(page.includes(`NO_SHOW_NOTE = '${note}'`), 'page and server use the same sentence');
  assert.ok(JSON.parse(readFileSync(new URL('../i18n/keys.json', import.meta.url), 'utf8')).includes(note));
  assert.match(page, /'data-user': system \? null : true/);
});

test('dark theme is the default and the light palette is kept under data-theme="light"', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const root = /^:root \{[^}]*\}/m.exec(css)?.[0] ?? '';
  assert.match(root, /--bg:\s*#0a0a0f/);
  assert.match(root, /color-scheme:\s*dark/);
  assert.match(css, /:root\[data-theme="light"\] \{[^}]*--bg:\s*#f7f6fb/);
  assert.match(css, /\.btn-hot \{[^}]*color:\s*#1a1830/, 'text on the coral button stays dark');
});

test('member since comes from the real sign-up time, month and year only', async (t) => {
  const { as, db } = await start(t);
  const sam = await as('sam@demo.test');
  db.prepare('UPDATE users SET created = ? WHERE id = 3').run(Date.UTC(2026, 2, 15, 13, 45));
  assert.deepEqual((await sam('/users/3/profile')).data.trader.memberSince, { year: 2026, month: 3 });
  assert.deepEqual(Object.keys((await sam('/users/3/profile')).data.trader.memberSince).sort(), ['month', 'year']);
});

test('offer purpose: a listed value is stored and shown, anything else is refused', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const ok = await sam('/trades', { ...swap, purpose: 'garden' });
  assert.equal(ok.status, 200);
  assert.equal((await riley('/trades')).data.find((x) => x.id === ok.data.id).purpose, 'garden');
  for (const purpose of ['Garden', 'buy a car', '<b>x</b>', 5, '']) assert.equal((await sam('/trades', { ...swap, purpose })).status, 400, String(purpose));
  const none = await sam('/trades', swap);
  assert.equal((await sam('/trades')).data.find((x) => x.id === none.data.id).purpose, null);
});

test('offer pick-up window: a listed value is stored, anything else is refused, old rows stay null', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const ok = await sam('/trades', { ...swap, pickup: 'weekend' });
  assert.equal(ok.status, 200);
  assert.equal((await riley('/trades')).data.find((x) => x.id === ok.data.id).pickup, 'weekend');
  for (const pickup of ['Weekend', 'tomorrow', '<b>x</b>', 5, '']) assert.equal((await sam('/trades', { ...swap, pickup })).status, 400, String(pickup));
  const none = await sam('/trades', swap);
  assert.equal((await sam('/trades')).data.find((x) => x.id === none.data.id).pickup, null);
});

test('item page shows a traded credit range only from 3 completed trades in the category, with no names', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const mk = async (c, price, material = 'wood') => (await c('/listings', { title: `Plank ${price}`, material, length: 10, width: 4, condition: 'good', pounds: 1, newValue: 5, creditPrice: price, wants: 'Offers', area: 'Test' })).data;
  const rileyId = (await riley('/me')).data.user.id;
  const first = await mk(sam, 5);
  assert.equal((await sam(`/listings/${first.id}`)).data.tradedRange, null);
  for (const price of [4, 9, 6]) {
    const a = await mk(sam, price), b = await mk(riley, price + 1);
    const { data: { id } } = await sam('/trades', { recipientId: rileyId, wantListing: b.id, giveListing: a.id, credits: 0, spot: 'library' });
    await riley(`/trades/${id}/accept`, {});
    await sam(`/trades/${id}/received`, {});
    await riley(`/trades/${id}/received`, {});
  }
  const r = (await sam(`/listings/${first.id}`)).data.tradedRange;
  assert.equal(r.count, 6);
  assert.deepEqual(r, { count: 6, min: 4, max: 10 });
  assert.deepEqual(Object.keys(r).sort(), ['count', 'max', 'min']);
});

test('pickup notes are fixed ticks, validated, stored as a bitmask and shown on the item', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const item = { title: 'Slab offcut', material: 'wood', length: 40, condition: 'good', pounds: 80, newValue: 5, creditPrice: 1, wants: 'Offers', area: 'Downtown' };
  const plain = await sam('/listings', item);
  assert.equal((await sam(`/listings/${plain.data.id}`)).data.item.pickup, 0);
  const made = await sam('/listings', { ...item, pickup: ['helper', 'gloves'] });
  assert.equal(made.status, 200);
  assert.equal((await sam(`/listings/${made.data.id}`)).data.item.pickup, 2 | 8);
  assert.equal((await sam('/listings', { ...item, pickup: ['call me'] })).status, 400);
  assert.equal((await sam('/listings', { ...item, pickup: 'stairs' })).status, 400);
  // Pickup spot access: separate fixed ticks, own column.
  assert.equal((await sam(`/listings/${plain.data.id}`)).data.item.access, 0);
  const acc = await sam('/listings', { ...item, access: ['ground', 'parking'] });
  assert.equal(acc.status, 200);
  assert.equal((await sam(`/listings/${acc.data.id}`)).data.item.access, 2 | 8);
  assert.equal((await sam('/listings', { ...item, access: ['my house'] })).status, 400);
  assert.equal((await sam('/listings', { ...item, access: 'lift' })).status, 400);
  // An older database without the column gets it added on open.
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const file = `${mkdtempSync(`${tmpdir()}/swap-`)}/old.db`;
  const first = openDb(file);
  first.exec('ALTER TABLE listings DROP COLUMN pickup');
  first.close();
  const again = openDb(file);
  assert.ok(again.prepare('PRAGMA table_info(listings)').all().some((c) => c.name === 'pickup'));
  again.close();
});

test('bring list follows category, size and weight', async () => {
  const { bringList } = await import('../public/bring.js');
  assert.deepEqual(bringList({ material: 'wood', length: 96, width: 12, thickness: 1, pounds: 30 }),
    ['A tape measure, to check the size', 'Work gloves', 'A helper or a cart, it is heavy', 'A car or van, it is long']);
  assert.deepEqual(bringList({ material: 'rope', length: 24, pounds: 0.3 }),
    ['A tape measure, to check the size', 'A bag or box to carry it']);
  assert.deepEqual(bringList({ material: 'cardboard', pounds: 1 }), []);
});

test('hide_offered hides listings the viewer has a live offer on, signed in only', async (t) => {
  const { as, client } = await start(t);
  const sam = await as('sam@demo.test');
  const ids = async (c, q = '') => (await c(`/listings${q}`)).data.map((l) => l.id);
  const { status } = await sam('/trades', swap);
  assert.equal(status, 200);
  assert.ok((await ids(sam)).includes(swap.wantListing));
  const hidden = await ids(sam, '?hide_offered=1');
  assert.ok(!hidden.includes(swap.wantListing));
  assert.ok(hidden.length > 0);
  const guest = client();
  assert.ok((await ids(guest, '?hide_offered=1')).includes(swap.wantListing));
});

test('phone polish: industry chips scroll in one row, shorter item photo, readable trade steps', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const phone = css.slice(css.lastIndexOf('/* Phone polish'));
  assert.match(phone, /\.industry-pick > \.chips:not\(\.items\) \{[^}]*flex-wrap: nowrap[^}]*overflow-x: auto/);
  assert.match(phone, /\[dir="rtl"\] \.industry-pick > \.chips:not\(\.items\) \{[^}]*to left/, 'the fade follows reading direction');
  assert.match(phone, /\.item-photo \.art\.big \{ aspect-ratio: 4 \/ 3; \}/);
  assert.match(phone, /\.steps li \{[^}]*font-size: 12px/);
});

test('accepted trade card keeps the safety rule visible and folds the tips into one section', async () => {
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const fold = js.slice(js.indexOf("el('details', { class: 'note safety-fold' }"), js.indexOf("el('details', { class: 'note safety-fold' }") + 900);
  assert.match(fold, /el\('summary', \{\}, 'Meet only at the listed spot, in daylight, and tell someone you trust\. Never send money\.'\)/);
  for (const s of ['Safe meeting tips', 'Never pay or send codes up front.', 'Reminder: hand over only in a public place.']) assert.ok(fold.includes(s), s);
  assert.equal((js.match(/Reminder: hand over only in a public place/g) || []).length, 1, 'the reminder is not shown twice');
});
