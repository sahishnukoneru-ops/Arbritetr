# Buying and cashing out credits (owner decision, Dec 2026)

The owner wants real money to work like this. Build it in **Stripe test mode only**. Never add a real key, never move real money.

## The idea
- A person with nothing to trade can **buy credits** with their own currency and use them on a seller's item.
- The seller receives the credits. When they have enough, they can **cash out** to a bank account.
- **Buying and cashing out use the same rate: 1 credit = $0.50 USD, both ways.** No hidden spread (the owner calls a spread a scam).
- The platform earns from one **visible 10% service fee added at checkout**. Cash-out has **no fee** (Stripe's own costs are the platform's).

All of these live in one config object (`lib/payments.js`) so the owner can change them:
`CREDIT_CENTS = 50`, `BUY_FEE_PERCENT = 10`, `BUNDLES = [10, 25, 50, 100]`, `MIN_CASHOUT = 20`, `HOLD_DAYS = 14`, `CASHOUT_MIN_AGE = 18`.

## Safety rules (must hold, with tests)
1. **Only credits that came from a real card purchase can be cashed out.** Free credits (the 5 starting credits, teacher-gift rewards) can be spent but never cashed out. Otherwise fake accounts could drain the platform.
2. **Earned credits wait 14 days** before they can be cashed out (card disputes).
3. **Cash-out is for 18 and older only**, through **Stripe Connect Express** (Stripe checks identity). 16 and 17-year-olds can trade and buy but not cash out.
4. **No card numbers ever touch the server.** Use Stripe **Checkout** (hosted page). Webhooks verify the `Stripe-Signature` header (HMAC-SHA256 of `t.rawBody` with `STRIPE_WEBHOOK_SECRET`, 5 minute tolerance, constant-time compare) and are **idempotent** (store the event or session id).
5. A refund or dispute reverses the credits that purchase created if they are unspent; if spent, block that person's cash-out and tell the admin.
6. Credits still cannot be sent to someone without an item (existing rule) and the weekly pair cap still applies.
7. Everything about money is logged in a ledger table so the owner can audit it.

## Accounting model: lots
Free credits are `users.credits` minus the sum of cash-backed lots. Cash-backed credits live in `credit_lots(id, user_id, kind 'bought'|'earned', amount_left, release_at, created)`.
- **Buy:** a webhook for a paid Checkout session adds `credits` to `users.credits` and creates a `bought` lot (`release_at` = now; bought lots are spendable but **not cashable**).
- **Spend** (trade accept): take free credits first, then `bought` lots (oldest first), then `earned` lots (oldest first). Store on the trade exactly which lots and amounts were used (`trades.lots_used` JSON) and the `backed` total.
- **Cancel / release:** give the credits back and put the amounts back on the same lots.
- **Complete:** the payee gets all credits; the cash-backed part becomes a new `earned` lot with `release_at = now + 14 days`.
- **Cashable now** = sum of `earned` lot `amount_left` where `release_at <= now`, never more than `users.credits`.
- **Cash-out:** consume released earned lots oldest first, reduce `users.credits`, create a Stripe **Transfer** to the person's connected account for `credits * 50` cents in USD, record it in `payouts(id, user_id, credits, cents, status, stripe_transfer, created)`. If Stripe fails, roll everything back.
- All of this inside one database transaction.

## Server
- `lib/payments.js`: config, lot helpers, `createCheckout`, `handleWebhook`, `startConnect` (create an Express account, then an account link), `cashOut`. Use `fetch` to `https://api.stripe.com/v1/...` with the secret key from the environment (form-encoded). Make the Stripe caller replaceable for tests (like `setMailer` in `lib/mail.js`).
- Routes (signed in unless noted): `GET /api/wallet`, `POST /api/wallet/checkout {credits}`, `POST /api/stripe/webhook` (public, raw body, signature checked, small body limit), `POST /api/wallet/connect`, `POST /api/wallet/cashout {credits}`.
- Env: `STRIPE_SECRET_KEY` (must start with `sk_test_` in this build; refuse to start payments otherwise), `STRIPE_WEBHOOK_SECRET`, `PUBLIC_URL` (for return links). Read from `.env`, which is never committed.
- Currency: charge in **USD** and turn on Stripe **adaptive pricing** in the Checkout Session so the buyer sees their local currency (`adaptive_pricing[enabled]=true`). Say so on the wallet page.
- Rate limits on checkout and cash-out per user.

## Page
- Wallet page `#/wallet` (link it from the credits chip in the header): balance split into "free", "from purchases", "earned, waiting" (with the date), "can cash out now"; buy buttons for each bundle showing credits, price, the 10% fee and the total; a cash-out section (18+ only, minimum, "Set up payouts" button, amount, confirm); a history list (purchases, payouts).
- Plain wording about what cannot be cashed out and why. No dark patterns.
- Item page: when someone does not have enough credits, show "Buy credits" next to the credit option.
- **Demo mode only** (`DEMO=1`): "Add test credits (demo)" and "Test cash-out (demo)" buttons that use the same lots code but no Stripe, clearly labelled DEMO, so the demo video can show the flow. These routes must not exist when demo is off.

## Also
- Update terms, privacy, README, SUBMISSION.md, and replace every place that says credits cannot be bought (UI footer text, `AGENTS.md`, legal pages, `lib/security.js` messages if any). New wording: "Credits can be bought at $0.50 each and cashed out at $0.50 each. Only credits from real purchases can be cashed out."
- Add every new on-screen phrase to `i18n/keys.json` and all 12 `public/lang/*.js`; run `node i18n/check.mjs es fr de pt zh ja ko vi ar hi ru tl`.
- Tests for every safety rule above, including: free credits never cashable, hold respected, 17-year-old refused, webhook bad signature refused, webhook replayed twice credits once, cancel restores lots, cash-out failure rolls back, demo routes absent when demo is off.

## Needs a person (do not try)
- Create the Stripe account, enable Connect and adaptive pricing, put the test keys in `.env`, set the webhook endpoint (needs a public address, so after hosting).
- An adult or lawyer must review money handling, taxes and seller reporting before real money moves.
