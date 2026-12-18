import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { createApp } from '../lib/app.js';

test('a traded listing shows its trade date for 7 days, with no names', async (t) => {
  const db = openDb();
  seedDemo(db);
  const target = db.prepare("SELECT * FROM listings WHERE status = 'open'").get();
  const other = db.prepare("SELECT id FROM listings WHERE id != ? LIMIT 1").get(target.id);
  db.prepare("UPDATE listings SET status = 'traded' WHERE id = ?").run(target.id);
  const add = db.prepare("INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created, completed) VALUES (2, 3, ?, ?, 0, 3, 'completed', 'library', 1, ?)");
  const server = createApp(db, { demo: true });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const get = async () => (await fetch(`http://127.0.0.1:${server.address().port}/api/listings/${target.id}`)).json();
  assert.equal((await get()).tradedAt, undefined, 'no completed trade, no mark');
  const recent = Date.now() - 2 * 864e5;
  const row = add.run(target.id, other.id, recent);
  const body = await get();
  assert.equal(body.tradedAt, recent);
  assert.deepEqual(Object.keys(body).sort(), ['closed', 'material', 'similar', 'tradedAt']);
  db.prepare('UPDATE trades SET completed = ? WHERE id = ?').run(Date.now() - 8 * 864e5, row.lastInsertRowid);
  assert.equal((await get()).tradedAt, undefined, 'older than 7 days');
});
