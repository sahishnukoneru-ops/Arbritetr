import { tx } from './db.js';
import { sendCode } from './mail.js';
import { MIN_AGE, fail, hashPassword, checkPassword, newToken, hashToken, newCode, ageOn, text, throttle } from './security.js';

// New passwords: 8 to 200 characters with at least one character that is not a letter or digit.
function checkNewPassword(password) {
  if (password.length < 8 || password.length > 200) fail('Password needs 8 or more characters and at least one special character.');
  if (!/[^\p{L}\p{N}]/u.test(password)) fail('Password needs 8 or more characters and at least one special character.');
}

const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
export function signup(db, body, { demo }) {
  const email = String(body.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) fail('Enter a valid email.');
  const password = String(body.password ?? '');
  checkNewPassword(password);
  const first = text(body.firstName, 'First name', 30);
  const last = text(body.lastInitial, 'Last initial', 1).toUpperCase();
  const dob = String(body.dob ?? '');
  if (ageOn(dob) < MIN_AGE) fail(`You must be ${MIN_AGE} or older to join.`, 403);
  throttle(db, `signup:${email}`, 5);
  const existing = db.prepare('SELECT id, verified FROM users WHERE email = ?').get(email);
  if (existing?.verified) fail('That email already has an account.', 409);
  const code = newCode();
  if (existing) {
    // Never verified (lost or locked-out code): signing up again starts over with a fresh code, so the email is not stuck forever.
    db.prepare('UPDATE users SET password = ?, first_name = ?, last_initial = ?, dob = ?, code = ?, code_tries = 0, created = ? WHERE id = ?')
      .run(hashPassword(password), first, last, dob, code, Date.now(), existing.id);
  } else {
    db.prepare('INSERT INTO users (email, password, first_name, last_initial, dob, code, created) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(email, hashPassword(password), first, last, dob, code, Date.now());
  }
  // Emailed when a mail account is set up (lib/mail.js). Otherwise it goes to the server log, and to the page in demo mode only.
  sendCode(db, { to: email, kind: 'signup', code });
  return demo ? { devCode: code } : {};
}

export function verify(db, body) {
  const email = String(body.email ?? '').trim().toLowerCase();
  throttle(db, `verify:${email}`);
  const u = db.prepare('SELECT * FROM users WHERE email = ? AND verified = 0').get(email);
  if (!u || u.code_tries >= 5) fail('That code does not work.');
  if (u.code !== String(body.code ?? '').trim()) {
    db.prepare('UPDATE users SET code_tries = code_tries + 1 WHERE id = ?').run(u.id);
    fail('That code does not work.');
  }
  db.prepare('UPDATE users SET verified = 1, code = NULL WHERE id = ?').run(u.id);
  return {};
}

const RESET_MS = 15 * 60 * 1000;

// Same answer whether or not the email has an account, so it cannot be used to look people up.
export function requestReset(db, body, { demo }) {
  const email = String(body.email ?? '').trim().toLowerCase();
  throttle(db, `reset-request:${email}`, 5);
  const u = db.prepare('SELECT id FROM users WHERE email = ? AND verified = 1 AND banned = 0').get(email);
  if (!u) return {};
  const code = newCode();
  db.prepare('UPDATE users SET reset_code = ?, reset_tries = 0, reset_expires = ? WHERE id = ?').run(code, Date.now() + RESET_MS, u.id);
  sendCode(db, { to: email, kind: 'reset', code });
  return demo ? { devCode: code } : {};
}

export function resetPassword(db, body) {
  const email = String(body.email ?? '').trim().toLowerCase();
  throttle(db, `reset:${email}`);
  const password = String(body.password ?? '');
  checkNewPassword(password);
  const u = db.prepare('SELECT * FROM users WHERE email = ? AND reset_code IS NOT NULL').get(email);
  if (!u || u.reset_tries >= 5 || u.reset_expires < Date.now()) fail('That code does not work.');
  if (u.reset_code !== String(body.code ?? '').trim()) {
    db.prepare('UPDATE users SET reset_tries = reset_tries + 1 WHERE id = ?').run(u.id);
    fail('That code does not work.');
  }
  db.prepare('UPDATE users SET password = ?, reset_code = NULL, reset_tries = 0, reset_expires = NULL WHERE id = ?').run(hashPassword(password), u.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
  return {};
}

export function login(db, body) {
  const email = String(body.email ?? '').trim().toLowerCase();
  throttle(db, `login:${email}`);
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!u || !checkPassword(String(body.password ?? ''), u.password)) fail('Wrong email or password.', 401);
  if (!u.verified) fail('Verify your email first.', 403);
  if (u.banned) fail('This account is suspended.', 403);
  const token = newToken();
  db.prepare('INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)').run(hashToken(token), u.id, Date.now() + SESSION_MS);
  return token;
}

export function logout(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(hashToken(token));
}

export function userFor(db, token) {
  if (!token) return null;
  return db.prepare(`SELECT u.id, u.first_name, u.last_initial, u.credits, u.role, u.away, u.paused_until FROM sessions s
    JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ? AND u.banned = 0`).get(hashToken(token), Date.now()) ?? null;
}

// Deletes the person's data but keeps an empty shell row, so old trades and reports still point at something.
export function deleteAccount(db, user, body) {
  throttle(db, `delete:${user.id}`, 5);
  const u = db.prepare('SELECT password FROM users WHERE id = ?').get(user.id);
  if (!checkPassword(String(body.password ?? ''), u.password)) fail('Wrong password.', 401);
  if (db.prepare("SELECT 1 FROM trades WHERE status = 'accepted' AND (proposer_id = ? OR recipient_id = ?)").get(user.id, user.id)) {
    fail('Finish or cancel your accepted trades first.', 409);
  }
  return tx(db, () => {
    db.prepare("UPDATE trades SET status = 'declined' WHERE status = 'pending' AND (proposer_id = ? OR recipient_id = ?)").run(user.id, user.id);
    db.prepare('DELETE FROM photos WHERE listing_id IN (SELECT id FROM listings WHERE owner_id = ?)').run(user.id);
    db.prepare("UPDATE listings SET status = 'removed', photo = NULL, description = '', wants = '' WHERE owner_id = ? AND status = 'open'").run(user.id);
    // Exact locations go too, whatever state the listing is in.
    db.prepare("UPDATE listings SET lat = NULL, lng = NULL, area = '' WHERE owner_id = ?").run(user.id);
    db.prepare('UPDATE needs SET active = 0 WHERE user_id = ?').run(user.id);
    db.prepare('UPDATE wishes SET active = 0 WHERE teacher_id = ?').run(user.id);
    db.prepare('DELETE FROM teachers WHERE user_id = ?').run(user.id);
    db.prepare('UPDATE reports SET photo = NULL WHERE reporter_id = ?').run(user.id);
    db.prepare('DELETE FROM blocks WHERE blocker_id = ? OR blocked_id = ?').run(user.id, user.id);
    db.prepare('DELETE FROM saved WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM ratings WHERE rater_id = ? OR ratee_id = ?').run(user.id, user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM credit_lots WHERE user_id = ?').run(user.id);
    db.prepare(`UPDATE users SET email = ?, password = ?, first_name = 'Deleted', last_initial = 'X', dob = '1900-01-01',
      credits = 0, banned = 1, code = NULL, reset_code = NULL, reset_expires = NULL WHERE id = ?`)
      .run(`deleted-${user.id}@deleted.invalid`, hashPassword(newToken()), user.id);
    return {};
  });
}
