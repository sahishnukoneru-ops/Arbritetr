import { fail, num } from './security.js';
import { MATERIALS, fits, listings, listingsOf } from './market.js';

const MAX_PIECES = 12;

// Listings worth your time: the owner wants a material you have listed, or the item fits one of your wanted ads.
export function matchesFor(db, user, where = null) {
  const mine = listingsOf(db, user, user.id).filter((l) => l.status === 'open');
  const needs = db.prepare('SELECT * FROM needs WHERE user_id = ? AND active = 1 AND created + days * 86400000 >= ?').all(user.id, Date.now());
  return listings(db, user, {}, where)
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
export function project(db, user, body, where = null) {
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
  // Biggest pieces first. One listing can supply several pieces while its area (or length, for items with no width) lasts.
  // This is an area estimate, not a cutting layout.
  // The page promises a look across everyone's listings: nearby ones are used first, then listings from anywhere fill the rest.
  const mine = (l) => l.owner_id !== user.id && l.status === 'open';
  const near = listings(db, user, {}, where).filter(mine);
  const nearIds = new Set(near.map((l) => l.id));
  const open = where ? [...near, ...listings(db, user, { radius: 'any' }, where).filter((l) => mine(l) && !nearIds.has(l.id))] : near;
  const left = new Map(open.map((l) => [l.id, l.width == null ? l.length : l.length * l.width]));
  // Cost of a piece on a listing: its area, its length on a width-less item, or the whole item when units do not match.
  const cost = (l, p) => (l.width == null ? p.length : p.width == null ? l.length * l.width : p.length * p.width);
  const takenBy = new Map();
  wanted.map((p, i) => i)
    .sort((a, b) => (wanted[b].length * (wanted[b].width ?? 1)) - (wanted[a].length * (wanted[a].width ?? 1)))
    .forEach((i) => {
      const best = open
        .filter((l) => fits(l, wanted[i]) && cost(l, wanted[i]) <= left.get(l.id) + 1e-9)
        .sort((a, b) => (nearIds.has(b.id) - nearIds.has(a.id)) || left.get(a.id) - left.get(b.id))[0];
      if (!best) return;
      left.set(best.id, left.get(best.id) - cost(best, wanted[i]));
      takenBy.set(i, best);
    });
  const found = takenBy;
  return {
    pieces: wanted.map((p, i) => ({ ...p, listing: found.get(i) ?? null })),
    found: found.size,
    total: wanted.length,
    widened: Boolean(where) && found.size > 0 && ![...found.values()].some((l) => nearIds.has(l.id)),
  };
}
