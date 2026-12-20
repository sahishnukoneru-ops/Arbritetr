# SwapYard submission (draft for the owner to edit)

## Project description (about 190 words)
SwapYard is a barter marketplace for spare materials. People list leftover wood, fabric, rope, metal and craft supplies, find what they need nearby, and swap item for item at public meeting spots. An offer needs both sides to accept, and a trade only counts after both confirm the handoff. Credits are a backup for uneven swaps and only move with an item. They can be bought and cashed out at one fair rate, 50 cents each, with a visible service fee on purchases; only credits from real purchases can be cashed out, after a 14-day wait.

Project mode lists the pieces a project needs and finds matches, including one large board that covers several pieces. Verified teachers can post classroom wishlists, and donors can give items and earn a few credits. Teacher checks use a school email code and an admin review.

The app is safe by design: 16+ only, public meeting spots, no money offers, a banned-items filter, report, block and admin suspend. It speaks English plus 12 machine-translated languages, follows the device location (rounded to about 1 km, never an address) after the browser's own permission popup, and shows metric or imperial units.

Live at https://swapyard.store. It is written in plain JavaScript: Node 24 with built-in SQLite on the server, plain HTML, CSS and JavaScript in the browser, and no dependencies. The only outside service is Stripe, in test mode, for buying credits. Parts of the code were written by AI agents under human direction.

## Theme track: Rethinking Waste
Usable leftovers such as wood offcuts, fabric remnants, rope and craft supplies are thrown away while someone nearby buys the same thing new. This is especially common in school shops, makerspaces and student projects, where small amounts are left over. SwapYard connects the two sides. We would measure it with the Impact page: completed trades (both sides confirmed), items reused, weight kept in use, and estimated new purchases avoided. Weight and value are member estimates, so these are indicators, not audited numbers. We have no real usage data yet, and the repo contains none.

## Honest limits
Sign-up codes are emailed from a single Gmail account (about 500 emails a day), age is self-reported, keyword filters are easy to get around, machine translations are unreviewed, location was tested only with a simulated position, the school list is US-only, privacy policy and terms are drafts, card payments run in Stripe test mode only (no real money moves, and cash-out is not switched on), and the sample listings on the live site are demo data spread across 12 US cities, labelled as samples. The owner should confirm that AI-written code is allowed by the hackathon rules.

## Demo video (2:27, recorded Dec 20)
The owner's voice over a screen capture of the current site in demo mode: search and filters, the photo gallery,
an offer from Sam to Riley at a public library entrance, accept, chat, both sides ticking "Item checked" and
confirming, rating, project mode, teacher verification, Arabic and metric units, report, and the Impact page
(sample data, labelled as such). The video file is kept outside the repo.

Keep it under 3 minutes. Do not claim anything the video does not show.
