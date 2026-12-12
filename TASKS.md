# SwapYard tasks

Deadline: Arbiter Hacks V1, Dec 20, 2026, 9:00pm PST. Add your own tasks at the top of "To do".

## To do
0. HOSTING: done by the owner session on Dec 10 (see Done). Do not redo it. Only remaining code step: the owner session replaces `SWAPYARD-API-HOST` in `public/_redirects` once Render gives an address. Leave that file alone.
1. Translations: all 440 phrases are done in 12 languages. When you add new on-screen English text, add it to `i18n/keys.json` and to every `public/lang/*.js`, then run `node i18n/check.mjs es fr de pt zh ja ko vi ar hi ru tl`.
2. Look at every page in several languages, especially Arabic (right to left), Russian and German (long words), at phone and desktop width. Fix overflow and cut-off text. Add keys for any English text still showing.
4. Location now comes from the device automatically (no typed area, `startLocation()` in `public/app.js`). Check the sell page note, the nearest sort, distances in km and miles, and that wanted ads, project mode and matches respect the distance. Still unchecked: the sell page note and km/miles display in a browser. (Server side is covered by tests: no endpoint leaks coordinates, matches and project respect distance.)
7. Re-run an audit pass on phone width for every page after the language and location changes.

## Ideas (researchers add, developers build from the top)
- Header: viewer's own Saved count linking to Saved items (public/app.js header). Quick way back to considered items.
- Home and trader page: "Has photo" quick chip beside the sort buttons (public/app.js). Narrows long lists on a phone.
- Trade page: "Share trade status" button copies a neutral line (spot, date, items, accepted), no phone or address (public/app.js tradesPage, 1-2 keys). Lets a trader tell a friend where they will be.
- Item page: "Ask for another photo" preset chat message on single-photo listings plus a muted "1 photo" tag on the card (public/app.js listingCard, itemPage; QUICK_MESSAGES in lib/market.js). Buyers ask without typing.
- Offer page: "Their recent swaps" line on the owner mini-profile, e.g. count and last date, hidden under 1 trade (lib/market.js profile, public/app.js offerPage). Shows whether the other side is active.
- Home: "Within walking distance" quick chip (2 km / 1 mile) using existing device location, hidden when location is unknown (public/app.js home). Short handoffs to a public spot.
- Chat: banner above a message that asks to move off-app or send codes (public/app.js chat render, keyword list in lib). Main scam signs.
- Follow a trader: "Follow" on trader/item page and a "New from people you follow" row on Home, private list, open listings only (lib/market.js, public/app.js). Brings traders back for new spare materials.
- Away mode: toggle on My listings that hides your open listings and shows "Away" on your profile; open trades unaffected (lib/market.js, public/app.js minePage). Stops offers you cannot answer.
- After a completed trade, 3 preset thanks chips (Easy handoff, Item as described, Great swapping) shown as counts on the trader page, no free text (lib/market.js, public/app.js). Positive cue beside star ratings.
- Own listings: "Still available?" renew-or-close prompt after 30 days idle, hide from Home until renewed (lib/market.js, public/app.js minePage). Fewer dead listings.
- Trader page: "Usually meets at" line from the most-used public spots in completed trades, spot names only, hidden under 2 trades (lib/market.js, public/app.js).
- Photo viewer: double-tap/pinch zoom (public/app.js viewer, public/style.css). Lets a trader judge detail before meeting.
- Trade page: "Save a record of the listing" snapshot of title, photos, size and condition at acceptance (lib/market.js, public/app.js tradesPage). Proof of what was agreed.
- Item page: dismissible "How trading works in 3 steps" strip, dismissal in localStorage with try/catch (public/app.js itemPage). Fewer abandoned first trades.
- New-account empty Trades and Wanted pages: 3-card "Start here" with one action each (public/app.js tradesPage, wantedPage).
- Wallet: "Credits timeline" of purchases and 14-day pending earnings with release dates, per PAYMENTS.md (public/app.js walletPage).
- Offer page: "Swap value balance" bar comparing credits on both sides with a gentle "This looks uneven" nudge, never blocking (public/app.js offerPage, public/style.css). Credits only.
- Trade page: "Propose a different public spot" with 3 presets from the existing meeting-spot list; other side must accept (public/app.js tradesPage, lib/market.js).
- Home cards: "Wanted by others" chip when a wanted ad matches the item, from existing `matches` data (public/app.js listingCard).
- Sell page: pickup-note preset chips (bring a bag, heavy item, fits in a car) shown on card and item page (public/app.js, lib/market.js).
- Trades: "Offer history" collapsible timeline per trade from existing rows (public/app.js tradesPage).
- Photo viewer: RTL-aware touch swipe direction and a reduced-motion-safe slide transition (public/app.js viewer, public/style.css).
- "Listing changed since you offered" note on the trade card using an `updated` timestamp (lib/market.js, public/app.js tradesPage). Both sides still accept and confirm.
- Trade page: "Tell someone / bring a friend" line with a copy-summary button, no phone or address (public/app.js tradesPage).
- Bundle request: tick several of one trader's listings and send one offer (public/app.js, lib/market.js).
- Home: "Open to offers" filter chip (public/app.js home).
- Trader page: that trader's wanted ads (public/app.js trader page).
- Sell page: drag to reorder photos and a live preview of the listing card as you type (public/app.js sellPage uploader). Fewer bad listings.
- Empty states with one clear next action and a friendly line on every list page (home with filters, wanted, trades, teachers, mine).
- Item page: dismissible "Trade safety tips" note (public/app.js itemPage). Fewer scams.
- Trader profile: "Replies within" hint from existing trade/message timestamps (lib/market.js, public/app.js). Tells a trader whether an offer is worth sending.
- Trade page: a "Confirm the item first" checklist before tapping "Met" (public/app.js tradesPage). Slows bad handoffs; both sides still confirm.

