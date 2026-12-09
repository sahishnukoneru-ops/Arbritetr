// Teacher wishlists. Verification has three steps: an adult account, a code sent to a school
// email, and an admin checking the school's staff page. No ID documents are collected.
import { readFileSync } from 'node:fs';
import { tx } from './db.js';
import { fail, text, num, allowedItem, ageOn, newCode, throttle } from './security.js';
import { MATERIALS, fits, isBlocked, requireAdmin, requireActive, spotFor, listingsOf } from './market.js';

export const GIFT_CREDITS = 3;
export const GIFT_PAIR_LIMIT = 2; // rewarded gifts from one donor to one teacher per week
export const GIFT_WEEK_LIMIT = 5; // rewarded gifts per donor per week

// A school email passes if its domain is: .edu, a US district (name.k12.nc.us), a common academic form
// (name.ac.uk, name.edu.au, name.sch.uk), on the JetBrains swot list (lib/data, mostly colleges), or one
// an admin approved through "Request my school".
const load = (name) => new Set(readFileSync(new URL(`./data/${name}`, import.meta.url), 'utf8').split('\n').filter(Boolean));
const SWOT = load('swot-domains.txt');
const SWOT_BLOCKED = load('swot-blocked.txt');
// Personal providers can never be requested as a school.
const PERSONAL = /^(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|icloud|me|mac|aol|proton|protonmail|pm|gmx|mail|zoho|yandex|comcast|verizon|att|sbcglobal)\.(com|net|org|me|ch|de|co\.[a-z]{2}|[a-z]{2})$/;

// name.ac.xx and name.edu.xx need a real name in front (so "ac.uk" alone or "ac.uk.evil.com" fail), and
// that name cannot be a personal provider. name.sch.uk is the UK school form.
const ACADEMIC = /^(?:[a-z0-9-]+\.)*([a-z0-9-]+)\.(?:(?:ac|edu)\.[a-z]{2}|sch\.uk)$/;
const academic = (domain) => {
  const name = ACADEMIC.exec(domain)?.[1];
  return !!name && !PERSONAL.test(`${name}.com`);
};

function domainOf(email) {
  return /^[^\s@]+@((?:[a-z0-9-]+\.)+[a-z]+)$/.exec(email)?.[1] ?? null;
}
// "mail.unc.edu" also counts as "unc.edu".
const parents = (domain) => domain.split('.').map((_, i, p) => p.slice(i).join('.')).filter((d) => d.includes('.'));

export function isSchoolEmail(db, email) {
  const domain = domainOf(String(email ?? '').toLowerCase());
  if (!domain || PERSONAL.test(domain)) return false;
  const approved = db.prepare("SELECT 1 FROM school_domains WHERE domain = ? AND status = 'approved'").get(domain);
  if (approved) return true;
  if (parents(domain).some((d) => SWOT_BLOCKED.has(d))) return false;
  return /\.edu$/.test(domain) || academic(domain) || /\.k12\.[a-z]{2}\.us$/.test(domain) || parents(domain).some((d) => SWOT.has(d));
}

export function requestSchool(db, user, body) {
  throttle(db, `school:${user.id}`, 10, 60 * 60 * 1000);
  const email = String(body.schoolEmail ?? '').trim().toLowerCase();
  const domain = domainOf(email);
  if (!domain || email.length > 120) fail('Enter your school email.');
  if (PERSONAL.test(domain)) fail('Personal email providers cannot be a school.');
  if (isSchoolEmail(db, email)) fail('That school is already accepted. Fill in the teacher form.', 409);
  const school = text(body.school, 'School name', 100);
  const website = String(body.website ?? '').trim();
  if (!/^https:\/\/[^\s]+\.[^\s]+$/.test(website) || website.length > 300) fail('Paste the https link to the school website.');
  const waiting = db.prepare("SELECT COUNT(*) n FROM school_domains WHERE requested_by = ? AND status = 'pending'").get(user.id).n;
  if (waiting >= 3) fail('You already have 3 requests waiting.', 429);
  const r = db.prepare("INSERT OR IGNORE INTO school_domains (domain, school, website, requested_by, status) VALUES (?, ?, ?, ?, 'pending')")
    .run(domain, school, website, user.id);
  if (!r.changes) fail('That school was already requested.', 409);
  return {};
}

export function schoolRequests(db, user) {
  requireAdmin(user);
  return db.prepare("SELECT rowid AS id, domain, school, website, status FROM school_domains WHERE status != 'rejected' ORDER BY status DESC, domain").all();
}

export function decideSchool(db, user, id, approve) {
  requireAdmin(user);
  const row = db.prepare('SELECT requested_by FROM school_domains WHERE rowid = ?').get(id);
  if (!row) fail('Request not found.', 404);
  if (row.requested_by === user.id) fail('Another admin must review your own request.', 403);
  db.prepare('UPDATE school_domains SET status = ? WHERE rowid = ?').run(approve ? 'approved' : 'rejected', id);
  return {};
}

const NAME = "u.first_name || ' ' || u.last_initial || '.'";

const record = (db, userId) => db.prepare('SELECT * FROM teachers WHERE user_id = ?').get(userId);
export const isTeacher = (db, userId) => record(db, userId)?.status === 'approved';

export function status(db, user) {
  const t = record(db, user.id);
  return { status: t?.status ?? 'none', school: t?.school ?? null };
}

export function apply(db, user, body, { demo }) {
  // Each application makes a fresh code and resets the guess counter, so applying has to be limited too.
  throttle(db, `teacher-apply:${user.id}`, 5, 60 * 60 * 1000);
  const { dob } = db.prepare('SELECT dob FROM users WHERE id = ?').get(user.id);
  if (ageOn(dob) < 18) fail('Teacher accounts are for adults 18 or older.', 403);
  if (isTeacher(db, user.id)) fail('You are already a verified teacher.', 409);
  const email = String(body.schoolEmail ?? '').trim().toLowerCase();
  if (email.length > 120 || !isSchoolEmail(db, email)) fail('We do not recognize that as a school email. Personal emails are not accepted. For a real school, use Request my school.');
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
  throttle(db, `teacher-confirm:${user.id}`, 10, 15 * 60 * 1000);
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
  throttle(db, `wish:${user.id}`, 20, 60 * 60 * 1000);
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
