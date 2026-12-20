import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo, DEMO_PASSWORD } from '../lib/db.js';
import { createApp } from '../lib/app.js';

async function start(t) {
  const db = openDb();
  seedDemo(db);
  const server = createApp(db, { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  async function as(email) {
    let cookie = '';
    const c = async (path, body) => {
      const res = await fetch(`${base}/api${path}`, { method: body ? 'POST' : 'GET', headers: { cookie, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
      cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      return { status: res.status, data: await res.json() };
    };
    assert.equal((await c('/login', { email, password: DEMO_PASSWORD })).status, 200);
    return c;
  }
  return { as, db };
}

test('pausing hides listings, blocks new offers, shows the date, and resumes', async (t) => {
  const { as, db } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const sid = (await sam('/me')).data.user.id;
  const rid = (await riley('/me')).data.user.id;
  const ownersOf = async (c) => (await c('/listings')).data.filter((l) => l.status === 'open').map((l) => l.owner_id);
  const samItem = (await riley('/listings')).data.find((l) => l.owner_id === sid && l.status === 'open');
  assert.ok(samItem);
  assert.equal((await sam('/pause', { days: 5 })).status, 400);
  const before = Date.now();
  const r = await sam('/pause', { days: 7 });
  assert.equal(r.status, 200);
  assert.ok(r.data.pausedUntil >= before + 7 * 86400000 - 1000 && r.data.pausedUntil <= Date.now() + 7 * 86400000);
  assert.ok(!(await ownersOf(riley)).includes(sid));
  const prof = (await riley(`/users/${sid}/profile`)).data;
  assert.equal(prof.pausedUntil, r.data.pausedUntil);
  assert.equal(prof.listings.length, 0);
  // The owner still sees their own listings and the date.
  assert.ok((await sam(`/users/${sid}/profile`)).data.listings.length > 0);
  assert.equal((await sam('/me')).data.user.paused_until, r.data.pausedUntil);
  // New offers for a paused trader's item are refused.
  const offer = await riley('/trades', { recipientId: sid, wantListing: samItem.id, credits: 1, spot: 'school' });
  assert.equal(offer.status, 409, JSON.stringify(offer.data));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM trades WHERE proposer_id = ? AND want_listing = ?').get(rid, samItem.id).n, 0);
  // Resume.
  assert.equal((await sam('/pause', { days: 0 })).data.pausedUntil, null);
  assert.ok((await ownersOf(riley)).includes(sid));
  assert.equal((await riley(`/users/${sid}/profile`)).data.pausedUntil, null);
  // An expired pause lifts by itself.
  db.prepare('UPDATE users SET paused_until = ? WHERE id = ?').run(Date.now() - 1000, sid);
  assert.ok((await ownersOf(riley)).includes(sid));
  assert.equal((await riley(`/users/${sid}/profile`)).data.pausedUntil, null);
});
