import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { setHold, listing } from '../lib/market.js';
import { propose } from '../lib/trades.js';

function setup() {
  const db = openDb();
  seedDemo(db);
  const item = db.prepare("SELECT * FROM listings WHERE status = 'open'").get();
  const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(item.owner_id);
  const other = db.prepare('SELECT * FROM users WHERE id != ? AND banned = 0').get(owner.id);
  const mineItem = db.prepare("SELECT * FROM listings WHERE status = 'open' AND owner_id = ?").get(other.id);
  return { db, item, owner, other, mineItem };
}

test('owner can hold and reopen; held listings stay visible with the flag', () => {
  const { db, item, owner, other } = setup();
  assert.equal(listing(db, other, item.id).item.hold, 0);
  assert.deepEqual(setHold(db, owner, item.id, true), { hold: true });
  assert.equal(listing(db, other, item.id).item.hold, 1);
  setHold(db, owner, item.id, false);
  assert.equal(listing(db, other, item.id).item.hold, 0);
});

test('only the owner can hold, and only open listings', () => {
  const { db, item, owner, other } = setup();
  assert.throws(() => setHold(db, other, item.id, true), /not found/i);
  db.prepare("UPDATE listings SET status = 'locked' WHERE id = ?").run(item.id);
  assert.throws(() => setHold(db, owner, item.id, true), /open/i);
});

test('new offers on a held item are refused until it reopens', () => {
  const { db, item, owner, other, mineItem } = setup();
  const offer = () => propose(db, other, { recipientId: owner.id, wantListing: item.id, giveListing: mineItem?.id, credits: mineItem ? 0 : 1, spot: "library" });
  setHold(db, owner, item.id, true);
  assert.throws(offer, /pending pickup/i);
  setHold(db, owner, item.id, false);
  assert.doesNotThrow(offer);
});
