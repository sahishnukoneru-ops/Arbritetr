// Teacher wishlists. Verification has three steps: an adult account, a code sent to a school
// email, and an admin checking the school's staff page. No ID documents are collected.
import { tx } from './db.js';
import { fail, text, num, allowedItem, ageOn, newCode } from './security.js';
import { MATERIALS, fits, isBlocked, requireAdmin, requireActive, spotFor, listingsOf } from './market.js';

export const GIFT_CREDITS = 3;
export const GIFT_PAIR_LIMIT = 2; // rewarded gifts from one donor to one teacher per week
export const GIFT_WEEK_LIMIT = 5; // rewarded gifts per donor per week

// Only school domains are accepted: .edu, or US public school districts such as name.k12.nc.us.
// Add a private school's own domain to EXTRA_SCHOOL_DOMAINS after checking it is real.
const EXTRA_SCHOOL_DOMAINS = [];

export function isSchoolEmail(email) {
  const m = /^[^\s@]+@((?:[a-z0-9-]+\.)+[a-z]+)$/.exec(email);
  if (!m) return false;
  const domain = m[1];
  return /\.edu$/.test(domain) || /\.k12\.[a-z]{2}\.us$/.test(domain) || EXTRA_SCHOOL_DOMAINS.includes(domain);
}

const NAME = "u.first_name || ' ' || u.last_initial || '.'";

const record = (db, userId) => db.prepare('SELECT * FROM teachers WHERE user_id = ?').get(userId);
export const isTeacher = (db, userId) => record(db, userId)?.status === 'approved';

export function status(db, user) {
  const t = record(db, user.id);
  return { status: t?.status ?? 'none', school: t?.school ?? null };
}

export function apply(db, user, body, { demo }) {
  const { dob } = db.prepare('SELECT dob FROM users WHERE id = ?').get(user.id);
  if (ageOn(dob) < 18) fail('Teacher accounts are for adults 18 or older.', 403);
  if (isTeacher(db, user.id)) fail('You are already a verified teacher.', 409);
  const email = String(body.schoolEmail ?? '').trim().toLowerCase();
  if (email.length > 120 || !isSchoolEmail(email)) fail('Use your school email, ending in .edu or .k12.(state).us. Personal emails are not accepted.');
  if (db.prepare('SELECT 1 FROM teachers WHERE school_email = ? AND user_id != ?').get(email, user.id)) fail('That school email is already in use.', 409);
  const school = text(body.school, 'School name', 100);
  const url = String(body.staffPage ?? '').trim();
  if (!/^https:\/\/[^\s]+\.[^\s]+$/.test(url) || url.length > 300) fail('Paste the https link to your school staff page.');
  const code = newCode();
  db.prepare(`INSERT INTO teachers (user_id, school_email, school, staff_page, code, code_tries, status) VALUES (?, ?, ?, ?, ?, 0, 'email')
    ON CONFLICT (user_id) DO UPDATE SET school_email = excluded.school_email, school = excluded.school,
    staff_page = excluded.staff_page, code = excluded.code, code_tries = 0, status = 'email'`).run(user.id, email, school, url, code);
  // No email provider is wired up yet, the same as account sign-up.
  console.log(`Teacher code for ${email}: ${code}`);
  return demo ? { devCode: code } : {};
}

export function confirmEmail(db, user, body) {
  const t = record(db, user.id);
  if (t?.status !== 'email' || t.code_tries >= 5) fail('That code does not work. Send your details again.');
  if (t.code !== String(body.code ?? '').trim()) {
    db.prepare('UPDATE teachers SET code_tries = code_tries + 1 WHERE user_id = ?').run(user.id);
    fail('That code does not work.');
  }
  db.prepare("UPDATE teachers SET status = 'review', code = NULL WHERE user_id = ?").run(user.id);
  return {};
}

