import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo, DEMO_PASSWORD } from '../lib/db.js';
import { createApp } from '../lib/app.js';

test('report accepts the "duplicate" reason, rejects unknown ones, and admins see counts', async (t) => {
  const db = openDb();
  seedDemo(db);
  const server = createApp(db, { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = async (email) => {
    const res = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: DEMO_PASSWORD }) });
    const cookie = res.headers.get('set-cookie').split(';')[0];
    return (path, body) => fetch(`${base}/api${path}`, { method: body ? 'POST' : 'GET', headers: { cookie, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) }).then(async (r) => ({ status: r.status, data: await r.json() }));
  };
  const sam = await login('sam@demo.test');
  const admin = await login('admin@demo.test');
  const id = db.prepare('SELECT id FROM listings LIMIT 1').get().id;
  assert.equal((await sam('/reports', { kind: 'listing', targetId: id, reason: 'Duplicate or repost', category: 'duplicate' })).status, 200);
  assert.equal((await sam('/reports', { kind: 'listing', targetId: id, reason: 'No category given' })).status, 200);
  assert.equal((await sam('/reports', { kind: 'listing', targetId: id, reason: 'x', category: 'bogus' })).status, 400);
  const view = (await admin('/admin')).data;
  assert.deepEqual(view.byReason, { duplicate: 1 });
});
