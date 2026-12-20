import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedSamples, seedDemoSam } from '../lib/db.js';
import { balances } from '../lib/credits.js';
import { walletInfo } from '../lib/payments.js';

const sam = (db) => db.prepare("SELECT id FROM users WHERE email = 'sam@demo.test'").get().id;

test('demo seed gives sam an accepted trade, a wanted ad and a pending earning, all labelled sample', () => {
  const db = openDb();
  seedSamples(db);
  seedDemoSam(db);
  seedDemoSam(db);
  const id = sam(db);
  const trades = db.prepare("SELECT * FROM trades WHERE status = 'accepted' AND (proposer_id = ? OR recipient_id = ?)").all(id, id);
  assert.equal(trades.length, 1);
  for (const l of [trades[0].want_listing, trades[0].give_listing]) {
    assert.match(db.prepare('SELECT description FROM listings WHERE id = ?').get(l).description, /^Sample listing/);
  }
  const ads = db.prepare("SELECT note FROM needs WHERE user_id = ? AND note LIKE 'Sample wanted ad%'").all(id);
  assert.equal(ads.length, 1);
  const lots = db.prepare("SELECT * FROM credit_lots WHERE user_id = ? AND kind = 'earned'").all(id);
  assert.equal(lots.length, 1);
  const wait = (lots[0].release_at - Date.now()) / 86_400_000;
  assert.ok(wait > 0 && wait <= 14, 'still inside the 14-day wait');
  const info = walletInfo(db, { id }, { demo: true });
  assert.equal(info.pending.length, 1);
  assert.equal(info.pending[0].credits, 4);
  assert.equal(balances(db, id).cashable ?? 0, 0, 'pending earnings cannot be cashed out');
});

test('demo seed for sam is not part of public sample data', () => {
  const db = openDb();
  seedSamples(db, { lock: true });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM trades WHERE status = 'accepted'").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM credit_lots").get().n, 0);
});

test('demo seed spreads out sign-up dates so Member since differs between demo traders', () => {
  const db = openDb();
  seedSamples(db);
  seedDemoSam(db);
  const created = db.prepare("SELECT created FROM users WHERE email LIKE '%@demo.test'").all().map((u) => u.created);
  assert.equal(new Set(created).size, created.length);
  assert.ok(Math.max(...created) - Math.min(...created) > 300 * 86_400_000);
});
