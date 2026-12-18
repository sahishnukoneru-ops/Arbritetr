import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { priceHint } from '../lib/market.js';

test('priceHint gives a credit range from other people\'s open listings, only with 3 or more, and no owner info', () => {
  const db = openDb();
  seedDemo(db);
  const [me, other] = db.prepare('SELECT * FROM users WHERE banned = 0 LIMIT 2').all();
  db.prepare('DELETE FROM listings').run();
  const add = db.prepare("INSERT INTO listings (owner_id, title, material, length, condition, description, wants, area, pounds, new_value, credit_price, status, created) VALUES (?, 'x', ?, 24, 'good', '', '', 'a', 1, 1, ?, ?, ?)");
  add.run(other.id, 'wood', 2, 'open', Date.now());
  add.run(other.id, 'wood', 4, 'open', Date.now());
  assert.equal(priceHint(db, me, { material: 'wood' }).hint, null);
  add.run(other.id, 'wood', 9, 'open', Date.now());
  add.run(me.id, 'wood', 20, 'open', Date.now());
  add.run(other.id, 'wood', 15, 'removed', Date.now());
  add.run(other.id, 'metal', 15, 'open', Date.now());
  const { hint } = priceHint(db, me, { material: 'wood' });
  assert.deepEqual(hint, { min: 2, max: 9, median: 4, count: 3 });
  assert.equal(priceHint(db, me, { material: 'metal' }).hint, null);
  assert.throws(() => priceHint(db, me, {}));
});
