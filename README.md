# SwapYard

Trade the materials you have spare for the ones you need. Built around reuse (theme: Rethinking Waste).

## Run

Needs Node 24 or newer. No packages to install.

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

## Not ready for real users yet

- No email delivery, so email ownership is not really verified.
- Age is self-reported and can be faked.
- Keyword filters are easy to get around.
- No password reset, account deletion, unblock, privacy policy or terms.
- Needs HTTPS hosting (set `SECURE_COOKIES=1`) and backups.
- Nobody approves new members or listings before they go live.
- GSAP and Lenis are copied into `public/vendor` with their license notes.

## Sample photo credits

Public domain (CC0) photos found through Openverse: oak board and cotton rope from rawpixel, canvas and moving boxes from StockSnap. They illustrate sample listings only.

## School email check

Teachers need a `.edu` or `.k12.(state).us` address, a domain on the [JetBrains swot](https://github.com/JetBrains/swot) list (MIT, license in `lib/data`), or a school an admin approved.

School names, cities and states in `lib/data/schools.tsv` come from the US National Center for Education Statistics EDGE geocode files: public schools 2024-25 and private schools 2023-24.
