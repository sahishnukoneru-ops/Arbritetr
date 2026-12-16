import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo, DEMO_PASSWORD } from '../lib/db.js';
import { createApp } from '../lib/app.js';

test('GET /api/reports/mine lists only my own reports as Received or Closed', async (t) => {
  const db = openDb();
  seedDemo(db);
  const server = createApp(db, { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = async (email) => {
    const res = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: DEMO_PASSWORD }) });
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie').split(';')[0];
    return (path, body) => fetch(`${base}/api${path}`, { method: body ? 'POST' : 'GET', headers: { cookie, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) }).then(async (r) => ({ status: r.status, data: await r.json() }));
  };
  assert.equal((await fetch(`${base}/api/reports/mine`)).status, 401);
  const sam = await login('sam@demo.test');
  const other = await login('admin@demo.test');
  assert.equal((await sam('/reports', { kind: 'user', targetId: 3, reason: 'Rude in chat' })).status, 200);
  assert.equal((await other('/reports', { kind: 'user', targetId: 3, reason: 'Other person report' })).status, 200);
  let mine = (await sam('/reports/mine')).data;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].status, 'Received');
  assert.deepEqual(Object.keys(mine[0]).sort(), ['created', 'id', 'kind', 'status']);
  db.prepare("UPDATE reports SET status = 'closed' WHERE id = ?").run(mine[0].id);
  mine = (await sam('/reports/mine')).data;
  assert.equal(mine[0].status, 'Closed');
  assert.doesNotMatch(JSON.stringify(mine), /Rude|reason|target/);
});
