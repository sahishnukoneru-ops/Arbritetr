import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo, DEMO_PASSWORD } from '../lib/db.js';
import { createApp } from '../lib/app.js';

test('chat quick replies: fixed codes only, accepted trades only', async (t) => {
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
  assert.equal((await sam(`/trades/${id}/messages`, { quick: 'spot' })).status, 403); // not accepted yet
  await riley(`/trades/${id}/accept`, {});
  assert.equal((await sam(`/trades/${id}/messages`, { quick: 'spot' })).status, 200);
  assert.equal((await sam(`/trades/${id}/messages`, { quick: 'call me on 555' })).status, 400);
  assert.equal((await sam(`/trades/${id}/messages`, { body: 'quick:spot' })).status, 400); // codes cannot be forged as text
  const list = (await sam(`/trades/${id}/messages`)).data.map((m) => m.body);
  assert.deepEqual(list, ['quick:spot']);
});
