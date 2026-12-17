import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, seedDemo } from '../lib/db.js';
import { needFit, needs, MATERIALS } from '../lib/market.js';

test('needFit returns only a count that matches the listings a posted ad would find', () => {
  const db = openDb();
  seedDemo(db);
  const user = db.prepare('SELECT * FROM users WHERE banned = 0 LIMIT 1').get();
  for (const material of MATERIALS) {
    const r = needFit(db, user, { material, length: '1', tolerance: '0' });
    assert.deepEqual(Object.keys(r), ['fits']);
    assert.ok(Number.isInteger(r.fits) && r.fits >= 0);
  }
  assert.equal(needFit(db, user, { material: 'wood', length: '1000', width: '1000' }).fits, 0);
  assert.throws(() => needFit(db, user, { material: 'wood', length: '5', tolerance: '7' }));
  assert.throws(() => needFit(db, user, { material: 'wood' }));
  // Same answer as the matches shown after posting.
  db.prepare('INSERT INTO needs (user_id, material, length, width, thickness, note, tolerance, days, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(user.id, 'wood', 6, null, null, '', 0, 30, Date.now());
  const posted = needs(db, user).find((n) => n.user_id === user.id);
  assert.equal(needFit(db, user, { material: 'wood', length: '6' }).fits, posted.matches.length);
});