- Trade page: "No-show" button next to "Met" so a trader waiting at a public spot can cancel without losing credits (public/app.js tradesPage, lib/market.js). Both sides still accept and confirm any completed trade.
- Item page: "Trader checklist" row of verified facts from existing data (email verified, completed trades, joined month) next to the trader name (public/app.js itemPage). Trust at a glance, hidden when data is missing.
- Home: "Save this search" keeps current filters and shows a "new since your last visit" count, localStorage only with try/catch (public/app.js home).
- Offer page: side-by-side "Your offer / Their item" summary card (photo, size, condition, credits) above Send (public/app.js, public/style.css). Fewer mistaken offers.
- Pickup window chips (weekday evenings, weekends) on the sell page, shown on the item page (public/app.js, lib/market.js). Shows if schedules can work before offering.
- Item page: "Measure check" line comparing size to a familiar object (public/app.js itemPage). Helps judge fit without a tape measure.
- Item page: "Still available?" quick-message button with a preset first message (public/app.js itemPage). Saves a trader writing the first message.
- My listings: "Mark as pending" one tap with a Pending ribbon on cards (public/app.js, lib/market.js). Stops offers on items already promised.
- My listings: "Bump" for open listings older than 14 days, once a week (public/app.js, lib/market.js). Keeps stale items findable.
- Quick sort: short skeleton shimmer while load() runs (public/motion.css, public/app.js). Shows the sort took effect.
- Sell page: "Pick up only / Can meet halfway" toggle shown as a chip on cards and the item page (public/app.js sellPage and listingCard, lib/market.js). Freecycle and Craigslist posts state handoff terms up front; saves a trader a chat before offering.
- Item page: "Price check" line comparing the credits ask with the median of open listings of the same category (public/app.js itemPage, lib/market.js, uses existing listings only). Vinted-style fairness cue; no outside data and no money.
- Trade page: "Handoff receipt" summary after both sides confirm (items, date, public spot, both first names) with a Print/Save button via window.print (public/app.js tradesPage, public/style.css print rules). Gives both traders a record, like Buy Nothing gifting threads.
- Home: "Wanted near you" teaser row of up to 3 wanted ads that match the viewer's open listings, shown above the listings (public/app.js home, uses existing `matches` data). Depop/OLX style "people want this" prompt; helps traders offer what is already requested.
- Item page: show a count of how many people saved the item, count only, never names (lib/market.js, public/app.js itemPage). Shows demand.
- My listings: "Relist like this" button that pre-fills the sell form without photos (public/app.js minePage, sellPage). Faster for similar items.
- Nav: small unread dot on the Trades tab when something new arrived since the last visit, last-seen kept in localStorage in try/catch (public/app.js, public/style.css). No email or push needed.
- Guests: replace the "Sign in first" dead end on wanted, trades and teachers with a one-line preview of the page plus the sign-in button (public/app.js needSignIn, 3 keys).
- Sell page: "Listing live" card after posting with Share link and "Post another like this" (public/app.js sellPage, 3 keys).
- BUG (ru, hi, de; guest line fixed Dec 11, see Done): guest line "Sign in to see who and where" is cut with an ellipsis on cards (public/style.css line ~181 nowrap rule); search placeholder cut at 375px in ru, ar; "Skip to content" in public/index.html is not translated; trades page defaults to empty "Active" when only Done has trades.

