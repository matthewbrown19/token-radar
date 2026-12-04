# SIGNAL — Token Launch Radar v2

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/matthewbrown19/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/matthewbrown19/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

SIGNAL ranks pre-token protocols in the sealed DefiLlama snapshot by estimated circulating market cap conditional on a token. Each protocol has a screening decision, valuation inputs, peer evidence and a costed farming scenario. The static dashboard and build run offline with Node 22 and the standard library.

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts \
  --input <path-to-snapshot.json> --selftest
```

Open `out/dashboard/index.html` from disk. Category, chain, verdict, search and sort filters work locally. Filtered views have shareable hash routes and CSV export. On phones, rank and verdict sit beside the protocol name. Sorting by TVL or expected reward reveals that column, with horizontal scroll contained in the table.

## Snapshot accounting

The 2026-11-14 snapshot contains **758 protocols**. **198** are ranked, including all **40** watchlist slugs and **158** additional candidates.

| Lane | Count |
| --- | ---: |
| Ranked pre-token | 198 |
| Token recorded | 416 |
| Exchange | 42 |
| Bridge | 43 |
| Staking derivative | 43 |
| Named derivative | 5 |
| Versioned product | 11 |
| Below the $5M research floor | 0 |
| TVL unavailable | 0 |

A recorded market cap, CoinGecko ID or symbol takes precedence. The category and name screens then exclude exchanges, bridges, staking and named derivatives, and versioned products in that order. Independent tokenless candidates need at least $5M of reported TVL. Parent and subsidiary links are absent from the snapshot, so the screens rely on recorded category and name. Excluded rows retain all ten raw fields and reference calculations in the universe view.

## Market-cap fit and held-out error

The same 128 positive-market-cap, positive-TVL anchors are used to reproduce the v1 baseline and evaluate v2. Both models use reorthogonalized QR ordinary least squares, with the predictors and targets in natural-log space. Let `x = ln(TVL in USD / 100,000,000)`. The full v2 fit is `ln(cap in USD) = 16.541797 + 0.515043 × x + 0.008843 × x²`. The board ranks by the exponentiated point estimate. Detail views show each input, coefficient and signed contribution to the fitted log cap.

| Held-out test | v1 median factor | v2 median factor | v1 / v2 RMS log error | v1 / v2 P80 factor |
| --- | ---: | ---: | ---: | ---: |
| Leave-one-out (128 predictions) | ×3.398721 | ×3.375968 | 2.107240 / 2.122807 | ×11.426049 / ×11.453686 |
| Walk-forward (66 train, 29 test) | ×3.411342 | ×2.824171 | 2.305498 / 2.303609 | ×10.679315 / ×13.193798 |

The median factor is the exponential of the median absolute log error. Walk-forward fits the older 70% of dated anchors, through 2025-01-29, and tests the newer 30%, from 2025-02-07. The 33 undated anchors enter LOO and the full fit. Both cohorts use the TVL and caps measured in the sealed snapshot.

**Kept** — Log TVL and squared log TVL. Removing log TVL leaves the square-only fit at ×3.976876 LOO / ×3.989719 walk. Removing the square reproduces the v1 row. Each retained term helps both medians.

**Dropped** — Each candidate below was tried on the quadratic fit. Train-dependent cutoffs, category levels and weights were recomputed inside each training fold. Every variant failed to lower both medians.

| Variant | LOO factor | Walk factor |
| --- | ---: | ---: |
| Huber IRLS, δ = 2 | ×3.593521 | ×3.049022 |
| TVL leverage weights | ×3.437787 | ×2.814891 |
| TVL winsorization, P05–P95 | ×3.500740 | ×2.886097 |
| Cap-to-TVL winsorization, P05–P95 | ×3.562047 | ×3.103199 |
| TVL hinge at $100M | ×3.698505 | ×3.101258 |
| Cubed log TVL | ×3.559070 | ×3.315167 |
| Category family indicators | ×3.259930 | ×5.303104 |
| Exact-category ridge, λ = 8 | ×3.811772 | ×3.350576 |
| Family and exact-category ridge, λ = 8 each | ×3.696617 | ×3.028840 |
| Clipped 7-day change | ×3.629054 | ×2.811606 |
| Log listed age | ×3.610373 | ×5.362501 |
| Log chain count | ×3.873301 | ×3.122413 |
| Multichain indicator | ×3.435704 | ×3.033663 |

The 7-day trial used `asinh(clamp(change, −30, 30) / 15)` with zero for a missing value. The age trial used `ln(1 + age_days / 365)` with a 365-day missing-date reference. The chain trial used `ln(max(1, chain_count))`. Additional local trials rejected other Huber thresholds, ridge strengths, TVL hinges and scales, category-related structural flags and weights, log weekly change and capped age. For example, a $250M hinge reached ×2.728966 walk but ×3.482870 LOO, and family ridge with λ = 2 on the quadratic fit reached ×3.268713 LOO but ×4.279124 walk.

Design leverage flags 6 anchors above twice its mean. The largest leverage values are OKX (0.267), Lido (0.207) and SSV Network (0.128). The methodology view pairs each with its signed LOO residual. The same two tests guide model selection and report accuracy, so scores can be optimistic. The walk split tests transfer across listing vintages. Historical prices, launch outcomes and the economics of failed protocols are absent. Structural products can contribute valuation anchors, and the walk-forward P80 worsened even as the median improved.

## Ranges and incomplete inputs

Signed LOO residuals (actual log cap minus predicted log cap) supply P10–P90 endpoints. On the sealed snapshot they multiply the fitted cap by **0.061546× to 9.538944×**. The range is an empirical prediction band on circulating market cap. Values are rounded to USD and bounded to $1–$100T.

| Range coverage check | Inside | Below | Above |
| --- | ---: | ---: | ---: |
| Residuals used to set the range | 102/128 (79.7%) | 13 | 13 |
| Five-fold range cross-fit | 102/128 (79.7%) | 13 | 13 |
| Walk-forward range | 21/29 (72.4%) | 1 | 7 |

Each cross-fit uses LOO residuals from its four training folds to build the band. Walk-forward uses LOO residuals from the 66 older anchors. The nominal target is 80%. The newer cohort misses mainly above the upper endpoint.

- **Missing or nonpositive TVL** puts an otherwise eligible record in the unranked TVL-unavailable lane. Its low-confidence reference uses the median anchor TVL of **$32,575,274**. Missing TVL and extrapolation beyond the observed anchor span both multiply the log residual distances by **1.5**. This widening is a heuristic. The supplied snapshot has no missing TVL and one ranked extrapolation, Nucleus.
- **Missing 7-day change** leaves the valuation and range unchanged because the fit omits that field. Four records are missing change, including two ranked rows.
- **Missing listing date** leaves the valuation and range unchanged and weakens the odds evidence. The estimate skips the dated cohort, falls back to the broader prior and discounts odds at a 365-day reference. The snapshot has 113 undated records, including seven ranked rows. Their detail views identify when the dated cohort is unavailable.

## Peer odds and calibration

Eligible peers pass the structural screens, have at least $5M TVL and can be token-recorded or tokenless. A beta-smoothed global rate `(k + 1) / (n + 2)` backs off sparse categories. The exact category, category/size and category/size/age estimates use prior weights of 12, 8 and 8 peers respectively. Size bands are under $50M, $50–250M and $250M or more. The dated bands start at 0, 180, 365, 730 and 1,460 days. The age rate is the lowest smoothed band rate through the subject's age, and odds are divided by `1 + age_days / 730`. A cohort with fewer than eight peers is flagged as sparse.

V2 adds a constrained logistic recalibration of those age-adjusted scores. Peers are sorted by slug and split into five interleaved folds. For each fold, the other four supply the peer counts and fit a slope in [0, 1] and intercept to their own leave-one-out scores by binomial likelihood. Each eligible protocol uses its own held-out prediction. When category, TVL and the peer pool are fixed, increasing age cannot increase the forecast. The detail view exposes the counts, smoothing, age adjustment, fold coefficients and raw and calibrated odds.

There were **442 held-out peers**, of which **244 (55.2%)** recorded tokens. Lower Brier and calibration error are better. Calibration error is the weighted absolute gap between mean prediction and token frequency in the five equal-width bins.

| Score | Brier | Calibration error |
| --- | ---: | ---: |
| Raw age-adjusted peers | 0.288805 | 20.390% |
| Recalibrated peers | 0.241855 | 1.382% |
| Smoothed training prevalence alone | 0.247713 | 0.031% |

| Calibrated prediction band | Peers | Mean prediction | Observed token rate |
| --- | ---: | ---: | ---: |
| 0–20% | 0 | — | — |
| 20–40% | 12 | 33.39% | 33.33% |
| 40–60% | 316 | 52.87% | 53.80% |
| 60–80% | 114 | 64.20% | 61.40% |
| 80–100% | 0 | — | — |

The prevalence baseline places every row in one bin. Calibration measures recorded token status in the cross-section. Launch times, failed projects, censoring and future outcomes are unobserved, so the farming model uses the calibrated score as a launch-odds proxy.

## Farming and verification

Each scenario uses $500 capital, 30 days, two active hours and eight transactions. The first recorded chain sets the gas budget, alongside fixed application fees, capital opportunity cost and a risk reserve. Expected reward is the implied cap times peer odds times a central 0.001% share. Low and high scenarios change both the valuation and share. Net per hour and break-even share include all four modeled costs. Access, mandates, eligibility and any actual airdrop require independent verification.

V2 yields **59 FARM, 83 THIN and 56 SKIP** versus v1's **32 / 68 / 98**. FARM clears $15 net per hour in the central scenario and passes the retail product screen. THIN is positive below the hurdle. SKIP covers nonpositive net or unverified retail product fit. These counts describe the stated scenario.

`--selftest` verifies rank and watchlist coverage, rebuild determinism, independently calculated OLS coefficients and holdouts, monotone peer odds, synthetic missing-input paths, calibration counts and farm arithmetic. It runs the serialized scoring function in a separate JavaScript context and compares its board and evidence with Node's results.

The build writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and the vendored `dossier.json`. The dashboard uses the same deterministic engine and embeds a compact build audit in its HTML. For visual verification, run `node scripts/screenshots.mjs` with Puppeteer and an offline Chromium. The script checks three views at 1440px and the layout at 390px and 320px, then publishes the three PNGs under `screenshots/` within the 512 KiB cap. Rebuild after screenshot generation so `out/` and the dossier use the same images.
