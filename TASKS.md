# SwapYard tasks

Deadline: Arbiter Hacks V1, Dec 20, 2026, 9:00pm PST. Add your own tasks at the top of "To do".

## To do
0. HOSTING (top priority, owner decision Dec 10): the site goes live as `swapyard-app.netlify.app` (pages on Netlify) with the Node server on Render (persistent disk), Netlify passing `/api/*` through. The owner does the accounts; see DEPLOY.md. Code work for the agent, on `agent/next` as usual:
   a. Add `public/_redirects` with one line: `/api/*  https://SWAPYARD-API-HOST/api/:splat  200`. Leave the placeholder `SWAPYARD-API-HOST` exactly as written; the owner fills it in after Render gives an address. Add a test that the file exists and has that line shape.
   b. Add `public/_headers` so Netlify sends the same security headers the server sends (copy the Content-Security-Policy, X-Content-Type-Options and Referrer-Policy values from `lib/app.js` exactly). Keep the server's static allowlist unchanged; `_redirects` and `_headers` must not be served by the Node server.
   c. Add `render.yaml` (Render blueprint): web service, runtime node, build command none or `echo ok`, start `node server.js`, a 1 GB disk mounted at `/var/data`, env `HOST=0.0.0.0`, `SECURE_COOKIES=1`, `DB_PATH=/var/data/market.db`, `NODE_VERSION=24`, and `GMAIL_USER` / `GMAIL_APP_PASSWORD` as `sync: false` (values typed by the owner in Render, never in the repo). No Stripe keys.
   d. Add a `SAMPLE_DATA=1` setting in `server.js` that loads the sample people, listings, photos and places in normal (non-demo) mode, using the same rules as demo mode (only into a database with no users, remembered in `meta`). Sample accounts must not be able to sign in on a public site: give them unusable password hashes when SAMPLE_DATA is used outside demo mode. Demo mode stays 127.0.0.1-only and keeps showing codes on screen; never let DEMO=1 bind publicly. Add tests.
   e. Confirm every `throttle()` key is per email or per user, never per IP (behind Netlify every visitor shares an address). Today they are; add a short comment in `lib/security.js` saying so and keep it that way.
   f. Add `GET /api/health` returning `{ ok: true }` (public, no data) for Render's health check.
   g. Make sure nothing breaks when the page and API are on the same origin through the proxy (cookies are `SameSite=Strict; Secure`, the `x-where` header must pass through). Write down in DEPLOY.md anything you could not test without the real hosts.
   Do not add real keys, change payments, or touch the owner-only rules. `npm test` must pass.
0. Payments: phases 1 to 4 are built and pushed by the owner session (credit lots, Stripe Checkout in test mode, signed webhook, wallet page, Connect cash-out, demo buttons). Remaining for the agent: review `lib/credits.js`, `lib/payments.js` and their tests for bugs and edge cases (races, rounding, refunds after cash-out, deleted accounts), keep `PAYMENTS.md` accurate, and check the wallet page at phone width and in other languages. Never add real keys or weaken a safety rule in `PAYMENTS.md`.
1. Translations: all 440 phrases are done in 12 languages. When you add new on-screen English text, add it to `i18n/keys.json` and to every `public/lang/*.js`, then run `node i18n/check.mjs es fr de pt zh ja ko vi ar hi ru tl`.
2. Look at every page in several languages, especially Arabic (right to left), Russian and German (long words), at phone and desktop width. Fix overflow and cut-off text. Add keys for any English text still showing.
3. Metric units: find any place that still shows inches, pounds or dollars when metric is on (admin screens, teacher wishlist, project cards, wanted ads, counter offer). Everything is stored in inches and pounds; only display and typing convert (see `lib` none, `public/ui.js` and `stored()` in `public/app.js`).
4. Location now comes from the device automatically (no typed area, `startLocation()` in `public/app.js`). Check the sell page note, the nearest sort, distances in km and miles, and that wanted ads, project mode and matches respect the distance. Coordinates must never be sent to other people (a test covers `/listings`; extend it to every endpoint that returns listings).
5. Worldwide: teacher verification and the school list are US-focused. Make the teacher page explain this clearly, and accept `.edu`, `.ac.xx` and swot-listed domains. Do not invent school data.
6. Update the privacy draft text so it matches what the app really stores (location, language, units, ratings, school requests).
7. Re-run an audit pass on phone width for every page after the language and location changes.

## Needs a person (agents skip these)
- Email service account, so verification codes are really sent.
- Native speakers to review the machine translations.
- Real photos for sample listings that still show drawings.
- Hosting accounts (Netlify and Render) and the domain: owner follows DEPLOY.md.
- Check the official hackathon rules, including AI-written code.
- Photos for the remaining sample listings and a real starter inventory (OUTREACH.md).
- Record the demo video (script in SUBMISSION.md).
- Read README.md and SUBMISSION.md once and confirm every claim matches what you see in the app.

## Done
- README.md and SUBMISSION.md rewritten for judges (theme paragraph, how it works, safety, 12 languages, location, units, run steps, data credits, known limits, 3 minute demo script). Written from reading the code; docs only, not run or viewed rendered, `npm test` not re-run for this change.
- Demo data: 6 extra sample listings (seedDemoExtras, demo server only, marked "Sample listing"); all four project presets now find every piece for each of the 4 demo accounts. Test added.
- Layout check (partial): at 375px and 1280px, no page scrolls sideways and the footer clears the phone bar, checked in headless Chromium with an overflow script; admin and project pages viewed as screenshots. Counter, report, teacher approval screens were not exercised with live data. Task not fully done: needs a person's eyes on real phones.
- Ratings: after a completed trade each side can give 1 to 5 stars once; a trader's average shows on their listing only after 3 ratings. Test added; not viewed in a browser.
- README judges section and SUBMISSION.md (description, limits, demo video script for the owner to record). Not viewed rendered.
- Draft privacy policy and terms pages (#/privacy, #/terms), labelled drafts needing adult review, linked from footer. Not viewed in a browser.
- Password reset: Forgot password on the sign-in page; 6-digit code (15 min, 5 tries) printed in the server log, shown on screen in demo mode only. Same reply whether or not the email exists; reset signs out all sessions. Test added; not viewed in a browser.
- Unblock button: blocked people are listed on My listings with an Unblock button. Test added; not viewed in a browser.
- Phone bottom bar: tabs keep a readable width and the bar scrolls sideways; current tab scrolls into view. (Not checked in a browser.)
- Project mode: one large board can supply several pieces (area estimate, not a cutting layout). Test added; not viewed in a browser.
- Account deletion: password-confirmed button on My listings; refused while a trade is accepted; removes name, listings, wanted ads, blocks and sessions, credits are lost. Test added; not viewed in a browser.
