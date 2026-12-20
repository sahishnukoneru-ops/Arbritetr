import { fail, text, num, allowedItem, throttle } from './security.js';

export const MATERIALS = ['wood', 'rope', 'fabric', 'metal', 'plastic', 'cardboard', 'wire', 'hardware', 'craft', 'other'];
const CONDITIONS = ['new', 'good', 'used'];
const THICKNESS_TOLERANCE = 0.125;
const TYPICAL_POUNDS = { wood: 1.5, rope: 0.3, fabric: 0.5, metal: 1, plastic: 0.5, cardboard: 1, wire: 0.3, hardware: 0.5, craft: 0.3, other: 0.5 };
export const MAX_PHOTOS = 8;
export const MAX_PHOTO_CHARS = 400_000;
const HOUR = 60 * 60 * 1000;
// A wanted ad stays live this long after it is posted or renewed.
export const NEED_DAYS = 30;
export const NEED_LENGTHS = [7, 14, 30];
// SQL test: the ad's own length (days) has not run out yet. Bind Date.now() once.
export const NEED_LIVE = 'n.created + n.days * 86400000 >= ?';
export const needExpired = (n, now = Date.now()) => n.created + (n.days || NEED_DAYS) * 24 * HOUR < now;
const DAY = 24 * HOUR;
export const REFRESH_AFTER_DAYS = 30;
export const REFRESH_EVERY_DAYS = 7;
import { tx } from './db.js';
import { stripJpegMetadata } from './jpeg.js';
import { ratingOf, ratingSpread } from './trades.js';
import { round2, distanceKm, radiusKm } from './geo.js';
import { INDUSTRIES, industryById, isKind, matchesItem, matchesIndustry } from './industries.js';

// Handoffs happen only at one of these kinds of places.
export const SPOTS = {
  library: 'Public library entrance',
  police: 'Police station safe-exchange area',
  community: 'Community center front desk',
  school: 'School front office',
  store: 'Hardware or grocery store entrance',
};

export function spotFor(key) {
  if (!Object.hasOwn(SPOTS, key)) fail('Pick a handoff spot.');
  return key;
}

export function requireActive(db, userId) {
  if (!db.prepare('SELECT 1 FROM users WHERE id = ? AND verified = 1 AND banned = 0').get(userId)) fail('That account is not available.', 403);
}

export function requireAdmin(user) {
  if (user.role !== 'admin') fail('Admins only.', 403);
}

export function isBlocked(db, a, b) {
  return !!db.prepare('SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)')
    .get(a, b, b, a);
}

const NAME = "u.first_name || ' ' || u.last_initial || '.'";

function dimensions(body) {
  const material = String(body.material ?? '');
  if (!MATERIALS.includes(material)) fail('Pick a material.');
  return {
    material,
    length: num(body.length, 'Length (in)', 0.1, 1000),
    width: num(body.width, 'Width (in)', 0.1, 1000, { optional: true }),
    thickness: num(body.thickness, 'Thickness (in)', 0.01, 100, { optional: true }),
  };
}

// Can the needed piece be cut from this item? Rotation is allowed when a width is needed.
export const TOLERANCES = [0, 10, 25, 50];

// A wanted ad may accept pieces up to this many percent smaller than the size asked for (length and width, not thickness).
export function fits(item, need) {
  if (item.material !== need.material) return false;
  const keep = 1 - (TOLERANCES.includes(need.tolerance) ? need.tolerance : 0) / 100;
  need = { ...need, length: need.length * keep, width: need.width == null ? null : need.width * keep };
  if (need.thickness != null && (item.thickness == null || Math.abs(item.thickness - need.thickness) > THICKNESS_TOLERANCE)) return false;
  if (need.width == null) return item.length >= need.length;
  if (item.width == null) return false;
  return (item.length >= need.length && item.width >= need.width) || (item.length >= need.width && item.width >= need.length);
}

// "At least this long / wide": every listing that has a size, in any material. The piece may be turned, so the longer
// side must cover the larger ask and the shorter side the smaller one. A listing with no width never matches a width ask.
export function atLeast(item, minLength, minWidth) {
  const a = Number(minLength) > 0 ? Number(minLength) : 0;
  const b = Number(minWidth) > 0 ? Number(minWidth) : 0;
  if (!a && !b) return true;
  const long = Math.max(item.length ?? 0, item.width ?? 0);
  const short = Math.min(item.length ?? 0, item.width ?? Infinity);
  if (a && b) return item.width != null && long >= Math.max(a, b) && short >= Math.min(a, b);
  if (a) return long >= a;
  return item.width != null && long >= b;
}

// Fixed pickup ticks. Each id is one bit in listings.pickup. Never reorder; only append.
export const PICKUP_NOTES = ['stairs', 'helper', 'vehicle', 'gloves'];
// Fixed pickup-spot access ticks, one bit each in listings.access. Never reorder; only append.
export const ACCESS_NOTES = ['steps', 'ground', 'lift', 'parking'];

