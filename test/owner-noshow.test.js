import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo, DEMO_PASSWORD } from '../lib/db.js';
import { createApp } from '../lib/app.js';

test('owner can free the listing after 48 hours, not before, and only the owner', async (t) => {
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
  const samBefore = (await sam('/me')).data.user.credits;
  const { data: { id } } = await sam('/trades', { recipientId: 3, wantListing: 2, credits: 3, spot: 'library' });
  await riley(`/trades/${id}/accept`, {});
  assert.equal((await riley(`/trades/${id}/owner-no-show`, {})).status, 409, 'refused before time');
  assert.equal((await sam(`/trades/${id}/owner-no-show`, {})).status, 403, 'refused for non-owner');
  db.prepare('UPDATE trades SET accepted_at = ? WHERE id = ?').run(Date.now() - 49 * 3600 * 1000, id);
  assert.equal((await sam(`/trades/${id}/owner-no-show`, {})).status, 403, 'still refused for non-owner');
  assert.equal((await riley(`/trades/${id}/owner-no-show`, {})).status, 200);
  const row = db.prepare('SELECT status, cancel_reason FROM trades WHERE id = ?').get(id);
  assert.equal(row.status, 'cancelled');
  assert.equal(row.cancel_reason, 'no_show');
  assert.equal((await sam('/me')).data.user.credits, samBefore, 'held credits returned');
  assert.equal(db.prepare('SELECT status FROM listings WHERE id = 2').get().status, 'open');
  assert.equal((await riley(`/trades/${id}/owner-no-show`, {})).status, 409, 'not twice');
});
