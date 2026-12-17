import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { trades, CONFIRM_WINDOW_MS } from '../lib/trades.js';

test('completed trades carry reportUntil = completed + 48 h; others do not', () => {
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM trades').run();
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created, completed) VALUES (2, 3, 1, 2, 0, 3, ?, 'library', 1, ?)");
  add.run('completed', 5000); add.run('pending', null); db.prepare("UPDATE trades SET created = ? WHERE status = 'pending'").run(Date.now());
  const user = db.prepare('SELECT * FROM users WHERE id = 2').get();
  const rows = trades(db, user);
  assert.equal(rows.find((r) => r.status === 'completed').reportUntil, 5000 + CONFIRM_WINDOW_MS);
  assert.equal(rows.find((r) => r.status === 'pending').reportUntil, null);
});
