# SwapYard

A barter marketplace for spare materials. People list leftover wood, fabric, rope, metal, craft supplies and more, find what they need nearby, and swap item for item at public meeting spots. Built for Arbiter Hacks V1 (theme: Rethinking Waste, General track).

## Theme: Rethinking Waste

**The problem.** Usable leftovers (offcuts of wood, fabric remnants, spare rope, half a box of hardware, craft supplies) get thrown out because keeping and re-homing them is not worth the effort. Meanwhile someone nearby, often a student, a school shop class or a hobbyist, buys the same thing new. The waste is not the material. It is the missing link between the person who has it and the person who needs it.

**What SwapYard does.** It lists leftovers with size, material and a photo, and matches them to needs. A project mode finds which listed pieces cover the parts a project needs, including one large board that can supply several pieces.

**How success is measured.** The Impact page counts completed trades, items reused, weight kept in use (pounds or kilograms) and the estimated value of new purchases avoided. Trades only count after both sides confirm the handoff. Weight and value are estimates typed in by members (a listing with no weight gets a rough default per material and no value is claimed). They are not measurements. This repo contains no real usage numbers.

## How it works

- **Offers.** Offer one of your items for one of theirs. The other person accepts, declines or counters. Both sides must accept. On accept, both items lock and a chat for that trade opens.
- **Credits.** Credits are a backup or a top-up when items are not equal. New accounts start with 5. They cannot be sent without an item. Credits can be bought (Stripe Checkout, test mode) and cashed out (Stripe Connect, 18+) at the same rate, 1 credit = $0.50, with a visible 10% service fee added to purchases only. Only credits that came from real purchases are cashable, after a 14-day hold; free and gift credits are not. See PAYMENTS.md. A credit price on a listing is 1 to 20 (default 3). Two people can move at most 20 credits between them per week. Credits are held when an offer is accepted and refunded on cancel.
- **Handoff confirmation.** The pair picks a public meeting spot from a fixed list (library, police safe-exchange area, community center, school front office, hardware or grocery store entrance). Both people confirm they received the item. Only then do items and credits change hands and the trade count toward impact.
- **Project mode.** Pick a preset or list the pieces a project needs (material, size). The app shows matching listings, and one large listing can supply several pieces by remaining area. This is an area estimate, not a cutting layout, so sizes should be checked with the owner.
- **Matches and wanted ads.** The Matches page suggests listings for your posted needs. You can also post a wanted ad.
- **Teacher wishlists.** Verified teachers post classroom wishes. Donors give an item as a one-sided gift. After both confirm, the donor earns 3 credits (limited per week: 2 per donor and teacher pair, 5 per donor). Teacher verification has three steps: an adult (18+) account, a code sent to a school email, and an admin checking the school staff page. No ID documents are collected. School email domains are accepted if they end in `.edu`, match `.k12.xx.us`, are on the swot list, or were approved by an admin through "Request my school". A different admin must review each request.
- **Ratings.** After a completed trade each side can give 1 to 5 stars once. A trader's average shows on their listings only after 3 ratings.
- **Report, block, admin.** Anyone can report a listing or message and block a person (and unblock them later). Admins can suspend accounts, which refunds held credits, and can read a trade chat only when that trade has been reported. Members can delete their own account with a password; this is refused while a trade is accepted.

## Safety design

- Age 16 or older at sign-up, same access for everyone. Teachers must be 18 or older.
- Open marketplace with no groups. Guests can browse but cannot see who owns an item or where.
- Names show as first name and last initial.
- Public meeting spots only, from a fixed list.
- Money offers and a list of banned items (knives, firearms, fireworks, batteries, solvents, power tools and others) are blocked by a keyword filter.
- Both sides must accept and confirm every trade. Credit caps are enforced on the server.
- Cross-site form posts, blocked users and outsiders are refused; the server checks these in code and tests.

## Languages, location and units

- **Languages.** English plus 12 more, chosen in the header: Spanish, French, German, Portuguese, Chinese, Japanese, Korean, Vietnamese, Arabic (right to left), Hindi, Russian and Tagalog. All are machine translations, not reviewed by native speakers. Phrases are matched by exact English text (`public/i18n.js`, files in `public/lang`, check script `i18n/check.mjs`).
- **Location.** When the site opens, the browser shows its own permission popup. If allowed, the app then follows the device as it moves, with nothing to type. Positions are rounded to about 1 km and kept in the browser. Listings store only a spot about 1 km wide, never an address. With location on, listings within 50 miles (or the chosen distance) are shown, and the nearest can be sorted first. Other people never receive coordinates (a test covers the listings endpoint). Location is optional; without it everything is still reachable.
- **Units.** Metric or imperial follows the browser region and can be changed in the footer. Everything is stored in inches and pounds.

