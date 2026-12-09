# SwapYard

Trade the materials you have spare for the ones you need. Built around reuse (theme: Rethinking Waste).

## Run

Needs Node 24 (Node 22.13 or newer also works). Tests were last run on Node 22.23.5. No packages to install.

```bash
npm run demo
```

Open http://localhost:3000. Demo accounts are fake: `admin@demo.test`, `sam@demo.test`, `riley@demo.test`. Their password is `DEMO_PASSWORD` in `lib/db.js`.

`npm start` runs without demo data. Verification codes print in the server log. Make the first admin with `node make-admin.js you@example.com`.

```bash
npm test
```

## How trading works

1. Offer one of your items for one of theirs (the main way). Credits are a backup or a top-up.
2. The other person accepts, declines or counters.
3. On accept, items lock, credits are held and chat opens.
4. Both confirm the handoff. Only then do credits move.

## Rules enforced

- Age 16 or older, with the same access for everyone.
- Open marketplace with no groups. Guests can browse but cannot see who owns an item or where.
- Handoffs use a fixed list of public meeting spots.
- Credits cannot be bought, cashed out or sent without an item. New accounts start with 5. Two users can move at most 20 between them per week.
- Money offers and banned items are blocked by a keyword filter.
- Names show as first name and last initial.
- Report and block. Admins can suspend accounts and read a chat only when that trade is reported.

## Waste problem and how we measure it

Usable leftover material gets thrown out while someone nearby buys the same thing new. SwapYard matches leftovers to needs. We measure completed trades, items reused, pounds kept in use and estimated new purchases avoided. Weight and value are member estimates.

## For judges

- **Problem:** leftover wood, fabric, paint and craft supplies are thrown out while neighbors buy the same things new.
- **What to try (about 3 minutes):** run `npm run demo`, sign in as `sam@demo.test`, search for a material, offer a swap, then sign in as `riley@demo.test` in a private window to accept, chat and confirm the handoff. Try Project mode to see one board supply several pieces.
- **Sample data:** the listings and accounts in demo mode are made up. No real people or statistics appear in this repo.
- **Success measures:** completed trades, items reused, pounds kept in use, estimated purchases avoided (member estimates, shown in the app).
- **Safety design:** 16+ only, public meeting spots, both sides confirm, no money offers, report/block/suspend, capped credits.
- **Not verified:** the interface has not been reviewed in a browser by the automated agents that wrote parts of it. The code was partly written by AI agents under human direction; see `AGENT_LOG.md`.

## Not ready for real users yet

- No email delivery, so email ownership is not really verified.
- Age is self-reported and can be faked.
- Keyword filters are easy to get around.
- The privacy policy and terms are drafts that an adult must review.
- Needs HTTPS hosting (set `SECURE_COOKIES=1`) and backups.
- Nobody approves new members or listings before they go live.
- GSAP and Lenis are copied into `public/vendor` with their license notes.

## Sample photo credits

Public domain (CC0) photos found through Openverse: oak board and cotton rope from rawpixel; canvas, moving boxes, pine, cedar, walnut, birch plywood, denim and linen from StockSnap. They illustrate sample listings only.

## School email check

Teachers need a `.edu` or `.k12.(state).us` address, a domain on the [JetBrains swot](https://github.com/JetBrains/swot) list (MIT, license in `lib/data`), or a school an admin approved.

School names, cities and states in `lib/data/schools.tsv` come from the US National Center for Education Statistics EDGE geocode files: public schools 2024-25 and private schools 2023-24.

## Languages, location and units

- 12 languages, chosen in the header. Machine translations, not reviewed by native speakers. Phrases are matched by exact English text (`public/i18n.js`, files in `public/lang`).
- Location adapts to the device: when the site opens, the browser shows its own permission popup, and the list follows the person as they move. Nothing is typed.
- Location is optional. The browser asks first, the position is rounded to about 1 km and kept only in the browser, and listings store a spot about 1 km wide. With location on, only listings within 50 miles (or the chosen distance) are shown.
- Imperial or metric units follow the browser region and can be changed in the footer. Everything is stored in inches and pounds.
