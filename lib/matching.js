import { fail, num } from './security.js';
import { MATERIALS, fits, listings, listingsOf } from './market.js';

const MAX_PIECES = 12;

// Listings worth your time: the owner wants a material you have listed, or the item fits one of your wanted ads.
export function matchesFor(db, user) {
  const mine = listingsOf(db, user, user.id).filter((l) => l.status === 'open');
  const needs = db.prepare('SELECT * FROM needs WHERE user_id = ? AND active = 1').all(user.id);
  return listings(db, user)
    .filter((l) => l.owner_id !== user.id && l.status === 'open')
    .map((l) => {
      const yours = mine.find((m) => m.material === l.wants_material);
      const needed = needs.some((n) => fits(l, n));
      return { ...l, yours: yours?.title ?? null, needed, score: (yours ? 2 : 0) + (needed ? 1 : 0) };
    })
    .filter((l) => l.score)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}

// Finds a different listing for as many pieces of a project as possible.
export function project(db, user, body) {
  if (!Array.isArray(body.pieces) || !body.pieces.length) fail('Add at least one piece.');
  const pieces = body.pieces.map((p) => {
    if (!MATERIALS.includes(p?.material)) fail('Pick a material for every piece.');
    return {
      material: p.material,
      length: num(p.length, 'Length (in)', 0.1, 1000),
      width: num(p.width, 'Width (in)', 0.1, 1000, { optional: true }),
      thickness: num(p.thickness, 'Thickness (in)', 0.01, 100, { optional: true }),
      count: num(p.count ?? 1, 'How many', 1, MAX_PIECES),
    };
  });
  const wanted = pieces.flatMap((p) => Array.from({ length: Math.floor(p.count) }, () => p));
  if (wanted.length > MAX_PIECES) fail(`A project can have up to ${MAX_PIECES} pieces.`);
  // Smallest items first, so big stock is not used up on small cuts.
  const open = listings(db, user)
    .filter((l) => l.owner_id !== user.id && l.status === 'open')
    .sort((a, b) => a.length * (a.width ?? 1) - b.length * (b.width ?? 1));
  const takenBy = new Map();
  // Augmenting paths: an earlier piece moves to another listing if that lets one more piece fit.
  const place = (i, seen) => open.some((l) => {
    if (seen.has(l.id) || !fits(l, wanted[i])) return false;
    seen.add(l.id);
    if (!takenBy.has(l.id) || place(takenBy.get(l.id), seen)) {
      takenBy.set(l.id, i);
      return true;
    }
    return false;
  });
  wanted.forEach((_, i) => place(i, new Set()));
  const found = new Map([...takenBy].map(([id, i]) => [i, open.find((l) => l.id === id)]));
  return {
    pieces: wanted.map((p, i) => ({ ...p, listing: found.get(i) ?? null })),
    found: found.size,
    total: wanted.length,
  };
}
