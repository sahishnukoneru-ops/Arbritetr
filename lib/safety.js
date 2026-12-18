import { tx } from './db.js';
export { flagOffApp } from '../public/offsite.js';
import { fail, throttle } from './security.js';
import { requireAdmin, photosOf, MAX_PHOTO_CHARS } from './market.js';
import { release, complete } from './trades.js';

// Optional report reasons picked from the dialog chips. Anything else is rejected so counts stay clean.
export const REPORT_CATEGORIES = ['stock_photos', 'not_as_described', 'prohibited', 'wrong_category', 'duplicate'];

const NAME = "u.first_name || ' ' || u.last_initial || '.'";

export function report(db, user, body) {
  throttle(db, `report:${user.id}`, 20, 60 * 60 * 1000);
  const reason = String(body.reason ?? '').trim();
  if (!reason || reason.length > 500) fail('Say what happened (up to 500 characters).');
  // Optional proof photo: same rules as listing photos. Only the reporter and admins ever see it.
  const photo = body.photo ?? null;
  if (photo !== null && !(typeof photo === 'string' && photo.length <= MAX_PHOTO_CHARS && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo))) {
    fail('Each photo must be a small JPEG.');
  }
  const category = body.category ?? null;
  if (category !== null && !REPORT_CATEGORIES.includes(category)) fail('Say what happened (up to 500 characters).');
  const id = Number(body.targetId);
  const found = {
    listing: () => db.prepare('SELECT 1 FROM listings WHERE id = ?').get(id),
    need: () => db.prepare('SELECT 1 FROM needs WHERE id = ?').get(id),
    user: () => db.prepare('SELECT 1 FROM users WHERE id = ?').get(id),
    trade: () => db.prepare('SELECT 1 FROM trades WHERE id = ? AND (proposer_id = ? OR recipient_id = ?)').get(id, user.id, user.id),
  };
  if (!Object.hasOwn(found, body.kind) || !found[body.kind]()) fail('Nothing found to report.', 404);
  db.prepare('INSERT INTO reports (reporter_id, kind, target_id, reason, created, photo, category) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(user.id, body.kind, id, reason, Date.now(), photo, category);
  return {};
}

// The reporter's own reports: what kind, when, and Received or Closed. No target details, no admin notes.
export function myReports(db, user) {
  return db.prepare(`SELECT id, kind, created, status FROM reports WHERE reporter_id = ? AND kind != 'comfort' ORDER BY created DESC, id DESC LIMIT 50`)
    .all(user.id).map((r) => ({ id: r.id, kind: r.kind, created: r.created, status: r.status === 'open' ? 'Received' : 'Closed' }));
}

export function block(db, user, otherId) {
  if (otherId === user.id || !db.prepare('SELECT 1 FROM users WHERE id = ?').get(otherId)) fail('User not found.', 404);
  return tx(db, () => {
    db.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?, ?)').run(user.id, otherId);
    db.prepare(`UPDATE trades SET status = 'declined' WHERE status = 'pending'
      AND ((proposer_id = ? AND recipient_id = ?) OR (proposer_id = ? AND recipient_id = ?))`).run(user.id, otherId, otherId, user.id);
    return {};
  });
}

export function unblock(db, user, otherId) {
  db.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').run(user.id, otherId);
  return {};
}

export function blockedList(db, user) {
  return db.prepare(`SELECT u.id, ${NAME} AS name FROM blocks b JOIN users u ON u.id = b.blocked_id
    WHERE b.blocker_id = ? ORDER BY u.first_name`).all(user.id);
}

