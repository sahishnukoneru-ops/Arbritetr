import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { hashPassword } from './security.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS credit_lots (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('bought', 'earned')),
  amount_left INTEGER NOT NULL CHECK (amount_left >= 0), release_at INTEGER NOT NULL, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS credit_ledger (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, kind TEXT NOT NULL, credits INTEGER NOT NULL, cents INTEGER NOT NULL DEFAULT 0,
  currency TEXT, ref TEXT, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS purchases (
  session_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, credits INTEGER NOT NULL, cents INTEGER NOT NULL,
  currency TEXT, payment_intent TEXT, status TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS payouts (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, credits INTEGER NOT NULL, cents INTEGER NOT NULL,
  status TEXT NOT NULL, stripe_transfer TEXT, lots_used TEXT NOT NULL DEFAULT '[]', created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stripe_events (id TEXT PRIMARY KEY, type TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS lots_by_user ON credit_lots (user_id, kind, release_at);
CREATE TABLE IF NOT EXISTS school_domains (
  domain TEXT PRIMARY KEY, school TEXT NOT NULL, website TEXT NOT NULL, requested_by INTEGER NOT NULL, status TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS teachers (
  user_id INTEGER PRIMARY KEY, school_email TEXT UNIQUE NOT NULL, school TEXT NOT NULL, staff_page TEXT NOT NULL,
  code TEXT, code_tries INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS wishes (
  id INTEGER PRIMARY KEY, teacher_id INTEGER NOT NULL, material TEXT NOT NULL, length REAL NOT NULL, width REAL, thickness REAL,
  note TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS photos (listing_id INTEGER NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (listing_id, position));
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL,
  first_name TEXT NOT NULL, last_initial TEXT NOT NULL, dob TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0, code TEXT, code_tries INTEGER NOT NULL DEFAULT 0,
  credits INTEGER NOT NULL DEFAULT 5 CHECK (credits >= 0),
  role TEXT NOT NULL DEFAULT 'member', banned INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS listings (
  id INTEGER PRIMARY KEY, owner_id INTEGER NOT NULL,
  title TEXT NOT NULL, material TEXT NOT NULL, length REAL NOT NULL, width REAL, thickness REAL,
  condition TEXT NOT NULL, description TEXT NOT NULL, photo TEXT,
  wants TEXT NOT NULL, wants_material TEXT, area TEXT NOT NULL,
  pounds REAL NOT NULL, new_value REAL NOT NULL, credit_price INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS needs (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL,
  material TEXT NOT NULL, length REAL NOT NULL, width REAL, thickness REAL,
  note TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL
);
-- want_listing belongs to the recipient, give_listing to the proposer.
-- credits > 0: proposer pays recipient. credits < 0: recipient pays proposer.
CREATE TABLE IF NOT EXISTS trades (
  id INTEGER PRIMARY KEY,
  proposer_id INTEGER NOT NULL, recipient_id INTEGER NOT NULL,
  want_listing INTEGER, give_listing INTEGER, credits INTEGER NOT NULL DEFAULT 0,
  turn_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', spot TEXT NOT NULL,
  proposer_received INTEGER NOT NULL DEFAULT 0, recipient_received INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL, completed INTEGER
);
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, trade_id INTEGER NOT NULL, sender_id INTEGER NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS trade_reads (trade_id INTEGER NOT NULL, user_id INTEGER NOT NULL, last_id INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (trade_id, user_id));
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY, reporter_id INTEGER NOT NULL,
  kind TEXT NOT NULL, target_id INTEGER NOT NULL, reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ratings (
  trade_id INTEGER NOT NULL, rater_id INTEGER NOT NULL, ratee_id INTEGER NOT NULL, stars INTEGER NOT NULL CHECK (stars BETWEEN 1 AND 5),
  created INTEGER NOT NULL, PRIMARY KEY (trade_id, rater_id)
);
CREATE TABLE IF NOT EXISTS blocks (blocker_id INTEGER NOT NULL, blocked_id INTEGER NOT NULL, PRIMARY KEY (blocker_id, blocked_id));
CREATE TABLE IF NOT EXISTS saved (user_id INTEGER NOT NULL, listing_id INTEGER NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (user_id, listing_id));
CREATE INDEX IF NOT EXISTS idx_listings_owner ON listings (owner_id, status);
CREATE INDEX IF NOT EXISTS idx_needs_user ON needs (user_id, active);
CREATE INDEX IF NOT EXISTS idx_trades_proposer ON trades (proposer_id, status);
CREATE INDEX IF NOT EXISTS idx_trades_recipient ON trades (recipient_id, status);
CREATE INDEX IF NOT EXISTS idx_messages_trade ON messages (trade_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
`;

export function openDb(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(SCHEMA);
  // Added later, so existing databases need the column.
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  for (const [name, type] of [['reset_code', 'TEXT'], ['reset_tries', 'INTEGER NOT NULL DEFAULT 0'], ['reset_expires', 'INTEGER']]) {
    if (!userCols.includes(name)) db.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`);
  }
  const listingCols = db.prepare('PRAGMA table_info(listings)').all().map((c) => c.name);
  for (const name of ['lat', 'lng']) if (!listingCols.includes(name)) db.exec(`ALTER TABLE listings ADD COLUMN ${name} REAL`);
  if (!listingCols.includes('refreshed')) db.exec('ALTER TABLE listings ADD COLUMN refreshed INTEGER');
  if (!db.prepare('PRAGMA table_info(reports)').all().some((c) => c.name === 'photo')) db.exec('ALTER TABLE reports ADD COLUMN photo TEXT');
  if (!db.prepare('PRAGMA table_info(reports)').all().some((c) => c.name === 'category')) db.exec('ALTER TABLE reports ADD COLUMN category TEXT');
  const tradeCols = db.prepare('PRAGMA table_info(trades)').all().map((c) => c.name);
  if (!tradeCols.includes('lots_used')) db.exec("ALTER TABLE trades ADD COLUMN lots_used TEXT NOT NULL DEFAULT '[]'");
  if (!tradeCols.includes('backed')) db.exec('ALTER TABLE trades ADD COLUMN backed INTEGER NOT NULL DEFAULT 0');
  if (!tradeCols.includes('purpose')) db.exec('ALTER TABLE trades ADD COLUMN purpose TEXT');
  if (!tradeCols.includes('seen_by_recipient')) db.exec('ALTER TABLE trades ADD COLUMN seen_by_recipient INTEGER NOT NULL DEFAULT 0');
  if (!tradeCols.includes('pickup')) db.exec('ALTER TABLE trades ADD COLUMN pickup TEXT');
  if (!tradeCols.includes('decline_reason')) db.exec('ALTER TABLE trades ADD COLUMN decline_reason TEXT');
  const lotCols = db.prepare('PRAGMA table_info(credit_lots)').all().map((c) => c.name);
  if (!lotCols.includes('purchase_id')) db.exec('ALTER TABLE credit_lots ADD COLUMN purchase_id TEXT');
  const userCols2 = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols2.includes('stripe_account')) db.exec('ALTER TABLE users ADD COLUMN stripe_account TEXT');
  if (!userCols2.includes('cashout_blocked')) db.exec('ALTER TABLE users ADD COLUMN cashout_blocked INTEGER NOT NULL DEFAULT 0');
  if (!userCols2.includes('away')) db.exec('ALTER TABLE users ADD COLUMN away INTEGER NOT NULL DEFAULT 0');
  if (!userCols2.includes('paused_until')) db.exec('ALTER TABLE users ADD COLUMN paused_until INTEGER NOT NULL DEFAULT 0');
  if (!listingCols.includes('hold')) db.exec('ALTER TABLE listings ADD COLUMN hold INTEGER NOT NULL DEFAULT 0');
  if (!listingCols.includes('kind')) db.exec('ALTER TABLE listings ADD COLUMN kind TEXT');
  for (const name of ['clean_ready', 'damage_noted']) if (!listingCols.includes(name)) db.exec(`ALTER TABLE listings ADD COLUMN ${name} INTEGER NOT NULL DEFAULT 0`);
  // Pickup notes: a small bitmask of fixed ticks (see PICKUP_NOTES in lib/market.js). 0 means none.
  if (!listingCols.includes('free_extra')) db.exec('ALTER TABLE listings ADD COLUMN free_extra TEXT');
  // Previous credit price, kept only while the owner's last change was a drop. NULL otherwise.
  if (!listingCols.includes('prev_price')) db.exec('ALTER TABLE listings ADD COLUMN prev_price INTEGER');
  if (!listingCols.includes('pickup')) db.exec('ALTER TABLE listings ADD COLUMN pickup INTEGER NOT NULL DEFAULT 0');
  // Pickup spot access: bitmask of fixed ticks (see ACCESS_NOTES in lib/market.js). 0 means none.
  if (!listingCols.includes('access')) db.exec('ALTER TABLE listings ADD COLUMN access INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('PRAGMA table_info(trades)').all().some((c) => c.name === 'wish_id')) db.exec('ALTER TABLE trades ADD COLUMN wish_id INTEGER');
  if (!db.prepare('PRAGMA table_info(needs)').all().some((c) => c.name === 'tolerance')) db.exec('ALTER TABLE needs ADD COLUMN tolerance INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('PRAGMA table_info(needs)').all().some((c) => c.name === 'close_reason')) db.exec('ALTER TABLE needs ADD COLUMN close_reason TEXT');
  if (!db.prepare('PRAGMA table_info(needs)').all().some((c) => c.name === 'days')) db.exec('ALTER TABLE needs ADD COLUMN days INTEGER NOT NULL DEFAULT 30');
  // Sign-up time in ms. 0 means unknown (accounts from before this column), so only the trade count decides for them.
  if (!userCols2.includes('created')) db.exec('ALTER TABLE users ADD COLUMN created INTEGER NOT NULL DEFAULT 0');
  for (const name of ['proposer_status', 'recipient_status']) if (!db.prepare('PRAGMA table_info(trades)').all().some((c) => c.name === name)) db.exec(`ALTER TABLE trades ADD COLUMN ${name} TEXT`);
  if (!db.prepare('PRAGMA table_info(trades)').all().some((c) => c.name === 'first_received_at')) db.exec('ALTER TABLE trades ADD COLUMN first_received_at INTEGER');
  for (const name of ['proposer_status_at', 'recipient_status_at']) if (!db.prepare('PRAGMA table_info(trades)').all().some((c) => c.name === name)) db.exec(`ALTER TABLE trades ADD COLUMN ${name} INTEGER`);
  if (!db.prepare('PRAGMA table_info(trades)').all().some((c) => c.name === 'accepted_at')) db.exec('ALTER TABLE trades ADD COLUMN accepted_at INTEGER');
  // When the recipient first answered the offer (accept, decline or counter), in ms. NULL for older rows.
  if (!db.prepare('PRAGMA table_info(trades)').all().some((c) => c.name === 'responded_at')) db.exec('ALTER TABLE trades ADD COLUMN responded_at INTEGER');
  if (!db.prepare('PRAGMA table_info(trades)').all().some((c) => c.name === 'cancel_reason')) db.exec('ALTER TABLE trades ADD COLUMN cancel_reason TEXT');
  return db;
}

// All writes that must succeed or fail together go through here.
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// Fake accounts and sample listings for local demos only.
export const DEMO_PASSWORD = 'demo-password-123';

export function seedDemo(db) {
  if (db.prepare('SELECT COUNT(*) n FROM users').get().n) return;
  const user = db.prepare(
    'INSERT INTO users (id, email, password, first_name, last_initial, dob, verified, role) VALUES (?, ?, ?, ?, ?, ?, 1, ?)');
  const hash = hashPassword(DEMO_PASSWORD);
  [[1, 'admin@demo.test', 'Avery', 'A', 'admin'], [2, 'sam@demo.test', 'Sam', 'B', 'member'],
    [3, 'riley@demo.test', 'Riley', 'C', 'member'], [4, 'jordan@demo.test', 'Jordan', 'D', 'member']]
    .forEach(([id, email, first, last, role]) => user.run(id, email, hash, first, last, '2000-01-01', role));
  const listing = db.prepare(`INSERT INTO listings
    (owner_id, title, material, length, width, thickness, condition, description, wants, wants_material, area, pounds, new_value, credit_price, created)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  [
    [2, 'Plywood offcut', 'wood', 12, 8, 0.5, 'good', 'Left over from a set build. Two straight edges.', 'About 7 ft of rope', 'rope', 'North side', 1.2, 6, 3],
    [3, 'Cotton rope', 'rope', 84, null, null, 'new', 'Unused length from a macrame kit.', 'A small piece of wood, 6 in or longer', 'wood', 'Downtown', 0.3, 4, 2],
    [4, 'Canvas remnant', 'fabric', 40, 30, null, 'new', 'Heavy dark canvas.', 'Wire or small hardware', 'wire', 'East side', 0.9, 9, 4],
    [3, 'Copper craft wire', 'wire', 120, null, null, 'good', 'Most of a spool.', 'Fabric scraps', 'fabric', 'Downtown', 0.4, 7, 3],
    [4, 'Aluminum flat bar', 'metal', 24, 1, 0.125, 'used', 'Some scratches. Cut ends filed smooth.', 'Open to offers', null, 'East side', 0.6, 8, 4],
    [2, 'Moving boxes', 'cardboard', 18, 14, null, 'used', 'Bundle of flattened boxes.', 'Open to offers', null, 'North side', 4, 10, 2],
    [4, 'Oak board', 'wood', 30, 5, 0.75, 'good', 'Planed on one face.', 'Acrylic sheet or plastic', 'plastic', 'East side', 3.1, 18, 8],
    [3, 'Clear acrylic sheet', 'plastic', 16, 12, 0.125, 'good', 'Protective film still on one side.', 'A hardwood board', 'wood', 'Downtown', 0.8, 12, 5],
  ].forEach((row, i) => listing.run(...row, Date.now() - (8 - i) * 3600_000));
  const need = db.prepare('INSERT INTO needs (user_id, material, length, width, thickness, note, created) VALUES (?, ?, ?, ?, ?, ?, ?)');
  need.run(4, 'wood', 6, null, null, 'For a small shelf bracket.', Date.now());
  need.run(2, 'fabric', 20, 20, null, 'Lining for a costume.', Date.now());
}

// Extra sample listings so each project preset finds most pieces for any demo account.
// Kept apart from seedDemo so the tests keep a small fixed data set. Safe to call again.
export function seedDemoExtras(db) {
  if (!db.prepare('SELECT COUNT(*) n FROM users WHERE id BETWEEN 2 AND 4').get().n) return;
  const have = db.prepare('SELECT 1 FROM listings WHERE title = ?');
  const listing = db.prepare(`INSERT INTO listings
    (owner_id, title, material, length, width, thickness, condition, description, wants, wants_material, area, pounds, new_value, credit_price, created)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  [
    [2, 'Pine board', 'wood', 36, 6, 0.75, 'good', 'Sample listing. Clean offcut from a shelf build.', 'Open to offers', null, 'North side', 2.5, 8, 3],
    [2, 'Hemp rope coil', 'rope', 100, null, null, 'good', 'Sample listing. Lightly used coil.', 'Open to offers', null, 'North side', 0.8, 6, 2],
    [3, 'Cedar board', 'wood', 24, 6, 0.5, 'good', 'Sample listing. Smells great, one rough edge.', 'Open to offers', null, 'Downtown', 1.5, 9, 3],
    [3, 'Linen scraps', 'fabric', 36, 24, null, 'good', 'Sample listing. Natural linen, washed.', 'Open to offers', null, 'Downtown', 0.5, 7, 3],
    [4, 'Jute rope', 'rope', 96, null, null, 'new', 'Sample listing. Unused spool end.', 'Open to offers', null, 'East side', 0.6, 5, 2],
    [4, 'Birch plywood', 'wood', 20, 14, 0.25, 'good', 'Sample listing. Thin, smooth sheet.', 'Open to offers', null, 'East side', 1.4, 10, 4],
    [3, 'Walnut board', 'wood', 28, 4, 0.75, 'good', 'Sample listing. Dark grain, planed smooth.', 'Fabric or rope', 'fabric', 'Downtown', 2.4, 16, 6],
    [4, 'Denim scraps', 'fabric', 24, 18, null, 'used', 'Sample listing. Washed jeans, cut into panels.', 'Wire or craft supplies', 'wire', 'East side', 0.8, 6, 2],
    [2, 'Copper pipe offcut', 'metal', 14, 0.75, null, 'good', 'Sample listing. Clean cut, no leaks to worry about.', 'A short wood board', 'wood', 'North side', 1.1, 9, 4],
    [3, 'PVC pipe', 'plastic', 36, 1.5, null, 'new', 'Sample listing. Cut from a longer piece.', 'Open to offers', null, 'Downtown', 1.3, 7, 3],
    [4, 'Jar of wood screws', 'hardware', 3, 3, null, 'good', 'Sample listing. Mixed lengths, mostly 1 to 2 inches.', 'Rope or twine', 'rope', 'East side', 1, 6, 2],
    [2, 'Yarn skeins', 'craft', 12, null, null, 'new', 'Sample listing. Three skeins, same dye lot.', 'Fabric scraps', 'fabric', 'North side', 0.7, 12, 4],
    [3, 'Chicken wire roll', 'wire', 96, 24, null, 'good', 'Sample listing. Good for planters and crafts.', 'Open to offers', null, 'Downtown', 2.2, 11, 4],
    [4, 'Cardboard tubes', 'cardboard', 24, 3, null, 'used', 'Sample listing. Strong tubes from fabric rolls.', 'Open to offers', null, 'East side', 1.5, 4, 2],
  ].filter((row) => !have.get(row[1])).forEach((row) => listing.run(...row, Date.now()));
}

// Gives sample listings a real photo when demo-photos/<title-in-lowercase-with-dashes>.jpg exists.
// Only sample listings and ones without a photo are touched. Safe to call again.
// Each sample listing gets up to three views: the photo and two close-ups cropped from that same photo.
export function attachDemoPhotos(db) {
  const rows = db.prepare("SELECT id, title, photo FROM listings WHERE id <= 8 OR description LIKE 'Sample listing%'").all();
  const encode = (file) => `data:image/jpeg;base64,${readFileSync(file).toString('base64')}`;
  for (const { id, title, photo } of rows) {
    const slug = title.toLowerCase().replaceAll(' ', '-');
    const views = [`${slug}.jpg`, `${slug}-2.jpg`, `${slug}-3.jpg`].map((n) => new URL(`../demo-photos/${n}`, import.meta.url));
    if (!existsSync(views[0])) continue;
    const have = db.prepare('SELECT COUNT(*) n FROM photos WHERE listing_id = ?').get(id).n;
    if (photo && have > 1) continue;
    views.forEach((file, position) => {
      if (!existsSync(file)) return;
      const data = encode(file);
      if (position === 0 && !photo) db.prepare('UPDATE listings SET photo = ? WHERE id = ?').run(data, id);
      if (position > 0 || !photo) db.prepare('INSERT OR REPLACE INTO photos (listing_id, position, data) VALUES (?, ?, ?)').run(id, position, data);
    });
  }
}

// Sample listings around Charlotte, plus two far away, so the distance filter has something to show.
const DEMO_PLACES = { 'North side': [35.31, -80.74], Downtown: [35.23, -80.84], 'East side': [35.22, -80.72] };
export function attachDemoPlaces(db) {
  for (const [area, [lat, lng]] of Object.entries(DEMO_PLACES)) {
    db.prepare("UPDATE listings SET lat = ?, lng = ? WHERE area = ? AND lat IS NULL AND (id <= 8 OR description LIKE 'Sample listing%')").run(lat, lng, area);
  }
  const far = db.prepare('SELECT 1 FROM listings WHERE title = ?');
  const add = db.prepare(`INSERT INTO listings
    (owner_id, title, material, length, width, thickness, condition, description, wants, wants_material, area, lat, lng, pounds, new_value, credit_price, created)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  if (!far.get('Olive wood offcut')) add.run(2, 'Olive wood offcut', 'wood', 30, 8, 2, 'good', 'Sample listing. Dense olive wood from a pruned tree.', 'Open to offers', null, 'Lisbon', 38.72, -9.14, 2.2, 14, 5, Date.now());
  if (!far.get('Bamboo poles')) add.run(3, 'Bamboo poles', 'wood', 120, 4, 4, 'good', 'Sample listing. Five poles, dried and cut straight.', 'Rope or twine', 'rope', 'Pune', 18.52, 73.86, 3, 9, 3, Date.now());
}

// Owner request (Dec 20): sample listings sit in US cities instead of all around Charlotte, so visitors in more places
// see something near them. Runs once; only sample listings in the Charlotte area move. Real listings are never touched.
const US_CITIES = [
  ['Seattle', 47.61, -122.33], ['San Francisco', 37.77, -122.42], ['Los Angeles', 34.05, -118.24], ['Denver', 39.74, -104.99],
  ['Austin', 30.27, -97.74], ['Chicago', 41.88, -87.63], ['Minneapolis', 44.98, -93.27], ['Atlanta', 33.75, -84.39],
  ['Charlotte', 35.23, -80.84], ['Miami', 25.76, -80.19], ['New York', 40.71, -74.01], ['Boston', 42.36, -71.06],
];
export function spreadDemoPlaces(db) {
  if (db.prepare("SELECT 1 FROM meta WHERE key = 'demo_places_us'").get()) return;
  const rows = db.prepare(`SELECT id, title FROM listings WHERE lat BETWEEN 34.9 AND 35.6 AND lng BETWEEN -81.2 AND -80.4
    AND (id <= 8 OR description LIKE 'Sample listing%') ORDER BY id`).all();
  const move = db.prepare('UPDATE listings SET lat = ?, lng = ?, area = ? WHERE id = ?');
  // The sample trade story (Sam's pine board for Riley's cotton rope) and a second rope stay together in Charlotte,
  // so the demo swap is between neighbours and a rope search there finds more than one listing.
  const stay = new Set(['Cotton rope', 'Pine board', 'Jute rope']);
  const away = US_CITIES.filter(([c]) => c !== 'Charlotte');
  tx(db, () => {
    rows.filter((r) => stay.has(r.title)).forEach(({ id }) => db.prepare("UPDATE listings SET area = 'Charlotte' WHERE id = ?").run(id));
    rows.filter((r) => !stay.has(r.title)).forEach(({ id }, i) => {
      const [city, lat, lng] = away[i % away.length];
      const nudge = ((i / away.length) | 0) * 0.03; // second listing in a city sits a couple of miles away
      move.run(lat + nudge, lng + nudge, city, id);
    });
    db.prepare("INSERT INTO meta (key, value) VALUES ('demo_places_us', '1')").run();
  });
}

// Owner request (Dec 20): the sample trade pair sits close together, so the demo swap is a short trip.
// Runs once; moves only these sample listings, to within about a mile of the cotton rope.
export function closeDemoPair(db) {
  if (db.prepare("SELECT 1 FROM meta WHERE key = 'demo_pair_close'").get()) return;
  const rope = db.prepare("SELECT lat, lng FROM listings WHERE title = 'Cotton rope' AND (id <= 8 OR description LIKE 'Sample listing%') AND lat IS NOT NULL").get();
  tx(db, () => {
    if (rope) {
      const move = db.prepare("UPDATE listings SET lat = ?, lng = ?, area = 'Charlotte' WHERE title = ? AND (id <= 8 OR description LIKE 'Sample listing%')");
      move.run(rope.lat + 0.008, rope.lng + 0.01, 'Pine board');
      move.run(rope.lat - 0.01, rope.lng + 0.012, 'Jute rope');
    }
    db.prepare("INSERT INTO meta (key, value) VALUES ('demo_pair_close', '1')").run();
  });
}

// Loads the sample people and listings into a database that has no users yet, and remembers it.
// On a public site (lock = true) the sample accounts get a random unknown password, so nobody can sign in as them.
export function seedSamples(db, { lock = false } = {}) {
  const marked = () => db.prepare("SELECT 1 FROM meta WHERE key = 'demo_seeded'").get();
  if (!marked() && db.prepare('SELECT COUNT(*) n FROM users').get().n === 0) {
    seedDemo(db);
    db.prepare("INSERT INTO meta (key, value) VALUES ('demo_seeded', '1')").run();
    if (lock) {
      const set = db.prepare('UPDATE users SET password = ? WHERE id = ?');
      for (const { id } of db.prepare("SELECT id FROM users WHERE email LIKE '%@demo.test'").all()) set.run(hashPassword(randomBytes(24).toString('hex')), id);
    }
  }
  if (marked()) { seedDemoExtras(db); attachDemoPlaces(db); spreadDemoPlaces(db); closeDemoPair(db); attachDemoPhotos(db); }
}

// Demo mode only: completed trades between the sample accounts, so the trade counters have something to show.
// Every listing involved says "Sample trade", and the counters label them as sample data.
const SAMPLE_TRADES = [
  [2, 3, ['Pine offcuts', 'wood', 2.0, 7], ['Jute twine', 'rope', 0.4, 4]],
  [3, 4, ['Cotton fabric scraps', 'fabric', 0.6, 6], ['Wooden dowels', 'wood', 0.7, 5]],
  [4, 2, ['Copper tubing piece', 'metal', 0.9, 8], ['Canvas offcut', 'fabric', 0.8, 7]],
  [2, 4, ['Plywood square', 'wood', 1.5, 6], ['Glass jars', 'other', 1.8, 5]],
  [3, 2, ['Yarn ends', 'craft', 0.3, 4], ['Cardboard tubes', 'cardboard', 0.5, 3]],
  [4, 3, ['Picture frame', 'wood', 1.1, 9], ['Felt sheets', 'craft', 0.2, 4]],
  [2, 3, ['Rope offcut', 'rope', 0.5, 4], ['Steel washers', 'hardware', 0.4, 3]],
  [3, 4, ['Denim panels', 'fabric', 0.9, 6], ['Cedar shims', 'wood', 0.6, 5]],
  [4, 2, ['Plastic bins', 'plastic', 1.6, 8], ['Hemp cord', 'rope', 0.3, 4]],
  [2, 4, ['Oak trim', 'wood', 1.4, 10], ['Craft wire spool', 'wire', 0.4, 5]],
  [3, 2, ['Linen napkins', 'fabric', 0.5, 6], ['Brass hinges', 'hardware', 0.3, 6]],
  [4, 3, ['Bamboo stakes', 'wood', 1.0, 5], ['Burlap sack', 'fabric', 0.4, 3]],
];
export function seedDemoTrades(db) {
  if (db.prepare("SELECT 1 FROM meta WHERE key = 'demo_trades'").get()) return;
  const listing = db.prepare(`INSERT INTO listings (owner_id, title, material, length, condition, description, wants, area, pounds, new_value, credit_price, status, created)
    VALUES (?, ?, ?, 24, 'good', 'Sample listing. Sample trade between demo accounts.', 'Open to offers', 'Downtown', ?, ?, 3, 'traded', ?)`);
  const trade = db.prepare(`INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, proposer_received, recipient_received, created, completed)
    VALUES (?, ?, ?, ?, 0, ?, 'completed', 'library', 1, 1, ?, ?)`);
  const day = 86_400_000;
  tx(db, () => {
    SAMPLE_TRADES.forEach(([a, b, give, want], i) => {
      const when = Date.now() - (SAMPLE_TRADES.length - i) * 1.5 * day;
      const g = listing.run(a, give[0], give[1], give[2], give[3], when - day).lastInsertRowid;
      const w = listing.run(b, want[0], want[1], want[2], want[3], when - day).lastInsertRowid;
      trade.run(a, b, w, g, b, when - day / 2, when);
    });
    db.prepare("INSERT INTO meta (key, value) VALUES ('demo_trades', '1')").run();
  });
}

// Demo mode only: gives the sample account sam@demo.test one accepted trade, one wanted ad and one pending
// earning (14-day wait, PAYMENTS.md), so offer compare, the wallet timeline and the chips have something to show.
// Everything is labelled "Sample". The earned credits are free sample credits in the lot table, never real money.
export function seedDemoSam(db) {
  if (db.prepare("SELECT 1 FROM meta WHERE key = 'demo_sam'").get()) return;
  const sam = db.prepare("SELECT id FROM users WHERE email = 'sam@demo.test'").get();
  const riley = db.prepare("SELECT id FROM users WHERE email = 'riley@demo.test'").get();
  if (!sam || !riley) return;
  const day = 86_400_000;
  const now = Date.now();
  const listing = db.prepare(`INSERT INTO listings (owner_id, title, material, length, width, condition, description, wants, area, pounds, new_value, credit_price, status, created)
    VALUES (?, ?, ?, ?, ?, 'good', ?, 'Open to offers', 'Downtown', ?, ?, 3, 'locked', ?)`);
  tx(db, () => {
    // Spread-out sign-up dates so "Member since" differs between the demo traders (sample data only).
    const setCreated = db.prepare("UPDATE users SET created = ? WHERE email = ? AND email LIKE '%@demo.test'");
    for (const [email, days] of [['admin@demo.test', 400], ['sam@demo.test', 200], ['riley@demo.test', 90], ['jordan@demo.test', 35]]) setCreated.run(now - days * day, email);
    const mine = listing.run(sam.id, 'Ash board (sample)', 'wood', 30, 5, 'Sample listing. Sample accepted trade for the demo account.', 2, 8, now - 2 * day).lastInsertRowid;
    const theirs = listing.run(riley.id, 'Wool felt (sample)', 'fabric', 24, 18, 'Sample listing. Sample accepted trade for the demo account.', 0.5, 7, now - 2 * day).lastInsertRowid;
    db.prepare(`INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, status, spot, created)
      VALUES (?, ?, ?, ?, 0, ?, 'accepted', 'library', ?)`).run(riley.id, sam.id, mine, theirs, sam.id, now - day);
    db.prepare('INSERT INTO needs (user_id, material, length, width, thickness, note, created) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(sam.id, 'rope', 60, null, null, 'Sample wanted ad: rope for a plant hanger.', now - day);
    db.prepare("INSERT INTO credit_lots (user_id, kind, amount_left, release_at, created) VALUES (?, 'earned', 4, ?, ?)").run(sam.id, now + 9 * day, now - 5 * day);
    db.prepare('UPDATE users SET credits = credits + 4 WHERE id = ?').run(sam.id);
    db.prepare("INSERT INTO credit_ledger (user_id, kind, credits, cents, ref, created) VALUES (?, 'sample earnings', 4, 0, 'sample', ?)").run(sam.id, now - 5 * day);
    db.prepare("INSERT INTO meta (key, value) VALUES ('demo_sam', '1')").run();
  });
}
