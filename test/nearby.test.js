import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb, seedDemo } from '../lib/db.js';
import { listings } from '../lib/market.js';

// The server only reports distance in 5 km steps (minimum 5). The home "Within 5 km / 3 mi" chip
// compares that value, so its cutoff must be at least one step in both unit systems.
test('listing distance is reported in 5 km steps, never below 5', () => {
  const db = openDb();
  seedDemo(db);
  const first = listings(db, null, { radius: 'any' }, null).find((l) => l.distance_km == null);
  assert.ok(first, 'no location means no distance');
  const id = db.prepare('SELECT id FROM listings LIMIT 1').get().id;
  const row = { lat: 40.71, lng: -74.0 };
  db.prepare('UPDATE listings SET lat = ?, lng = ? WHERE id = ?').run(row.lat, row.lng, id);
  const rows = listings(db, null, { radius: 'any' }, { lat: row.lat, lng: row.lng });
  const near = rows.filter((l) => l.distance_km != null);
  assert.ok(near.length > 0);
  for (const l of near) assert.ok(l.distance_km >= 5 && l.distance_km % 5 === 0, `bad step ${l.distance_km}`);
  assert.ok(near.some((l) => l.distance_km === 5), 'a listing at the same spot reports 5');
});

test('Within 5 km / 3 mi chip cutoff keeps the first 5 km step in km and miles', () => {
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const m = /const NEAR_KM = \(\) => ([^;]+);/.exec(src);
  assert.ok(m, 'NEAR_KM found');
  const units = ['metric', 'imperial'];
  for (const u of units) {
    const cutoff = new Function('units', `return (${m[0].replace('const NEAR_KM = ', '').replace(/;$/, '')})()`)(() => u);
    assert.ok(cutoff >= 5, `${u} cutoff ${cutoff} would drop every listing`);
    assert.ok(cutoff < 10, `${u} cutoff ${cutoff} is too wide`);
  }
});
