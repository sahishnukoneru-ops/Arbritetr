import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo, DEMO_PASSWORD } from '../lib/db.js';
import { createApp } from '../lib/app.js';
import { CONFIRM_WINDOW_MS } from '../lib/trades.js';

test('first confirm starts a 48-hour note for both sides; nothing completes by itself', async (t) => {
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
    await c('/login', { email, password: DEMO_PASSWORD });
    return c;
  };
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', { recipientId: 3, wantListing: 2, credits: 3, spot: 'library' });
  await riley(`/trades/${id}/accept`, {});
  const find = async (c) => (await c('/trades')).data.find((x) => x.id === id);
  assert.equal((await find(sam)).confirmDueAt, null);
  const t0 = Date.now();
  assert.equal((await sam(`/trades/${id}/received`, {})).status, 200);
  const a = await find(riley);
  assert.equal(a.status, 'accepted');
  assert.ok(a.confirmDueAt >= t0 + CONFIRM_WINDOW_MS && a.confirmDueAt <= Date.now() + CONFIRM_WINDOW_MS);
  // Even after the window has passed, the trade stays accepted and still needs the second confirm.
  db.prepare('UPDATE trades SET first_received_at = ? WHERE id = ?').run(Date.now() - 3 * CONFIRM_WINDOW_MS, id);
  const late = await find(sam);
  assert.equal(late.status, 'accepted');
  assert.ok(late.confirmDueAt < Date.now());
  assert.equal((await riley(`/trades/${id}/received`, {})).status, 200);
  const done = await find(sam);
  assert.equal(done.status, 'completed');
  assert.equal(done.confirmDueAt, null);
});