## Run

Needs Node 24. No packages to install.

```bash
npm run demo
```

Open http://localhost:3000. Demo accounts are fake: `admin@demo.test`, `sam@demo.test`, `riley@demo.test` and `jordan@demo.test`. The password is `DEMO_PASSWORD` in `lib/db.js`. Demo mode also seeds sample listings (marked "Sample listing") and shows verification codes on screen.

```bash
npm test
```

`npm start` runs without demo data; verification codes print in the server log. Make the first admin with `node make-admin.js you@example.com`.

**Try it in about 3 minutes:** sign in as `sam@demo.test`, search a material, offer a swap. In a private window sign in as `riley@demo.test`, accept, chat and confirm the handoff. Then try Project mode.

## Tech notes

- Node 24 with built-in `node:sqlite` (SQLite). No dependencies, no outside services, no tracking.
- Plain JavaScript front end in `public/`. GSAP (with ScrollTrigger and SplitText) and Lenis are copied into `public/vendor` with their license notes.
- Safety rules are enforced on the server and covered by tests in `test/app.test.js`.
- Parts of the code were written by AI agents under human direction; see `AGENT_LOG.md`.

## Data sources and credits

- School email check: the [JetBrains swot](https://github.com/JetBrains/swot) domain list (MIT; license in `lib/data/SWOT-LICENSE.txt`).
- School names, cities and states in `lib/data/schools.tsv` come from the US National Center for Education Statistics (NCES) EDGE geocode files: public schools 2024-25 and private schools 2023-24.
- Sample photos are public domain (CC0), found through Openverse: oak board and cotton rope from rawpixel; canvas, moving boxes, pine, cedar, walnut, birch plywood, denim and linen from StockSnap. They illustrate sample listings only. More sample photos come from Wikimedia Commons under CC BY, CC BY-SA or CC0 (names and licenses are listed in the app under Photo credits and in `lib/data/photo-credits.json`). Each sample listing's extra views are close-ups cropped from the same photo, because different angles of the exact same item are not available.
- Demo accounts and listings are made up. No real people or statistics are in this repo.

## Known limits

- Verification codes go by email only. Text-message (SMS) codes were left out on purpose: every SMS costs money, and a free workaround (carrier email-to-text) is unreliable.
- Email codes are sent from a Gmail account when it is set up in `.env` (tested once with a real inbox). A normal Gmail account sends about 500 emails a day. Without that setup, codes only appear in the server log (or on screen in demo mode).
- Age is self-reported and can be faked.
- Keyword filters for money and banned items are easy to get around.
- Machine translations have not been reviewed by native speakers.
- Location has only been tested with a simulated position, not on a real phone.
- The school list is US-only.
- Not hosted. It runs locally. A real launch needs HTTPS (`SECURE_COOKIES=1`) and backups.
- Privacy policy and terms are drafts that an adult must review.
- Nobody approves new members or listings before they go live.
- Weight and value figures are member estimates.
- The interface has not been checked on real phones, and some screens were never viewed in a browser (see `TASKS.md`).

## Email codes

Codes (sign-up, password reset, teacher school email) are sent by email when these are set in the environment where the server runs, never in the repository:

```bash
BREVO_API_KEY=your-key MAIL_FROM=you@example.com npm start
```

Easiest: copy `.env.example` to `.env` (it is ignored by Git), fill in the two Gmail values, and run `npm start`. The server prints `Email codes: ON` when it is set up.

Or send from a Gmail account that has 2-step verification on and an app password:

```bash
GMAIL_USER=name@gmail.com GMAIL_APP_PASSWORD=your-16-letter-password npm start
```

Without them, codes only appear in the server log (and on the page in demo mode). Sending is capped at 300 emails an hour. Email addresses and codes pass through the mail provider, so list it in the privacy policy before real users sign up.

## Database

There is one database file, `data/market.db`, for both modes. `npm run demo` adds sample people and listings only when the database has no users at all. Delete the file to start over.
