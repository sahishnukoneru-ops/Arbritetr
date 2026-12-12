import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo, DEMO_PASSWORD } from '../lib/db.js';
import { createApp } from '../lib/app.js';
import { swapFacts, SPOTS } from '../lib/market.js';

test('swapFacts hides spots under 2 completed trades and the recent line under 1', () => {
  const db = openDb();
  seedDemo(db);
  db.prepare("DELETE FROM trades").run();
  assert.deepEqual(swapFacts(db, 2), { meetsAt: [], recent: null });
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created, completed) VALUES (2, 3, 1, 2, 0, 3, 'completed', ?, 1, ?)");
  add.run('school', 1000);
  let f = swapFacts(db, 2);
  assert.deepEqual(f.meetsAt, []);
  assert.deepEqual(f.recent, { count: 1, last: 1000 });
  add.run('library', 2000);
  add.run('library', 3000);
  f = swapFacts(db, 3);
  assert.deepEqual(f.meetsAt, ['library', 'school']);
  assert.equal(f.recent.count, 3);
  assert.equal(f.recent.last, 3000);
  assert.ok(f.meetsAt.every((k) => k in SPOTS));
});

test('profile and listing detail expose spot keys and counts only, nothing private', async (t) => {
  const db = openDb();
  seedDemo(db);
  const server = createApp(db, { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const login = await fetch(`${base}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'sam@demo.test', password: DEMO_PASSWORD }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const get = async (p) => (await fetch(base + p, { headers: { cookie } })).json();
  const trades = db.prepare("SELECT DISTINCT proposer_id id FROM trades WHERE status = 'completed'").all();
  const id = trades[0]?.id ?? 2;
  const p = await get(`/users/${id}/profile`);
  assert.ok(Array.isArray(p.meetsAt));
  assert.ok(p.meetsAt.every((k) => k in SPOTS));
  assert.ok(p.recent === null || p.recent.count >= 1);
  assert.doesNotMatch(JSON.stringify({ m: p.meetsAt, r: p.recent }), /@|dob|lat|lng/i);
  const listing = db.prepare("SELECT id FROM listings WHERE status = 'open' LIMIT 1").get();
  const d = await get(`/listings/${listing.id}`);
  assert.ok('ownerFacts' in d && d.ownerFacts !== null);
  const guest = await (await fetch(`${base}/listings/${listing.id}`)).json();
  assert.equal(guest.ownerFacts, null);
});

test('every module app.js imports from ./ is served by the server', async (t) => {
  const { readFileSync } = await import('node:fs');
  const db = openDb();
  const server = createApp(db, { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  for (const [, f] of src.matchAll(/from '\.\/([\w-]+\.js)'/g)) {
    assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/${f}`)).status, 200, f);
  }
});
