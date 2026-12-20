import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { followThrough, traderProfile } from '../lib/market.js';

test('followThrough counts completed of completed+cancelled, hidden under 3, counts only', () => {
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM trades').run();
  assert.equal(followThrough(db, 2), null);
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created, completed) VALUES (2, 3, 1, 2, 0, 3, ?, 'library', 1, 1000)");
  add.run('completed'); add.run('cancelled');
  add.run('declined'); add.run('pending');
  assert.equal(followThrough(db, 2), null);
  add.run('completed');
  assert.deepEqual(followThrough(db, 2), { done: 2, total: 3 });
  assert.deepEqual(followThrough(db, 3), { done: 2, total: 3 });
  const p = traderProfile(db, null, 2);
  assert.deepEqual(p.followThrough, { done: 2, total: 3 });
  assert.doesNotMatch(JSON.stringify(p.followThrough), /@|dob|lat|lng|email/i);
});

test('tradedSoFar counts materials the trader handed over, hidden under 3 completed trades', async () => {
  const { tradedSoFar } = await import('../lib/market.js');
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM trades').run();
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created, completed) VALUES (2, 3, 1, 2, 0, 3, 'completed', 'library', 1, 1000)");
  add.run(); add.run();
  assert.equal(tradedSoFar(db, 3), null);
  add.run();
  const r = tradedSoFar(db, 3);
  const mine = db.prepare('SELECT material FROM listings WHERE id IN (1, 2) AND owner_id = 3').all();
  assert.equal(r?.reduce((a, x) => a + x.count, 0) ?? 0, mine.length * 3);
  assert.deepEqual(traderProfile(db, null, 3).tradedSoFar, r);
  assert.doesNotMatch(JSON.stringify(r), /@|dob|lat|lng|email|area/i);
});

test('apartBucket gives only a coarse bucket, and trades() never leaks coordinates', async () => {
  const { apartBucket, trades } = await import('../lib/trades.js');
  const at = (lat, lng) => ({ lat, lng });
  assert.equal(apartBucket(at(35, -80), at(35.01, -80)), 'lt5');
  assert.equal(apartBucket(at(35, -80), at(35.07, -80)), 'lt10');
  assert.equal(apartBucket(at(35, -80), at(35.15, -80)), 'lt25');
  assert.equal(apartBucket(at(35, -80), at(36, -80)), 'gte25');
  assert.equal(apartBucket(at(35, -80), { lat: null, lng: null }), null);
  assert.equal(apartBucket(null, at(35, -80)), null);
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM trades').run();
  db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created) VALUES (2, 3, 1, 2, 0, 3, 'accepted', 'library', 1)").run();
  const t = trades(db, { id: 2 })[0];
  assert.ok(t.apart === null || ['lt5', 'lt10', 'lt25', 'gte25'].includes(t.apart));
  assert.doesNotMatch(JSON.stringify(t), /"lat"|"lng"|latitude/i);
});
