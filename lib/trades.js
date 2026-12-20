import { tx } from './db.js';
import { fail, text, num, throttle } from './security.js';
import { requireActive, isBlocked, spotFor, followThrough, isPaused } from './market.js';
import { GIFT_CREDITS, GIFT_PAIR_LIMIT, GIFT_WEEK_LIMIT } from './teachers.js';
import { distanceKm } from './geo.js';
import { spend, restore, earn } from './credits.js';

export const PAIR_WEEKLY_CREDIT_CAP = 20;
export const CONFIRM_WINDOW_MS = 48 * 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const OFFER_TTL_MS = WEEK_MS;

// Coarse gap between the two items for an accepted trade: 'lt5', 'lt10', 'lt25' or 'gte25'. Never coordinates.
// Null when either item has no saved location (for example a credits-only side).
export function apartBucket(a, b) {
  if (!a || !b || a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const km = distanceKm({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng });
  return km < 5 ? 'lt5' : km < 10 ? 'lt10' : km < 25 ? 'lt25' : 'gte25';
}

const getListing = (db, id) => (id ? db.prepare('SELECT * FROM listings WHERE id = ?').get(id) : null);

// Pending offers older than 7 days close. Nothing is held while an offer is pending (items lock and credits are
// taken only on accept), so closing only has to change the status. Accepted trades never expire here.
export function expireStale(db, now = Date.now()) {
  return db.prepare("UPDATE trades SET status = 'expired' WHERE status = 'pending' AND created > 0 AND created <= ?").run(now - OFFER_TTL_MS).changes;
}

function getTrade(db, user, id) {
  expireStale(db);
  const t = db.prepare('SELECT * FROM trades WHERE id = ?').get(id);
  if (!t || (t.proposer_id !== user.id && t.recipient_id !== user.id)) fail('Trade not found.', 404);
  return t;
}

const otherParty = (t, userId) => (t.proposer_id === userId ? t.recipient_id : t.proposer_id);
const payerOf = (t) => (t.credits > 0 ? t.proposer_id : t.recipient_id);
const payeeOf = (t) => (t.credits > 0 ? t.recipient_id : t.proposer_id);

// Checks that the terms of an offer are allowed right now.
function checkTerms(db, t) {
  for (const id of [t.proposer_id, t.recipient_id]) requireActive(db, id);
  if (isBlocked(db, t.proposer_id, t.recipient_id)) fail('You cannot trade with this user.', 403);
  for (const [listingId, ownerId] of [[t.want_listing, t.recipient_id], [t.give_listing, t.proposer_id]]) {
    if (!listingId) continue;
    const l = getListing(db, listingId);
    if (!l || l.owner_id !== ownerId) fail('That item is not available.');
    if (l.status !== 'open') fail('That item is already locked or gone.', 409);
  }
  if (!t.want_listing && !t.give_listing) fail('A trade needs at least one item. Credits cannot be sent on their own.');
  // A gift to a teacher has one item and nothing back.
  if (t.wish_id) return;
  // The side with no item has to put up credits.
  if (!t.give_listing && t.credits <= 0) fail('Offer one of your items, or credits.');
  if (!t.want_listing && t.credits >= 0) fail('Ask for one of their items, or credits.');
}

const wholeCredits = (v) => {
  const n = num(v ?? 0, 'Credits', -20, 20);
  if (!Number.isInteger(n)) fail('Credits must be a whole number.');
  return n;
};

// Optional "what I'll use it for" on a new offer: a fixed list, never free text.
export const PURPOSES = ['home_repair', 'school_project', 'garden', 'art_craft'];

// Optional pick-up window on a new offer: a fixed list, never free text.
export const PICKUPS = ['today', 'week', 'weekend'];

export function propose(db, user, body) {
  throttle(db, `trade:${user.id}`, 40, WEEK_MS / 7 / 24);
  const t = {
    proposer_id: user.id,
    recipient_id: Number(body.recipientId),
    want_listing: Number(body.wantListing) || null,
    give_listing: Number(body.giveListing) || null,
    credits: wholeCredits(body.credits),
  };
  if (t.recipient_id === user.id) fail('You cannot trade with yourself.');
  checkTerms(db, t);
  // The owner has flagged this item as waiting for a pickup. New offers pause until they reopen it.
  if (t.want_listing && getListing(db, t.want_listing)?.hold) fail('This item is pending pickup. Try again if it reopens.', 409);
  if (t.want_listing && isPaused(db, t.recipient_id)) fail('This trader has paused their listings for now. Try again later.', 409);
  const spot = spotFor(body.spot);
  const purpose = body.purpose ?? null;
  if (purpose !== null && !PURPOSES.includes(purpose)) fail('Pick one of the listed reasons.', 400);
  const pickup = body.pickup ?? null;
  if (pickup !== null && !PICKUPS.includes(pickup)) fail('Pick one of the listed times.', 400);
  const r = db.prepare(`INSERT INTO trades (proposer_id, recipient_id, want_listing, give_listing, credits, turn_id, spot, purpose, pickup, created)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(t.proposer_id, t.recipient_id, t.want_listing, t.give_listing, t.credits, t.recipient_id, spot, purpose, pickup, Date.now());
  return { id: Number(r.lastInsertRowid) };
}

function myTurn(t, user) {
  if (t.status !== 'pending') fail('This offer is no longer open.', 409);
  if (t.turn_id !== user.id) fail('Waiting on the other person.', 403);
}

// Remember when the recipient first answered an offer (only the first answer counts).
function markAnswered(db, t, user) {
  if (t.recipient_id === user.id) db.prepare('UPDATE trades SET responded_at = COALESCE(responded_at, ?) WHERE id = ?').run(Date.now(), t.id);
}

export function counter(db, user, id, body) {
  throttle(db, `trade:${user.id}`, 40, WEEK_MS / 7 / 24);
  const old = getTrade(db, user, id);
  myTurn(old, user);
  if (old.wish_id) fail('A gift cannot be countered. Accept or decline it.', 409);
  const t = {
    ...old,
    want_listing: body.wantListing === undefined ? old.want_listing : Number(body.wantListing) || null,
    give_listing: body.giveListing === undefined ? old.give_listing : Number(body.giveListing) || null,
    credits: body.credits === undefined ? old.credits : wholeCredits(body.credits),
  };
  checkTerms(db, t);
  const spot = body.spot === undefined ? old.spot : spotFor(body.spot);
  db.prepare('UPDATE trades SET want_listing = ?, give_listing = ?, credits = ?, spot = ?, turn_id = ? WHERE id = ?')
    .run(t.want_listing, t.give_listing, t.credits, spot, otherParty(old, user.id), id);
  markAnswered(db, old, user);
  return {};
}

export function accept(db, user, id) {
  return tx(db, () => {
    const t = getTrade(db, user, id);
    myTurn(t, user);
    checkTerms(db, t);
    if (t.wish_id && !db.prepare('SELECT 1 FROM wishes WHERE id = ? AND active = 1').get(t.wish_id)) fail('That wishlist item is closed.', 409);
    const amount = Math.abs(t.credits);
    if (amount) {
      const used = db.prepare(`SELECT COALESCE(SUM(ABS(credits)), 0) AS n FROM trades
        WHERE ((proposer_id = ? AND recipient_id = ?) OR (proposer_id = ? AND recipient_id = ?))
        AND (status = 'accepted' OR (status = 'completed' AND completed > ?))`)
        .get(t.proposer_id, t.recipient_id, t.recipient_id, t.proposer_id, Date.now() - WEEK_MS).n;
      if (used + amount > PAIR_WEEKLY_CREDIT_CAP) fail(`Two users can move at most ${PAIR_WEEKLY_CREDIT_CAP} credits between them per week.`, 409);
      // Credits are held now and paid out only when both sides confirm the handoff.
      const have = db.prepare('SELECT credits FROM users WHERE id = ?').get(payerOf(t)).credits;
      if (have < amount) fail('Not enough credits for this trade.', 409);
      // Remember which credits paid, so a cancel puts them back and the seller earns the cash-backed part.
      const spent = spend(db, payerOf(t), amount);
      db.prepare('UPDATE users SET credits = credits - ? WHERE id = ?').run(amount, payerOf(t));
      db.prepare('UPDATE trades SET lots_used = ?, backed = ? WHERE id = ?').run(JSON.stringify(spent.lots), spent.backed, id);
    }
    for (const l of [t.want_listing, t.give_listing]) {
      if (l) db.prepare("UPDATE listings SET status = 'locked' WHERE id = ?").run(l);
    }
    db.prepare("UPDATE trades SET status = 'accepted', accepted_at = ? WHERE id = ?").run(Date.now(), id);
    markAnswered(db, t, user);
    return {};
  });
}

// The person who accepted can take it back for 10 minutes, until either side confirms the handoff.
// The trade goes back to pending, still on their turn, so both sides must still accept and confirm.
export const UNDO_WINDOW_MS = 10 * 60 * 1000;

export function undoAccept(db, user, id) {
  return tx(db, () => {
    const t = getTrade(db, user, id);
    if (t.status !== 'accepted') fail('Only an accepted trade can be undone.', 409);
    if (t.turn_id !== user.id) fail('Only the person who accepted can undo it.', 403);
    if (t.proposer_received || t.recipient_received) fail('The handoff is already confirmed. Report the trade so an admin can decide.', 409);
    if (!t.accepted_at || Date.now() - t.accepted_at > UNDO_WINDOW_MS) fail('The 10 minutes to undo have passed. You can still cancel the trade.', 409);
    unhold(db, t);
    db.prepare("UPDATE trades SET status = 'pending', accepted_at = NULL WHERE id = ?").run(id);
    return {};
  });
}

// Preset codes only, no free text. Shown to the proposer so they know what to change.
// The first four are offered now; the older three stay valid so saved trades keep their reason.
export const DECLINE_REASONS = ['already_promised', 'not_needed', 'too_far', 'different_size', 'more_credits', 'different_item', 'different_spot'];

export function decline(db, user, id, body = {}) {
  const t = getTrade(db, user, id);
  if (t.status !== 'pending') fail('This offer is no longer open.', 409);
  if (lockedAfterSeen(t, user)) fail('The owner has already seen this offer. Wait for their answer.', 409);
  const reason = body?.reason ?? null;
  if (reason !== null && !DECLINE_REASONS.includes(reason)) fail('Pick one of the listed reasons.', 400);
  // Only the person whose move it is can give a reason; a proposer withdrawing has nothing to explain.
  const stored = reason && t.turn_id === user.id ? reason : null;
  db.prepare("UPDATE trades SET status = 'declined', decline_reason = ? WHERE id = ?").run(stored, id);
  if (t.turn_id === user.id) markAnswered(db, t, user);
  return {};
}

// The person who made the offer can edit or withdraw it only while the owner has not opened it.
// Once seen, the owner has read these terms, so the proposer cannot change or pull them away.
const lockedAfterSeen = (t, user) => t.proposer_id === user.id && t.turn_id !== user.id && t.seen_by_recipient === 1;

export function editOffer(db, user, id, body = {}) {
  return tx(db, () => {
    const t = getTrade(db, user, id);
    if (t.proposer_id !== user.id) fail('Only the person who made the offer can edit it.', 403);
    if (t.status !== 'pending') fail('This offer is no longer open.', 409);
    if (lockedAfterSeen(t, user) || t.turn_id === user.id) fail('The owner has already seen this offer, so it can no longer be edited.', 409);
    // Fixed lists only, never free text. A missing key keeps the old value; null clears it.
    const purpose = body.purpose === undefined ? t.purpose : body.purpose;
    const pickup = body.pickup === undefined ? t.pickup : body.pickup;
    if (purpose !== null && !PURPOSES.includes(purpose)) fail('Pick one of the listed reasons.', 400);
    if (pickup !== null && !PICKUPS.includes(pickup)) fail('Pick one of the listed times.', 400);
    db.prepare("UPDATE trades SET purpose = ?, pickup = ? WHERE id = ? AND status = 'pending' AND seen_by_recipient = 0").run(purpose, pickup, id);
    return {};
  });
}

// The person who made the offer can take it back while the owner has not seen it.
export function withdraw(db, user, id) {
  return tx(db, () => {
    const t = getTrade(db, user, id);
    if (t.proposer_id !== user.id) fail('Only the person who made the offer can withdraw it.', 403);
    if (t.status !== 'pending') fail('This offer is no longer open.', 409);
    if (lockedAfterSeen(t, user)) fail('The owner has already seen this offer. Wait for their answer.', 409);
    db.prepare("UPDATE trades SET status = 'declined' WHERE id = ? AND status = 'pending'").run(id);
    return {};
  });
}

// Call inside a transaction.
// Gives back held credits and unlocks the items of an accepted trade.
function unhold(db, t) {
  if (t.credits) {
    db.prepare('UPDATE users SET credits = credits + ? WHERE id = ?').run(Math.abs(t.credits), payerOf(t));
    restore(db, t.lots_used);
    db.prepare("UPDATE trades SET lots_used = '[]', backed = 0 WHERE id = ?").run(t.id);
  }
  for (const l of [t.want_listing, t.give_listing]) {
    if (l) db.prepare("UPDATE listings SET status = 'open' WHERE id = ? AND status = 'locked'").run(l);
  }
}

export function release(db, t) {
  if (t.status === 'accepted') unhold(db, t);
  db.prepare("UPDATE trades SET status = 'cancelled' WHERE id = ?").run(t.id);
}

// The platform thanks the donor, within weekly limits so credits cannot be farmed.
function rewardGift(db, t) {
  const since = Date.now() - WEEK_MS;
  const count = (extra, ...args) => db.prepare(`SELECT COUNT(*) n FROM trades WHERE wish_id IS NOT NULL AND status = 'completed'
    AND completed > ? AND proposer_id = ?${extra}`).get(since, t.proposer_id, ...args).n;
  if (count('') < GIFT_WEEK_LIMIT && count(' AND recipient_id = ?', t.recipient_id) < GIFT_PAIR_LIMIT) {
    db.prepare('UPDATE users SET credits = credits + ? WHERE id = ?').run(GIFT_CREDITS, t.proposer_id);
  }
  db.prepare('UPDATE wishes SET active = 0 WHERE id = ?').run(t.wish_id);
  db.prepare("UPDATE trades SET status = 'declined' WHERE status = 'pending' AND wish_id = ?").run(t.wish_id);
}

// Call inside a transaction.
export function complete(db, t) {
  if (t.credits) {
    db.prepare('UPDATE users SET credits = credits + ? WHERE id = ?').run(Math.abs(t.credits), payeeOf(t));
    // Only the part that came from real purchases becomes cashable, after the hold.
    earn(db, payeeOf(t), t.backed);
  }
  for (const l of [t.want_listing, t.give_listing]) {
    if (!l) continue;
    db.prepare("UPDATE listings SET status = 'traded' WHERE id = ?").run(l);
    db.prepare("UPDATE trades SET status = 'declined' WHERE status = 'pending' AND (want_listing = ? OR give_listing = ?)").run(l, l);
  }
  if (t.wish_id) rewardGift(db, t);
  db.prepare("UPDATE trades SET status = 'completed', completed = ?, proposer_received = 1, recipient_received = 1 WHERE id = ?")
    .run(Date.now(), t.id);
}

// An accepted trade is "quiet" after 3 days with no chat message since it was accepted.
export const QUIET_MS = 3 * 24 * 60 * 60 * 1000;
function lastActive(db, t) {
  const last = db.prepare('SELECT MAX(created) AS n FROM messages WHERE trade_id = ?').get(t.id).n ?? 0;
  return Math.max(last, t.accepted_at ?? t.created);
}

// "I'm not comfortable": a cancel for either side with a fixed reason. No penalty on anyone's record (see market.js),
// and a fixed-text note goes to the admin safety view. Nothing typed by the user is stored.
export const COMFORT_REASONS = ['meeting_place', 'messages', 'pressure', 'not_as_described', 'other'];

export function cancel(db, user, id, body = {}) {
  return tx(db, () => {
    const t = getTrade(db, user, id);
    if (t.status !== 'accepted') fail('Only accepted trades can be cancelled.', 409);
    if (t.proposer_received || t.recipient_received) {
      fail('One side already confirmed the handoff. Report the trade so an admin can decide.', 409);
    }
    // "No reply" is the same cancel, allowed for either side once the trade has been quiet for 3 days.
    const comfort = body?.reason === 'uncomfortable';
    if (comfort && !COMFORT_REASONS.includes(body.why)) fail('Pick a reason.');
    if (comfort) throttle(db, `comfort:${user.id}`, 10, WEEK_MS);
    const noReply = body?.reason === 'no-reply';
    if (noReply && Date.now() - lastActive(db, t) < QUIET_MS) fail('This trade is not quiet yet.', 409);
    release(db, t);
    if (noReply) db.prepare("UPDATE trades SET cancel_reason = 'no_reply' WHERE id = ?").run(id);
    if (comfort) {
      db.prepare("UPDATE trades SET cancel_reason = 'uncomfortable' WHERE id = ?").run(id);
      db.prepare("INSERT INTO reports (reporter_id, kind, target_id, reason, created) VALUES (?, 'comfort', ?, ?, ?)")
        .run(user.id, id, `Not comfortable: ${body.why}`, Date.now());
    }
    return {};
  });
}

// A trader waiting at the public spot can cancel an accepted trade when the other side does not come.
// Same effect as cancel: holds go back to their owners and nothing moves to the reporter. Both sides see a note in the chat.
export function noShow(db, user, id) {
  return tx(db, () => {
    throttle(db, `noshow:${user.id}`, 5, WEEK_MS);
    const t = getTrade(db, user, id);
    if (t.status !== 'accepted') fail('Only accepted trades can be reported as a no-show.', 409);
    if (t.proposer_received || t.recipient_received) {
      fail('One side already confirmed the handoff. Report the trade so an admin can decide.', 409);
    }
    release(db, t);
    db.prepare('INSERT INTO messages (trade_id, sender_id, body, created) VALUES (?, ?, ?, ?)')
      .run(id, user.id, 'No-show reported. This trade was cancelled and held credits went back to their owners.', Date.now());
    return {};
  });
}

// The owner of the wanted item can free it when the other side never came. No agreed time is stored,
// so it opens 48 hours after accepting. Same release as cancel: holds go back, nothing is paid. Recorded as no_show.
export const OWNER_NOSHOW_MS = 48 * 60 * 60 * 1000;
// "Give one more day": one fixed chat message from the owner, once per trade, after the 48 hours passed. It only moves the
// owner's no-show opening 24 hours later. Nothing else about the trade changes.
export const EXTRA_DAY_MS = 24 * 60 * 60 * 1000;
const EXTRA_DAY_CODE = 'quick:moreday';
function extraDayAt(db, t) {
  return db.prepare('SELECT created FROM messages WHERE trade_id = ? AND sender_id = ? AND body = ?').get(t.id, t.recipient_id, EXTRA_DAY_CODE)?.created ?? null;
}
function ownerNoShowOpens(db, t) {
  const extra = extraDayAt(db, t);
  return t.accepted_at + OWNER_NOSHOW_MS + (extra ? EXTRA_DAY_MS : 0);
}
export function ownerNoShow(db, user, id) {
  return tx(db, () => {
    const t = getTrade(db, user, id);
    if (t.status !== 'accepted') fail('Only accepted trades can be reported as a no-show.', 409);
    if (t.recipient_id !== user.id) fail('Only the owner of the listing can do this.', 403);
    if (t.proposer_received || t.recipient_received) {
      fail('One side already confirmed the handoff. Report the trade so an admin can decide.', 409);
    }
    if (!t.accepted_at || Date.now() < ownerNoShowOpens(db, t)) fail('This is possible 48 hours after the trade was accepted.', 409);
    release(db, t);
    db.prepare("UPDATE trades SET cancel_reason = 'no_show' WHERE id = ?").run(id);
    db.prepare('INSERT INTO messages (trade_id, sender_id, body, created) VALUES (?, ?, ?, ?)')
      .run(id, user.id, 'No-show reported. This trade was cancelled and held credits went back to their owners.', Date.now());
    return {};
  });
}

export function received(db, user, id) {
  return tx(db, () => {
    const t = getTrade(db, user, id);
    if (t.status !== 'accepted') fail('This trade is not waiting for a handoff.', 409);
    const column = t.proposer_id === user.id ? 'proposer_received' : 'recipient_received';
    // Remember when the first side confirmed, only to show a 48-hour note. It never completes or cancels anything.
    db.prepare(`UPDATE trades SET ${column} = 1, first_received_at = COALESCE(first_received_at, ?) WHERE id = ?`).run(Date.now(), id);
    const now = getTrade(db, user, id);
    if (now.proposer_received && now.recipient_received) complete(db, now);
    return {};
  });
}

// "On my way" / "I have arrived": a note for the other side only. It sends no location and does not confirm anything.
export const MEET_STATUSES = ['onway', 'arrived'];
export function setMeetStatus(db, user, id, body) {
  return tx(db, () => {
    const t = getTrade(db, user, id);
    if (t.status !== 'accepted') fail('This trade is not waiting for a handoff.', 409);
    const status = body?.status;
    if (!MEET_STATUSES.includes(status)) fail('Pick On my way or I have arrived.');
    const side = t.proposer_id === user.id ? 'proposer' : 'recipient';
    db.prepare(`UPDATE trades SET ${side}_status = ?, ${side}_status_at = ? WHERE id = ?`).run(status, Date.now(), id);
    return {};
  });
}

// One star rating per person per completed trade. Ratings are shown only as an average once there are 3 or more revealed ones.
export const RATE_NUDGE_MS = 7 * 864e5;
// Whole days left in the gentle 7-day rating window after completion; 0 once it has passed (rating still works), null if not completed.
export function rateDaysLeft(completed, now = Date.now()) {
  if (!completed) return null;
  return Math.max(0, Math.ceil((completed + RATE_NUDGE_MS - now) / 864e5));
}

export function rate(db, user, id, body) {
  return tx(db, () => {
    const t = getTrade(db, user, id);
    if (t.status !== 'completed') fail('You can rate a trade after it is completed.', 409);
    const stars = Number(body.stars);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) fail('Pick 1 to 5 stars.');
    if (db.prepare('SELECT 1 FROM ratings WHERE trade_id = ? AND rater_id = ?').get(id, user.id)) fail('You already rated this trade.', 409);
    db.prepare('INSERT INTO ratings (trade_id, rater_id, ratee_id, stars, created) VALUES (?, ?, ?, ?, ?)')
      .run(id, user.id, otherParty(t, user.id), stars, Date.now());
    return {};
  });
}

export const MIN_RATINGS_SHOWN = 3;
export const RATING_REVEAL_MS = 14 * 864e5;

// A rating counts (in averages and the spread) only once it is revealed: the other side has rated the same trade,
// or 14 days have passed since the trade completed. This stops retaliation ratings. `r` is the ratings table alias.
// The one parameter is the cutoff time: completed <= now - 14 days.
const REVEALED_SQL = `(EXISTS (SELECT 1 FROM ratings o WHERE o.trade_id = r.trade_id AND o.rater_id = r.ratee_id)
  OR EXISTS (SELECT 1 FROM trades tt WHERE tt.id = r.trade_id AND tt.completed IS NOT NULL AND tt.completed <= ?))`;
const revealCutoff = () => Date.now() - RATING_REVEAL_MS;

export function ratingCounted(db, tradeId, raterId) {
  return !!db.prepare(`SELECT 1 FROM ratings r WHERE r.trade_id = ? AND r.rater_id = ? AND ${REVEALED_SQL}`).get(tradeId, raterId, revealCutoff());
}

export function ratingOf(db, userId) {
  const r = db.prepare(`SELECT COUNT(*) n, AVG(stars) avg FROM ratings r WHERE r.ratee_id = ? AND ${REVEALED_SQL}`).get(userId, revealCutoff());
  return r.n >= MIN_RATINGS_SHOWN ? { average: Math.round(r.avg * 10) / 10, count: r.n } : null;
}

// Counts of 5 to 1 star ratings, only once there are 5 or more. Counts only, no names.
export function ratingSpread(db, userId) {
  const rows = db.prepare(`SELECT stars, COUNT(*) n FROM ratings r WHERE r.ratee_id = ? AND ${REVEALED_SQL} GROUP BY stars`).all(userId, revealCutoff());
  if (rows.reduce((a, r) => a + r.n, 0) < 5) return null;
  const out = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of rows) out[r.stars] = r.n;
  return out;
}

export const waitingDays = (created, now = Date.now()) => (Number.isFinite(created) && created > 0 ? Math.max(0, Math.floor((now - created) / 864e5)) : 0);

// Plain count of pending offers where it is this user's turn to answer. Used by the Trades tab.
export const waitingOnMe = (db, user) => (user ? db.prepare("SELECT COUNT(*) n FROM trades WHERE status = 'pending' AND turn_id = ?").get(user.id).n : 0);

export function trades(db, user) {
  expireStale(db);
  const name = (id) => {
    const u = db.prepare('SELECT first_name, last_initial FROM users WHERE id = ?').get(id);
    return `${u.first_name} ${u.last_initial}.`;
  };
  const title = (id) => getListing(db, id)?.title ?? null;
  // Just enough to draw the picture, even after the item is traded and no longer listed.
  const look = (id) => { const l = getListing(db, id); return l && { title: l.title, material: l.material, photo: l.photo, length: l.length, width: l.width, thickness: l.thickness, pounds: l.pounds }; };
  // Opening the list marks offers you received as seen. The proposer only ever gets a yes or no, never a time.
  db.prepare("UPDATE trades SET seen_by_recipient = 1 WHERE recipient_id = ? AND status = 'pending' AND seen_by_recipient = 0").run(user.id);
  return db.prepare('SELECT * FROM trades WHERE proposer_id = ? OR recipient_id = ? ORDER BY id DESC').all(user.id, user.id)
    .map(({ seen_by_recipient: seen, ...t }) => ({
      ...t,
      seenByOwner: t.status === 'pending' && t.proposer_id === user.id ? seen === 1 : null,
      canEdit: t.status === 'pending' && t.proposer_id === user.id && t.turn_id !== user.id && seen === 0,
      expires: t.status === 'pending' ? t.created + OFFER_TTL_MS : null,
      proposer: name(t.proposer_id),
      recipient: name(t.recipient_id),
      wantTitle: title(t.want_listing),
      giveTitle: title(t.give_listing),
      apart: t.status === 'accepted' ? apartBucket(getListing(db, t.want_listing), getListing(db, t.give_listing)) : null,
      wantLook: look(t.want_listing),
      giveLook: look(t.give_listing),
      unread: db.prepare('SELECT COUNT(*) n FROM messages WHERE trade_id = ? AND sender_id != ? AND id > COALESCE((SELECT last_id FROM trade_reads WHERE trade_id = ? AND user_id = ?), 0)').get(t.id, user.id, t.id, user.id).n,
      // Counts only, from 3 closed trades; shown on offers you received.
      proposerFollowThrough: t.status === 'pending' && t.recipient_id === user.id ? followThrough(db, t.proposer_id) : null,
      // Whole days a pending offer has waited; null once it is answered.
      waitingDays: t.status === 'pending' ? waitingDays(t.created) : null,
      myStatus: t.proposer_id === user.id ? t.proposer_status : t.recipient_status,
      theirStatus: t.proposer_id === user.id ? t.recipient_status : t.proposer_status,
      theirStatusAt: t.proposer_id === user.id ? t.recipient_status_at : t.proposer_status_at,
      quietSince: t.status === 'accepted' && Date.now() - lastActive(db, t) >= QUIET_MS ? lastActive(db, t) : null,
      ownerNoShowAt: t.status === 'accepted' && t.accepted_at && t.recipient_id === user.id ? ownerNoShowOpens(db, t) : null,
      extraDayGiven: t.status === 'accepted' && t.recipient_id === user.id ? extraDayAt(db, t) !== null : null,
      confirmDueAt: t.status === 'accepted' && t.first_received_at ? t.first_received_at + CONFIRM_WINDOW_MS : null,
      completedAt: t.completed ?? null,
      // Days left in the gentle 7-day rating prompt (0 = passed). Null unless completed and I have not rated.
      rateDaysLeft: t.status === 'completed' && !db.prepare('SELECT 1 FROM ratings WHERE trade_id = ? AND rater_id = ?').get(t.id, user.id) ? rateDaysLeft(t.completed) : null,
      // Report window: 48 hours after both sides confirmed. The report form itself never closes.
      reportUntil: t.status === 'completed' && t.completed ? t.completed + CONFIRM_WINDOW_MS : null,
      myRating: db.prepare('SELECT stars FROM ratings WHERE trade_id = ? AND rater_id = ?').get(t.id, user.id)?.stars ?? null,
      // True once my rating counts toward their average (they rated too, or 14 days passed). Their own rating is never sent.
      myRatingCounted: ratingCounted(db, t.id, user.id),
    }));
}

// Chat exists only after both sides accept.
export function messages(db, user, id) {
  const t = getTrade(db, user, id);
  if (!['accepted', 'completed', 'cancelled'].includes(t.status)) fail('Chat opens after both sides accept.', 403);
  const list = db.prepare('SELECT id, sender_id, body, created FROM messages WHERE trade_id = ? ORDER BY id').all(id);
  const readUpTo = (userId) => db.prepare('SELECT last_id FROM trade_reads WHERE trade_id = ? AND user_id = ?').get(id, userId)?.last_id ?? 0;
  // Only the viewer's own latest message can say "seen", and only whether the other side has opened the chat that far.
  const lastMine = list.findLast((m) => m.sender_id === user.id);
  const seen = lastMine && readUpTo(otherParty(t, user.id)) >= lastMine.id;
  // Opening the chat marks everything so far as read for this user only.
  if (list.length) {
    db.prepare('INSERT INTO trade_reads (trade_id, user_id, last_id) VALUES (?, ?, ?) ON CONFLICT (trade_id, user_id) DO UPDATE SET last_id = excluded.last_id')
      .run(id, user.id, list[list.length - 1].id);
  }
  return list.map((m) => (m === lastMine ? { ...m, seen: Boolean(seen) } : m));
}

// Fixed quick replies. Stored as a code, shown translated by the app; no free text.
export const QUICK_REPLIES = ['quick:spot', EXTRA_DAY_CODE];

export function sendMessage(db, user, id, body) {
  throttle(db, `message:${user.id}`, 60, 15 * 60 * 1000);
  const t = getTrade(db, user, id);
  if (t.status !== 'accepted') fail('Chat is open only while a trade is accepted.', 403);
  if (isBlocked(db, user.id, otherParty(t, user.id))) fail('Chat is blocked.', 403);
  let quick = null;
  if (body.quick !== undefined) {
    if (!QUICK_REPLIES.includes(`quick:${body.quick}`)) fail('Pick a quick reply.');
    quick = `quick:${body.quick}`;
    if (quick === EXTRA_DAY_CODE) {
      if (t.recipient_id !== user.id) fail('Only the owner of the listing can do this.', 403);
      if (t.proposer_received || t.recipient_received) fail('One side already confirmed the handoff. Report the trade so an admin can decide.', 409);
      if (!t.accepted_at || Date.now() < t.accepted_at + OWNER_NOSHOW_MS) fail('This is possible 48 hours after the trade was accepted.', 409);
      if (extraDayAt(db, t) !== null) fail('You already gave one more day.', 409);
    }
  } else if (QUICK_REPLIES.includes(String(body.body ?? '').trim())) fail('Pick a quick reply.');
  db.prepare('INSERT INTO messages (trade_id, sender_id, body, created) VALUES (?, ?, ?, ?)')
    .run(id, user.id, quick ?? text(body.body, 'Message', 500), Date.now());
  return {};
}
