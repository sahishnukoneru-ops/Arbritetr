import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { ratingOf, ratingCounted, RATING_REVEAL_MS } from '../lib/trades.js';

test('a rating counts only once the other side rated or 14 days passed since completion', () => {
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM ratings').run();
  const add = db.prepare('INSERT INTO ratings (trade_id, rater_id, ratee_id, stars, created) VALUES (?, ?, ?, ?, 0)');
  const trade = db.prepare("INSERT INTO trades (id, proposer_id, recipient_id, turn_id, spot, status, completed, created) VALUES (?, 3, 2, 3, 'x', 'completed', ?, 0)");
  const now = Date.now();
  // Three one-sided ratings of user 2, all on recent trades: hidden.
  [701, 702, 703].forEach((id) => { trade.run(id, now); add.run(id, 3, 2, 5); });
  assert.equal(ratingOf(db, 2), null);
  assert.equal(ratingCounted(db, 701, 3), false);
  // The other side rates one trade: both ratings count, but 1 is still under 3.
  add.run(701, 2, 3, 1);
  assert.equal(ratingCounted(db, 701, 3), true);
  assert.equal(ratingCounted(db, 701, 2), true);
  assert.equal(ratingOf(db, 2), null);
  // Old completions reveal on their own.
  db.prepare('UPDATE trades SET completed = ? WHERE id IN (702, 703)').run(now - RATING_REVEAL_MS - 1000);
  assert.deepEqual(ratingOf(db, 2), { average: 5, count: 3 });
});
