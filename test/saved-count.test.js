import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { listing, setSaved } from '../lib/market.js';

test('listing returns a plain saved-by count with no names', () => {
  const db = openDb();
  seedDemo(db);
  const item = db.prepare("SELECT * FROM listings WHERE status = 'open'").get();
  const others = db.prepare('SELECT * FROM users WHERE id != ? AND banned = 0 LIMIT 2').all(item.owner_id);
  const viewer = others[0];
  assert.equal(listing(db, viewer, item.id).savedBy, 0);
  setSaved(db, others[0], item.id, true);
  setSaved(db, others[1], item.id, true);
  const out = listing(db, viewer, item.id);
  assert.equal(out.savedBy, 2);
  assert.ok(!('savers' in out));
  setSaved(db, others[1], item.id, false);
  assert.equal(listing(db, viewer, item.id).savedBy, 1);
  assert.equal(listing(db, null, item.id).savedBy, 1);
});
