# SwapYard tasks

Deadline: Arbiter Hacks V1, Dec 20, 2026, 9:00pm PST. Add your own tasks at the top of "To do".

## To do
0. HOSTING: done by the owner session on Dec 10 (see Done). Do not redo it. Only remaining code step: the owner session replaces `SWAPYARD-API-HOST` in `public/_redirects` once Render gives an address. Leave that file alone.
1. Translations: all 440 phrases are done in 12 languages. When you add new on-screen English text, add it to `i18n/keys.json` and to every `public/lang/*.js`, then run `node i18n/check.mjs es fr de pt zh ja ko vi ar hi ru tl`.
2. Look at every page in several languages, especially Arabic (right to left), Russian and German (long words), at phone and desktop width. Fix overflow and cut-off text. Add keys for any English text still showing.
3. Metric units: find any place that still shows inches, pounds or dollars when metric is on (admin screens, teacher wishlist, project cards, wanted ads, counter offer). Everything is stored in inches and pounds; only display and typing convert (see `lib` none, `public/ui.js` and `stored()` in `public/app.js`).
4. Location now comes from the device automatically (no typed area, `startLocation()` in `public/app.js`). Check the sell page note, the nearest sort, distances in km and miles, and that wanted ads, project mode and matches respect the distance. Coordinates must never be sent to other people (a test covers `/listings`; extend it to every endpoint that returns listings).
5. Worldwide: teacher verification and the school list are US-focused. Make the teacher page explain this clearly, and accept `.edu`, `.ac.xx` and swot-listed domains. Do not invent school data.
6. Update the privacy draft text so it matches what the app really stores (location, language, units, ratings, school requests).
7. Re-run an audit pass on phone width for every page after the language and location changes.

## Ideas (researchers add, developers build from the top)
- Item page photos: swipe between photos on phones, arrow keys on desktop, and tap the big photo to open a full-screen view with a close button (public/app.js itemPage, public/style.css). Helps buyers inspect the item.
- Listing cards: small "1/3" photo-count badge when a listing has more than one photo (cards in public/app.js, needs photo count from lib/market.js listings()). Tells people there is more to see.
- Sell page: drag to reorder photos and a live preview of the listing card as you type (public/app.js sellPage uploader). Fewer bad listings.
- Search: suggestions under the search box from listing titles and industry items, keyboard-selectable (public/app.js, public/ui.js). Faster finding.
- Saved items: heart button on cards and item page, "Saved" list under My listings (new table in lib/db.js, routes in lib/app.js, test). Lets people come back to a piece.
- Trade page: a clear step tracker (Offer, Accepted, Meet, Both confirmed) with the current step highlighted (public/app.js tradesPage). Trust and clarity.
- Trader profile page: first name, member since, completed trades, rating, open listings (route + page; never email, date of birth or location). Trust.
- Empty states with one clear next action and a friendly line on every list page (home with filters, wanted, trades, teachers, mine).
- Home page: "Recently traded" strip and the impact numbers near the top, so first-time visitors see it works (impact data already exists).
- Accessibility pass: visible focus rings everywhere, every icon button labelled, colour contrast at least 4.5:1, reduced-motion respected by every animation in public/motion.js.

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
- Hosting code (owner session, Dec 10): `public/_redirects` (placeholder host), `public/_headers` (same security headers as the server), `netlify.toml` (publish `public`), `render.yaml` (starter plan, 1 GB disk at /var/data, secrets typed in Render), `SAMPLE_DATA=1` via `seedSamples()` with sample accounts locked on a public site, `GET /api/health`, throttle keys documented as per email/user. Test added; smoke-run locally. Not yet run on real Netlify or Render.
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
