# SwapYard tasks

Deadline: Arbiter Hacks V1, Dec 20, 2026, 9:00pm PST. Add your own tasks at the top of "To do".

## To do
0. **TOP PRIORITY: payments.** The owner is building phases in this order together with Claude in a live session and pushes to `main` as each phase lands. Before starting a phase, merge `main` and check which phases are already done; only build the next one. Read `PAYMENTS.md` (owner decision: buy credits and cash out at the same $0.50 rate, with a visible 10% service fee at checkout). Build it in phases, one phase per run, with tests and `npm test` passing each time:
   - Phase 1: credit lots, spending order, cancel restore, 14-day hold, cashable calculation, ledger. No Stripe yet. Database migration for old databases.
   - Phase 2: buy credits through Stripe Checkout in test mode, signed idempotent webhook, wallet page (buy section, balances, history), demo-mode test credits.
   - Phase 3: cash-out through Stripe Connect Express (18+, minimum, hold), payouts table, demo-mode test cash-out, refunds and disputes.
   - Phase 4: item-page "Buy credits" link, all translations, docs, terms and privacy text, README and SUBMISSION updates.
   Test mode only. Never add real keys. Do not weaken any safety rule in `PAYMENTS.md`.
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
- Hosting account.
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
