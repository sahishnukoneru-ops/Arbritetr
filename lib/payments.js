// Buying credits through Stripe Checkout (hosted page, so no card number ever reaches this server).
// Test mode only: a key that does not start with sk_test_ is refused. Keys come from the environment.
import crypto from 'node:crypto';
import { fail, throttle } from './security.js';
import { tx } from './db.js';
import { BUNDLES, CREDIT_CENTS, BUY_FEE_PERCENT, MIN_CASHOUT, CASHOUT_MIN_AGE, addBought, balances, takeCashable, restore } from './credits.js';
import { ageOn } from './security.js';

const secretKey = () => process.env.STRIPE_SECRET_KEY ?? '';
export const paymentsConfigured = () => /^sk_test_/.test(secretKey());

// Flattens {a: {b: 1}, c: [{d: 2}]} into a[b]=1&c[0][d]=2, the form Stripe expects.
export function encodeForm(value, prefix = '', out = []) {
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) encodeForm(v, prefix ? `${prefix}[${k}]` : k, out);
  } else if (value !== undefined && value !== null) {
    out.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(value)}`);
  }
  return out;
}

let stripe = async (method, path, params, options = {}) => {
  if (!paymentsConfigured()) fail('Card payments are not switched on yet.', 503);
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${secretKey()}`, 'Content-Type': 'application/x-www-form-urlencoded', ...(options.idempotencyKey && { 'Idempotency-Key': options.idempotencyKey }) },
    body: method === 'GET' ? undefined : encodeForm(params).join('&'),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Stripe answered ${res.status}: ${data?.error?.message ?? 'error'}`);
  return data;
};
// Tests swap in a fake so nothing real is called.
export const setStripe = (fn) => { const old = stripe; stripe = fn; return old; };
export const callStripe = (...args) => stripe(...args);

export const priceOf = (credits) => {
  const base = credits * CREDIT_CENTS;
  const fee = Math.round((base * BUY_FEE_PERCENT) / 100);
  return { credits, baseCents: base, feeCents: fee, totalCents: base + fee };
};

export function walletInfo(db, user, { demo }) {
  const age = db.prepare('SELECT dob FROM users WHERE id = ?').get(user.id)?.dob;
  return {
    ...balances(db, user.id),
    rate: { creditCents: CREDIT_CENTS, feePercent: BUY_FEE_PERCENT },
    bundles: BUNDLES.map(priceOf),
    cardsOn: paymentsConfigured(),
    demo,
    pending: db.prepare("SELECT amount_left credits, release_at releaseAt FROM credit_lots WHERE user_id = ? AND kind = 'earned' AND amount_left > 0 AND release_at > ? ORDER BY release_at, id").all(user.id, Date.now()),
    history: db.prepare('SELECT kind, credits, cents, currency, created FROM credit_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 20').all(user.id),
    cashout: {
      minCredits: MIN_CASHOUT,
      minAge: CASHOUT_MIN_AGE,
      adult: age ? ageOn(age) >= CASHOUT_MIN_AGE : false,
      blocked: !!db.prepare('SELECT cashout_blocked FROM users WHERE id = ?').get(user.id)?.cashout_blocked,
      connected: !!db.prepare('SELECT stripe_account FROM users WHERE id = ?').get(user.id)?.stripe_account,
    },
  };
}

export async function createCheckout(db, user, body) {
  const credits = Number(body.credits);
  if (!BUNDLES.includes(credits)) fail('Pick one of the credit bundles.');
  if (!paymentsConfigured()) fail('Card payments are not switched on yet.', 503);
  throttle(db, `checkout:${user.id}`, 10, 60 * 60 * 1000);
  const price = priceOf(credits);
  const base = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
  const session = await stripe('POST', 'checkout/sessions', {
    mode: 'payment',
    line_items: [
      { quantity: 1, price_data: { currency: 'usd', unit_amount: price.baseCents, product_data: { name: `${credits} SwapYard credits` } } },
      { quantity: 1, price_data: { currency: 'usd', unit_amount: price.feeCents, product_data: { name: `Service fee (${BUY_FEE_PERCENT}%)` } } },
    ],
    adaptive_pricing: { enabled: 'true' },
    client_reference_id: String(user.id),
    metadata: { user_id: String(user.id), credits: String(credits) },
    success_url: `${base}/#/wallet`,
    cancel_url: `${base}/#/wallet`,
  });
  db.prepare("INSERT INTO purchases (session_id, user_id, credits, cents, status, created) VALUES (?, ?, ?, ?, 'pending', ?)")
    .run(session.id, user.id, credits, price.totalCents, Date.now());
  return { url: session.url };
}