- Home cards: "Price dropped" chip on saved listings whose credit ask fell since saving (public/app.js listingCard, lib/market.js).
- Trades: offers show "Expires in 7 days" and unanswered ones are withdrawn (lib/market.js, public/app.js tradesPage). Both sides still accept and confirm.
- Item page: "Report" shortcut under the photos reusing the report dialog (public/app.js itemPage).
- Skeleton cards on first home load with a reduced-motion static fallback (public/app.js home, public/motion.css).
- BUG: Arabic cards: the condition wraps alone after the size line (public/app.js listingCard); Arabic photo viewer arrow keys use LTR directions.
- Offer page: one-time "Stay in SwapYard" line explaining that trading outside the app loses report and block help (public/app.js offerPage, 1 key). Off-platform contact is the top scam route.
- Sell page: optional "Say what is wrong with it" chips (scratches, missing parts, stained, cut edges) shown on card and item page (public/app.js, lib/market.js). Fewer "not as described" disputes.
- Trade page: "Report a problem with this trade" button with presets that opens the existing report dialog pre-filled (public/app.js tradesPage). Clear in-flow path to report.
- Home: removable chips for each applied filter (public/app.js home). Traders see and undo what hides listings.
- Trader and item page: "Joined {month year}" line from the new `users.created` column when above 0 (public/app.js, lib/market.js, 1 key).
- Document title translated per language (public/app.js, public/i18n.js). Title stays English in ru and ar.
- Wanted page: "Fulfilled" mark and a "Mine" chip (public/app.js wantedPage, lib/market.js). Stops offers on stale wants.
- Offer page: "Message first" link with a preset question next to Send offer (public/app.js offerPage). Lowers the cost of first contact.
- Item page: public "Ask a question" box; answered questions show on the listing (public/app.js itemPage, lib/market.js, 3 keys). Cuts repeat chats.
- Trader profile: "Reviews from trades" with preset reason chips (on time, as described, friendly), no free text (public/app.js trader page, lib/market.js, ~5 keys).
- Cards and item page: "Verified account" badge from the existing email-verified flag (public/app.js listingCard, itemPage, 2 keys).
- Offer page: "Items you could swap" row of your open listings in the same category and size range (public/app.js offerPage, existing matches data, 1 key).
- Trade page: "Handoff photo check" prompt with 3 preset mismatch reasons feeding the report dialog (public/app.js tradesPage, 4 keys).
- Item page: "Keep trades in SwapYard" safety line for first-time traders (public/app.js itemPage, 1 key).
- BUG: trades "Next step for you: rate {name}." has a double period when the name ends in a period, and showed English in Arabic; check the `{0}` key matching in public/app.js nextStep.
- BUG: Arabic "Clear all filters" chip showed English once right after a filter change (translation timing for chips built in drawChips, public/app.js home); Arabic photo viewer arrow glyphs look reversed (public/style.css ~436 scaleX(-1)).
- Trades page shows an empty list for ~1 s on load; add a loading line or skeleton (public/app.js tradesPage).
- Sell page: category hints under the size field (grain direction for wood, roll length for fabric) (public/app.js sellPage, keys). Fewer vague listings.
- Home: remember the last quick sort between visits, localStorage in try/catch (public/app.js home). Saves a tap on a phone.
- Offer page: "What they want in return" line from the owner's open wanted ads (public/app.js offerPage). Propose a fitting swap instead of guessing.
- My listings: profile checklist (verified email, first listing, first photo) with one next step (public/app.js minePage). Helps new traders get offers.
- Offer and counter pickers: show "Selected: {title}" text and a check mark, not only a border colour (public/app.js picker, public/style.css). Colour-blind friendly.
- Wanted page: sort chips Newest / Closest / Matches my items (public/app.js wantedPage). Find wants you can fill first.
- Trades page: last-message preview and relative time on each trade card (public/app.js tradesPage). See which trade needs a reply.
- Sell page: "Fix this" inline error text with scroll to the first missing field instead of the browser default (public/app.js sellPage, 1-2 keys). Fewer abandoned listings on a phone.
- Offer page: "Offer sent" confirmation card with the offered item and a "Message them" button instead of a bare redirect (public/app.js offerPage). The trader knows it went through.
- Item and trader pages: "Pickup area" chip with the coarse area and distance in km or miles (public/app.js itemPage, existing fields).
- Trade chat: pinned "What we agreed" card (items, credits, spot, time) once accepted (public/app.js tradesPage, existing rows).
- Trade page: "Met" greyed for 10 minutes after acceptance with a line explaining why; both sides still confirm (public/app.js tradesPage, 1 key).
- Home: "Has photos" filter chip using `photo_count` (public/app.js home).
- Offer page: gentle "Different kinds of material, check it fits" note when categories differ, never blocking (public/app.js offerPage, 1 key).
- Item page: "Only 1 photo, ask for more" hint near the question box (public/app.js itemPage, 1 key).
- Listing edit: no endpoint or `updated` column exists, so a "Listing edited {ago}" line cannot show yet; build edit with `updated`, then the line (public/app.js itemPage, lib/db.js).