export function adminView(db, user) {
  requireAdmin(user);
  const person = (id) => db.prepare(`SELECT u.id, ${NAME} AS name, u.role, u.banned FROM users u WHERE u.id = ?`).get(id);
  const reports = db.prepare(`SELECT r.*, ${NAME} AS reporter FROM reports r JOIN users u ON u.id = r.reporter_id
    WHERE r.status = 'open' ORDER BY r.id`).all().map((r) => {
    if (r.kind === 'listing') {
      const listing = db.prepare('SELECT id, owner_id, title, description, wants, status FROM listings WHERE id = ?').get(r.target_id);
      return { ...r, listing, photos: photosOf(db, r.target_id) };
    }
    if (r.kind === 'need') return { ...r, need: db.prepare('SELECT id, user_id, material, note, active FROM needs WHERE id = ?').get(r.target_id) };
    if (r.kind === 'trade') {
      // Admins can read a chat only when that trade has been reported.
      return {
        ...r,
        trade: db.prepare('SELECT id, proposer_id, recipient_id, status FROM trades WHERE id = ?').get(r.target_id),
        chat: db.prepare(`SELECT ${NAME} AS sender, m.body FROM messages m JOIN users u ON u.id = m.sender_id
          WHERE m.trade_id = ? ORDER BY m.id`).all(r.target_id),
      };
    }
    if (r.kind === 'comfort') {
      // Fixed reason only. The chat is not opened for these notes.
      return { ...r, trade: db.prepare('SELECT id, proposer_id, recipient_id, status FROM trades WHERE id = ?').get(r.target_id) };
    }
    return r;
  }).map((r) => {
    const ids = r.trade ? [r.trade.proposer_id, r.trade.recipient_id]
      : [r.listing?.owner_id ?? r.need?.user_id ?? r.target_id];
    return { ...r, people: ids.map(person).filter(Boolean) };
  });
  const suspended = db.prepare(`SELECT u.id, ${NAME} AS name FROM users u WHERE u.banned = 1`).all();
  const byReason = {};
  for (const r of reports) if (r.category) byReason[r.category] = (byReason[r.category] ?? 0) + 1;
  return { reports, suspended, byReason };
}

export function setBanned(db, user, targetId, banned) {
  requireAdmin(user);
  const target = db.prepare('SELECT role FROM users WHERE id = ?').get(targetId);
  if (!target) fail('User not found.', 404);
  if (target.role === 'admin') fail('Admins cannot be changed here.', 403);
  return tx(db, () => {
    db.prepare('UPDATE users SET banned = ? WHERE id = ?').run(banned ? 1 : 0, targetId);
    if (banned) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
      db.prepare(`SELECT * FROM trades WHERE status IN ('pending', 'accepted') AND (proposer_id = ? OR recipient_id = ?)`)
        .all(targetId, targetId).forEach((t) => release(db, t));
    }
    return {};
  });
}

export function resolve(db, user, reportId, action) {
  requireAdmin(user);
  const r = db.prepare("SELECT * FROM reports WHERE id = ? AND status = 'open'").get(reportId);
  if (!r) fail('Report not found.', 404);
  return tx(db, () => {
    if (action === 'remove-listing' && r.kind === 'listing') {
      db.prepare("SELECT * FROM trades WHERE status IN ('pending', 'accepted') AND (want_listing = ? OR give_listing = ?)")
        .all(r.target_id, r.target_id).forEach((t) => release(db, t));
      db.prepare("UPDATE listings SET status = 'removed' WHERE id = ? AND status != 'traded'").run(r.target_id);
    } else if (action === 'remove-need' && r.kind === 'need') {
      db.prepare('UPDATE needs SET active = 0 WHERE id = ?').run(r.target_id);
    } else if ((action === 'cancel-trade' || action === 'complete-trade') && r.kind === 'trade') {
      const t = db.prepare('SELECT * FROM trades WHERE id = ?').get(r.target_id);
      if ([t.proposer_id, t.recipient_id].includes(user.id)) fail('Another admin must decide your own trade.', 403);
      if (t.status !== 'accepted') fail('That trade is already closed.', 409);
      (action === 'cancel-trade' ? release : complete)(db, t);
    } else if (action !== 'dismiss') {
      fail('Unknown action.');
    }
    db.prepare("UPDATE reports SET status = 'closed' WHERE id = ?").run(reportId);
    return {};
  });
}
