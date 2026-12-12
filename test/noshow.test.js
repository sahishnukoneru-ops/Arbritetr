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

test('no-show cancels an accepted trade, releases holds to their owners and tells both sides', async (t) => {
  const { as, credits } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const samBefore = await credits(sam);
  const rileyBefore = await credits(riley);
  const { data: { id } } = await sam('/trades', claim);
  assert.equal((await sam(`/trades/${id}/no-show`, {})).status, 409, 'pending trade cannot be reported');
  await riley(`/trades/${id}/accept`, {});
  assert.equal(await credits(sam), samBefore - 3);
  assert.equal((await as('jordan@demo.test').then((c) => c(`/trades/${id}/no-show`, {}))).status, 404, 'outsider refused');
  assert.equal((await riley(`/trades/${id}/no-show`, {})).status, 200);
  assert.equal(await credits(sam), samBefore, 'payer gets the hold back');
  assert.equal(await credits(riley), rileyBefore, 'reporter gains nothing');
  const mine = (await sam('/trades')).data.find((x) => x.id === id);
  assert.equal(mine.status, 'cancelled');
  const chat = (await sam(`/trades/${id}/messages`)).data;
  assert.match(chat.at(-1).body, /No-show reported/);
  assert.equal((await riley(`/trades/${id}/no-show`, {})).status, 409, 'cannot report twice');
  const listing = (await sam('/listings')).data.find((l) => l.id === 2);
  assert.equal(listing.status, 'open');
});

test('no-show is refused once one side confirmed the handoff, and never completes a trade', async (t) => {
  const { as } = await start(t);
  const sam = await as('sam@demo.test');
  const riley = await as('riley@demo.test');
  const { data: { id } } = await sam('/trades', claim);
  await riley(`/trades/${id}/accept`, {});
  await sam(`/trades/${id}/received`, {});
  assert.equal((await riley(`/trades/${id}/no-show`, {})).status, 409);
  assert.equal((await sam('/trades')).data.find((x) => x.id === id).status, 'accepted');
});
