// Credit lots: which credits came from real card purchases, and which of those can be cashed out.
// Everything here runs inside the caller's database transaction.
export const CREDIT_CENTS = 50; // one credit is worth 50 US cents, buying and cashing out
export const BUY_FEE_PERCENT = 10; // visible service fee added at checkout; cash-out has no fee
export const BUNDLES = [10, 25, 50, 100];
export const MIN_CASHOUT = 20;
export const HOLD_DAYS = 14;
export const CASHOUT_MIN_AGE = 18;
const DAY = 24 * 60 * 60 * 1000;

const sumLots = (db, userId) => db.prepare('SELECT COALESCE(SUM(amount_left), 0) n FROM credit_lots WHERE user_id = ?').get(userId).n;

// Free credits are what is left after the cash-backed lots. They can be spent, never cashed out.
export function freeCredits(db, userId) {
  const credits = db.prepare('SELECT credits FROM users WHERE id = ?').get(userId)?.credits ?? 0;
  return Math.max(0, credits - sumLots(db, userId));
}

// Spending order: free credits first, then bought lots, then earned lots (oldest first).
// Only reads and updates lots; the caller changes users.credits.
export function spend(db, userId, amount) {
  let need = Math.max(0, amount - freeCredits(db, userId));
  const used = [];
  const lots = db.prepare("SELECT id, amount_left FROM credit_lots WHERE user_id = ? AND amount_left > 0 ORDER BY CASE kind WHEN 'bought' THEN 0 ELSE 1 END, id").all(userId);
  for (const lot of lots) {
    if (need <= 0) break;
    const n = Math.min(need, lot.amount_left);
    db.prepare('UPDATE credit_lots SET amount_left = amount_left - ? WHERE id = ?').run(n, lot.id);
    used.push({ id: lot.id, n });
    need -= n;
  }
  if (need > 0) throw new Error('credit lots do not add up');
  return { lots: used, backed: used.reduce((sum, l) => sum + l.n, 0) };
}

// Puts spent amounts back on the same lots (a cancelled trade).
export function restore(db, lotsJson) {
  for (const { id, n } of JSON.parse(lotsJson || '[]')) db.prepare('UPDATE credit_lots SET amount_left = amount_left + ? WHERE id = ?').run(n, id);
}

// Cash-backed credits a seller earned. They wait HOLD_DAYS before they can be cashed out.
export function earn(db, userId, amount, now = Date.now()) {
  if (amount > 0) db.prepare("INSERT INTO credit_lots (user_id, kind, amount_left, release_at, created) VALUES (?, 'earned', ?, ?, ?)").run(userId, amount, now + HOLD_DAYS * DAY, now);
}

// Credits bought with a card: spendable now, never cashable themselves.
export function addBought(db, userId, amount, now = Date.now(), purchaseId = null) {
  db.prepare("INSERT INTO credit_lots (user_id, kind, amount_left, release_at, created, purchase_id) VALUES (?, 'bought', ?, ?, ?, ?)").run(userId, amount, now, now, purchaseId);
  db.prepare('UPDATE users SET credits = credits + ? WHERE id = ?').run(amount, userId);
}

export function balances(db, userId, now = Date.now()) {
  const row = (kind, extra = '') => db.prepare(`SELECT COALESCE(SUM(amount_left), 0) n, MIN(CASE WHEN release_at > ? THEN release_at END) next FROM credit_lots WHERE user_id = ? AND kind = ? ${extra}`).get(now, userId, kind);
  const credits = db.prepare('SELECT credits FROM users WHERE id = ?').get(userId)?.credits ?? 0;
  const bought = row('bought').n;
  const earned = row('earned');
  const ready = db.prepare("SELECT COALESCE(SUM(amount_left), 0) n FROM credit_lots WHERE user_id = ? AND kind = 'earned' AND release_at <= ?").get(userId, now).n;
  return { total: credits, free: Math.max(0, credits - bought - earned.n), bought, earnedWaiting: earned.n - ready, nextRelease: earned.next ?? null, cashable: ready };
}

// Takes credits out of released earned lots for a cash-out. Returns the lots used, or null if there are not enough.
export function takeCashable(db, userId, amount, now = Date.now()) {
  let need = amount;
  const lots = db.prepare("SELECT id, amount_left FROM credit_lots WHERE user_id = ? AND kind = 'earned' AND release_at <= ? AND amount_left > 0 ORDER BY id").all(userId, now);
  if (lots.reduce((s, l) => s + l.amount_left, 0) < amount) return null;
  const used = [];
  for (const lot of lots) {
    if (need <= 0) break;
    const n = Math.min(need, lot.amount_left);
    db.prepare('UPDATE credit_lots SET amount_left = amount_left - ? WHERE id = ?').run(n, lot.id);
    used.push({ id: lot.id, n });
    need -= n;
  }
  const taken = db.prepare('UPDATE users SET credits = credits - ? WHERE id = ? AND credits >= ?').run(amount, userId, amount);
  return taken.changes > 0 ? used : null;
}
