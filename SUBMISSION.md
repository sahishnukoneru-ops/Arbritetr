# SwapYard submission (draft for the owner to edit)

## Project description (about 190 words)
SwapYard is a barter marketplace for spare materials. People list leftover wood, fabric, rope, metal and craft supplies, find what they need nearby, and swap item for item at public meeting spots. An offer needs both sides to accept, and a trade only counts after both confirm the handoff. Credits are a backup for uneven swaps and only move with an item. They can be bought and cashed out at one fair rate, 50 cents each, with a visible service fee on purchases; only credits from real purchases can be cashed out, after a 14-day wait.

Project mode lists the pieces a project needs and finds matches, including one large board that covers several pieces. Verified teachers can post classroom wishlists, and donors can give items and earn a few credits. Teacher checks use a school email code and an admin review.

The app is safe by design: 16+ only, public meeting spots, no money offers, a banned-items filter, report, block and admin suspend. It speaks English plus 12 machine-translated languages, follows the device location (rounded to about 1 km, never an address) after the browser's own permission popup, and shows metric or imperial units.

It is plain Node 24 with built-in SQLite, no dependencies and no outside services. Parts of the code were written by AI agents under human direction.

## Theme track: Rethinking Waste
Usable leftovers such as wood offcuts, fabric remnants, rope and craft supplies are thrown away while someone nearby buys the same thing new. This is especially common in school shops, makerspaces and student projects, where small amounts are left over. SwapYard connects the two sides. We would measure it with the Impact page: completed trades (both sides confirmed), items reused, weight kept in use, and estimated new purchases avoided. Weight and value are member estimates, so these are indicators, not audited numbers. We have no real usage data yet, and the repo contains none.

## Honest limits
No real email delivery yet, age is self-reported, keyword filters are easy to get around, machine translations are unreviewed, location was tested only with a simulated position, the school list is US-only, privacy policy and terms are drafts, and the app is not hosted. The owner should confirm that AI-written code is allowed by the hackathon rules.

## Demo video script (about 2:45, owner records)
Run `npm run demo` first. Use two browser windows (one private) for sam and riley.

1. (0:00-0:20) Problem. Say in your own words what you or your school threw out. Show the home page.
2. (0:20-0:40) Browse and search "plywood". Point out the sample listings, photos, and the sort by nearest. Allow the browser location popup; say it is rounded to about 1 km and never an address.
3. (0:40-1:10) Sign in as `sam@demo.test`. Open a listing, offer one of Sam's items for it. Show that the credit top-up is optional and that credits cannot be sent alone.
4. (1:10-1:50) Switch to `riley@demo.test` in the private window. Accept the offer, open the chat, pick a public meeting spot. Both sides confirm the handoff. Show the trade as complete and the stars rating.
5. (1:50-2:15) Project mode. Pick a preset and show one board supplying several pieces. Mention it is an area estimate.
6. (2:15-2:30) Teacher wishlists. Show the wishlist page and say teachers need a school email code plus admin review.
7. (2:30-2:45) Switch the language to Arabic or Japanese and show metric units in the footer. Say translations are machine made.
8. (2:45-3:00) Safety and close. Show report and block, and say 16+ and both-sides-confirm. Show the Impact page and say the numbers are member estimates. Name the limits: no email delivery yet, not hosted.

Keep it under 3 minutes. Do not claim anything the video does not show.
