# Deploying CartCheck in a cart-tagging program

This page describes how a city recycling team or a hauler could run CartCheck on real routes. It is a plan, not a report of a completed deployment.

## Who uses it

| Role | What they do with CartCheck |
|---|---|
| Field auditor (recycling outreach staff, seasonal "Feet on the Street" crew, or hauler route supervisor) | Opens one cart per stop, takes one photo, confirms flagged items, prints or leaves the tag |
| Program manager | Loads the cart list, randomizes pilot arms, reads the route dashboard and the pilot table, exports CSV for reporting |

## Equipment and cost

- Any recent phone or tablet with a camera and a current browser. WebGPU makes inference faster; devices without it fall back to WebAssembly.
- One-time model download (about 191 MB for the two models) on Wi-Fi before the route; after that the app works offline. On a laptop GPU one photo takes about 2 seconds; phones have not been measured yet, and `bench.html` measures any device in a few minutes before a program commits to hardware.
- Optional: a small Bluetooth receipt/label printer, or pre-printed tags that the auditor fills in from the screen.
- Software cost: $0. The app is a static site; there is no server, account, or API key. Photos and audit records stay in the device's browser storage until the manager exports a CSV.

## Route-day procedure

1. Before leaving: open CartCheck on Wi-Fi, select the city rule pack and route, confirm the model is cached ("Model ready").
2. At each cart: enter or scan the cart ID, lift the lid, take one photo from above.
3. Review: confirm dashed (low-confidence) items, relabel or remove wrong ones, add anything missed. The cart decision updates as items change.
4. Act: leave the tag (print, or hand-write from the screen) and save the audit. Carts with hazards such as batteries are marked "do not collect".
5. End of day: export the CSV from the Routes tab and send it to the program manager.

## Pilot design (built into the Pilot tab)

- Randomize carts on each route into control (no tag), educational tag, and community-norm tag, following the three-arm design used in the East Lansing personalized feedback study.
- Use the sample-size calculator to choose the number of carts per arm: about 860 per arm to detect a drop from 30% to 24% of contaminated carts (the 20% relative success bar) at α = 0.05 and power 0.8, or about 294 per arm for a larger drop from 30% to 20%.
- Audit every pilot cart for two baseline weeks, then start tags. Compare the change in the share of contaminated carts in each tag arm against control (difference-in-differences).
- Success bar: a relative reduction of at least 20% versus control (assumption informed by East Lansing's reported 22.5%).
- Outcome measure: the saved audit after the auditor's review (every flagged item checked, missed items added). The model's automatic flags alone had sensitivity 0.71 and specificity 0.67 on our held-out photos; counting them unreviewed would shrink a true difference between arms to about 0.38 of its size and need about 7 times as many carts.

## Risks and safeguards

| Risk | Safeguard |
|---|---|
| Model flags a clean item (false alarm) and a resident gets an unfair tag | Low-confidence detections are not counted until the auditor confirms them; every tag lists the exact item and the city's own rule text |
| City changes its sorting guidance | Every rule stores its source URL and check date, shown in the app and on the tag; packs are plain JSON and easy to update |
| Privacy (faces, plates, addresses in photos) | Photos are re-encoded on the device without metadata and never uploaded; tags show the cart ID, not the address; auditors photograph the inside of the cart only |
| Weight-based contamination is not measured | The app reports item count and detected area as a proxy; programs that need weight continue their periodic MRF audits and use CartCheck for cart-level feedback |