// Stripe signs every webhook: t=timestamp,v1=HMAC-SHA256(secret, `${t}.${rawBody}`).
export function verifySignature(raw, header, secret, now = Date.now()) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(String(header).split(',').map((p) => p.split('=')));
  const timestamp = Number(parts.t);
  if (!timestamp || Math.abs(now / 1000 - timestamp) > 300) return false;
  const expected = crypto.createHmac('sha256', secret).update(`${parts.t}.${raw}`).digest('hex');
  const given = String(parts.v1 ?? '');
  return given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export function handleWebhook(db, raw, header) {
  if (!verifySignature(raw, header, process.env.STRIPE_WEBHOOK_SECRET)) fail('Bad signature.', 400);
  let event;
  try { event = JSON.parse(raw); } catch { fail('Bad JSON.', 400); }
  const object = event?.data?.object ?? {};
  return tx(db, () => {
    if (db.prepare('SELECT 1 FROM stripe_events WHERE id = ?').get(event.id)) return { duplicate: true };
    db.prepare('INSERT INTO stripe_events (id, type, created) VALUES (?, ?, ?)').run(event.id, event.type, Date.now());
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type) && object.payment_status === 'paid') {
      const purchase = db.prepare("SELECT * FROM purchases WHERE session_id = ? AND status = 'pending'").get(object.id);
      // Trust our own record of what was bought, never the numbers in the event.
      if (purchase && String(purchase.user_id) === object.metadata?.user_id && String(purchase.credits) === object.metadata?.credits) {
        db.prepare("UPDATE purchases SET status = 'paid', payment_intent = ?, currency = ? WHERE session_id = ?").run(object.payment_intent ?? null, object.currency ?? null, object.id);
        addBought(db, purchase.user_id, purchase.credits, Date.now(), purchase.session_id);
        db.prepare("INSERT INTO credit_ledger (user_id, kind, credits, cents, currency, ref, created) VALUES (?, 'purchase', ?, ?, ?, ?, ?)")
          .run(purchase.user_id, purchase.credits, purchase.cents, object.currency ?? 'usd', object.id, Date.now());
      }
    }
    if (['charge.refunded', 'charge.dispute.created'].includes(event.type)) {
      reverse(db, object.payment_intent, event.type);
    }
    return {};
  });
}

// A refund or dispute takes back the credits that purchase made. If some were already spent, cash-out is blocked for that person.
function reverse(db, paymentIntent, why) {
  const purchase = paymentIntent && db.prepare("SELECT * FROM purchases WHERE payment_intent = ? AND status = 'paid'").get(paymentIntent);
  if (!purchase) return;
  const lot = db.prepare('SELECT id, amount_left FROM credit_lots WHERE purchase_id = ?').get(purchase.session_id);
  const back = Math.min(lot?.amount_left ?? 0, purchase.credits);
  if (lot && back) {
    db.prepare('UPDATE credit_lots SET amount_left = amount_left - ? WHERE id = ?').run(back, lot.id);
    db.prepare('UPDATE users SET credits = MAX(0, credits - ?) WHERE id = ?').run(back, purchase.user_id);
  }
  if (back < purchase.credits) db.prepare('UPDATE users SET cashout_blocked = 1 WHERE id = ?').run(purchase.user_id);
  db.prepare("UPDATE purchases SET status = 'reversed' WHERE session_id = ?").run(purchase.session_id);
  db.prepare("INSERT INTO credit_ledger (user_id, kind, credits, cents, ref, created) VALUES (?, ?, ?, 0, ?, ?)")
    .run(purchase.user_id, why === 'charge.refunded' ? 'refund' : 'dispute', -back, purchase.session_id, Date.now());
}

// Demo mode only: credits without any money, clearly labelled, for the demo video.
export function demoBuy(db, user, body, { demo }) {
  if (!demo) fail('Not found.', 404);
  const credits = Number(body.credits);
  if (!BUNDLES.includes(credits)) fail('Pick one of the credit bundles.');
  return tx(db, () => {
    addBought(db, user.id, credits);
    db.prepare("INSERT INTO credit_ledger (user_id, kind, credits, cents, ref, created) VALUES (?, 'demo purchase', ?, 0, 'demo', ?)").run(user.id, credits, Date.now());
    return {};
  });
}

