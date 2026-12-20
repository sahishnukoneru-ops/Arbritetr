import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { needSimilar } from '../lib/market.js';

test('needSimilar lists only my own live wanted ads of the same material and similar length', () => {
  const db = openDb();
  seedDemo(db);
  const [me, other] = db.prepare('SELECT * FROM users WHERE banned = 0 LIMIT 2').all();
  const add = db.prepare("INSERT INTO needs (user_id, material, length, note, tolerance, days, created) VALUES (?, ?, ?, '', 0, 30, ?)");
  add.run(me.id, 'wood', 24, Date.now());
  add.run(me.id, 'wood', 100, Date.now());
  add.run(me.id, 'metal', 24, Date.now());
  add.run(me.id, 'wood', 24, Date.now() - 40 * 86400000);
  add.run(other.id, 'wood', 24, Date.now());
  const r = needSimilar(db, me, { material: 'wood', length: '25' });
  assert.equal(r.similar.length, 1);
  assert.equal(r.similar[0].length, 24);
  assert.deepEqual(Object.keys(r.similar[0]).sort(), ['id', 'length', 'material', 'thickness', 'width']);
  assert.equal(needSimilar(db, me, { material: 'wood', length: '60' }).similar.length, 0);
  assert.throws(() => needSimilar(db, me, { material: 'wood' }));
});