- Trade page: "Suggest a new time" with 3 presets (later today, tomorrow evening, weekend) that the other side must accept, same public spot (public/app.js tradesPage, lib/trades.js). Replaces cancel and re-offer when a schedule slips.
- Trade chat: "Seen" marker under your last message once the other side opened the chat, no typing indicator or exact times (lib/trades.js, public/app.js tradesPage).
- Sell page and trader page: optional "I can chat in" language chips from the 12 supported languages (lib/market.js, public/app.js, 1-2 keys). Helps pick partners you can talk to.
- My listings: private "Seen by N people" count per open listing, count only, one per signed-in user (lib/market.js, public/app.js minePage).

- Check in Arabic: trade step bar order on an accepted trade (public/app.js tradesPage); not confirmed as a bug.
- Header on phone: collapse to wordmark plus a menu button with the credits pill inside (public/app.js drawShell, public/style.css).
- Test: scan key pages at 375px for scrollWidth > clientWidth (test/ with Playwright if available, else a manual script).
- Item and offer pages: "Usually replies within X" on the trader mini-profile from the gap between a first message and the first reply, hidden under 3 conversations (lib/market.js, public/app.js). Tells a trader if an offer will be answered.
- Sell page: "Add a scale photo" hint when only 1 photo is attached (coin, ruler or hand for size), dismissible (public/app.js sellPage). Size is the main doubt with spare materials.
- Trades page: "Meeting today" / "Meeting tomorrow" chip on accepted trades, sorted to the top of Active (public/app.js tradesPage). Fewer missed handoffs.
- Wanted page: in-app "New match" dot on the Wanted tab when a new open listing fits a wanted ad (lib/market.js fits(), public/app.js). No email needed.

