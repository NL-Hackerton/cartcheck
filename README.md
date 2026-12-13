# CartCheck

**One photo of an open recycling cart → every item that does not belong, the city's own rule for it, and a printable feedback tag. Runs entirely in the browser.**

- Live app: https://nl-hackerton.github.io/cartcheck/
- Demo video (2:22): https://youtu.be/xKLiqz0UfRc
- On-device benchmark (measure your own phone): https://nl-hackerton.github.io/cartcheck/bench.html

Built for Arbiter Hacks V1, Theme Track "Rethinking Waste".

![CartCheck audit screen](docs/img/audit.png)

## The waste problem we targeted

Contamination in curbside recycling carts: plastic bags, film, foam, food and other items that are not accepted. On average 16.9% of what arrives at U.S. recycling facilities is contamination ([The Recycling Partnership, cited in OSTI 3015366](https://www.osti.gov/servlets/purl/3015366)), and 76% of recyclable material is lost at the household level before it ever reaches a facility ([Recycling Partnership, State of Recycling 2024](https://recyclingpartnership.org/wp-content/uploads/dlm_uploads/2024/01/Recycling-Partnership-State-of-Recycling-Report-1.12.24.pdf)). Cities already fight this with **cart tagging**: staff open carts on collection day and leave an "oops" tag. When East Lansing, Michigan sent personalized feedback to households, contamination fell **22.5%** against a control group ([Recycling Partnership case study](https://recyclingpartnership.org/case-study-personalized-recycling-education/)). But manual audits are slow, inconsistent, and the tags rarely say what exactly was wrong in *this* cart or why.

**How we would measure whether it worked.** The metric is the share of audited carts with at least one contaminant on each route (plus contaminants per cart). Run CartCheck's built-in three-arm pilot: randomize carts on each route into control, educational tag, and community-norm tag; audit every pilot cart for two baseline weeks; then tag for four to six weeks and compare each tag arm's change against control (difference-in-differences). Success is a relative drop of at least 20% versus control, the size East Lansing achieved; detecting a drop from 30% to 24% of carts needs about 860 carts per arm, which the app computes. The outcome is the auditor-reviewed audit, not the raw model flags (see Results). What we measured during the hackathon is the part a pilot depends on: whether the app finds contaminated carts in real photos, how fast it runs on a device, and what it costs (below).

**What success would be worth (scenario, not a measurement).** With the Impact tab's defaults, a program collecting 50,000 tons of curbside recycling a year at the 16.9% average contamination carries about 8,450 tons of contamination. Auditing a quarter of its routes and reaching East Lansing's 22.5% reduction there would keep about 475 tons a year out of the recycling stream, roughly $66,500 a year at a $140/ton handling cost (a secondary-source figure; a city should use its own MRF contract price). Every input is editable in the app.

## What it does

1. **Audit a cart.** The auditor picks the city and route, enters the cart ID and takes one photo from above. Two models run on the device: an open-vocabulary detector (OWLv2) proposes boxes for 20 item types, then a second model (SigLIP 2) checks each cropped box against every item and "background" and keeps only the boxes whose proposed item is likely. Each kept item gets a numbered box and a probability.
2. **Cite the rule.** A rule pack for the city (New York City / DSNY, San Francisco / Recology, Seattle / SPU) labels every item *accepted*, *not accepted*, or *check locally*, with where it goes instead and the exact sentence from the city's own sorting page plus the date it was checked. The same photo is judged differently per city: a lightly soiled pizza box is accepted in NYC recycling but belongs in compost in San Francisco and Seattle.
3. **Keep a human in the loop.** Possible contaminants below 40% probability are dashed and are *not counted* until the auditor confirms them, so a resident is never tagged on a guess. One tap confirms, relabels or removes an item; missed items are added by tapping the photo.
4. **Decide and tag.** The cart gets *OK*, *tag*, or *do not collect* (hazards such as batteries, three or more contaminants, or contaminants covering ≥25% of detected material). A one-page PDF tag shows the annotated photo, each item, where it goes, the cited rule and a QR code to the city guide ([example](docs/img/tag.png)). Pilot carts get the message of their arm (educational or community-norm).
5. **Track routes.** Audits are stored on the device (IndexedDB) and feed a route dashboard (share of contaminated carts by week, most common contaminants) and a CSV export.
6. **Run the pilot.** Stratified, seeded random assignment to arms, a sample-size calculator, and a difference-in-differences table.
7. **Estimate impact.** An editable calculator (tons collected, contamination rate, coverage, reduction, $/ton) with every default linked to its source.

The Routes and Pilot screens can load a clearly labelled **synthetic** demo dataset to show how the analysis works; no effect size in this project is presented as measured.

## Results we measured

**In one line:** on 42 held-out cart photos, CartCheck flags 71% of contaminated carts automatically at 74% precision, surfaces 88% once the auditor's review queue is included, and passes 12 of 18 clean carts with no flag (NYC rules).

All accuracy numbers on cart photos come from running the app's own two models in the browser (4-bit weights on WebGPU) through `bench.html`, then scoring the saved candidates with the scripts in [`eval/`](eval/).

**Real recycling-container photos.** Two separate sets of openly licensed photos of carts, bins, boxes and dumpsters, labelled at image level (which of the 20 items are visible). A photo is contaminated if it shows an item the city does not accept. The two probability cut-offs were chosen on the first set (41 photos, [attribution](eval/cartset/attribution.json)); the second set (42 photos, [attribution](eval/cartset_test/attribution.json)) was collected afterwards (no photo overlaps the first set) and scored with nothing changed.

Held-out set (42 photos):

| City rules | Contaminated photos | Caught automatically | Precision of automatic flags | Caught incl. one-tap review | Clean carts passed with no flag |
|---|---|---|---|---|---|
| New York City | 24 of 42 | 71% | 74% | 88% | 12 of 18 |
| San Francisco | 24 of 42 | 71% | 74% | 83% | 12 of 18 |
| Seattle | 23 of 42 | 74% | 77% | 87% | 14 of 19 |

Tuning set (41 photos, where the cut-offs were chosen):

| City rules | Contaminated photos | Caught automatically | Precision of automatic flags | Caught incl. one-tap review | Clean carts passed with no flag |
|---|---|---|---|---|---|
| New York City | 25 of 41 | 72% | 78% | 88% | 11 of 16 |
| San Francisco | 26 of 41 | 69% | 78% | 85% | 10 of 15 |
| Seattle | 25 of 41 | 64% | 73% | 80% | 10 of 16 |

- The results hold on photos the cut-offs never saw: on the held-out set (NYC rules) 71% of contaminated carts are flagged automatically at 74% precision, and 88% are surfaced once the review queue is included; 31% of photos need at least one confirmation tap.
- The second stage is what makes the cart decision usable: ROC AUC for "is this cart contaminated?" rises from **0.65** with the detector alone to **0.76** with crop verification on the held-out set (0.59 → 0.74 on the tuning set).
- Labels: the project team labelled every photo; a second, blind labelling pass by a different vision-language model agrees on "contaminated under NYC rules" with Cohen's κ = 0.71 (held-out) and 0.70 (tuning), so the labels themselves carry some noise ([`label_agreement.py`](eval/label_agreement.py)).
- Why the auditor stays in the loop: on the held-out set 6 of 18 clean carts still get an automatic flag. If a pilot counted the model's automatic flags alone (sensitivity 0.71, specificity 0.67), a true difference between arms would shrink to about 0.71 + 0.67 − 1 = 0.38 of its size, needing about 7 times as many carts. So the pilot outcome is the auditor-reviewed audit: the auditor checks every flagged item and adds missed ones before saving (the Pilot tab says so next to the sample size).

Which items it gets right on the held-out photos (an item counts as found when it is shown on screen, ≥20% probability):

| Item | Photos with it | Precision | Recall | Photos wrongly showing it |
|---|---|---|---|---|
| Plastic bag | 18 | 0.75 | 0.83 | 5 |
| Cardboard / paperboard box | 16 | 0.92 | 0.75 | 1 |
| Plastic bottle / jug | 14 | 0.92 | 0.86 | 1 |
| Paper / newspaper / mail | 12 | 1.00 | 0.17 | 0 |
| Metal can | 9 | 0.53 | 0.89 | 7 |
| Glass bottle / jar | 8 | 0.50 | 0.12 | 1 |
| Rigid plastic container / cup | 6 | 0.42 | 0.83 | 7 |
| Plastic film / wrapper | 5 | 0.22 | 0.40 | 7 |

Bags, bottles and cardboard are reliable. Plastic film is shown on 7 photos that have none, but only one of those carts was otherwise clean. The 6 automatic flags on clean held-out carts come from a plastic bag (2 photos) and one photo each of film with food scraps, foam, electronics and clothing. Rigid containers and metal cans are over-reported, and paper and glass are often missed, but all four are accepted in the three cities, so these errors do not change a cart's verdict. Items with fewer than five photos are in [`cart_eval_browser_cartset_test.json`](eval/results/cart_eval_browser_cartset_test.json).

**Item detection on TACO** (litter photos, test split of 750 images, box IoU ≥ 0.5; detector queries were pruned on the separate dev split):

| Item | Boxes | Detector only | With verification |
|---|---|---|---|
| Plastic film / wrapper | 347 | 0.05 | 0.06 |
| Plastic bottle / jug | 165 | 0.40 | 0.49 |
| Rigid plastic container / cup | 117 | 0.13 | 0.16 |
| Metal can | 117 | 0.52 | 0.50 |
| Cardboard / paperboard | 104 | 0.31 | 0.17 |
| Foam / Styrofoam | 73 | 0.10 | 0.13 |
| Glass bottle / jar | 60 | 0.11 | 0.15 |
| Plastic bag | 40 | 0.16 | 0.31 |
| Beverage carton | 25 | 0.05 | 0.17 |
| **Mean over 15 items with ≥5 boxes** | | **0.165** | **0.204** |

AP50 per item. Candidates come from the browser detector; stage 2 here is the PyTorch SigLIP 2 reference. Verification helps most on bags, bottles and cartons and lowers cardboard: on detector boxes that match a true cardboard box, the verifier's median probability for cardboard is 0.40 (0.75 for plastic bags), and on 24 of those 51 boxes another class scores higher, most often plastic film, carton or background.

**Speed and cost.**

| Device | Backend | One-time download | Seconds per photo |
|---|---|---|---|
| Laptop, Apple M5 Pro, Chromium (41 tuning cart photos) | WebGPU, both stages | 191 MB | 2.1 (detector 0.8 + verifier 1.2) |
| Same laptop (42 held-out cart photos) | WebGPU, both stages | 191 MB | 1.5 (detector 0.5 + verifier 1.0) |
| Same laptop, CPU only, under load | WASM, detector stage only | 226 MB | 73 |

Phones were not measured; `bench.html` measures any device in a few minutes.

- Hosting is a static site; there is no server and no API key. Photos never leave the device.
- The model download is one time and cached, so routes work offline. On the live site the first visit took 37 s to download and load both models on our connection, then 2.3 s for the first photo.

What these numbers mean: zero-shot recognition of crumpled items in a cluttered cart is hard, so CartCheck is designed as an **auditor's assistant**: it surfaces likely contaminants with the rule attached and asks for a tap when unsure, rather than tagging residents automatically. A city can add a local problem item by adding a text query to [`items.json`](app/src/rules/items.json) and re-running `eval/verify_crops.py --write-text` for its verifier text embedding, with no model training.

## How it is built

```mermaid
flowchart LR
  A[Phone camera] -->|re-encoded, no EXIF| B[Stage 1: OWLv2\nopen-vocabulary boxes\nWebGPU 4-bit]
  V[items.json\n20 items, text queries,\ncut-offs] --> B
  B --> C[Cross-item NMS\ntop 40 candidates]
  C --> S[Stage 2: SigLIP 2 crop check\nprobability of the proposed item\nvs. all items + background]
  T[siglip-text.json\nprecomputed text embeddings] --> S
  S --> D[Rule engine\nNYC / SF / Seattle packs\nquote + URL + check date]
  D --> E[Cart score\nOK / tag / do not collect\nunsure contaminants -> review]
  E --> F[PDF tag\nannotated photo + QR]
  E --> G[(IndexedDB audits)]
  G --> H[Route dashboard, CSV]
  G --> I[Pilot: arms, sample size, DiD]
```

- `app/` — React + TypeScript + Vite. Both models run in a Web Worker with [Transformers.js](https://github.com/huggingface/transformers.js): the ONNX export of [OWLv2](https://huggingface.co/onnx-community/owlv2-base-patch16-ensemble-ONNX) proposes boxes, the image tower of [SigLIP 2](https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX) embeds each crop, and the main thread compares it with the precomputed text embeddings. Rule packs are plain JSON in `app/src/rules/packs/`.
- `eval/` — evaluation harness shared with the app: the same `items.json`, the same post-processing (`common.py` mirrors `postprocess.ts`, `verify_eval.item_probs` mirrors `verify.ts`), detector query pruning on the TACO dev split (`prune_queries.py`), the PyTorch verifier reference and text embeddings (`verify_crops.py`), decision-rule comparison with cross-validation (`verify_eval.py`) and the cart-photo evaluation (`cart_eval.py`).
- Unit tests (Vitest) cover the rule packs (every item has a rule and a cited source), cart scoring and review, the verifier probabilities, duplicate removal, the tag message rules, pilot randomization, the sample-size formula and the difference-in-differences. GitHub Actions runs them before every deploy of the live app ([workflow](.github/workflows/pages.yml)).
- Deployment plan for a city or hauler: [`docs/deployment.md`](docs/deployment.md).

### Run it locally

```bash
cd app
npm ci
npm test
npm run build && npx vite preview   # open http://localhost:4173
```

Optional self-hosted models (for offline networks or local testing): `eval/fetch_model.sh app/public/models`, then open the app with `?model=local`.

### Reproduce the evaluation

```bash
# 1) In a WebGPU browser open bench.html?set=cartset (and bench.html?set=./cartset_test/index.json),
#    run it and download the JSONL (results/browser_cart_final_2stage.jsonl and
#    results/browser_cartset_test_2stage.jsonl are our runs). TACO images are not redistributed:
#    fetch them with eval/download_taco.py and serve an index.json next to them to bench them too.
cd eval
python prune_queries.py results/browser_taco_prune_input.jsonl          # detector queries (TACO dev split)
python verify_crops.py results/browser_cart_final.jsonl cartset/images results/verify_cart.jsonl --write-text
python cart_eval.py results/browser_cart_final_2stage.jsonl browser     # cart-photo evaluation (browser models)
python verify_eval.py results/browser_cart_final_2stage.jsonl           # rule comparison, AUC, cross-validation
python cart_eval.py results/browser_cartset_test_2stage.jsonl browser cartset_test   # held-out photos, same settings
python verify_eval.py results/browser_cartset_test_2stage.jsonl --set cartset_test
python label_agreement.py cartset_test cartset_test/labels.json cartset_test/labels_b.json
python label_agreement.py cartset cartset/labels.json cartset/labels_b.json
python verify_eval.py results/browser_cart_final_2stage.jsonl results/verify_taco.jsonl   # TACO test AP
python export_summary.py                                                # numbers shown in the app
```

## Limits

- Contamination is estimated from item count and detected area, not weight; weight-based MRF audits are still needed for tonnage reporting.
- TACO shows litter on the ground, not the inside of carts; the cart photo sets are small (41 + 42 photos), and two independent labelling passes agree well but not perfectly (κ ≈ 0.7).
- The three rule packs cover common items only and must be re-checked when cities change their guidance (every rule shows its check date).
- The browser verifier uses 4-bit weights; its scores differ from the full-precision SigLIP 2 (mean logit difference about 0.9 on our crops), which is why the cart results above come from the browser models themselves. `bench.html` feeds the original photo file while the audit screen first re-encodes it without metadata, so scores can differ slightly between the two.
- On cart photos we measured whether each item type is present in the photo, not whether each box sits on the right object; box placement is measured only on TACO.
- Phones were not measured. The cart photo sets are mostly bins seen from the side or at an angle, not the straight-down view an auditor would take, so field accuracy may differ.
- Without WebGPU the CPU fallback is slow (more than a minute per photo on our laptop); recent Chrome, Edge and Safari support WebGPU.
- The effect of the tags themselves has not been measured yet; that is what the pilot is for.

## What's next

1. Run the three-arm pilot with a city recycling team or hauler on two to three routes.
2. Collect consented cart photos from the pilot (with the auditor's corrections as labels) and fine-tune a small detector for carts; keep the text-query path for new local items.
3. Add rule packs for more cities, with a review workflow for the city's own staff.
4. Optional SMS/email follow-up for households that opt in.

## Credits & licenses

| Component | License | Use |
|---|---|---|
| [OWLv2](https://huggingface.co/google/owlv2-base-patch16-ensemble) (Google) and its [ONNX export](https://huggingface.co/onnx-community/owlv2-base-patch16-ensemble-ONNX) | Apache-2.0 | Stage 1: open-vocabulary detector |
| [SigLIP 2](https://huggingface.co/google/siglip2-base-patch16-224) (Google) and its [ONNX export](https://huggingface.co/onnx-community/siglip2-base-patch16-224-ONNX) | Apache-2.0 | Stage 2: crop verification |
| [Transformers.js](https://github.com/huggingface/transformers.js), ONNX Runtime Web | Apache-2.0, MIT | In-browser inference |
| [TACO](http://tacodataset.org) | CC BY 4.0 (annotations) | Threshold tuning and evaluation (images not redistributed) |
| Cart photos in `eval/cartset`, `eval/cartset_test` and `app/public/samples` | CC BY / CC BY-SA / CC0, see [cartset](eval/cartset/attribution.json) and [cartset_test](eval/cartset_test/attribution.json) attribution | Evaluation and demo |
| React, Vite, Tailwind CSS, Chart.js, react-chartjs-2, jsPDF, qrcode-generator | MIT | App |
| Dexie | Apache-2.0 | On-device storage |

Rule text is quoted from the public sorting pages of NYC DSNY, Recology San Francisco and Seattle Public Utilities, with links. This project is not affiliated with those agencies.

The code was written with the help of AI coding assistants. CartCheck's own code is released under the [MIT License](LICENSE).
