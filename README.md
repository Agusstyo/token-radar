# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Agusstyo/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Agusstyo/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Launch Radar: every pre-token protocol in a sealed DefiLlama snapshot (758 protocols, 14 November 2026) that is not a wrapped, staked, bridged or versioned product of something else — 198 of them, the house watchlist of 40 included — ranked by an implied launch value derived from the snapshot's own figures, each with the arithmetic shown and a six-step farm plan with costs and times. A static dashboard renders the board with search, category and chain filters, sorting, a watchlist view, a detail page per protocol with its launched peers, and the method in full.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
```

## Method

A protocol with no token has no price, so the radar prices it the way the market already prices its launched peers. Inside the same snapshot, every protocol whose token trades carries a market cap and a TVL; the ratio of the two is what a dollar of TVL is worth in that line of business. The model takes the median of that ratio per category in log space, shrinks thin categories toward their economic family (vaults and curators, lending and credit, trading venues, tokenized assets, staking services) and then toward the whole market, weighting each level by the evidence it holds, and clamps the result to a sane band.

Each pre-token protocol is then valued as **TVL × category multiple × momentum × maturity × breadth**: momentum is a saturating function of its 7-day TVL change, maturity rises over the four years it has run with no token, and breadth adds a small premium per chain it is live on. The product is capped at 2.5× TVL. No protocol's name is ever special-cased; the same function prices every row, and the dashboard prints each row's arithmetic next to the launched peers its multiple came from.

The board is the whole rankable universe, not a top slice: the watchlist is the floor, and the 158 rows below it are the early finds a radar exists for. Protocols whose token already trades are never ranked — the dashboard shows the largest of them separately, as the yardsticks. Every row's farm plan is generated from its own record: the category's playbook, its first chain's gas prices, a position sized to its TVL, a hold matched to its age, and a second-chain step when it runs on several chains.

An implied value here is this entry's own claim about a launch that has not happened, and "records no token" is DefiLlama's record, not proof a protocol has none.

---

<sub>Entered on [make.fun](https://make.fun/?ref=hh8nsv3m&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
