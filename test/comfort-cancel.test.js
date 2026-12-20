import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo, DEMO_PASSWORD } from '../lib/db.js';
import { createApp } from '../lib/app.js';
import { followThrough, cancelledAfterAccept } from '../lib/market.js';

async function start(t) {
  const db = openDb();
  seedDemo(db);
  const server = createApp(db, { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const as = async (email) => {
    let cookie = '';
    const c = async (path, body) => {
      const res = await fetch(`${base}/api${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { cookie, ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body),
      });
      cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      return { status: res.status, data: await res.json() };
    };
    assert.equal((await c('/login', { email, password: DEMO_PASSWORD })).status, 200);
    return c;
  };
  return { as, credits: async (c) => (await c('/me')).data.user.credits };
}

const claim = { recipientId: 3, wantListing: 2, credits: 3, spot: 'library' };

test('"I\'m not comfortable" cancels an accepted trade with no penalty and a fixed note for admins', async (t) => {
  const { as, credits } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const samBefore = await credits(sam);
  const rileyBefore = await credits(riley);
  const { data: { id } } = await sam('/trades', claim);
  assert.equal((await sam(`/trades/${id}/cancel`, { reason: 'uncomfortable', why: 'pressure' })).status, 409, 'pending trade');
  await riley(`/trades/${id}/accept`, {});
  assert.equal((await sam(`/trades/${id}/cancel`, { reason: 'uncomfortable', why: 'free text' })).status, 400, 'only fixed chips');
  assert.equal((await sam(`/trades/${id}/cancel`, { reason: 'uncomfortable' })).status, 400);
  assert.equal((await sam(`/trades/${id}/cancel`, { reason: 'uncomfortable', why: 'meeting_place' })).status, 200);
  assert.equal(await credits(sam), samBefore, 'held credits go back exactly like a normal cancel');
  assert.equal(await credits(riley), rileyBefore);
  assert.equal((await sam(`/trades/${id}/cancel`, { reason: 'uncomfortable', why: 'other' })).status, 409, 'already closed');
  assert.equal((await sam('/reports/mine')).data.length, 0, 'the note is private to admins');
  const admin = await as('admin@demo.test');
  const note = (await admin('/admin')).data.reports.find((r) => r.kind === 'comfort');
  assert.equal(note.reason, 'Not comfortable: meeting_place');
  assert.equal(note.target_id, id);
  assert.equal(note.chat, undefined, 'chat is not opened');
  assert.equal((await admin(`/reports/${note.id}/resolve`, { action: 'cancel-trade' })).status, 400);
  assert.equal((await admin(`/reports/${note.id}/resolve`, { action: 'dismiss' })).status, 200);
});

test('a not-comfortable cancel does not count against either trader', () => {
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM trades').run();
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created, accepted_at, completed, cancel_reason) VALUES (2, 3, 1, 2, 0, 3, ?, 'library', 1, 5, 1000, ?)");
  for (let i = 0; i < 4; i++) add.run('completed', null);
  add.run('cancelled', 'uncomfortable');
  assert.equal(cancelledAfterAccept(db, 2), null);
  assert.equal(followThrough(db, 2).total, 4);
  add.run('cancelled', null);
  assert.deepEqual(cancelledAfterAccept(db, 3), { cancelled: 1, total: 5 });
});
