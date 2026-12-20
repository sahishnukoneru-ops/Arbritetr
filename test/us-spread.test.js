import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb, seedSamples } from '../lib/db.js';

test('sample listings spread across US cities once; real listings stay put', () => {
  const db = openDb();
  seedSamples(db);
  const real = db.prepare(`INSERT INTO listings (owner_id, title, material, length, width, thickness, condition, description, wants, area, lat, lng, pounds, new_value, credit_price, created)
    VALUES (1, 'Real oak', 'wood', 10, 10, 1, 'good', 'My own oak', 'Open to offers', 'Charlotte', 35.2, -80.8, 2, 5, 3, 1)`).run().lastInsertRowid;
  const cities = db.prepare("SELECT DISTINCT area FROM listings WHERE description LIKE 'Sample listing%'").all().map((r) => r.area);
  for (const c of ['Seattle', 'San Francisco', 'Chicago', 'New York']) assert.ok(cities.includes(c), c);
  const inCharlotte = db.prepare('SELECT COUNT(*) n FROM listings WHERE lat BETWEEN 34.9 AND 35.6 AND lng BETWEEN -81.2 AND -80.4').get().n;
  assert.ok(inCharlotte <= 4, 'most samples left Charlotte');
  const story = db.prepare("SELECT title, area FROM listings WHERE title IN ('Cotton rope', 'Pine board', 'Jute rope')").all();
  assert.equal(story.length, 3);
  for (const r of story) assert.equal(r.area, 'Charlotte', r.title); // the demo trade stays between neighbours
  const before = db.prepare('SELECT id, lat, lng, area FROM listings ORDER BY id').all();
  seedSamples(db); // second startup moves nothing
  assert.deepEqual(db.prepare('SELECT id, lat, lng, area FROM listings ORDER BY id').all(), before);
  assert.deepEqual({ ...db.prepare('SELECT lat, lng, area FROM listings WHERE id = ?').get(real) }, { lat: 35.2, lng: -80.8, area: 'Charlotte' });
});

test('home widens to anywhere once when nothing is nearby, and says so in all languages', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /asked !== 'any'/);
  assert.match(app, /state\.radius = 'any'/);
  const key = 'Nothing nearby yet, so these are listings from anywhere.';
  assert.ok(JSON.parse(readFileSync(new URL('../i18n/keys.json', import.meta.url), 'utf8')).includes?.(key) ?? readFileSync(new URL('../i18n/keys.json', import.meta.url), 'utf8').includes(key));
  for (const l of 'es fr de pt zh ja ko vi ar hi ru tl'.split(' ')) assert.ok(readFileSync(new URL(`../public/lang/${l}.js`, import.meta.url), 'utf8').includes(key), l);
});

test('project search uses nearby listings first, then fills the rest from anywhere', async () => {
  const { project } = await import('../lib/matching.js');
  const db = openDb();
  seedSamples(db);
  const sam = db.prepare("SELECT * FROM users WHERE email = 'sam@demo.test'").get();
  const charlotte = { lat: 35.23, lng: -80.84 };
  const plan = project(db, sam, { pieces: [{ material: 'rope', length: 12 }, { material: 'wood', length: 8, width: 5 }] }, charlotte);
  assert.equal(plan.found, 2);
  assert.equal(plan.pieces.find((p) => p.material === 'rope').listing.area, 'Charlotte'); // a nearby rope wins over far ones
  assert.ok(plan.pieces.find((p) => p.material === 'wood').listing); // no wood near Charlotte, so one from anywhere
});

test('the sample trade pair sits within a couple of miles, once', async () => {
  const { distanceKm } = await import('../lib/geo.js');
  const db = openDb();
  seedSamples(db);
  const at = (t) => db.prepare('SELECT lat, lng FROM listings WHERE title = ?').get(t);
  assert.ok(distanceKm(at('Cotton rope'), at('Pine board')) < 3);
  assert.ok(distanceKm(at('Cotton rope'), at('Jute rope')) < 3);
  const before = at('Pine board');
  seedSamples(db);
  assert.deepEqual({ ...at('Pine board') }, { ...before });
});
