// Buying credits through Stripe Checkout (hosted page, so no card number ever reaches this server).
// Test mode only: a key that does not start with sk_test_ is refused. Keys come from the environment.
import crypto from 'node:crypto';
import { fail, throttle } from './security.js';
import { tx } from './db.js';
import { BUNDLES, CREDIT_CENTS, BUY_FEE_PERCENT, addBought, balances } from './credits.js';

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

let stripe = async (method, path, params) => {
  if (!paymentsConfigured()) fail('Card payments are not switched on yet.', 503);
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${secretKey()}`, 'Content-Type': 'application/x-www-form-urlencoded' },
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
    history: db.prepare('SELECT kind, credits, cents, currency, created FROM credit_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 20').all(user.id),
    age,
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