- Scrolling nav and chip rows: end-edge fade and a one-time nudge so off-screen items are visible, mirrored for RTL, reduced motion respected (public/style.css, public/motion.css).
- Trade page: "Pickup is for one person" line on accepted trades; other open offers on the item show "Item is in a trade" (public/app.js itemPage, offerPage). Rival traders stop waiting on an item that is spoken for.
- Sell page: "Describe it fully" chips (measurements, flaws, cleaned) that show a muted "Full details" tag on the card once ticked (public/app.js sellPage, listingCard). Fewer back-and-forth questions.
- Item page: "Fewer photos than usual" / "No measurements given" notes with one-tap preset questions (public/app.js itemPage, QUICK_MESSAGES in lib/market.js). Buyers see what is missing and ask quickly.
- Trader page: "Member since" and "Verified email" tick, also on offer and chat headers (public/app.js, lib/market.js profile). Account age builds trust.
- Chat: dismissible reminder "SwapYard never asks for codes, deposits or payment outside the app" (public/app.js chat render, localStorage with try/catch). Static scam warning.
- Trade page: collapse quick-message chips behind a "Quick messages" disclosure showing 2 chips and a More toggle (public/app.js ~1011, public/style.css). Keeps the accepted-trade card short on phones.
- Offer page: confirm-or-undo toast on "Withdraw offer" (public/app.js ~1053). Guards against accidental taps.
- BUG (cosmetic): German trade step label hyphenates as "Angenom-men" at 375px (public/style.css, add hyphens: manual or smaller label). Reported by QA.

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
- Report no-show (Dec 12): button on accepted trades before either side confirms; cancels the trade, releases held credits to payer, adds a chat note, 5 per week limit (lib/trades.js, POST /api/trades/:id/no-show, 2 tests). Not viewed in a browser; chat note is English only.
- Recent searches chips (last 5, localStorage) and a Hidden items manager with Show again on Home (public/app.js). Checked at 375px in Chromium in English only; Arabic/German and look not checked.
- Fixed header credits pill wrapping and 'List an item' cut off, and overflowing preset chips on accepted trades at 375px (public/style.css). Checked in Chromium en, de, ar signed in; other widths/languages not checked.
- Accessibility pass (Dec 12, public/style.css only): white focus ring on the offer bar and own chat bubbles (indigo on indigo was invisible), reduced motion no longer hides `.motion-wait` items and also stops view-transition animations. Checked in headless Chromium at 375px on signed-out pages (no unnamed controls, no contrast failures, Tab focus visible, reduced-motion run). Not checked: the new rings rendered (need signed-in state), logged-in pages, Arabic, German.
- Dec 12: trade chat quick messages "Running 10 minutes late" and "I'm here" (QUICK_MESSAGES is in public/app.js; test/quick-messages.test.js); wallet "How credits work" explainer when total credits is 0, matching PAYMENTS.md (4 keys, 12 languages); heart on cards announces Saved / Removed from saved; Photo tips paragraph spacing; CSS: German "Neu eingestellt" flag no longer overlaps the heart (checked by measurement, not with a signed-in heart), phone nav edge-fade hint, compact one-row phone header (viewed at 375px in en, de, ar, ru, signed out). Not checked: signed-in header, real phone, dark mode, screen reader for announce; translations machine-written.
- Safe meeting tips card on accepted trades (public/app.js tradesPage, 4 phrases x 12 languages). `npm test` and i18n check pass; not viewed in a browser, Arabic and German not seen, translations machine-written.
- Language file load retries once and re-translates the page when it arrives; overlapping language switches no longer overwrite each other (public/i18n.js, test). Not run in a browser.
- Offline banner with toast (watchConnection in public/app.js, 2 phrases x 12 languages). Checked in headless Chrome at 375px (shows, hides, no sideways scroll); not seen in Arabic or German, no reduced-motion or screen reader check.
- Removed a duplicated "More from this trader" row on the item page (same listings shown twice).
- Dec 12: Withdraw offer is now proposer-only and only while pending (POST /api/trades/:id/withdraw, lib/trades.js; test added; the old button used the generic decline route). Not rendered in a browser.
- Dec 12: Report dialog gets the reason "Asks to chat or pay outside the app" and, after sending, a one-tap "Block this trader" (5 keys in 12 languages, machine translated). Not rendered in a browser; wanted-ad and listing report paths not exercised.
- Dec 12: Home cards "Not interested" x with Undo toast, hidden ids in localStorage (try/catch, memory fallback; 3 keys in 12 languages). Checked in headless Chromium at 375px with mocked listings: hide and undo work, no overflow or console errors. Not checked: reload persistence, RTL, real data. The Arabic card dimensions bidi item was already handled by ltr().
- Item page "More from this trader" row (other open listings of the same trader, signed in only; 1 phrase in 12 languages, machine-written). Checked in headless Chromium at 375px in English: row shows 7 cards, hidden on own listing, no overflow or errors. Not checked: Arabic, German, trader with no other listings.
- Accessibility CSS: scroll-padding so focused items clear the sticky header and bottom bar, focus halo on dark buttons, forced-colors ring. Not viewed in a browser; contrast not measured.
- Wanted ads "Flexible on size" (exact, 10, 25, 50 percent smaller): `needs.tolerance`, `fits()` in lib/market.js, form select and ad line in wantedPage; test added. Not viewed in a browser; translations machine-written.
- Offer page "Before you send" ticks (size read, condition read) that enable Send; keyboard path and 375px checked in headless Chromium; not checked in Arabic or German, nor an actual send.
- Fixed Arabic weight row order (ltr bdi) and the double period in "Next step" names (not viewed in a browser). Fixed the live-region announcer being blocked by CSP (inline style replaced by `.sr`; not re-run in a browser).
- Dec 12: heart (save) on listing cards (signed in, not own listings; aria-pressed; one /api/saved fetch cached); polite aria-live `announce()` for Saved/Removed, Link copied, sort changes (2 new phrases in 12 languages); item page similar row now shows only open, nearby, not-own listings under "Similar open listings" (test extended). `npm test` 52/52, i18n 0 problems. Not viewed in a browser by the developers; heart placement in RTL was fixed by CSS reading only, screen reader untested, translations machine-written.
- Arabic photo viewer: arrow keys and thumbnail arrows now follow reading direction (public/app.js, no new text). `npm test` 52/52. Found by Chromium QA (ArrowRight went to the next photo while Next sits on the left in RTL); the fix itself was not re-run in a browser.
- Arabic size lines (Dec 11): size text in the counter/offer pickers, the item page Size row and wanted-ad titles now sit in a left-to-right run like cards do (public/app.js, 3 one-word edits, no new text). `npm test` passes. Not viewed in a browser after the change; found by a researcher run in Arabic at 375px.
- "More from this trader" row, "Looks good" sell checklist and meeting-spot chips were already on agent/next; the three developers rebuilt them in parallel and the duplicates were discarded.
- Home "Clear all filters" chip (shows when any filter, sort or Free to take is on; Free to take now refreshes chips). Checked in headless Chromium at 375px by the developer: shows, clears, no sideways scroll. Not checked: Arabic, German.
- Sell page duplicate-title note (shows if the title matches your own open listing, never blocks). Not rendered in a browser.
- Trades "Next step" line on each trade card (5 phrases in 12 languages). `npm test` passes; not rendered in a browser, wrapping on phone unseen.
- Dec 11 run 6: trades chat "Keep it in SwapYard" note when a typed or received message holds a phone number, link, WhatsApp, Telegram, PayPal, Venmo or Cash App (client regex, never blocks; false positive on long digit runs); sell page "Photo tips" line; sample "wants" phrases translated in all 12 languages. 3 phrases in 12 languages. `npm test` 52/52, i18n check 0 problems. Not viewed in a browser: chat note, Photo tips, New member label (no demo account is new), Arabic RTL of any of these.
- Dec 11 run: trades page opens on the first non-empty chip (Done when nothing is active); guest line on cards wraps instead of ending in an ellipsis; phrase patterns in public/i18n.js sort longest first, so "Photo {0} of {1}" is no longer swallowed by "Photo {0}" (ar, de showed "of" in English); reduced-motion preference turned on live stops smooth scroll (public/motion.js). `npm test` 51/51, i18n check passes. Not viewed in a browser after the change; the i18n sort was not run against ar/de in a browser.
- Dec 11 run 4: German step bar wraps and search placeholder ellipsis (style.css), skip link translated (12 languages), Trader checklist row on item page (email verified, has completed trades; `ownerVerified` added to listing response), "Photo N of M" counter in photo viewer, "What to bring" line on offer page. Checked in headless Chromium at 375px (de, ar scroll width only for the merged build); not seen: Arabic RTL of counter/checklist, real phone, step bar on a real trade. Translations machine-written.
- Dec 11 run 3: Home "Recently viewed" strip (ids in localStorage only, try/catch, up to 6, 1 phrase x 12 languages); item page "Offer sent" chip and disabled duplicate offer buttons (3 phrases x 12). Checked in headless Chromium at 375px, English only; Arabic, German and real phone not checked. Trades filter row and Condition guide were already on main, so those were not rebuilt.
- Run 5 (Dec 11): share-link toast prefix now translated (key had a trailing space) and cleared on route change; Arabic wanted-ad sizes wrapped in bdi dir=ltr; report dialog has 4 reason chips; trader profile shows a coarse "Last active" bucket (today / week / month / older, no exact times; test added). 9 phrases in 12 languages. `npm test` 51/51, i18n check 0 problems. Not viewed in a browser: chips, toast clearing, Arabic sizes, Last active line.
- Item page (Dec 11, run 4): tap-to-expand "Condition guide" and a one-line trade safety tip. 5 phrases in 12 languages. `npm test` 49/49. Not viewed in a browser; translations machine-written.
- Trades page (Dec 11, run 4): Active / Waiting for me / Done filter chips with counts. 5 phrases in 12 languages. Not viewed in a browser; Arabic count display not checked.
- Home (Dec 11, run 4): "Free to take" chip (0-credit listings, client-side filter). 1 phrase in 12 languages. Not viewed in a browser; no check that sample data has 0-credit listings.
- Dec 11 run 3: wanted page post form collapsed, "Offer mine" button was white on white (fixed, now full width and wraps); typed text uses dir=auto and wraps; "More from" name wrapped in bdi (fix for Arabic stray period); "listed N ago" line on cards and item page via Intl.RelativeTimeFormat. Seen in 375px headless Chromium: wanted en/ru, ago line en/ar. Not seen: dir=auto/bdi fix rendered, German, 3-day-plus ages, real phone.
- Bidi/size fixes (Dec 11): card size line wraps and numbers/names are isolated with bdi (`who`, `ltr`, `fill` helpers in public/app.js, one rule in style.css). Checked at 375px en and ar on cards only; signed-in trader page and item trader line not viewed, German not checked.
- Suggested meeting spots buttons on offer, wanted-offer and counter pages, plus 3 tap-to-fill quick messages in trade chat (5 phrases x 12 languages, machine-written). Not viewed in a browser at phone width or RTL. Quick messages are written in the sender's language.
- Sell page keeps its text fields in sessionStorage (no photos, cleared after posting); stored "Open to offers" is translated. Not exercised end to end in a browser; sell page loads without errors.
- Item page "More from {trader}" row (Dec 11): up to 6 other open listings, hidden if none or for guests. 1 phrase in 12 languages (machine-written). Seen at 375px in headless Chromium, English only; not checked: Arabic/German, the hidden state, desktop.
- Sell page "Looks good?" checklist (Dec 11): 4 rows tick live (photo, size, condition, general area). 5 phrases in 12 languages (machine-written). Checked at 375px in headless Chromium, English only; not checked: Arabic/German, photo removal.
- Accessibility (Dec 11): inward focus rings in clipped containers, inner ring on dark buttons, forced-colors focus. Audit found reduced motion and contrast already fine (contrast computed from tokens, not measured). Looked at one fixture screenshot only; real app not viewed.
- Arabic bidi fix and New member label (Dec 11): size and weight values on the item page and card size line sit in ltr bdi; item and trader pages show "New member" when the account has no completed trades or is under 14 days old (users.created, new column; 0 = unknown).
- "Just listed" badge on cards less than 24 hours old (public/app.js listingCard, 1 phrase in 12 languages; uses existing `created`). Checked in headless Chromium at 375px: badge shows, no overflow, no errors. Not checked: Arabic placement, real phone; translations machine-written.
- Quick sort buttons (Newest, Fewest credits, Nearest when location is known) above the listings, so phone users do not need to open Filters (public/app.js home, public/style.css; no new text). Checked in headless Chromium at 375px: toggling works, active button highlighted, chip appears, no sideways scroll, no console errors. Not checked on a real phone or in RTL.
- Home banner shows the real completed-trades count next to open items (only when above 0). Layout checked at 375px with 0 trades; the with-trades state was not viewed. "Recently traded" strip not built.
- Wanted ads from other people now show which of your own open listings fit (links) or "None of your listings fit this yet" (public/app.js wantedPage, 2 phrases in 12 languages, uses existing `matches` data). `node --check` and `npm test` pass; not viewed in a browser.
- Saved items (Dec 11): Save/Saved button on the item page, "Saved items" section under My listings, private `saved` table, GET /api/saved and POST /api/listings/:id/save, deleted with the account. Test added. Not done: heart on cards.
- Search suggestions (Dec 11): the search box offers up to 200 open listing titles and industry item names through a native datalist (arrow keys and Enter work, no new text). Checked in headless Chromium at 375px: 200 options loaded, no script errors, no sideways scroll. Not checked: how each browser draws the list, touch keyboards, Arabic.
- Item page "Share link" button (copies the page link, falls back to showing it; 3 new strings in 12 languages). `npm test` and i18n check pass; not viewed in a browser, clipboard not tested.
- Trader profile page (#/trader/ID, GET /api/users/:id/profile): first name and initial, completed trades, rating (after 3), open listings; trader name on the item page links to it. No email, date of birth or location. Test added; viewed at 375px in headless Chromium (English only; Arabic and real phone not checked).
- Trade step tracker (Offer, Accepted, Met, Done) was already on the trades page; moved from Ideas.
- Full-screen photo viewer (Dec 11): tap or Enter on the big photo on the item page opens a modal with arrows, arrow keys, Escape and a close button. Phrases in 12 languages. Checked in headless Chromium at 375px (opens, closes with Escape, screenshot viewed). Touch swipe not built or checked; RTL not viewed.
- Listing cards show a photo-count badge when a listing has 2 or more photos (`photo_count` from lib/market.js, `.photo-count` in style.css); item page thumbnails now move with the left and right arrow keys. Test added. Badge seen in a 375px headless Chromium run (count and text only; screenshot looked at the top of the page only, not the cards); arrow keys and RTL placement not exercised.
- Location server checks: test added that matches and project mode ignore listings outside the distance (wanted ads and teacher wishes carry no location). `npm test` 45/45. Not viewed in a browser.
- Metric units audit (by reading code only): sizes use `size()`/`lengthText`, weights `weightText`, form labels `lbl()` and `stored()` convert typed values for listings, wanted ads, wishlist, project pieces and filters; filter chips show typed units; impact stats switch to kilograms. Counter offer and admin screens show no sizes. The only `$` left is the "new purchases avoided" estimate, which is money, not a unit. Not viewed in a browser.
- Privacy draft now matches the app: position is sent with each request (not stored unless put on a listing) and an email service delivers codes when configured. Machine-translated into 12 languages; not viewed in a browser.
- Worldwide teacher page: a note on the teacher form explains accepted domains (.edu, .ac.xx, .edu.xx, .sch.uk, US districts, swot list, Request my school); domain checks already existed. Added to keys.json and all 12 languages (machine translated); `node i18n/check.mjs` passes. Not viewed in a browser.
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