// ---------- cash-out ----------

function requireCashoutPerson(db, user) {
  const row = db.prepare('SELECT dob, email, stripe_account, cashout_blocked FROM users WHERE id = ?').get(user.id);
  if (ageOn(row.dob) < CASHOUT_MIN_AGE) fail(`Cashing out is for people ${CASHOUT_MIN_AGE} or older.`, 403);
  if (row.cashout_blocked) fail('Cash-out is paused for your account. Contact an admin.', 403);
  return row;
}

// Sends the person to Stripe to set up where their money goes. Stripe checks their identity, not us.
export async function startConnect(db, user) {
  const row = requireCashoutPerson(db, user);
  if (!paymentsConfigured()) fail('Card payments are not switched on yet.', 503);
  throttle(db, `connect:${user.id}`, 10, 60 * 60 * 1000);
  let account = row.stripe_account;
  if (!account) {
    const made = await stripe('POST', 'accounts', { type: 'express', email: row.email, business_type: 'individual', capabilities: { transfers: { requested: 'true' } }, metadata: { user_id: String(user.id) } });
    account = made.id;
    db.prepare('UPDATE users SET stripe_account = ? WHERE id = ?').run(account, user.id);
  }
  const base = process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 3000}`;
  const link = await stripe('POST', 'account_links', { account, type: 'account_onboarding', refresh_url: `${base}/#/wallet`, return_url: `${base}/#/wallet` });
  return { url: link.url };
}

// Cash-out: the credits are taken first (inside one transaction), then Stripe is asked to move the money.
// If Stripe says no, the same credits go back to the same lots.
export async function cashOut(db, user, body, { demo }) {
  const credits = Number(body.credits);
  if (!Number.isInteger(credits) || credits < MIN_CASHOUT) fail(`The minimum cash-out is ${MIN_CASHOUT} credits.`);
  const row = requireCashoutPerson(db, user);
  throttle(db, `cashout:${user.id}`, 5, 60 * 60 * 1000);
  const real = !demo;
  if (real && !paymentsConfigured()) fail('Card payments are not switched on yet.', 503);
  if (real) {
    if (!row.stripe_account) fail('Set up payouts first.', 409);
    const account = await stripe('GET', `accounts/${row.stripe_account}`);
    if (!account.payouts_enabled || !account.details_submitted) fail('Finish setting up payouts with Stripe first.', 409);
  }
  const cents = credits * CREDIT_CENTS;
  const reserved = tx(db, () => {
    const lots = takeCashable(db, user.id, credits);
    if (!lots) fail('You do not have that many credits ready to cash out.', 409);
    const r = db.prepare("INSERT INTO payouts (user_id, credits, cents, status, lots_used, created) VALUES (?, ?, ?, 'sending', ?, ?)").run(user.id, credits, cents, JSON.stringify(lots), Date.now());
    return Number(r.lastInsertRowid);
  });
  let transfer;
  try {
    transfer = real
      ? await stripe('POST', 'transfers', { amount: cents, currency: 'usd', destination: row.stripe_account, metadata: { user_id: String(user.id), payout_id: String(reserved) } }, { idempotencyKey: `payout-${reserved}` })
      : { id: 'demo' };
  } catch (e) {
    tx(db, () => {
      const p = db.prepare('SELECT lots_used FROM payouts WHERE id = ?').get(reserved);
      restore(db, p.lots_used);
      db.prepare('UPDATE users SET credits = credits + ? WHERE id = ?').run(credits, user.id);
      db.prepare("UPDATE payouts SET status = 'failed' WHERE id = ?").run(reserved);
    });
    if (e.status) throw e;
    console.error(`Payout ${reserved} failed: ${e.message}`);
    fail('The payout did not go through. Your credits are back.', 502);
  }
  // The money has moved. A database error here must never give the credits back, or they could be cashed out twice.
  tx(db, () => {
    db.prepare("UPDATE payouts SET status = ?, stripe_transfer = ? WHERE id = ?").run(real ? 'paid' : 'demo paid', transfer.id, reserved);
    db.prepare("INSERT INTO credit_ledger (user_id, kind, credits, cents, currency, ref, created) VALUES (?, ?, ?, ?, 'usd', ?, ?)").run(user.id, real ? 'payout' : 'demo payout', -credits, cents, transfer.id, Date.now());
  });
  return { cents };
}
