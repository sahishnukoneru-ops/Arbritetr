import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo, DEMO_PASSWORD } from '../lib/db.js';
import { createApp } from '../lib/app.js';

test('owner can give one more day once, after 48 hours, and it delays the no-show opening', async (t) => {
  const db = openDb();
  seedDemo(db);
  const server = createApp(db, { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const as = async (email) => {
    let cookie = '';
    const c = async (path, body) => {
      const res = await fetch(`${base}/api${path}`, { method: body ? 'POST' : 'GET', headers: { cookie, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
      cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      return { status: res.status, data: await res.json() };
    };
    assert.equal((await c('/login', { email, password: DEMO_PASSWORD })).status, 200);
    return c;
  };
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', { recipientId: 3, wantListing: 2, credits: 3, spot: 'library' });
  await riley(`/trades/${id}/accept`, {});
  const give = (c) => c(`/trades/${id}/messages`, { quick: 'moreday' });
  assert.equal((await give(riley)).status, 409, 'too early');
  db.prepare('UPDATE trades SET accepted_at = ? WHERE id = ?').run(Date.now() - 49 * 3600 * 1000, id);
  assert.equal((await give(sam)).status, 403, 'only the owner');
  assert.equal((await sam(`/trades/${id}/messages`, { body: 'quick:moreday' })).status, 400, 'cannot be forged as text');
  assert.equal((await give(riley)).status, 200);
  assert.equal((await give(riley)).status, 409, 'once per trade');
  assert.equal((await riley(`/trades/${id}/owner-no-show`, {})).status, 409, 'delayed by the extra day');
  const mine = (await riley('/trades')).data.find((x) => x.id === id);
  assert.equal(mine.extraDayGiven, true);
  assert.ok(mine.ownerNoShowAt > Date.now());
  db.prepare('UPDATE trades SET accepted_at = ? WHERE id = ?').run(Date.now() - 80 * 3600 * 1000, id);
  db.prepare('UPDATE messages SET created = ? WHERE trade_id = ?').run(Date.now() - 30 * 3600 * 1000, id);
  assert.equal((await riley(`/trades/${id}/owner-no-show`, {})).status, 200);
});
