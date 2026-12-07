# Token Radar V5 — Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Agusstyo/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard)
[![reward](https://make.fun/badge/token-radar-01/Agusstyo/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

An evidence-first token launch radar for make.fun's token-radar-01 bounty. It reads the
frozen DefiLlama snapshot (758 protocols, 2026-11-14), prices the 198 protocols that
record no token yet from the snapshot's own 128 launched peers, and ranks them by
implied launch value — each row carrying a bootstrap rank range, a confidence level,
a shrunk launch rate, and a costed farm plan with an expected-value verdict. The board
leads with its evidence: full coverage accounting for all 758 protocols (including the
wrapped/staked/bridged products excluded from ranking, named on the board), held-out
validation of the shipped model against a size-curve and TVL-only baselines, and a
self-check line, so a reader can judge the ranking before trusting it.

The dashboard is a working tool, not a poster: five hash-routed views (Pre-token,
Yardsticks, Set aside, Farm desk, Method), sortable columns, search and filters, pins
with a pinned strip, a three-way compare tray and modal, a Ctrl+K command palette, CSV
export of the current board, and a detail dialog per protocol with Pricing / Peers /
Farm tabs — the Pricing tab carries a live model sandbox (momentum weight and shrink
sliders) that recomputes the implied value from the shipped medians in the page.

V5 is a visual-craft and per-row-evidence iteration on V4; the model math is
unchanged and every validation number below is recomputed by the shipped program.
The board gets a design system: tabular numerals with right-aligned numeric
columns, sticky headers, category color chips, rank-range bar glyphs with a
point-rank dot, top-3 rank medals, 7-day pills, implied-value bars, confidence
dot-and-label chips, denser rows (14+ visible at 1440×1000), watchlist rows
accent-marked with a W marker behind a Watchlist filter chip, and a header
self-check badge ("✓ 758 accounted · 40/40 · checks pass") computed in the page
from the shipped data. The detail dialog deepens: the Pricing tab shows factor
contribution bars (ln of multiple / momentum / maturity / breadth, diverging
from ×1.000) above the full-precision arithmetic and sandbox; the Peers tab adds
the five nearest peers by TVL beside a calibration mini-chart; the Farm tab plots
cumulative cost and expected-points timelines from the shipped per-step costs.
The Farm desk adds a capital-efficiency column (net $/h per $100 of capital, with
bars), also carried into the compare modal and the CSV export.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22 standard library only; no install, no network. The program writes
`out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and
`out/dossier.json` (last, via the vendored `buildDossier`). Open
`out/dashboard/index.html` in a browser: `#board`, `#yardsticks`, `#setaside`,
`#farmdesk` and `#method` are the views, and `#detail/<slug>` opens a protocol's
dialog over the board.

## Method summary

- **Model A (ranking).** Each launched peer contributes r = ln(market cap / TVL).
  A protocol's multiple is exp of the shrunk weighted mean of the market median
  (weight 5), its family median (weight 3) and its category median (weight
  min(category peers, 8)). Implied value = TVL × multiple × momentum
  (1 + 0.30·tanh(change_7d/25)) × maturity (0.82 + 0.33·min(age/1460, 1)) × breadth
  (1 + 0.04·min(chains − 1, 5)). Rows sort by implied value, slug on ties.
- **Model B (cross-check).** A Huber IRLS fit of ln(cap) on ln(TVL) over the same
  peers, with category offsets shrunk by n/(n+6), plotted on every detail view.
- **Uncertainty.** 200 seeded bootstrap refits of the multiple book give each row a
  2.5–97.5% rank range and implied-value range, plus a confidence level (High:
  ≥8 category peers and range ≤40 ranks; Medium: ≥4 peers or range ≤90; else Low).
  Held-out rank-range coverage is 37% — the ranges carry book uncertainty only, not
  full model error, and the page says so.
- **Cap.** Implied value is capped at 2.5×TVL. The cap is itself validated: on the
  20 held-out splits it changes neither NDCG@10 (0.915 either way) nor pricing
  error (×5.97 either way), because it binds on no board row today — it ships as a
  guard against extrapolation, and the Method view prints the test.
- **Launch rates.** Category launch shares shrunk toward the market base rate
  ((L + 6·base)/(L + P + 6)); held-out odds AUC 0.634 is reported honestly as a
  weak signal, used for farm economics, never for ranking.
- **Farm plans.** Ten costed steps per protocol, scaled per protocol: capital by
  TVL percentile ($500 top decile down to $50), hold days by category × age, gas
  priced per chain and per step. The program ships each step's cost (they sum to
  the plan cost C) and an activity-weighted expected-points split per step, so the
  dialog can plot cumulative cost against cumulative points. EV is shown under
  both a pro-rata share and a square-root share of a 5% airdrop pool; the verdict
  (FARM / MAYBE / SKIP at net $10/h and $1/h) reads the square-root model, with
  pro-rata printed beside it so the assumption is never hidden. Capital efficiency
  (net $/h per $100) is printed beside both. Deposit principal is recoverable.
  The Farm desk view ranks the top 25 plans by net $/h.
- **Validation.** 20 seeded 50/50 splits of the 128 launched peers compare Model A,
  Model B and TVL-only on Spearman, top-10 overlap, NDCG@10 and mean |log error|
  (Model A: Spearman 0.446, top-10 overlap 3.5/10, NDCG@10 0.915, error ×5.97 vs
  TVL-only ×8.40). A time split (train on peers listed by 2024-02-18, test on
  later listings) checks the model across eras: Model A Spearman 0.310, top-10
  overlap 2.0/10, NDCG@10 0.872, error ×6.87. Rank-range coverage is 37% and
  launch-rate AUC 0.634. V5 also ships calibration deciles: every split's held-out
  predictions pooled and deciled by predicted multiple (median predicted vs median
  realized cap/TVL, 128 appearances per decile) — the mid deciles track, the top
  decile over-prices (predicted ×0.47 vs realized ×0.24) and the bottom
  under-prices (×0.09 vs ×0.07), which is why the board leads with ranks and
  ranges rather than levels. The shipped program recomputes every number on every
  run, so the dashboard's evidence strip can never drift from the model that
  produced the board.

Coverage is total: all 758 protocols fall in exactly one bucket (ranked pre-token,
launched peer, token recorded without a usable cap, wrapped/staked/bridged/versioned
product, no usable TVL), and the board covers the full 40-protocol watchlist.
Implied value is the radar's claim about launch worth if the record held — not a
prediction that a token will issue.
