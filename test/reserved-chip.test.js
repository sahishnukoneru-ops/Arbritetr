import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb, seedDemo } from '../lib/db.js';
import { listing } from '../lib/market.js';

test('reserved is a plain boolean flag, true only while a trade on the listing is accepted', () => {
  const db = openDb();
  seedDemo(db);
  const a = db.prepare("SELECT * FROM listings WHERE status = 'open'").get();
  const b = db.prepare("SELECT * FROM listings WHERE status = 'open' AND owner_id != ?").get(a.owner_id);
  const viewer = db.prepare('SELECT * FROM users WHERE id NOT IN (?, ?) AND banned = 0').get(a.owner_id, b.owner_id);
  assert.ok(!listing(db, viewer, a.id).item.reserved);
  db.prepare("INSERT INTO trades (spot, proposer_id, recipient_id, turn_id, want_listing, give_listing, status, created, accepted_at) VALUES ('Library', ?, ?, ?, ?, ?, 'accepted', ?, ?)")
    .run(b.owner_id, a.owner_id, a.owner_id, a.id, b.id, Date.now(), Date.now());
  db.prepare("UPDATE listings SET status = 'locked' WHERE id IN (?, ?)").run(a.id, b.id);
  const item = listing(db, viewer, a.id).item;
  assert.equal(item.reserved, 1);
  assert.deepEqual(Object.keys(item).filter((k) => /trade|proposer|recipient/.test(k)), []);
  db.prepare("UPDATE trades SET status = 'cancelled' WHERE want_listing = ?").run(a.id);
  assert.ok(!listing(db, viewer, a.id).item.reserved);
});
test('app.js shows the Reserved chip', () => {
  const s = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(s, /l\.reserved \? 'Reserved'/);
  assert.match(s, /reserved-chip/);
});
