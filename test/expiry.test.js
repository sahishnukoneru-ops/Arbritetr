import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import * as trades from '../lib/trades.js';

const DAY = 24 * 60 * 60 * 1000;

function setup() {
  const db = openDb();
  seedDemo(db);
  const listings = db.prepare("SELECT id, owner_id FROM listings WHERE status = 'open' ORDER BY id").all();
  const a = listings[0];
  const b = listings.find((l) => l.owner_id !== a.owner_id);
  const user = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return { db, a, b, user };
}

test('pending offers expire after 7 days and show an expiry time', () => {
  const { db, a, b, user } = setup();
  const proposer = user(a.owner_id);
  const { id } = trades.propose(db, proposer, { recipientId: b.owner_id, wantListing: b.id, giveListing: a.id, credits: 0, spot: 'library' });
  const fresh = trades.trades(db, proposer).find((t) => t.id === id);
  assert.equal(fresh.status, 'pending');
  assert.equal(fresh.expires, fresh.created + 7 * DAY);

  db.prepare('UPDATE trades SET created = ? WHERE id = ?').run(Date.now() - 7 * DAY - 1000, id);
  const old = trades.trades(db, proposer).find((t) => t.id === id);
  assert.equal(old.status, 'expired');
  assert.equal(old.expires, null);
  // Nothing was held, and an expired offer cannot be accepted.
  assert.equal(db.prepare('SELECT status FROM listings WHERE id = ?').get(b.id).status, 'open');
  assert.throws(() => trades.accept(db, user(b.owner_id), id), /no longer open/);
});

test('offers under 7 days old and accepted trades do not expire', () => {
  const { db, a, b, user } = setup();
  const proposer = user(a.owner_id);
  const { id } = trades.propose(db, proposer, { recipientId: b.owner_id, wantListing: b.id, giveListing: a.id, credits: 0, spot: 'library' });
  db.prepare('UPDATE trades SET created = ? WHERE id = ?').run(Date.now() - 6 * DAY, id);
  trades.expireStale(db);
  assert.equal(db.prepare('SELECT status FROM trades WHERE id = ?').get(id).status, 'pending');
  trades.accept(db, user(b.owner_id), id);
  db.prepare('UPDATE trades SET created = ? WHERE id = ?').run(Date.now() - 30 * DAY, id);
  trades.expireStale(db);
  assert.equal(db.prepare('SELECT status FROM trades WHERE id = ?').get(id).status, 'accepted');
});

test('proposer sees a seen-by-owner flag once the owner opens the trades list', () => {
  const { db, a, b, user } = setup();
  const proposer = user(a.owner_id);
  const owner = user(b.owner_id);
  const { id } = trades.propose(db, proposer, { recipientId: b.owner_id, wantListing: b.id, giveListing: a.id, credits: 0, spot: 'library' });
  const row = (u) => trades.trades(db, u).find((t) => t.id === id);
  assert.equal(row(proposer).seenByOwner, false);
  assert.equal(JSON.stringify(row(proposer)).includes('seen_by_recipient'), false);
  assert.equal(row(owner).seenByOwner, null);
  assert.equal(row(proposer).seenByOwner, true);
  assert.equal(row(owner).seenByOwner, null);
});
