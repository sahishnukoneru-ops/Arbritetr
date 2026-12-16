import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb, seedDemo, DEMO_PASSWORD } from '../lib/db.js';
import { createApp } from '../lib/app.js';

const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const block = src.match(/const TRADE_NOTICES = (\[.*\]);/)[1];

test('trade notices are fixed text with no money or address', () => {
  assert.ok(block.includes("'Running late'") && block.includes('"Can\'t make it"'));
  assert.doesNotMatch(block, /\$|€|£|pay|cash|price|credit|address|my house/i);
});

test('a Can\'t make it message is a normal chat message and leaves the trade accepted', async (t) => {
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
  const before = (await sam('/me')).data.user.credits;
  assert.equal((await sam(`/trades/${id}/messages`, { body: "Sorry, I can't make it. Can we pick a new time at the same public spot?" })).status, 200);
  assert.equal((await riley(`/trades/${id}/messages`)).data.at(-1).body.startsWith("Sorry, I can't"), true);
  assert.equal((await sam('/trades')).data.find((x) => x.id === id).status, 'accepted');
  assert.equal((await sam('/me')).data.user.credits, before);
});