export function applications(db, user) {
  requireAdmin(user);
  return db.prepare(`SELECT t.user_id, t.school, t.school_email, t.staff_page, t.status, ${NAME} AS name
    FROM teachers t JOIN users u ON u.id = t.user_id WHERE t.status IN ('review', 'approved') ORDER BY t.status DESC, name`).all();
}

export function decide(db, user, teacherId, approve) {
  requireAdmin(user);
  if (teacherId === user.id) fail('Another admin must review your own application.', 403);
  const t = record(db, teacherId);
  if (!t || !['review', 'approved'].includes(t.status)) fail('Application not found.', 404);
  db.prepare('UPDATE teachers SET status = ? WHERE user_id = ?').run(approve ? 'approved' : 'rejected', teacherId);
  if (!approve) db.prepare('UPDATE wishes SET active = 0 WHERE teacher_id = ?').run(teacherId);
  return {};
}

export function createWish(db, user, body) {
  if (!isTeacher(db, user.id)) fail('Only verified teachers can post a wishlist.', 403);
  if (!MATERIALS.includes(body.material)) fail('Pick a material.');
  const note = text(body.note, 'What it is for', 200);
  allowedItem(note);
  db.prepare('INSERT INTO wishes (teacher_id, material, length, width, thickness, note, created) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(user.id, body.material, num(body.length, 'Length (in)', 0.1, 1000), num(body.width, 'Width (in)', 0.1, 1000, { optional: true }),
      num(body.thickness, 'Thickness (in)', 0.01, 100, { optional: true }), note, Date.now());
  return {};
}

export function wishes(db, user) {
  const mine = listingsOf(db, user, user.id).filter((l) => l.status === 'open');
  return db.prepare(`SELECT w.*, t.school, ${NAME} AS teacher FROM wishes w
    JOIN teachers t ON t.user_id = w.teacher_id AND t.status = 'approved'
    JOIN users u ON u.id = w.teacher_id AND u.banned = 0
    WHERE w.active = 1 ORDER BY w.created DESC, w.id DESC`).all()
    .filter((w) => !isBlocked(db, user.id, w.teacher_id))
    .map((w) => ({ ...w, yours: w.teacher_id === user.id ? [] : mine.filter((l) => fits(l, w)).map((l) => ({ id: l.id, title: l.title })) }));
}

export function closeWish(db, user, id) {
  const r = db.prepare('UPDATE wishes SET active = 0 WHERE id = ? AND teacher_id = ?').run(id, user.id);
  if (!r.changes) fail('Wishlist item not found.', 404);
  return {};
}

// A gift is a trade with one item and no price. The teacher still has to accept it.
export function offerGift(db, user, wishId, body) {
  return tx(db, () => {
    const w = db.prepare('SELECT * FROM wishes WHERE id = ? AND active = 1').get(wishId);
    if (!w || !isTeacher(db, w.teacher_id)) fail('That wishlist item is closed.', 404);
    if (w.teacher_id === user.id) fail('You cannot give to yourself.');
    requireActive(db, w.teacher_id);
    if (isBlocked(db, user.id, w.teacher_id)) fail('You cannot trade with this user.', 403);
    const l = db.prepare("SELECT * FROM listings WHERE id = ? AND owner_id = ? AND status = 'open'").get(Number(body.listingId) || 0, user.id);
    if (!l || !fits(l, w)) fail('Pick one of your open items that fits.');
    if (db.prepare("SELECT 1 FROM trades WHERE wish_id = ? AND give_listing = ? AND status IN ('pending', 'accepted')").get(wishId, l.id)) {
      fail('You already offered that item.', 409);
    }
    db.prepare(`INSERT INTO trades (proposer_id, recipient_id, give_listing, credits, turn_id, spot, created, wish_id)
      VALUES (?, ?, ?, 0, ?, ?, ?, ?)`).run(user.id, w.teacher_id, l.id, w.teacher_id, spotFor(body.spot), Date.now(), wishId);
    return {};
  });
}