export function createListing(db, user, body) {
  throttle(db, `listing:${user.id}`, 30, HOUR);
  const d = dimensions(body);
  const title = text(body.title, 'Title', 60);
  const description = text(body.description, 'Description', 400, { required: false });
  const wants = text(body.wants, 'What you want in return', 120, { required: false }) || 'Open to offers';
  const area = text(body.area, 'General area', 40, { required: false });
  // Optional one-line free extra bundled in (fixed length; the money filter in text() and the banned-items list both apply).
  const freeExtra = text(body.freeExtra, 'Free extra', 60, { required: false }) || null;
  allowedItem(title, description, freeExtra ?? '');
  // Optional: which kind of item this is, from the industry list (helps people in that industry find it).
  const kind = body.kind ? String(body.kind) : null;
  if (kind && !isKind(kind)) fail('Pick an item from the list.');
  const ticks = body.pickup ?? [];
  if (!Array.isArray(ticks) || ticks.length > PICKUP_NOTES.length || !ticks.every((t) => PICKUP_NOTES.includes(t))) fail('Pick pickup notes from the list.');
  const pickup = ticks.reduce((m, t) => m | (1 << PICKUP_NOTES.indexOf(t)), 0);
  const accessTicks = body.access ?? [];
  if (!Array.isArray(accessTicks) || accessTicks.length > ACCESS_NOTES.length || !accessTicks.every((t) => ACCESS_NOTES.includes(t))) fail('Pick pickup notes from the list.');
  const access = accessTicks.reduce((m, t) => m | (1 << ACCESS_NOTES.indexOf(t)), 0);
  const wantsMaterial = body.wantsMaterial || null;
  if (wantsMaterial && !MATERIALS.includes(wantsMaterial)) fail('Pick a material.');
  const condition = body.condition || 'good';
  if (!CONDITIONS.includes(condition)) fail('Pick a condition.');
  // Optional honesty ticks the owner can set; shown as plain facts on the item page.
  const tickOf = (v) => (v === true || v === 1 || v === '1' || v === 'on' ? 1 : 0);
  const cleanReady = tickOf(body.cleanReady), damageNoted = tickOf(body.damageNoted);
  const rawPhotos = body.photos ?? [];
  const photos = rawPhotos;
  if (!Array.isArray(photos) || photos.length > MAX_PHOTOS) fail(`Add up to ${MAX_PHOTOS} photos.`);
  if (!photos.every((p) => typeof p === 'string' && p.length <= MAX_PHOTO_CHARS && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p))) {
    fail('Each photo must be a small JPEG.');
  }
  for (let k = 0; k < photos.length; k++) photos[k] = stripJpegMetadata(photos[k]);
  // Left blank, weight gets a rough default for the material and nothing is claimed as money saved.
  // Where the item is: optional, and only ever stored rounded to about 1 km.
  const lat = body.lat === undefined || body.lat === null || body.lat === '' ? null : num(body.lat, 'Latitude', -90, 90);
  const lng = body.lng === undefined || body.lng === null || body.lng === '' ? null : num(body.lng, 'Longitude', -180, 180);
  if ((lat === null) !== (lng === null)) fail('Send both latitude and longitude, or neither.');
  const pounds = num(body.pounds, 'Weight (lb)', 0.01, 500, { optional: true }) ?? TYPICAL_POUNDS[d.material];
  const value = num(body.newValue, 'Price if bought new', 0, 1000, { optional: true }) ?? 0;
  const price = num(body.creditPrice, 'Credit price', 1, 20, { optional: true }) ?? 3;
  if (!Number.isInteger(price)) fail('Credit price must be a whole number.');
  // The first photo is the cover shown on listing cards.
  return tx(db, () => {
  const r = db.prepare(`INSERT INTO listings
    (owner_id, title, material, length, width, thickness, condition, description, wants, wants_material, area, photo, pounds, new_value, credit_price, created, lat, lng, kind, clean_ready, damage_noted, pickup, access, free_extra)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(user.id, title, d.material, d.length, d.width, d.thickness, condition, description, wants, wantsMaterial, area, photos[0] ?? null, pounds, value, price, Date.now(), lat === null ? null : round2(lat), lng === null ? null : round2(lng), kind, cleanReady, damageNoted, pickup, access, freeExtra);
  const id = Number(r.lastInsertRowid);
  const add = db.prepare('INSERT INTO photos (listing_id, position, data) VALUES (?, ?, ?)');
  photos.forEach((data, position) => add.run(id, position, data));
  return { id };
  });
}

export function photosOf(db, listingId) {
  return db.prepare('SELECT data FROM photos WHERE listing_id = ? ORDER BY position').all(listingId).map((p) => p.data);
}

// Words that mean the same thing to a trader. Searching any word in a group also finds the others.
const SYNONYM_GROUPS = [
  ['plywood', 'ply', 'birch ply'],
  ['lumber', 'timber', '2x4', '2 x 4', 'two by four', 'board', 'boards'],
  ['mdf', 'fibreboard', 'fiberboard', 'particleboard'],
  ['pvc', 'vinyl pipe', 'plastic pipe'],
  ['denim', 'jeans'],
  ['fabric', 'cloth', 'textile'],
  ['cardboard', 'carton', 'corrugated'],
  ['wire', 'cable', 'cord'],
  ['rope', 'twine', 'string', 'cordage'],
  ['screws', 'screw', 'fasteners'],
  ['nails', 'nail'],
  ['paint', 'varnish', 'lacquer'],
  ['yarn', 'wool', 'knitting'],
  ['aluminium', 'aluminum'],
  ['sheet metal', 'steel sheet', 'tin'],
  ['pallet', 'pallets', 'skid'],
];
const SYNONYMS = new Map();
for (const group of SYNONYM_GROUPS) for (const w of group) SYNONYMS.set(w, group);

// The query itself plus every word that means the same. Only a whole query (or whole word) is expanded.
export function searchTerms(q) {
  const base = String(q ?? '').trim().toLowerCase();
  return base ? [...new Set([base, ...(SYNONYMS.get(base) ?? [])])] : [];
}

const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A query becomes AND-ed groups: one group per word (a whole known phrase such as "birch ply" stays one group).
// Inside a group any term may match. The typed word matches at the start of a word; synonyms match whole words only (so "board" is not found in "Cardboard").
export function searchGroups(q) {
  const base = String(q ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!base) return [];
  const words = SYNONYMS.has(base) ? [base] : base.split(' ');
  return words.map((w) => {
    const own = new RegExp(`(^|[^a-z0-9])${escRe(w)}`);
    const syn = searchTerms(w).filter((t) => t !== w).map((t) => new RegExp(`(^|[^a-z0-9])${escRe(t)}(s|es)?($|[^a-z0-9])`));
    return (hay) => own.test(hay) || syn.some((r) => r.test(hay));
  });
}

// "pine -oak": words starting with "-" are excluded (same start-of-word rule as above). A lone "-" is ignored.
export function splitQuery(q) {
  const include = [];
  const exclude = [];
  for (const w of String(q ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)) {
    if (w[0] !== '-') include.push(w);
    else if (/[a-z0-9]/.test(w)) exclude.push(w.replace(/^-+/, ''));
  }
  return { include: include.join(' '), exclude: [...new Set(exclude)] };
}

function allListings(db) {
  return db.prepare(`SELECT l.*, ${NAME} AS owner, (SELECT COUNT(*) FROM photos p WHERE p.listing_id = l.id) AS photo_count,
    EXISTS (SELECT 1 FROM trades t WHERE t.status = 'accepted' AND (t.want_listing = l.id OR t.give_listing = l.id)) AS reserved FROM listings l
    JOIN users u ON u.id = l.owner_id AND u.banned = 0
    WHERE l.status IN ('open', 'locked') ORDER BY COALESCE(l.refreshed, l.created) DESC, l.id DESC`).all();
}

// Guests can window-shop, but they do not see who owns an item or where they are.
// Coordinates never leave the server; people only see a distance in 5 km steps, so probing from many points cannot pin an item down.
const forViewer = (user, where) => (l) => {
  const { lat, lng, ...rest } = l;
  const distance = where && lat != null ? Math.max(5, Math.ceil(distanceKm(where, { lat, lng }) / 5) * 5) : null;
  return user ? { ...rest, distance_km: distance } : { ...rest, distance_km: distance, owner: null, owner_id: null, area: null };
};
// With a location on, only listings inside the radius are shown. Listings with no location are left out.
const nearby = (where, radius) => (l) => !where || radius === null || (l.lat != null && distanceKm(where, { lat: l.lat, lng: l.lng }) <= radius);
// Away mode hides a member's open listings from browsing. Locked items (in a trade) and the owner's own view are untouched, and trades are unaffected.
const awayIds = (db) => new Set(db.prepare('SELECT id FROM users WHERE away = 1 OR paused_until > ?').all(Date.now()).map((r) => r.id));
const notAway = (db, user) => { const away = awayIds(db); return (l) => !away.has(l.owner_id) || l.status !== 'open' || (user && user.id === l.owner_id); };
const visible = (db, user) => allListings(db).filter((l) => !user || !isBlocked(db, user.id, l.owner_id));

export function listings(db, user, query = {}, where = null) {
  const radius = radiusKm(query.radius);
  let rows = visible(db, user).filter(notAway(db, user)).filter(nearby(where, radius));
  const q = String(query.q ?? '').trim().toLowerCase();
  if (q) {
    const { include, exclude } = splitQuery(q);
    const groups = searchGroups(include);
    const bad = exclude.map((w) => searchGroups(w)[0]);
    rows = rows.filter((l) => {
      const hay = `${l.title} ${l.description} ${l.material} ${l.wants}`.toLowerCase();
      return groups.every((g) => g(hay)) && !bad.some((g) => g(hay));
    });
  }
  if (query.material) {
    rows = query.length ? rows.filter((l) => fits(l, dimensions(query))) : rows.filter((l) => l.material === query.material);
  }
  if (query.condition) rows = rows.filter((l) => l.condition === query.condition);
  if (query.fresh) rows = rows.filter((l) => Date.now() - l.created <= 7 * 24 * 3600 * 1000);
  rows = rows.filter((l) => atLeast(l, query.min_length, query.min_width));
  // Industry and item filters: an item matches by the seller's pick or by material plus words in the title.
  if (query.item) {
    const item = INDUSTRIES.flatMap((i) => i.items).find((x) => x.id === query.item);
    rows = item ? rows.filter((l) => matchesItem(l, item)) : [];
  } else if (query.industry) {
    const industry = industryById(query.industry);
    rows = industry ? rows.filter((l) => matchesIndustry(l, industry)) : [];
  }
  // Signed-in only: hide other people's listings the viewer already has a pending or accepted offer on.
  if (user && ['1', 'true', true].includes(query.hide_offered)) {
    const taken = new Set();
    for (const t of db.prepare("SELECT want_listing AS w, give_listing AS g FROM trades WHERE (proposer_id = ? OR recipient_id = ?) AND status IN ('pending', 'accepted')").all(user.id, user.id)) {
      taken.add(t.w);
      taken.add(t.g);
    }
    rows = rows.filter((l) => l.owner_id === user.id || !taken.has(l.id));
  }
  if (query.sort === 'credits') rows.sort((a, b) => a.credit_price - b.credit_price);
  if (query.sort === 'near' && where) rows.sort((a, b) => (a.lat == null) - (b.lat == null) || distanceKm(where, { lat: a.lat, lng: a.lng }) - distanceKm(where, { lat: b.lat, lng: b.lng }));
  return rows.map(forViewer(user, where));
}

// "New member": no completed trades yet, or signed up under 14 days ago. Created = 0 means the sign-up time is unknown.
const NEW_DAYS = 14;
function isNewMember(db, id, swaps) {
  if (swaps === 0) return true;
  const c = db.prepare('SELECT created FROM users WHERE id = ?').get(id)?.created ?? 0;
  return c > 0 && Date.now() - c < NEW_DAYS * 86400000;
}

const isBlockedOwner = (db, user, id) => { const o = db.prepare('SELECT owner_id FROM listings WHERE id = ?').get(id); return !!o && isBlocked(db, user.id, o.owner_id); };

// Credit prices of items in this category that changed hands in completed trades. Shown only from 3 trades, no names.
export function tradedRange(db, material, exceptId) {
  const rows = db.prepare(`SELECT DISTINCT l.id, l.credit_price FROM trades t
    JOIN listings l ON l.id IN (t.want_listing, t.give_listing)
    WHERE t.status = 'completed' AND l.material = ? AND l.id != ?`).all(material, exceptId);
  if (rows.length < 3) return null;
  const prices = rows.map((r) => r.credit_price);
  return { count: rows.length, min: Math.min(...prices), max: Math.max(...prices) };
}

export function listing(db, user, id, where = null) {
  const rows = visible(db, user);
  const item = rows.find((l) => l.id === id);
  if (!item) {
    // A removed or traded listing: return only its category and open lookalikes, nothing about the piece or its owner.
    const gone = db.prepare("SELECT l.material FROM listings l JOIN users u ON u.id = l.owner_id AND u.banned = 0 WHERE l.id = ? AND l.status IN ('removed', 'traded')").get(id);
    if (!gone || (user && db.prepare('SELECT 1 FROM listings WHERE id = ?').get(id) && isBlockedOwner(db, user, id))) fail('That listing is no longer available.', 404);
    const near = nearby(where, radiusKm());
    const like = rows.filter(notAway(db, user)).filter((l) => l.status === 'open' && l.material === gone.material && (!user || l.owner_id !== user.id) && near(l)).slice(0, 4);
    // "Traded on [date]" for 7 days after a completed trade on this listing: a date only, no names.
    const done = db.prepare("SELECT MAX(completed) t FROM trades WHERE status = 'completed' AND (want_listing = ? OR give_listing = ?)").get(id, id).t;
    const tradedAt = Number(done) > Date.now() - 7 * 864e5 ? Number(done) : null;
    return { closed: true, material: gone.material, ...(tradedAt ? { tradedAt } : {}), similar: like.map(forViewer(user, where)) };
  }
  // Open, same category, not mine, and inside the default distance when location is on.
  const hide = notAway(db, user);
  const similar = rows.filter(hide).filter((l) => l.id !== id && l.status === 'open' && l.material === item.material && (!user || l.owner_id !== user.id) && nearby(where, radiusKm())(l)).slice(0, 4);
  const swaps = db.prepare("SELECT COUNT(*) n FROM trades WHERE status = 'completed' AND (proposer_id = ? OR recipient_id = ?)")
    .get(item.owner_id, item.owner_id).n;
  // A plain count only: never who saved it. Saves from banned accounts are not counted.
  const savedBy = db.prepare('SELECT COUNT(*) n FROM saved s JOIN users u ON u.id = s.user_id AND u.banned = 0 WHERE s.listing_id = ?').get(id).n;
  // A plain count of pending offers on this listing, never who made them. The page shows it from 2.
  const offersWaiting = db.prepare("SELECT COUNT(*) n FROM trades WHERE status = 'pending' AND want_listing = ?").get(id).n;
  return { savedBy, offersWaiting, tradedRange: tradedRange(db, item.material, id), item: { ...forViewer(user, where)(item), photos: photosOf(db, id) }, similar: similar.map(forViewer(user, where)), ownerSwaps: user ? swaps : null, ownerNew: user ? isNewMember(db, item.owner_id, swaps) : null,
    ownerVerified: user ? !!db.prepare('SELECT verified FROM users WHERE id = ?').get(item.owner_id)?.verified : null,
    ownerSince: user ? memberSince(db.prepare('SELECT created FROM users WHERE id = ?').get(item.owner_id)?.created) : null,
    ownerRating: user ? ratingOf(db, item.owner_id) : null, ownerFacts: user ? swapFacts(db, item.owner_id) : null, ownerUsualDays: user ? usualDays(db, item.owner_id) : null };
}

// Coarse bucket only: never exact times. Uses listing, message and trade timestamps already stored.
export function activityBucket(ts, now = Date.now()) {
  if (!Number.isFinite(ts)) return null;
  const days = (now - ts) / 86400000;
  return days < 1 ? 'today' : days < 7 ? 'week' : days < 30 ? 'month' : 'older';
}

// Public facts from completed trades only: the most-used public spots (keys from SPOTS, hidden under 2 trades) and the swap count with the last date (hidden under 1).
export function swapFacts(db, id) {
  const rows = db.prepare("SELECT spot, completed FROM trades WHERE status = 'completed' AND (proposer_id = ? OR recipient_id = ?)").all(id, id);
  const order = Object.keys(SPOTS);
  const used = new Map();
  for (const r of rows) if (Object.hasOwn(SPOTS, r.spot)) used.set(r.spot, (used.get(r.spot) ?? 0) + 1);
  const meetsAt = rows.length >= 2 ? [...used].sort((a, b) => b[1] - a[1] || order.indexOf(a[0]) - order.indexOf(b[0])).slice(0, 2).map((e) => e[0]) : [];
  const last = Math.max(0, ...rows.map((r) => Number(r.completed) || 0));
  return { meetsAt, recent: rows.length ? { count: rows.length, last: last || null } : null };
}

// "Usually trades in N days": median whole days from offer to confirmed handoff over completed trades. Counts only, shown from 5 completed trades, null otherwise.
export function usualDays(db, id) {
  const rows = db.prepare("SELECT created, completed FROM trades WHERE status = 'completed' AND (proposer_id = ? OR recipient_id = ?)").all(id, id);
  const days = rows.map((r) => (Number(r.completed) - Number(r.created)) / 86400000).filter((d) => Number.isFinite(d) && d >= 0).sort((a, b) => a - b);
  if (days.length < 5) return null;
  const mid = days.length >> 1;
  const median = days.length % 2 ? days[mid] : (days[mid - 1] + days[mid]) / 2;
  return Math.max(1, Math.ceil(median));
}

// "Usually replies within ...": median time from offer to the trader's first answer (accept, decline or counter) on offers sent to them.
// Coarse bucket only ('hours', 'day', 'days'), shown from 5 answered offers, null otherwise.
export function replyTime(db, id) {
  const rows = db.prepare('SELECT created, responded_at FROM trades WHERE recipient_id = ? AND responded_at IS NOT NULL').all(id);
  const hours = rows.map((r) => (Number(r.responded_at) - Number(r.created)) / 3600000).filter((h) => Number.isFinite(h) && h >= 0).sort((a, b) => a - b);
  if (hours.length < 5) return null;
  const mid = hours.length >> 1;
  const median = hours.length % 2 ? hours[mid] : (hours[mid - 1] + hours[mid]) / 2;
  return median <= 6 ? 'hours' : median <= 36 ? 'day' : 'days';
}

// Follow-through: completed trades out of completed + cancelled ones. Counts only, shown from 3 closed trades.
export function followThrough(db, id) {
  const r = db.prepare("SELECT COALESCE(SUM(status = 'completed'), 0) done, COUNT(*) total FROM trades WHERE status IN ('completed', 'cancelled') AND COALESCE(cancel_reason, '') != 'uncomfortable' AND (proposer_id = ? OR recipient_id = ?)").get(id, id);
  return r.total >= 3 ? { done: Number(r.done), total: Number(r.total) } : null;
}

// Cancelled after accepting: trades that were accepted and later cancelled, out of all trades that were accepted
// and then finished (completed or cancelled). Counts only, shown from 5 such trades.
export function cancelledAfterAccept(db, id) {
  const r = db.prepare("SELECT COALESCE(SUM(status = 'cancelled'), 0) cancelled, COUNT(*) total FROM trades WHERE status IN ('completed', 'cancelled') AND COALESCE(cancel_reason, '') != 'uncomfortable' AND accepted_at IS NOT NULL AND (proposer_id = ? OR recipient_id = ?)").get(id, id);
  return r.total >= 5 ? { cancelled: Number(r.cancelled), total: Number(r.total) } : null;
}

// "Traded so far": materials of the pieces this trader handed over in completed trades. Counts per material only, shown from 3 completed trades.
export function tradedSoFar(db, id) {
  const rows = db.prepare(`SELECT l.material m FROM trades t JOIN listings l ON l.id IN (t.want_listing, t.give_listing) AND l.owner_id = ?
    WHERE t.status = 'completed' AND (t.proposer_id = ? OR t.recipient_id = ?)`).all(id, id, id);
  const done = db.prepare("SELECT COUNT(*) n FROM trades WHERE status = 'completed' AND (proposer_id = ? OR recipient_id = ?)").get(id, id).n;
  if (done < 3) return null;
  const n = new Map();
  for (const r of rows) if (MATERIALS.includes(r.m)) n.set(r.m, (n.get(r.m) ?? 0) + 1);
  const out = [...n].sort((a, b) => b[1] - a[1] || MATERIALS.indexOf(a[0]) - MATERIALS.indexOf(b[0])).map(([material, count]) => ({ material, count }));
  return out.length ? out : null;
}

// Month and year only, and only when a sign-up time was really recorded.
function memberSince(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const d = new Date(ms);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

export function traderProfile(db, user, id) {
  const u = db.prepare('SELECT id, first_name, last_initial, away, paused_until, created FROM users WHERE id = ? AND verified = 1 AND banned = 0').get(id);
  if (!u) fail('That trader is not available.', 404);
  const swaps = db.prepare("SELECT COUNT(*) n FROM trades WHERE status = 'completed' AND (proposer_id = ? OR recipient_id = ?)").get(id, id).n;
  const last = db.prepare(`SELECT MAX(t) t FROM (
    SELECT MAX(created) t FROM listings WHERE owner_id = ?
    UNION ALL SELECT MAX(created) FROM messages WHERE sender_id = ?
    UNION ALL SELECT MAX(created) FROM trades WHERE proposer_id = ?
    UNION ALL SELECT MAX(completed) FROM trades WHERE proposer_id = ? OR recipient_id = ?)`).get(id, id, id, id, id).t;
  // Only a level is exposed, never the email address or school domain.
  const school = db.prepare("SELECT 1 FROM teachers WHERE user_id = ? AND status = 'approved'").get(id);
  return { trader: { id: u.id, name: `${u.first_name} ${u.last_initial}.`, memberSince: memberSince(u.created), verifiedLevel: school ? 'school' : 'basic' }, active: activityBucket(last), away: !!u.away, pausedUntil: u.paused_until > Date.now() ? u.paused_until : null, completed: swaps, newMember: isNewMember(db, id, swaps), rating: ratingOf(db, id), ratingSpread: ratingSpread(db, id), ...swapFacts(db, id), usualDays: usualDays(db, id), replyTime: replyTime(db, id), followThrough: followThrough(db, id), cancelledAfterAccept: cancelledAfterAccept(db, id), tradedSoFar: tradedSoFar(db, id),
    listings: visible(db, user).filter(notAway(db, user)).filter((l) => l.owner_id === id && l.status === 'open').map(forViewer(user, null)) };
}

export function listingsOf(db, user, ownerId) {
  const out = visible(db, user).filter((l) => l.owner_id === ownerId).map(forViewer(user, null));
  if (!user || user.id !== ownerId || !out.length) return out;
  // Only the owner gets a plain count per listing: never who saved it. Banned accounts are not counted.
  const counts = new Map(db.prepare('SELECT s.listing_id id, COUNT(*) n FROM saved s JOIN users u ON u.id = s.user_id AND u.banned = 0 JOIN listings l ON l.id = s.listing_id WHERE l.owner_id = ? GROUP BY s.listing_id').all(ownerId).map((r) => [r.id, r.n]));
  return out.map((l) => ({ ...l, savedBy: counts.get(l.id) ?? 0 }));
}

// Saved items are private to the person who saved them. Blocked or removed listings drop out of the list.
export function setSaved(db, user, id, on) {
  if (on && !visible(db, user).some((l) => l.id === id)) fail('That listing is no longer available.', 404);
  if (on) db.prepare('INSERT OR IGNORE INTO saved (user_id, listing_id, created) VALUES (?, ?, ?)').run(user.id, id, Date.now());
  else db.prepare('DELETE FROM saved WHERE user_id = ? AND listing_id = ?').run(user.id, id);
  return { saved: on };
}

export function savedIds(db, user) {
  return db.prepare('SELECT listing_id FROM saved WHERE user_id = ? ORDER BY created DESC').all(user.id).map((r) => r.listing_id);
}

// Private "My trading record": counts from the signed-in user's own trades only. No other user's data.
export function myRecord(db, user) {
  const r = db.prepare(`SELECT COALESCE(SUM(status = 'completed'), 0) completed,
    COALESCE(SUM(recipient_id = ?1), 0) received, COALESCE(SUM(proposer_id = ?1), 0) made
    FROM trades WHERE proposer_id = ?1 OR recipient_id = ?1`).get(user.id);
  return { completed: r.completed, received: r.received, made: r.made };
}

export function savedListings(db, user, where = null) {
  const order = savedIds(db, user);
  const rows = new Map(visible(db, user).map((l) => [l.id, l]));
  // Closed listings (traded or taken down) stay in the saver's list with their status, so the page can say so.
  const closed = db.prepare(`SELECT l.*, ${NAME} AS owner, (SELECT COUNT(*) FROM photos p WHERE p.listing_id = l.id) AS photo_count FROM listings l
    JOIN users u ON u.id = l.owner_id AND u.banned = 0
    JOIN saved s ON s.listing_id = l.id AND s.user_id = ?
    WHERE l.status IN ('removed', 'traded')`).all(user.id);
  for (const l of closed) if (!isBlocked(db, user.id, l.owner_id)) rows.set(l.id, l);
  return order.filter((id) => rows.has(id)).map((id) => forViewer(user, where)(rows.get(id)));
}

export function setAway(db, user, on) {
  db.prepare('UPDATE users SET away = ? WHERE id = ?').run(on ? 1 : 0, user.id);
  return { away: on };
}

// Pause all my open listings for 3, 7 or 14 days. They come back by themselves; days = 0 resumes now. Trades already made are untouched.
export function setPause(db, user, days) {
  if (![0, 3, 7, 14].includes(days)) fail('Pick 3, 7 or 14 days.', 400);
  const until = days ? Date.now() + days * DAY : 0;
  db.prepare('UPDATE users SET paused_until = ? WHERE id = ?').run(until, user.id);
  return { pausedUntil: until || null };
}

export function isPaused(db, userId) {
  const r = db.prepare('SELECT paused_until FROM users WHERE id = ?').get(userId);
  return !!r && r.paused_until > Date.now();
}

const CLOSE_REASONS = ['taken', 'elsewhere', 'changed_mind'];
export function removeListing(db, user, id, reason) {
  if (reason != null && !CLOSE_REASONS.includes(reason)) fail('Pick one of the listed reasons.', 400);
  const l = db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
  if (!l || l.owner_id !== user.id) fail('Listing not found.', 404);
  if (l.status !== 'open') fail('Only open listings can be removed.', 409);
  db.prepare("UPDATE listings SET status = 'removed' WHERE id = ?").run(id);
  // Open offers are declined with a plain note, so the other trader is told why. Accepted trades are untouched by the status filter.
  db.prepare("UPDATE trades SET status = 'declined', decline_reason = 'item_gone' WHERE status = 'pending' AND (want_listing = ? OR give_listing = ?)").run(id, id);
  return {};
}

// One-tap hold: the owner marks an open listing as waiting for a pickup. New offers pause; trades already made are untouched.
export function setHold(db, user, id, on) {
  const l = db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
  if (!l || l.owner_id !== user.id) fail('Listing not found.', 404);
  if (l.status !== 'open') fail('Only open listings can be put on hold.', 409);
  db.prepare('UPDATE listings SET hold = ? WHERE id = ?').run(on ? 1 : 0, id);
  return { hold: !!on };
}

// "Still available": the owner of an open listing older than 30 days can bump it to the top, once per 7 days.
export function refreshListing(db, user, id, now = Date.now()) {
  const l = db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
  if (!l || l.owner_id !== user.id) fail('Listing not found.', 404);
  if (l.status !== 'open') fail('Only open listings can be refreshed.', 409);
  if (now - l.created < REFRESH_AFTER_DAYS * DAY) fail('Only listings older than 30 days can be refreshed.');
  if (l.refreshed && now - l.refreshed < REFRESH_EVERY_DAYS * DAY) fail('You can refresh a listing once every 7 days.');
  db.prepare('UPDATE listings SET refreshed = ? WHERE id = ?').run(now, id);
  return { refreshed: now };
}

// Owner changes the credit price of an open listing. prev_price is set only on a drop and cleared on a rise.
export function setPrice(db, user, id, body) {
  const l = db.prepare('SELECT * FROM listings WHERE id = ?').get(id);
  if (!l || l.owner_id !== user.id) fail('Listing not found.', 404);
  if (l.status !== 'open') fail('Listing not found.', 404);
  const price = num(body?.creditPrice, 'Credit price', 1, 20);
  if (!Number.isInteger(price)) fail('Credit price must be a whole number.');
  if (price === l.credit_price) return { credit_price: price, prev_price: l.prev_price ?? null };
  const prev = price < l.credit_price ? l.credit_price : null;
  db.prepare('UPDATE listings SET credit_price = ?, prev_price = ? WHERE id = ?').run(price, prev, id);
  return { credit_price: price, prev_price: prev };
}

export function createNeed(db, user, body) {
  throttle(db, `need:${user.id}`, 30, HOUR);
  const d = dimensions(body);
  const note = text(body.note, 'Note', 200, { required: false });
  allowedItem(note);
  const tolerance = body.tolerance == null || body.tolerance === '' ? 0 : Number(body.tolerance);
  if (!TOLERANCES.includes(tolerance)) fail('Pick how flexible the size is: none, 10%, 25% or 50%.');
  const days = body.days == null || body.days === '' ? NEED_DAYS : Number(body.days);
  if (!NEED_LENGTHS.includes(days)) fail('Pick how long the ad stays up: 7, 14 or 30 days.');
  db.prepare('INSERT INTO needs (user_id, material, length, width, thickness, note, tolerance, days, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(user.id, d.material, d.length, d.width, d.thickness, note, tolerance, days, Date.now());
  return {};
}

// Count only: how many open listings from other people would fit a draft wanted ad. No ids, owners or places.
export function needFit(db, user, q = {}) {
  const d = dimensions(q);
  const tolerance = q.tolerance == null || q.tolerance === '' ? 0 : Number(q.tolerance);
  if (!TOLERANCES.includes(tolerance)) fail('Pick how flexible the size is: none, 10%, 25% or 50%.');
  const need = { ...d, tolerance };
  return { fits: visible(db, user).filter((l) => l.status === 'open' && l.owner_id !== user.id && fits(l, need)).length };
}

// Only the person's OWN live wanted ads of the same material and a similar length (within 15%), at most 3.
export function needSimilar(db, user, q = {}) {
  const d = dimensions(q);
  const rows = db.prepare('SELECT id, material, length, width, thickness FROM needs n WHERE n.active = 1 AND n.user_id = ? AND n.material = ? AND ' + NEED_LIVE + ' ORDER BY n.created DESC').all(user.id, d.material, Date.now());
  const similar = rows.filter((n) => Math.abs(n.length - d.length) / Math.max(n.length, d.length) <= 0.15).slice(0, 3);
  return { similar };
}

// Advice for the Sell page: the credit range of other people's open listings of the same material (and kind, if enough share it).
// Only numbers leave the server: no ids, owners or places. Under 3 similar listings there is no hint.
export function priceHint(db, user, q = {}) {
  if (!user) fail('Sign in first.', 401);
  const material = String(q.material ?? '');
  if (!material) fail('Pick a material.', 400);
  const kind = isKind(q.kind) ? q.kind : null;
  const rows = visible(db, user).filter((l) => l.status === 'open' && l.owner_id !== user.id && l.material === material);
  const pick = (kind && rows.filter((l) => l.kind === kind).length >= 3 ? rows.filter((l) => l.kind === kind) : rows).map((l) => l.credit_price).sort((a, b) => a - b);
  if (pick.length < 3) return { hint: null };
  return { hint: { min: pick[0], max: pick[pick.length - 1], median: pick[Math.floor(pick.length / 2)], count: pick.length } };
}

export function needs(db, user) {
  const open = visible(db, user).filter((l) => l.status === 'open');
  const now = Date.now();
  return db.prepare(`SELECT n.*, ${NAME} AS owner FROM needs n
    JOIN users u ON u.id = n.user_id AND u.banned = 0
    WHERE n.active = 1 AND (${NEED_LIVE} OR n.user_id = ?) ORDER BY n.created DESC, n.id DESC`).all(now, user.id)
    .filter((n) => !isBlocked(db, user.id, n.user_id))
    .map((n) => ({ ...n, expired: needExpired(n, now), matches: needExpired(n, now) ? [] : open.filter((l) => l.owner_id !== n.user_id && fits(l, n)).map((l) => ({ id: l.id, title: l.title, owner_id: l.owner_id })) }));
}

export const NEED_CLOSE_REASONS = ['found_here', 'found_elsewhere', 'not_needed'];
export function closeNeed(db, user, id, reason) {
  if (reason != null && !NEED_CLOSE_REASONS.includes(reason)) fail('Pick one of the listed reasons.', 400);
  const r = db.prepare('UPDATE needs SET active = 0, close_reason = ? WHERE id = ? AND user_id = ? AND active = 1').run(reason ?? null, id, user.id);
  if (!r.changes) fail('Need not found.', 404);
  return {};
}

// "Still looking?": the owner restarts the 30-day clock, also after the ad has expired.
export function renewNeed(db, user, id) {
  const r = db.prepare('UPDATE needs SET created = ? WHERE id = ? AND user_id = ? AND active = 1').run(Date.now(), id, user.id);
  if (!r.changes) fail('Need not found.', 404);
  return {};
}

export function impact(db) {
  return {
    ...db.prepare(`SELECT COUNT(DISTINCT t.id) AS trades, COUNT(l.id) AS items,
        ROUND(COALESCE(SUM(l.pounds), 0), 2) AS pounds, ROUND(COALESCE(SUM(l.new_value), 0), 2) AS saved
      FROM trades t LEFT JOIN listings l ON l.id IN (t.want_listing, t.give_listing)
      WHERE t.status = 'completed'`).get(),
    open: allListings(db).filter((l) => l.status === 'open').length,
    sample: db.prepare(`SELECT COUNT(DISTINCT t.id) n FROM trades t JOIN listings l ON l.id IN (t.want_listing, t.give_listing)
      WHERE t.status = 'completed' AND l.description LIKE 'Sample listing. Sample trade%'`).get().n,
  };
}
