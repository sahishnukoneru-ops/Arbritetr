import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { trades, editOffer, withdraw, decline } from '../lib/trades.js';

const setup = () => {
  const db = openDb();
  seedDemo(db);
  db.prepare('DELETE FROM trades').run();
  db.prepare("INSERT INTO trades (id, proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created) VALUES (1, 2, 3, 1, 2, 0, 3, 'pending', 'school', ?)").run(Date.now());
  return db;
};
const row = (db) => db.prepare('SELECT * FROM trades WHERE id = 1').get();
const code = (fn) => { try { fn(); return 200; } catch (e) { return e.status; } };

test('proposer can edit the note while unseen, with fixed values only', () => {
  const db = setup();
  assert.equal(trades(db, { id: 2 })[0].canEdit, true);
  assert.equal(code(() => editOffer(db, { id: 2 }, 1, { purpose: 'garden', pickup: 'week' })), 200);
  assert.equal(row(db).purpose, 'garden');
  assert.equal(code(() => editOffer(db, { id: 2 }, 1, { purpose: null })), 200);
  assert.equal(row(db).purpose, null);
  assert.equal(row(db).pickup, 'week');
  assert.equal(code(() => editOffer(db, { id: 2 }, 1, { purpose: 'send me money' })), 400);
  assert.equal(code(() => editOffer(db, { id: 3 }, 1, { purpose: 'garden' })), 403);
});

test('once the owner has seen it, edit, withdraw and proposer decline are refused', () => {
  const db = setup();
  trades(db, { id: 3 });
  assert.equal(trades(db, { id: 2 })[0].canEdit, false);
  assert.equal(code(() => editOffer(db, { id: 2 }, 1, { purpose: 'garden' })), 409);
  assert.equal(code(() => withdraw(db, { id: 2 }, 1)), 409);
  assert.equal(code(() => decline(db, { id: 2 }, 1)), 409);
  assert.equal(row(db).status, 'pending');
  assert.equal(code(() => decline(db, { id: 3 }, 1)), 200);
});

test('unseen offer can be withdrawn', () => {
  const db = setup();
  assert.equal(code(() => withdraw(db, { id: 2 }, 1)), 200);
  assert.equal(row(db).status, 'declined');
  assert.equal(code(() => editOffer(db, { id: 2 }, 1, {})), 409);
});
