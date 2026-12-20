import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { listingsOf, setSaved } from '../lib/market.js';

test('only the owner gets per-listing saved counts, and no user ids leak', () => {
  const db = openDb();
  seedDemo(db);
  const item = db.prepare("SELECT * FROM listings WHERE status = 'open'").get();
  const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(item.owner_id);
  const [a, b] = db.prepare('SELECT * FROM users WHERE id != ? AND banned = 0 LIMIT 2').all(owner.id);
  setSaved(db, a, item.id, true);
  setSaved(db, b, item.id, true);
  const mine = listingsOf(db, owner, owner.id).find((l) => l.id === item.id);
  assert.equal(mine.savedBy, 2);
  const text = JSON.stringify(mine);
  for (const u of [a, b]) assert.ok(!('savers' in mine) && !text.includes(`"user_id":${u.id}`));
  assert.ok(!text.includes('"user_id"'));
  for (const viewer of [a, b, null]) {
    const seen = listingsOf(db, viewer, owner.id);
    assert.ok(seen.length > 0);
    assert.ok(seen.every((l) => !('savedBy' in l)));
  }
  setSaved(db, b, item.id, false);
  assert.equal(listingsOf(db, owner, owner.id).find((l) => l.id === item.id).savedBy, 1);
});
