# towscope.com

Static landing site for TowScope, served by GitHub Pages from this repo's root (custom domain in `CNAME`). No build step.

## Pages
| URL | File |
|---|---|
| `/` | `index.html` (hero, offer calculator, how it works, who it's for, weight database, towing features, FAQ, early access, vehicle request) |
| `/junk-car-offer-calculator/` | `junk-car-offer-calculator/index.html` |
| `/scrap-car-value-calculator/` | `scrap-car-value-calculator/index.html` |
| `/tow-job-profit-calculator/` | `tow-job-profit-calculator/index.html` (check an offer / price a tow) |
| `/vehicle-weight-lookup/` | `vehicle-weight-lookup/index.html` (verified-only curb weight lookup + request form) |
| `/scrap-price-per-ton-converter/` | `scrap-price-per-ton-converter/index.html` (net ton / gross ton / cwt / lb, per-car value, price needed for a target) |
| `/scrap-yard-comparison/` | `scrap-yard-comparison/index.html` (2–3 yards ranked by dollars left after deductions and haul; rate to tie, extra trip miles) |
| `/salvage-auction-bid-calculator/` | `salvage-auction-bid-calculator/index.html` (max bid after premium, fees, tax, storage, haul; walk-away bid; cash limit) |
| `/privacy/` | `privacy/index.html` |

Second-wave routes (`/scrap-metal-weight-calculator/`, `/towing-cost-calculator/`, `/vehicles/…`) are reserved but not published yet. Add each new page to `sitemap.xml`.

## Code
- `assets/calc.js` pricing math (pure, unit-tested). Rules from the pricing spec: payout = lbs × rate ÷ unit pounds; max offer = payout − transport − profit, never rounded up.
- `assets/app.js` binds the calculators (offer mode, and `data-mode="value"` on the scrap value page where yard payout is the main result) and forms. The visitor's yard rate settings are remembered in their browser only.
- `assets/tow-calc.js` tow job profit math (pure, exact BigInt fractions, unit-tested in `tests/tow-calc.test.js`). `assets/tow-app.js` binds that page. Saved truck costs use their own key `towscope:tow-profile`, written only when the visitor presses Save; the scrap pages' `towscope:yard-prefs` is never touched.
- `assets/convert.js` scrap price unit conversion (pure, exact BigInt fractions, unit-tested in `tests/convert.test.js`); `assets/convert-app.js` binds the converter page. It reads `towscope:yard-prefs` to prefill the quote but never writes it.
- Vehicle weight lookup: the list in `vehicle-weight-lookup/index.html` (between `<!-- weights:start -->` and `<!-- weights:end -->`) is generated from the scrap-db file `data/references/us_manufacturer_weights.csv` (US manufacturer curb weights only) by `scripts/export-site-weights.py` in the scrap-db folder. Regenerate it there when new vehicles are verified; never paste unverified catalog estimates in. `assets/lookup.js` filters it. Each row links to `/junk-car-offer-calculator/?weight=N`; `app.js` prefills the weight field from `?weight=` without touching saved settings.
- `assets/hooks.js` **stubs** for signup storage (`TowScope.submitLead`) and analytics (`TowScope.track`). Nothing is sent anywhere yet: leads go to the visitor's localStorage and events to the console. Replace these two functions once a backend and analytics tool are chosen.
- `assets/site.css` styles ("Scale Ticket" design: charcoal, paper white, safety orange; Barlow Condensed, IBM Plex Mono, Inter).

- `assets/exact.js` exact BigInt fraction math shared by the two tools below.
- `assets/yard-calc.js` + `assets/yard-app.js` scrap yard comparison (tests in `tests/yard-calc.test.js`). Saved yards: `towscope:yard-profiles`, written only on "Save these yards".
- `assets/auction-calc.js` + `assets/auction-app.js` salvage auction max bid (tests in `tests/auction-calc.test.js`). Fee settings: `towscope:auction-prefs`, written only on "Save fee settings".
- `assets/kit.js` shared pieces: truck profile (reads `towscope:tow-profile`; other tools merge only fuel, MPG, maintenance and time per hour, and only when the visitor presses Save), hand-offs between tools (`sessionStorage` `towscope:handoff`, applied only after the visitor confirms on the receiving page), what-if tables and printing. `assets/tow-extras.js` adds the what-if table and "use this trip cost" buttons to the tow page via tow-app.js's `tow:render` event.
- Hand-off rule: only the trip's cost moves between tools (fuel, wear, tolls, driver pay, overhead). Club/app fees, towing revenue, hourly targets and minimum quotes never move, so nothing is counted twice.

## Assets
- `assets/fonts/` self-hosted Latin subsets (OFL 1.1, see `assets/fonts/LICENSE.md`); no Google Fonts request.
- `assets/img/` CC0 photos from Wikimedia Commons in the TowScope duotone, AVIF/WebP at 480/760/1140 px plus a JPEG fallback, and 1200×630 `og-*.jpg` share cards. Sources and licenses: `assets/img/CREDITS.md` and the privacy page.

## Run locally
```
python3 -m http.server 8080     # then open http://localhost:8080
node --test tests/*.test.js     # calculator math tests
```

## Keep
`CNAME`, `.nojekyll`, `robots.txt`, `sitemap.xml` and the IndexNow key file `a473fe4f0ef6e2381303b6d053051da3.txt`. Search Console and Bing are verified by DNS.
