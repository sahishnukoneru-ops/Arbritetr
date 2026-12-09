import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { hashPassword } from './security.js';

const SCHEMA = `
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
  if (!db.prepare('PRAGMA table_info(trades)').all().some((c) => c.name === 'wish_id')) db.exec('ALTER TABLE trades ADD COLUMN wish_id INTEGER');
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
  // Optional real photos: demo-photos/<listing-title-in-lowercase-with-dashes>.jpg
  for (const { id, title } of db.prepare('SELECT id, title FROM listings').all()) {
    const file = new URL(`../demo-photos/${title.toLowerCase().replaceAll(' ', '-')}.jpg`, import.meta.url);
    if (!existsSync(file)) continue;
    const data = `data:image/jpeg;base64,${readFileSync(file).toString('base64')}`;
    db.prepare('UPDATE listings SET photo = ? WHERE id = ?').run(data, id);
    db.prepare('INSERT INTO photos (listing_id, position, data) VALUES (?, 0, ?)').run(id, data);
  }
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
  ].filter((row) => !have.get(row[1])).forEach((row) => listing.run(...row, Date.now()));
}
