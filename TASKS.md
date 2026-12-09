# SwapYard tasks

Deadline: Arbiter Hacks V1, Dec 20, 2026, 9:00pm PST. Add your own tasks at the top of "To do".

## To do
1. Translations: `i18n/keys.json` has new phrases that are missing from `public/lang/*.js` (12 languages). Add them with natural, short wording, keep placeholders like {0}, then run `node i18n/check.mjs es fr de pt zh ja ko vi ar hi ru tl` until every language is clean. Use subagents, one per few languages.
2. Look at every page in several languages, especially Arabic (right to left), Russian and German (long words), at phone and desktop width. Fix overflow and cut-off text. Add keys for any English text still showing.
3. Metric units: find any place that still shows inches, pounds or dollars when metric is on (admin screens, teacher wishlist, project cards, wanted ads, counter offer). Everything is stored in inches and pounds; only display and typing convert (see `lib` none, `public/ui.js` and `stored()` in `public/app.js`).
4. Location: check the sell page "Use my location for this item" flow, the nearest sort, distances in km and miles, and that wanted ads, project mode and matches respect the distance. Coordinates must never be sent to other people (a test covers `/listings`; extend it to every endpoint that returns listings).
5. Worldwide: teacher verification and the school list are US-focused. Make the teacher page explain this clearly, and accept `.edu`, `.ac.xx` and swot-listed domains. Do not invent school data.
6. Update README.md and SUBMISSION.md for judges: languages, location with permission, metric units, teacher wishlists, the sample photos' credits.
7. Update the privacy draft text so it matches what the app really stores (location, language, units, ratings, school requests).
8. Re-run an audit pass on phone width for every page after the language and location changes.

## Needs a person (agents skip these)
- Email service account, so verification codes are really sent.
- Native speakers to review the machine translations.
- Real photos for sample listings that still show drawings.
- Hosting account.
- Check the official hackathon rules, including AI-written code.
- Photos for the remaining sample listings and a real starter inventory (OUTREACH.md).
- Record the demo video.

## Done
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
