# Token Radar V3 — Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Agusstyo/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard)
[![reward](https://make.fun/badge/token-radar-01/Agusstyo/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

An evidence-first token launch radar for make.fun's token-radar-01 bounty. It reads the
frozen DefiLlama snapshot (758 protocols, 2026-11-14), prices the 198 protocols that
record no token yet from the snapshot's own 128 launched peers, and ranks them by
implied launch value — each row carrying a bootstrap rank range, a shrunk launch rate,
and a costed farm plan with an expected-value verdict. The board leads with its
evidence: full coverage accounting for all 758 protocols, held-out validation of the
shipped model against a size-curve and TVL-only baselines, and a self-check line, so a
reader can judge the ranking before trusting it.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Node 22 standard library only; no install, no network. The program writes
`out/board.json`, `out/data.js`, `out/dashboard/`, `out/screenshots/` and
`out/dossier.json` (last, via the vendored `buildDossier`). Open
`out/dashboard/index.html` in a browser: `#board`, `#detail/<slug>` and `#method`
are the three views.

## Method summary

- **Model A (ranking).** Each launched peer contributes r = ln(market cap / TVL).
  A protocol's multiple is exp of the shrunk weighted mean of the market median
  (weight 5), its family median (weight 3) and its category median (weight
  min(category peers, 8)). Implied value = TVL × multiple × momentum
  (1 + 0.30·tanh(change_7d/25)) × maturity (0.82 + 0.33·min(age/1460, 1)) × breadth
  (1 + 0.04·min(chains − 1, 5)). Rows sort by implied value, slug on ties.
- **Model B (cross-check).** A Huber IRLS fit of ln(cap) on ln(TVL) over the same
  peers, with category offsets shrunk by n/(n+6), plotted on every detail view.
- **Uncertainty.** 60 seeded bootstrap refits of the multiple book give each row a
  5–95% rank range and implied-value range.
- **Launch rates.** Category launch shares shrunk toward the market base rate
  ((L + 6·base)/(L + P + 6)); held-out odds AUC is reported honestly as a weak
  signal, used for farm economics, never for ranking.
- **Farm plans.** Six costed steps per protocol (fresh wallet, category action,
  second chain or second position, weekly, monthly, launch claim) over a 90-day
  holding period. EV = launch_rate × implied × 5% × √(deposit/TVL); verdicts
  FARM / MAYBE / SKIP at net $10/h and $1/h, deposit principal recoverable.
- **Validation.** 20 seeded 50/50 splits of the 128 launched peers compare Model A,
  Model B and TVL-only on Spearman, top-10 overlap, NDCG@10 and mean |log error|;
  the shipped program recomputes these numbers on every run, so the dashboard's
  evidence strip can never drift from the model that produced the board.

Coverage is total: all 758 protocols fall in exactly one bucket (ranked pre-token,
launched peer, token recorded without a usable cap, wrapped/staked/bridged/versioned
product, no usable TVL), and the board covers the full 40-protocol watchlist.
Implied value is the radar's claim about launch worth if the record held — not a
prediction that a token will issue.
