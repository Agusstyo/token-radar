# Token Radar V8 — Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Agusstyo/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard)
[![reward](https://make.fun/badge/token-radar-01/Agusstyo/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

An evidence-first token launch radar for make.fun's token-radar-01 bounty. It reads the
frozen DefiLlama snapshot (758 protocols, 2026-11-14), prices the 198 protocols that
record no token yet from the snapshot's own 128 launched peers, and ranks them by
implied expected value: a fitted launch value (a gated blend of a peer-multiple book
and a Huber size curve) multiplied by launch odds^0.5 from a ridge-logistic model —
each row carrying a bootstrap rank range, a confidence level, its launch odds, and a
costed farm plan whose expected value is odds × value × 5% × share, net of gas and a
5% APR capital drag. The board leads with its evidence: full coverage accounting for
all 758 protocols (including the wrapped/staked/bridged giants excluded from ranking,
named on the board), held-out validation of the shipped model against its own
components and a TVL-only baseline, the γ and term-ablation ledgers that chose the
shipped formula, and a self-check line, so a reader can judge the ranking before
trusting it. Rank 1 is Polymarket International at $79,766,785 implied (value if it
launches $113,152,491, odds 49.7%).

The dashboard is a working tool, not a poster: a slim left rail (wordmark, vertical
view nav, live self-check badge, snapshot meta) beside a masthead (title, search,
Ctrl+K palette, CSV export) over an evidence band, six hash-routed views
(Pre-token, Watchlist, Yardsticks, Set aside, Farm desk, Method) plus a `#filtered`
deep link (FARM verdicts sorted by net $/h), sortable columns including value, odds
and net $/h, search and filters, pins with a pinned strip, a three-way compare tray
and modal, CSV export of the current board, and a detail dialog per protocol with
Pricing / Peers / Farm tabs. The Pricing tab shows the full arithmetic receipt
(TVL → multiple → curve → offset → blend → momentum → maturity → breadth → value →
×√odds → implied EV, adding to the dollar), a log-contribution waterfall, the size
curve with held-out peers in gold, and a live refit sandbox: γ and momentum sliders
plus an exclude-my-category toggle that refits the multiple book, the size curve and
the odds model in the browser and recomputes ranks; at the shipped settings it
reproduces the shipped implied value and rank exactly.

V8 replaces V7's ranking (pure Model A implied value) with a fitted value × odds
model, chosen by gates computed in-program on every run. The blend gate ships
wA = 0.6 (60% peer book, 40% size curve in log space) because held-out log error
improves 1.787 → 1.694 at equal NDCG@10 (0.915); the γ gate ships γ = 0.5 (best
random-split NDCG@10 0.917 with time-split drop 0.003 ≤ 0.005; γ = 1 is rejected on
its 0.035 time drop), at a stated cost in Spearman (0.449 → 0.432). The term ledger
ablates every factor: maturity and breadth survive at half strength, category
offsets are dropped (they hurt held-out log error on the time split), momentum stays
because the brief names 7-day growth, and a shuffled-Δ7d placebo confirms the ledger
can tell signal from noise. Decile recalibration stays tested, not shipped. The
final-heat cover is rebuilt around this evidence: the board screenshot leads with
the 758-protocol ledger, the quarantined giants by name (WBTC, Binance staked ETH,
Coinbase Bridge, USDT0, …), held-out NDCG and odds AUC, and top-5 cards showing
value, odds and net $/h; the detail screenshot is rank 1's receipt; the third is the
filtered FARM view sorted by net $/h. Dashboard source is 59,999 bytes, inside the
60,000-byte budget and the 65,536-byte dossier text cap; the dossier is 1,069,887
bytes.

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
`out/dashboard/index.html` in a browser: `#board`, `#watchlist`, `#filtered`,
`#yardsticks`, `#setaside`, `#farmdesk` and `#method` are the views, and
`#detail/<slug>` opens a protocol's dialog over the board.

## Method summary

- **Model A (peer book).** Each launched peer contributes r = ln(market cap / TVL).
  A protocol's multiple is exp of the shrunk weighted mean of the market median
  (weight 5), its family median (weight 3) and its category median (weight
  min(category peers, 8)). Base A = TVL × multiple.
- **Model B (size curve).** A Huber IRLS fit of ln(cap) on ln(TVL) over the same
  peers, with category offsets shrunk by n/(n+6). Base B = exp(a + b·ln TVL +
  offset_scale × category offset); the term ledger drops the offsets
  (offset_scale = 0), and every detail view plots the shipped curve solid with the
  full-offset curve dashed.
- **Blend (gated).** Value base = exp(0.6·ln A + 0.4·ln B), then × momentum
  (1 + 0.30·tanh(change_7d/25)) × maturity × breadth at the term-tested scales
  (maturity and breadth at half strength), capped at 2.5×TVL. The blend ships only
  if held-out log error improves over A with NDCG@10 drop ≤ 0.005; wA = 0.6 passes
  (log error 1.787 → 1.694, NDCG@10 0.915 → 0.915; time split 1.927 → 1.754,
  NDCG@10 0.872 → 0.876).
- **Launch odds (gated into ranking).** Ridge logistic regression (IRLS, ridge 1.0
  on slopes) over 470 protocols — 128 launched vs 342 that record no token —
  on logit(shrunk category launch rate), log1p(age in years) and log10(TVL) − 6.
  Held-out AUC 0.628, Brier 0.204; coefficients intercept −0.21, category +1.73,
  age +0.55 (positive: older no-token protocols in this cross-section launch more,
  not less — the record is cross-sectional, not a hazard), size +0.29. Ranking is
  implied EV = round(value × odds^γ) with γ = 0.5 chosen by the γ ledger (γ ∈
  {0, .25, .5, .75, 1} scored on random and time splits; best random NDCG@10 among
  time drops ≤ 0.005). Rows sort by implied EV, slug on ties.
- **Term ledger.** Each factor is ablated on both splits (ΔNDCG = full − ablated,
  Δlogerr = ablated − full; a term helps if ΔNDCG > 0.002 or Δlogerr > 0.01):
  momentum kept (brief names 7-day growth; time ΔNDCG +0.012), maturity shrunk,
  breadth shrunk, category offsets dropped (time Δlogerr −0.029), launch odds at
  γ = 0.5 kept (Δlogerr −0.228/−0.580), shuffled-Δ7d placebo does not help.
- **Uncertainty.** 200 seeded bootstrap refits of book + curve + odds give each row
  a 2.5–97.5% rank range and implied-value range, plus a confidence level (High:
  ≥8 category peers and range ≤40 ranks; Medium: ≥4 peers or range ≤90; else Low).
  Held-out rank-range coverage is 40.9% — the ranges carry refit uncertainty only,
  not full model error, and the page says so.
- **Cap.** Fitted value is capped at 2.5×TVL. The cap is itself validated on the
  held-out splits (the Method view prints the test): it ships as a guard against
  extrapolation, and the receipt shows the cap step explicitly.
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
- **Farm plans.** Ten costed steps per protocol, scaled per protocol: capital by
  TVL percentile ($500 top decile down to $50), hold days by category × age, gas
  priced per chain and per step. The program ships each step's cost (they sum to
  the plan cost C) and an activity-weighted expected-points split per step, so the
  dialog can plot cumulative cost against cumulative points. EV = odds × value ×
  5% × share under both a pro-rata share and a square-root share of a 5% airdrop
  pool; net = EV − gas − capital drag (5% APR over the hold), shown as a waterfall
  in the dialog. The verdict (FARM / MAYBE / SKIP at net $10/h and $1/h) reads the
  square-root model, with pro-rata printed beside it so the assumption is never
  hidden. Capital efficiency (net $/h per $100) is printed beside both. Deposit
  principal is recoverable. The Farm desk view ranks the top 25 plans by net $/h.
- **Validation.** 20 seeded 50/50 splits of the 128 launched peers plus a time
  split (train on peers listed by the median listing date, test on later listings)
  compare A, B, blends, the shipped value and TVL-only on Spearman, top-10
  overlap, NDCG@10 and mean |log error|. Random splits: A 0.446 / 3.5 / 0.915 /
  ×5.97; B 0.453 / 3.7 / 0.909 / ×5.20; blend 0.6 0.446 / 3.7 / 0.917 / ×5.48;
  shipped value 0.449 / 3.5 / 0.915 / ×5.44; TVL-only 0.459 / 3.8 / 0.912 / ×8.40.
  Time split: A 0.310 / 2.0 / 0.872 / ×6.87; B 0.315 / 2.0 / 0.850 / ×5.22; blend
  0.6 0.290 / 3.0 / 0.877 / ×6.00; shipped value 0.317 / 3.0 / 0.876 / ×5.78;
  TVL-only 0.347 / 3.0 / 0.875 / ×9.02. The shipped value misses by ×5.44 where
  TVL-only misses by ×8.40. Rank-range coverage is 40.9%, odds AUC 0.628 /
  Brier 0.204. Calibration deciles pool every split's held-out predictions by
  predicted multiple — the top decile over-prices (predicted ×0.44 vs realized
  ×0.34), which is why the board leads with ranks and ranges rather than levels,
  and why the decile recalibration above was tested. The shipped program
  recomputes every number on every run, so the dashboard's evidence band can never
  drift from the model that produced the board. Dashboard source is 59,999 bytes
  (index.html + app.css + app.js), inside the 65,536-byte dossier text cap.

Coverage is total: all 758 protocols fall in exactly one bucket (198 ranked
pre-token, 128 launched peers, 288 token recorded without a usable cap, 144
wrapped/staked/bridged/versioned products set aside, 0 no usable TVL), and the board
covers the full 40-protocol watchlist. Implied EV is the radar's claim about
expected launch worth if the record held — not a prediction that a token will
issue.
