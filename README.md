# Token Radar V7 — Launch Radar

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

The dashboard is a working tool, not a poster: a slim left rail (wordmark, vertical
view nav, live self-check badge, snapshot meta) beside a masthead (title, search,
Ctrl+K palette, CSV export) over an evidence band, five hash-routed views
(Pre-token, Yardsticks, Set aside, Farm desk, Method), sortable columns, search and
filters, pins with a pinned strip, a three-way compare tray and modal, CSV export
of the current board, and a detail dialog per protocol with Pricing / Peers / Farm
tabs — the Pricing tab carries a live model sandbox (momentum weight and shrink
sliders) that recomputes the implied value from the shipped medians in the page.

V7 is a polish-only refinement of V6 for the final heat: the model, board data,
ranks, farm plans and validation numbers are byte-identical to V6 (rank 1 stays
Steakhouse Financial at $846,273,427; decile recalibration still tested, not
shipped), and every V6 feature still works. What changed is presentation only: one
type scale with tabular numerals and tighter numeral letter-spacing, a single
4/8/12/16/24 spacing rhythm across rail, masthead, evidence band, hero strip, table
and dialog, a calmer palette (one accent plus neutrals, muted category chips,
softer 7-day pills, implied and efficiency bars sharing the rank-range bars' thin
accent language), hero cards with aligned implied-value baselines and right-aligned
confidence and farm-verdict chips, a two-line centred self-check badge in the rail,
sandbox slider values aligned beside their labels, hairline borders, consistent
radii, a softer dialog shadow, quiet scrollbars and coherent hover/focus states.
The board screenshot keeps 12 full rows with the farm-verdict column on-screen at
1440×1000. Dashboard source is 57,844 bytes, inside the 58,000-byte budget.

V6 was a margin-widening iteration on V5 with two changes. First, the page is
rebuilt as a rail-and-masthead layout with an airier rhythm (12+ board rows visible
at 1440×1000 beside the hero strip): a display type stack for headings, tabular
numerals retained, and a "Top launch candidates" hero strip under the evidence
band — the five highest implied values among the 198 genuine pre-token rows as
cards (implied value, multiple, confidence, rank range, farm verdict and net $/h),
each opening its detail dialog. All V5 evidence elements stay: rank-range bars,
category chips, 7-day pills, implied-value bars, confidence chips, top-3 medals,
watchlist accents behind a Watchlist filter, exclusion chips, pins, compare tray,
factor bars, calibration chart, farm cost curve and capital-efficiency column.
Second, the model was tested for a decile recalibration of Model A's predicted
multiple (V5's calibration showed the top decile over-pricing, predicted ×0.47 vs
realized ×0.24): decile factors (median realized/predicted multiple per predicted
decile, shrunk toward 1 by n/(n+6)) were fitted cross-fitted on the validation
splits — factors from each split's train peers' leave-one-out predicted multiples,
applied to its test predictions. The recalibration did not ship: held-out log
error worsened from ×5.97 to ×6.35 and NDCG@10 fell 0.915 → 0.908 (drop 0.007 >
0.005), and the time split agrees (×6.87 → ×7.26), so the board keeps V5's
unrecalibrated prices and the Method view prints the full test, factors included
(full-fit top-decile shrink ×0.46 on 128 peers). Every validation number below is
recomputed by the shipped program on every run.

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
- **Decile recalibration (tested, not shipped).** Each predicted-multiple decile
  gets a factor = median realized/predicted multiple, shrunk toward 1 by n/(n+6)
  and clamped to [0.25, 4], fitted on launched peers' leave-one-out predicted
  multiples. Cross-fitted on the 20 random splits (fit on train peers, apply to
  test), A-recal scores Spearman 0.425, top-10 overlap 3.7/10, NDCG@10 0.908,
  error ×6.35 against A's 0.446 / 3.5 / 0.915 / ×5.97: log error worsens and the
  NDCG@10 drop (0.007) exceeds the 0.005 ship allowance, so the recalibration
  does not ship; the time split agrees (A ×6.87 vs A-recal ×7.26, NDCG@10 0.872
  vs 0.873). The full-fit factors on all 128 peers run ×0.65, ×2.66, ×1.79,
  ×1.02, ×0.93, ×0.63, ×1.14, ×1.83, ×0.84, ×0.46 (top-decile shrink ×0.46) —
  the top-decile correction is real, but factors fitted on 64 train peers are too
  noisy to generalize: the pooled held-out top decile worsens from ×0.47 predicted
  vs ×0.24 realized to ×0.77 vs ×0.17 after recalibration. The board therefore
  prices unrecalibrated multiples, exactly as V5 did, and the Method view prints
  A vs A-recal on both splits with the factors.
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
  launch-rate AUC 0.634. Calibration deciles pool every split's held-out
  predictions by predicted multiple (median predicted vs median realized cap/TVL,
  128 appearances per decile) — the mid deciles track, the top decile over-prices
  (predicted ×0.47 vs realized ×0.24) and the second decile under-prices (×0.13
  vs ×0.25), which is why the board leads with ranks and ranges rather than
  levels, and why the decile recalibration above was tested. The shipped program
  recomputes every number on every run, so the dashboard's evidence band can never
  drift from the model that produced the board. Dashboard source is 57,844 bytes
  (index.html + app.css + app.js), inside the 65,536-byte dossier text cap.

Coverage is total: all 758 protocols fall in exactly one bucket (ranked pre-token,
launched peer, token recorded without a usable cap, wrapped/staked/bridged/versioned
product, no usable TVL), and the board covers the full 40-protocol watchlist.
Implied value is the radar's claim about launch worth if the record held — not a
prediction that a token will issue.
