import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo, DEMO_PASSWORD } from '../lib/db.js';
import { createApp } from '../lib/app.js';

test('a quiet accepted trade can be cancelled as no reply by either side, which unlocks the items', async (t) => {
  const db = openDb();
  seedDemo(db);
  const server = createApp(db, { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const as = async (email) => {
    let cookie = '';
    const c = async (path, body) => {
      const res = await fetch(`${base}/api${path}`, { method: body ? 'POST' : 'GET',
        headers: { cookie, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) });
      cookie = res.headers.get('set-cookie')?.split(';')[0] ?? cookie;
      return { status: res.status, data: await res.json() };
    };
    assert.equal((await c('/login', { email, password: DEMO_PASSWORD })).status, 200);
    return c;
  };
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', { recipientId: 3, wantListing: 2, giveListing: 1, credits: 0, spot: 'library' });
  await riley(`/trades/${id}/accept`, {});
  assert.equal((await sam('/trades')).data[0].quietSince, null);
  assert.equal((await sam(`/trades/${id}/cancel`, { reason: 'no-reply' })).status, 409);
  const old = Date.now() - 4 * 24 * 60 * 60 * 1000;
  db.prepare('UPDATE trades SET accepted_at = ? WHERE id = ?').run(old, id);
  assert.equal((await sam('/trades')).data[0].quietSince, old);
  await riley(`/trades/${id}/messages`, { body: 'Still on for Friday?' });
  assert.equal((await sam('/trades')).data[0].quietSince, null, 'a message ends the quiet');
  db.prepare('UPDATE messages SET created = ?').run(old);
  assert.equal((await sam(`/trades/${id}/cancel`, { reason: 'no-reply' })).status, 200);
  assert.equal(db.prepare('SELECT status, cancel_reason FROM trades WHERE id = ?').get(id).cancel_reason, 'no_reply');
  assert.ok(db.prepare('SELECT status FROM listings WHERE id IN (1, 2)').all().every((l) => l.status === 'open'));
});
