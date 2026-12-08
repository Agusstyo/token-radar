// Token Radar V8 model: one frozen DefiLlama snapshot in, one ranked board out.
//
// V8 rebuilds the ranking around fitted launch value x fitted launch odds, with
// every model change gated by held-out tests computed in this file (20 seeded
// 50/50 splits of the 128 launched peers plus one time split; a change ships
// only if mean |log error| improves and NDCG@10 drops by at most 0.005 on the
// random splits, with the time split printed either way):
//
//   Value (if a token launches): a gated geometric blend of Model A and Model B.
//     Model A base = TVL x multiple, multiple = exp(shrunk weighted mean of peer
//       log cap/TVL medians: market weight 5, family weight 3, category weight
//       min(category peers, 8)).
//     Model B base = Huber size curve exp(a + b ln TVL) x exp(shrunk category offset).
//     blend base = exp(wA ln A_base + (1 - wA) ln B_base), wA tested in {0.6, 0.7}
//       against pure A and pure B; the best-log-error blend passing the NDCG gate
//       ships, else pure A stays.
//     value = blend base x momentum x maturity x breadth, capped at 2.5xTVL
//       (cap gate as before). momentum = 1 + 0.30 tanh(change_7d / 25);
//       maturity = 0.82 + 0.33 min(age_days / 1460, 1);
//       breadth = 1 + 0.04 min(chains - 1, 5). Each factor is term-tested on
//       both splits (with a shuffled-change placebo beside them): a term failing
//       both splits is dropped, one helping a single split is shrunk to half
//       strength; momentum is kept regardless (the brief names 7-day growth)
//       with its measured effect printed.
//   Launch odds: ridge logistic regression (IRLS, ridge 1.0) on the 470-protocol
//     population (128 launched vs 342 recording no token with TVL > 0) over
//     logit(shrunk category launch rate, k = 6), log1p(age years) and
//     log10(TVL) - 6. Held-out AUC and Brier are reported over 10 seeded splits.
//     The odds are cross-sectional: they say which tracked protocols record a
//     token in this snapshot, never a launch hazard.
//   Ranking: implied_value_usd = round(value x odds^gamma). gamma is tested in
//     {0, 0.25, 0.5, 0.75, 1} on both splits; the shipped gamma has the best
//     random-split NDCG@10 among those whose time-split NDCG@10 drops by at
//     most 0.005 against gamma = 0. The board ranks by implied (expected value).
//   Decile recalibration of Model A is re-tested cross-fitted and stays NOT
//     shipped (the V6 verdict stands); the A vs A-recal test is printed.
//   Uncertainty: 200 seeded bootstrap refits (book + curve + odds refit each
//     time) give 2.5-97.5% rank and implied ranges under the EV ranking.
//   Farm economics: EV = odds x value_if_launches x 0.05 x share under both
//     sqrt-share and strict pro-rata; net = EV - gas - capital drag (5% APR
//     over the hold, stated); verdicts read the sqrt-share net $/h.
//
// Every number the dashboard prints is computed here from the snapshot, including
// the held-out validation (runValidation), so the page and the board cannot drift
// apart. No protocol name is special-cased in pricing: categories and families
// are the only tables.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface PeerRef {
  slug: string;
  name: string;
  mcap_usd: number;
  ratio: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  multiple: number;
  momentum: number;
  maturity: number;
  breadth: number;
  recal_factor: number;
  recal_decile: number;
  value_usd: number;
  odds: number;
  implied_value_usd: number;
  confidence: string;
  conf_level: string;
  basis: string;
  cat_peers: number;
  fam_peers: number;
  family: string | null;
  med_g: number;
  med_f: number | null;
  med_c: number | null;
  rank_lo: number;
  rank_hi: number;
  imp_lo: number;
  imp_hi: number;
  launch_rate: number;
  launch_n: number;
  deposit: number;
  capital: number;
  hold_days: number;
  primary_chain: string;
  secondary_chain: string | null;
  farm_cost: number;
  farm_hours: number;
  capital_drag: number;
  ev: number;
  ev_strict: number;
  net_per_hour: number;
  net_prorata: number;
  verdict: string;
  curve_pred: number;
  signals: string[];
  peers: PeerRef[];
  farm_steps: string[];
  farm_step_costs: number[];
  farm_step_points: number[];
}

export interface MetricSet {
  spearman: number;
  top10: number;
  ndcg: number;
  logerr: number;
}

export interface CalibrationBucket {
  decile: number;
  pred: number;
  realized: number;
  n: number;
}

export interface GammaRow {
  gamma: number;
  random: MetricSet;
  time: MetricSet;
}

export interface TermRow {
  term: string;
  d_ndcg_random: number;
  d_ndcg_time: number;
  d_logerr_random: number;
  d_logerr_time: number;
  verdict: string;
}

export interface Validation {
  a: MetricSet;
  b: MetricSet;
  c: MetricSet;
  blend06: MetricSet;
  blend07: MetricSet;
  value: MetricSet;
  time: {
    a: MetricSet;
    b: MetricSet;
    c: MetricSet;
    blend06: MetricSet;
    blend07: MetricSet;
    value: MetricSet;
    train: number;
    test: number;
    median_listed: string;
    dated: number;
  };
  calibration: CalibrationBucket[];
  coverage_pct: number;
  cap: { shipped: boolean; ndcg_uncapped: number; ndcg_capped: number; logerr_uncapped: number; logerr_capped: number };
  blend: { shipped_w: number | null; rule: string };
  gamma: { rows: GammaRow[]; shipped: number };
  terms: TermRow[];
  recal: {
    shipped: boolean;
    a_recal: MetricSet;
    time_a_recal: MetricSet;
    pre_top: { pred: number; realized: number };
    post_top: { pred: number; realized: number };
  };
  odds: { auc: number; brier: number; coef: { intercept: number; cat: number; age: number; size: number }; n: number; positives: number; splits: number };
  auc: number;
  splits: number;
  odds_seeds: number;
  peers: number;
}

export interface Yardstick {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
  listed_at: string | null;
  held_out: boolean;
}

export interface PopulationRow {
  slug: string;
  category: string | null;
  tvl_usd: number;
  age_days: number | null;
  label: number;
}

export interface SetAsideGroup {
  count: number;
  examples: string[];
  by_category: { category: string; count: number }[];
}

export interface CoverageBucket {
  key: string;
  label: string;
  count: number;
  reason: string;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  total: number;
  watchlist_size: number;
  board_size: number;
  peer_count: number;
  median_multiple: number;
  coverage: CoverageBucket[];
  curve: { a: number; b: number; offsets: Record<string, number>; peer_count: number };
  validation: Validation;
  self_check: { ranks_ok: boolean; non_rising: boolean; watchlist_covered: string; farm_ok: boolean; coverage_ok: boolean };
  gas: Record<string, number>;
  categories: string[];
  chains: string[];
  cap_shipped: boolean;
  model: {
    w_a: number;
    blend_shipped: boolean;
    gamma: number;
    momentum_weight: number;
    maturity_scale: number;
    breadth_scale: number;
    offset_scale: number;
    odds_coef: { intercept: number; cat: number; age: number; size: number };
  };
  recalibration: { shipped: boolean; factors: number[]; edges: number[]; n: number };
  bootstrap_refits: number;
  population: PopulationRow[];
  yardsticks: Yardstick[];
  set_aside: { excluded: SetAsideGroup; token_no_cap: SetAsideGroup; no_tvl: SetAsideGroup };
  rows: BoardRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

// ---------------------------------------------------------------- snapshot parsing

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

// ---------------------------------------------------------------- small numerics

const DAY_MS = 86_400_000;

/** Whole days from listed_at to as_of, clamped at zero; null when unlisted or unparseable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Median of a numeric list (the list is copied before sorting). */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((x, y) => x - y);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** mulberry32: a small seeded PRNG so bootstrap and validation runs are byte-stable. */
export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates shuffle of a copy, driven by the seeded PRNG. */
function shuffled<T>(items: T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

const bySlugAsc = (a: SnapshotProtocol, b: SnapshotProtocol): number => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

// ---------------------------------------------------------------- eligibility and coverage

/** Categories that are products of tokens that already trade, never pre-token subjects. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** A launched peer: both a market cap and TVL are recorded, so cap/TVL evidence exists. */
export function isLaunched(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
}

/** Records no token: no market cap, no CoinGecko id, no symbol. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Board eligibility: records no token, usable TVL, and not a wrapped/staked/versioned product. */
export function isEligible(p: SnapshotProtocol): boolean {
  if (!recordsNoToken(p) || p.tvl_usd <= 0) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED_NAME.test(p.name) || WRAPPED_WORD.test(p.name)) return false;
  const name = p.name.trim().toLowerCase();
  for (const prefix of EXCHANGE_PREFIXES) if (name.startsWith(prefix.toLowerCase())) return false;
  return true;
}

/**
 * Coverage accounting: every protocol lands in exactly one bucket, in this precedence:
 * no usable TVL, launched peer, ranked pre-token, wrapped/staked/versioned product,
 * token recorded without a usable market cap. The counts sum to the protocol total.
 */
export function coverageBuckets(snapshot: Snapshot): CoverageBucket[] {
  let ranked = 0;
  let launched = 0;
  let tokenNoCap = 0;
  let product = 0;
  let noTvl = 0;
  for (const p of snapshot.protocols) {
    if (p.tvl_usd <= 0) noTvl++;
    else if (isLaunched(p)) launched++;
    else if (recordsNoToken(p)) {
      if (isEligible(p)) ranked++;
      else product++;
    } else tokenNoCap++;
  }
  return [
    { key: 'ranked', label: 'Ranked pre-token', count: ranked, reason: 'Records no token, usable TVL, not a wrapped, staked, bridged or versioned product. These are the board rows.' },
    { key: 'launched', label: 'Launched peers', count: launched, reason: 'Market cap and TVL both recorded. Their cap/TVL ratios price the multiples; they are evidence, never board rows.' },
    { key: 'token_no_cap', label: 'Token recorded, no usable cap', count: tokenNoCap, reason: 'A CoinGecko id or symbol is recorded but no positive market cap, so the token already trades or traded and cannot be priced as pre-token.' },
    { key: 'product', label: 'Wrapped / staked / bridged / versioned product', count: product, reason: 'Records no token of its own but is a bridge, liquid-staking, exchange or versioned product of a token that already trades.' },
    { key: 'no_tvl', label: 'No usable TVL', count: noTvl, reason: 'TVL is zero or missing, so no implied value can be derived from size.' },
  ];
}

// ---------------------------------------------------------------- Model A: shrunk peer multiples

/** Category families: economically similar categories that share peer evidence. */
export const FAMILIES: Record<string, string[]> = {
  vaults: ['Risk Curators', 'Onchain Capital Allocator', 'Yield', 'Yield Aggregator', 'Liquidity Manager', 'Leveraged Farming', 'Indexes', 'Basis Trading'],
  lending: ['Lending', 'CDP', 'Collateral Markets'],
  trading: ['Dexs', 'Derivatives', 'Cross Chain Bridge'],
  rwa: ['RWA', 'Anchor BTC', 'Decentralized BTC', 'CeDeFi'],
  staking: ['Staking Pool', 'Restaking'],
};

const FAMILY_OF = new Map<string, string>();
for (const [family, cats] of Object.entries(FAMILIES)) for (const c of cats) FAMILY_OF.set(c, family);

/** The family a category belongs to, or null. */
export function familyOf(category: string | null): string | null {
  if (category === null) return null;
  return FAMILY_OF.get(category) ?? null;
}

export interface MultipleBook {
  globalMedian: number;
  catMedian: Map<string, number>;
  catCount: Map<string, number>;
  famMedian: Map<string, number>;
  famCount: Map<string, number>;
}

/** The multiple book: medians of ln(mcap/TVL) at market, family and category level. */
export function buildBook(peers: SnapshotProtocol[]): MultipleBook {
  const ratios = peers.map((p) => Math.log(p.mcap_usd! / p.tvl_usd));
  const catRatios = new Map<string, number[]>();
  const famRatios = new Map<string, number[]>();
  peers.forEach((p, i) => {
    if (p.category !== null) {
      const list = catRatios.get(p.category) ?? [];
      list.push(ratios[i]!);
      catRatios.set(p.category, list);
    }
    const fam = familyOf(p.category);
    if (fam !== null) {
      const list = famRatios.get(fam) ?? [];
      list.push(ratios[i]!);
      famRatios.set(fam, list);
    }
  });
  const catMedian = new Map<string, number>();
  const catCount = new Map<string, number>();
  for (const [cat, list] of catRatios) {
    catMedian.set(cat, median(list));
    catCount.set(cat, list.length);
  }
  const famMedian = new Map<string, number>();
  const famCount = new Map<string, number>();
  for (const [fam, list] of famRatios) {
    famMedian.set(fam, median(list));
    famCount.set(fam, list.length);
  }
  return { globalMedian: median(ratios), catMedian, catCount, famMedian, famCount };
}

export interface MultipleInfo {
  multiple: number;
  catPeers: number;
  famPeers: number;
  family: string | null;
  confidence: string;
  basis: string;
  medG: number;
  medF: number | null;
  medC: number | null;
}

/**
 * A category's multiple: exp of the weighted mean of the market median (weight 5),
 * the family median (weight 3, when the family has peers) and the category median
 * (weight min(category peers, 8)). Thin categories are shrunk toward wider evidence.
 */
export function multipleFor(book: MultipleBook, category: string | null): MultipleInfo {
  const family = familyOf(category);
  const catPeers = category !== null ? (book.catCount.get(category) ?? 0) : 0;
  const famPeers = family !== null ? (book.famCount.get(family) ?? 0) : 0;
  let weighted = 5 * book.globalMedian;
  let weights = 5;
  if (family !== null && famPeers >= 1) {
    weighted += 3 * book.famMedian.get(family)!;
    weights += 3;
  }
  if (category !== null && catPeers >= 1) {
    const w = Math.min(catPeers, 8);
    weighted += w * book.catMedian.get(category)!;
    weights += w;
  }
  const multiple = Math.exp(weighted / weights);
  let confidence: string;
  let basis: string;
  if (catPeers >= 3) {
    confidence = `category · ${catPeers} peers`;
    basis = `category median of ${catPeers} launched peers, shrunk toward family + market`;
  } else if (catPeers >= 1) {
    confidence = `category + family · ${catPeers} peers`;
    basis = `category median of ${catPeers} launched peer${catPeers === 1 ? '' : 's'}, shrunk toward family + market`;
  } else if (family !== null && famPeers >= 1) {
    confidence = 'family + market';
    basis = `no launched peer in this category; family median of ${famPeers} peers, shrunk toward the market`;
  } else {
    confidence = 'market only';
    basis = 'no launched peer in this category or family; market median of all launched peers';
  }
  return {
    multiple,
    catPeers,
    famPeers,
    family,
    confidence,
    basis,
    medG: book.globalMedian,
    medF: family !== null && famPeers >= 1 ? book.famMedian.get(family)! : null,
    medC: category !== null && catPeers >= 1 ? book.catMedian.get(category)! : null,
  };
}

/**
 * Per-row confidence from evidence depth and bootstrap width: High needs a deep
 * category (8+ peers) and a tight rank range (40 ranks or less); Medium needs
 * 4+ peers or a range of 90 or less; everything else is Low.
 */
export function confLevel(catPeers: number, rankLo: number, rankHi: number): string {
  const width = rankHi - rankLo;
  if (catPeers >= 8 && width <= 40) return 'High';
  if (catPeers >= 4 || width <= 90) return 'Medium';
  return 'Low';
}

export interface Factors {
  momentum: number;
  maturity: number;
  breadth: number;
  age: number | null;
}

/** The three row factors: 7-day momentum (bounded), time tracked with no token, chain breadth. */
export function factorsFor(p: SnapshotProtocol, asOf: string): Factors {
  const momentum = p.change_7d === null ? 1 : 1 + 0.3 * Math.tanh(p.change_7d / 25);
  const age = ageDays(asOf, p.listed_at);
  const maturity = age === null ? 1 : 0.82 + 0.33 * Math.min(age / 1460, 1);
  const breadth = 1 + 0.04 * Math.min(Math.max(p.chains.length - 1, 0), 5);
  return { momentum, maturity, breadth, age };
}

/** Model A's implied value before rounding. */
export function predictA(book: MultipleBook, p: SnapshotProtocol, asOf: string): number {
  const f = factorsFor(p, asOf);
  return p.tvl_usd * multipleFor(book, p.category).multiple * f.momentum * f.maturity * f.breadth;
}

/** The cap candidate: implied value never exceeds 2.5x TVL. Ships only if validation holds. */
export const CAP_MULTIPLE = 2.5;

/** Model A as shipped: the raw prediction, capped at 2.5x TVL when the cap shipped. */
export function predictShipped(book: MultipleBook, p: SnapshotProtocol, asOf: string, capShipped: boolean): number {
  const raw = predictA(book, p, asOf);
  return capShipped ? Math.min(raw, CAP_MULTIPLE * p.tvl_usd) : raw;
}

// ---------------------------------------------------------------- decile recalibration

/** Decile recalibration of the predicted multiple: one shrunk factor per predicted decile. */
export interface Recalibration {
  factors: number[];
  edges: number[];
  n: number;
}

/**
 * Fit decile recalibration factors on a peer set. Each distinct peer's predicted
 * multiple is leave-one-peer-out (the book refit without every copy of that peer),
 * so the fit reads honest out-of-sample predictions rather than the book grading
 * itself. Peers are deciled by predicted multiple; a decile's raw factor is the
 * median realized/predicted multiple, shrunk toward 1 by n/(n+6) and clamped to
 * [0.25, 4]. The decile edges are the deciles' largest predicted multiples, so a
 * new row's factor is read off its own predicted multiple.
 */
export function fitRecalibration(peers: SnapshotProtocol[], asOf: string, capShipped: boolean): Recalibration {
  const unique = [...new Map(peers.map((p) => [p.slug, p])).values()].sort(bySlugAsc);
  const points = unique
    .map((p) => {
      const loo = peers.filter((q) => q.slug !== p.slug);
      const pred = predictShipped(buildBook(loo), p, asOf, capShipped) / p.tvl_usd;
      return { pred, realized: p.mcap_usd! / p.tvl_usd };
    })
    .sort((x, y) => x.pred - y.pred);
  const factors: number[] = [];
  const edges: number[] = [];
  for (let d = 0; d < 10; d++) {
    const lo = Math.floor((d * points.length) / 10);
    const hi = Math.floor(((d + 1) * points.length) / 10);
    const bucket = points.slice(lo, hi);
    if (bucket.length === 0) {
      factors.push(1);
      if (d < 9) edges.push(edges.length === 0 ? 0 : edges[edges.length - 1]!);
      continue;
    }
    const raw = median(bucket.map((b) => b.realized / b.pred));
    const shrunk = 1 + (raw - 1) * (bucket.length / (bucket.length + 6));
    factors.push(Math.min(4, Math.max(0.25, shrunk)));
    if (d < 9) edges.push(bucket[bucket.length - 1]!.pred);
  }
  return { factors, edges, n: unique.length };
}

/** The recalibration factor and decile (1..10) for a predicted multiple. */
export function recalFactorFor(recal: Recalibration, predMultiple: number): { factor: number; decile: number } {
  let d = 0;
  while (d < 9 && predMultiple > recal.edges[d]!) d++;
  return { factor: recal.factors[d]!, decile: d + 1 };
}

/**
 * Model A as shipped in V6: the capped prediction times its decile recalibration
 * factor, re-capped at 2.5x TVL when the cap shipped. With no recalibration this
 * is predictShipped unchanged.
 */
export function predictFinal(book: MultipleBook, p: SnapshotProtocol, asOf: string, capShipped: boolean, recal: Recalibration | null): number {
  const shipped = predictShipped(book, p, asOf, capShipped);
  if (recal === null) return shipped;
  const adjusted = shipped * recalFactorFor(recal, shipped / p.tvl_usd).factor;
  return capShipped ? Math.min(adjusted, CAP_MULTIPLE * p.tvl_usd) : adjusted;
}

// ---------------------------------------------------------------- Model B: Huber size curve

export interface SizeCurve {
  a: number;
  b: number;
  offsets: Record<string, number>;
}

function weightedLine(xs: number[], ys: number[], ws: number[]): { a: number; b: number } {
  let sw = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < xs.length; i++) {
    sw += ws[i]!;
    sx += ws[i]! * xs[i]!;
    sy += ws[i]! * ys[i]!;
  }
  const mx = sx / sw;
  const my = sy / sw;
  let cov = 0;
  let varx = 0;
  for (let i = 0; i < xs.length; i++) {
    cov += ws[i]! * (xs[i]! - mx) * (ys[i]! - my);
    varx += ws[i]! * (xs[i]! - mx) * (xs[i]! - mx);
  }
  const b = varx === 0 ? 0 : cov / varx;
  return { a: my - b * mx, b };
}

/**
 * Huber IRLS fit of ln(mcap) = a + b ln(TVL) over launched peers: OLS start, 30 refits,
 * scale = 1.4826 x MAD of residuals, weights min(1, 1.345 x scale / |residual|).
 * Category offsets are mean residuals shrunk by n/(n+6).
 */
export function fitSizeCurve(peers: SnapshotProtocol[]): SizeCurve {
  const xs = peers.map((p) => Math.log(p.tvl_usd));
  const ys = peers.map((p) => Math.log(p.mcap_usd!));
  let { a, b } = weightedLine(xs, ys, xs.map(() => 1));
  for (let iter = 0; iter < 30; iter++) {
    const residuals = xs.map((x, i) => ys[i]! - (a + b * x));
    const med = median(residuals);
    const mad = median(residuals.map((r) => Math.abs(r - med)));
    const scale = 1.4826 * mad;
    if (scale === 0) break;
    const c = 1.345 * scale;
    const ws = residuals.map((r) => (r === 0 ? 1 : Math.min(1, c / Math.abs(r))));
    const next = weightedLine(xs, ys, ws);
    a = next.a;
    b = next.b;
  }
  const byCat = new Map<string, number[]>();
  peers.forEach((p, i) => {
    if (p.category === null) return;
    const list = byCat.get(p.category) ?? [];
    list.push(ys[i]! - (a + b * xs[i]!));
    byCat.set(p.category, list);
  });
  const offsets: Record<string, number> = {};
  for (const cat of [...byCat.keys()].sort()) {
    const list = byCat.get(cat)!;
    const mean = list.reduce((s, v) => s + v, 0) / list.length;
    offsets[cat] = mean * (list.length / (list.length + 6));
  }
  return { a, b, offsets };
}

/** Model B's implied value: the size curve at the protocol's TVL, with its category offset. */
export function predictB(curve: SizeCurve, p: SnapshotProtocol): number {
  const offset = p.category !== null ? (curve.offsets[p.category] ?? 0) : 0;
  return Math.exp(curve.a + curve.b * Math.log(p.tvl_usd) + offset);
}

// ---------------------------------------------------------------- shipped value: gated blend

/** Term scales chosen by the term ledger: 1 = kept at full strength, 0.5 = shrunk, 0 = dropped. */
export interface TermScales {
  momentumWeight: number;
  maturityScale: number;
  breadthScale: number;
  offsetScale: number;
}

export const FULL_TERMS: TermScales = { momentumWeight: 0.3, maturityScale: 1, breadthScale: 1, offsetScale: 1 };

/** Row factors under term scales: momentum re-weighted, maturity and breadth shrunk toward 1. */
export function scaledFactors(p: SnapshotProtocol, asOf: string, terms: TermScales, changeOverride?: number | null): Factors {
  const change = changeOverride === undefined ? p.change_7d : changeOverride;
  const momentum = change === null ? 1 : 1 + terms.momentumWeight * Math.tanh(change / 25);
  const age = ageDays(asOf, p.listed_at);
  const maturityRaw = age === null ? 1 : 0.82 + 0.33 * Math.min(age / 1460, 1);
  const breadthRaw = 1 + 0.04 * Math.min(Math.max(p.chains.length - 1, 0), 5);
  return {
    momentum,
    maturity: 1 + (maturityRaw - 1) * terms.maturityScale,
    breadth: 1 + (breadthRaw - 1) * terms.breadthScale,
    age,
  };
}

/**
 * The shipped launch value: geometric blend of the multiples base (TVL x multiple)
 * and the size-curve base (curve x exp(offsetScale x category offset)) at weight
 * wA, times the scaled row factors, capped at 2.5xTVL when the cap shipped.
 * wA = 1 is pure Model A; wA = 0 is the curve base with row factors.
 */
export function predictValue(
  book: MultipleBook,
  curve: SizeCurve,
  p: SnapshotProtocol,
  asOf: string,
  wA: number,
  capShipped: boolean,
  terms: TermScales,
  changeOverride?: number | null,
): number {
  const aBase = p.tvl_usd * multipleFor(book, p.category).multiple;
  const offset = p.category !== null ? (curve.offsets[p.category] ?? 0) : 0;
  const bBase = Math.exp(curve.a + curve.b * Math.log(p.tvl_usd) + terms.offsetScale * offset);
  const base = wA >= 1 ? aBase : wA <= 0 ? bBase : Math.exp(wA * Math.log(aBase) + (1 - wA) * Math.log(bBase));
  const f = scaledFactors(p, asOf, terms, changeOverride);
  const raw = base * f.momentum * f.maturity * f.breadth;
  return capShipped ? Math.min(raw, CAP_MULTIPLE * p.tvl_usd) : raw;
}

// ---------------------------------------------------------------- fitted launch odds

/** The odds population: launched peers (label 1) vs protocols recording no token with TVL > 0 (label 0). */
export function oddsPopulation(snapshot: Snapshot): { p: SnapshotProtocol; label: number }[] {
  return snapshot.protocols
    .filter((p) => isLaunched(p) || (recordsNoToken(p) && p.tvl_usd > 0))
    .sort(bySlugAsc)
    .map((p) => ({ p, label: isLaunched(p) ? 1 : 0 }));
}

export interface OddsModel {
  intercept: number;
  bCat: number;
  bAge: number;
  bSize: number;
  rates: Map<string, number>;
  base: number;
}

/** Shrunk category launch rates over a labelled training set (k = 6 toward the training base rate). */
function trainRates(train: { p: SnapshotProtocol; label: number }[]): { rates: Map<string, number>; base: number } {
  const perCat = new Map<string, { l: number; n: number }>();
  let totalL = 0;
  for (const { p, label } of train) {
    if (label === 1) totalL++;
    if (p.category === null) continue;
    const entry = perCat.get(p.category) ?? { l: 0, n: 0 };
    entry.n++;
    if (label === 1) entry.l++;
    perCat.set(p.category, entry);
  }
  const base = train.length === 0 ? 0.5 : totalL / train.length;
  const rates = new Map<string, number>();
  for (const [cat, e] of perCat) rates.set(cat, (e.l + 6 * base) / (e.n + 6));
  return { rates, base };
}

/** Odds features: logit(shrunk category launch rate), log1p(age years), log10(TVL) - 6. */
function oddsFeatures(model: { rates: Map<string, number>; base: number }, p: SnapshotProtocol, asOf: string): [number, number, number] {
  const rate = p.category !== null ? (model.rates.get(p.category) ?? model.base) : model.base;
  const clipped = Math.min(0.999, Math.max(0.001, rate));
  const ageYears = (ageDays(asOf, p.listed_at) ?? 0) / 365.25;
  return [Math.log(clipped / (1 - clipped)), Math.log1p(ageYears), Math.log10(p.tvl_usd) - 6];
}

const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

/** Solve a small dense linear system by Gaussian elimination with partial pivoting. */
function solveLinear(matrix: number[][], rhs: number[]): number[] {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r]![col]!) > Math.abs(a[pivot]![col]!)) pivot = r;
    const tmp = a[col]!;
    a[col] = a[pivot]!;
    a[pivot] = tmp;
    const d = a[col]![col]!;
    if (d === 0) continue;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r]![col]! / d;
      for (let c = col; c <= n; c++) a[r]![c]! -= factor * a[col]![c]!;
    }
  }
  return a.map((row, i) => (row[i] === 0 ? 0 : row[n]! / row[i]!));
}

/**
 * Ridge logistic regression by IRLS (Newton steps on the penalised likelihood,
 * ridge 1.0 on the three slopes, intercept unpenalised; 50 iterations or until
 * the step is under 1e-9). Features come from oddsFeatures with rates refit on
 * the training set, so held-out scoring never reads test labels.
 */
export function fitOdds(train: { p: SnapshotProtocol; label: number }[], asOf: string): OddsModel {
  const { rates, base } = trainRates(train);
  const xs = train.map(({ p }) => oddsFeatures({ rates, base }, p, asOf));
  const ys = train.map(({ label }) => label);
  let beta = [0, 0, 0, 0];
  for (let iter = 0; iter < 50; iter++) {
    const grad = [0, 0, 0, 0];
    const hess: number[][] = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    for (let i = 0; i < xs.length; i++) {
      const x = [1, xs[i]![0], xs[i]![1], xs[i]![2]];
      const mu = sigmoid(beta[0]! + beta[1]! * x[1]! + beta[2]! * x[2]! + beta[3]! * x[3]!);
      const w = Math.max(mu * (1 - mu), 1e-9);
      for (let r = 0; r < 4; r++) {
        grad[r]! += x[r]! * (ys[i]! - mu);
        for (let c = 0; c < 4; c++) hess[r]![c]! += w * x[r]! * x[c]!;
      }
    }
    for (let r = 1; r < 4; r++) {
      grad[r]! -= 1.0 * beta[r]!;
      hess[r]![r]! += 1.0;
    }
    const step = solveLinear(hess, grad);
    let maxStep = 0;
    for (let r = 0; r < 4; r++) {
      beta[r]! += step[r]!;
      maxStep = Math.max(maxStep, Math.abs(step[r]!));
    }
    if (maxStep < 1e-9) break;
  }
  return { intercept: beta[0]!, bCat: beta[1]!, bAge: beta[2]!, bSize: beta[3]!, rates, base };
}

/** Fitted launch odds for one protocol under a fitted odds model. */
export function oddsFor(model: OddsModel, p: SnapshotProtocol, asOf: string): number {
  const [cat, age, size] = oddsFeatures(model, p, asOf);
  return sigmoid(model.intercept + model.bCat * cat + model.bAge * age + model.bSize * size);
}

// ---------------------------------------------------------------- launch rates

/** Shrunk category launch rates: (L + 6 x base) / (L + P + 6), base = market L/(L+P). */
export function launchRates(snapshot: Snapshot): Map<string, { rate: number; n: number }> {
  const perCat = new Map<string, { l: number; p: number }>();
  let totalL = 0;
  let totalP = 0;
  for (const p of snapshot.protocols) {
    const launched = isLaunched(p);
    const pre = recordsNoToken(p) && p.tvl_usd > 0;
    if (!launched && !pre) continue;
    if (launched) totalL++;
    else totalP++;
    if (p.category === null) continue;
    const entry = perCat.get(p.category) ?? { l: 0, p: 0 };
    if (launched) entry.l++;
    else entry.p++;
    perCat.set(p.category, entry);
  }
  const base = totalL + totalP === 0 ? 0 : totalL / (totalL + totalP);
  const out = new Map<string, { rate: number; n: number }>();
  for (const [cat, e] of perCat) {
    out.set(cat, { rate: (e.l + 6 * base) / (e.l + e.p + 6), n: e.l + e.p });
  }
  out.set('', { rate: base, n: totalL + totalP });
  return out;
}

// ---------------------------------------------------------------- farm plans and economics

/**
 * Capital tier by ranked-TVL percentile: the top 10% of ranked protocols farm $500,
 * the next 20% $250, the next 30% $150, the next 20% $100, the rest $50. Percentile
 * is the row's position in the ranked board sorted by TVL descending (0 = largest).
 */
export function capitalFor(percentile: number): number {
  if (percentile < 0.1) return 500;
  if (percentile < 0.3) return 250;
  if (percentile < 0.6) return 150;
  if (percentile < 0.8) return 100;
  return 50;
}

/** Hold-time base days by category family: yield farms run longest, bridges shortest. */
export function holdBaseDays(category: string | null): number {
  const cat = category ?? '';
  const lending = ['Lending', 'CDP', 'CDP Manager', 'Collateral Markets', 'Collateral Management', 'Uncollateralized Lending'];
  const yieldCats = ['Yield', 'Yield Aggregator', 'Leveraged Farming', 'Liquidity Manager', 'Risk Curators', 'Onchain Capital Allocator', 'Indexes', 'Basis Trading', 'Farm'];
  if (lending.includes(cat)) return 45;
  if (yieldCats.includes(cat)) return 60;
  if (cat === 'Cross Chain Bridge' || cat === 'Bridge') return 21;
  return 30;
}

/** Age factor for hold time: young protocols need longer seasoning, veterans less. */
export function ageFactor(age: number | null): number {
  if (age === null) return 1;
  if (age < 180) return 1.3;
  if (age < 730) return 1;
  return 0.8;
}

/** Hold days = category base x age factor, rounded. Stated in step 1 of every plan. */
export function holdDaysFor(category: string | null, age: number | null): number {
  return Math.round(holdBaseDays(category) * ageFactor(age));
}

/** Chain preference for farming: cheap, liquid chains first; Ethereum last. */
const CHAIN_PREFERENCE = ['Base', 'Arbitrum', 'Optimism', 'Polygon', 'BNB Chain', 'Solana', 'Avalanche', 'Ethereum'];

/** Gas estimate per transaction in USD, stated as estimates in the method view. */
export const GAS_USD: Record<string, number> = {
  Ethereum: 9,
  Base: 0.3,
  Arbitrum: 0.4,
  Optimism: 0.3,
  Polygon: 0.2,
  'BNB Chain': 0.3,
  Solana: 0.05,
  Avalanche: 0.5,
  Tron: 1.5,
};

/** The snapshot names BNB Chain "Binance"; both spellings price the same. */
function gasFor(chain: string): number {
  if (chain === 'Binance') return GAS_USD['BNB Chain']!;
  return GAS_USD[chain] ?? 1;
}

function preferenceRank(chain: string): number {
  const name = chain === 'Binance' ? 'BNB Chain' : chain;
  const at = CHAIN_PREFERENCE.indexOf(name);
  return at === -1 ? 99 : at;
}

/** Primary and secondary farm chains: preference order first, snapshot order as the tie-break. */
export function farmChains(p: SnapshotProtocol): { primary: string; secondary: string | null } {
  if (p.chains.length === 0) return { primary: 'its main chain', secondary: null };
  const ordered = p.chains
    .map((chain, i) => ({ chain, i, rank: preferenceRank(chain) }))
    .sort((x, y) => x.rank - y.rank || x.i - y.i)
    .map((x) => x.chain);
  return { primary: ordered[0]!, secondary: ordered.length > 1 ? ordered[1]! : null };
}

const GAS_ASSET: Record<string, string> = {
  Ethereum: 'ETH',
  Base: 'ETH',
  Arbitrum: 'ETH',
  Optimism: 'ETH',
  Polygon: 'POL',
  Binance: 'BNB',
  'BNB Chain': 'BNB',
  Solana: 'SOL',
  Avalanche: 'AVAX',
  Tron: 'TRX',
};

const money = (n: number): string => `$${n.toFixed(2)}`;

interface CategoryAction {
  text: string;
  txs: number;
}

/** Step 2's category action: the concrete thing a farmer does with the deposit. */
function categoryAction(p: SnapshotProtocol, deposit: number, primary: string, gas: number): CategoryAction {
  const cat = p.category ?? '';
  const vaults = ['Risk Curators', 'Yield', 'Yield Aggregator', 'Liquidity Manager', 'Leveraged Farming', 'Indexes', 'Basis Trading', 'Onchain Capital Allocator'];
  const lending = ['Lending', 'CDP', 'Collateral Markets', 'Uncollateralized Lending', 'CDP Manager'];
  const rwa = ['RWA', 'Anchor BTC', 'Decentralized BTC', 'CeDeFi'];
  if (vaults.includes(cat)) {
    return { txs: 2, text: `Deposit $${deposit} USDC into ${p.name}'s main vault or strategy on ${primary} — pick the one you can explain in one sentence — and keep the vault shares in the farm wallet. Cost: ${money(2 * gas)} (2 transactions: approve + deposit); the $${deposit} principal stays yours and recoverable. Time: about 15 minutes to set up.` };
  }
  if (lending.includes(cat)) {
    return { txs: 3, text: `Supply $${deposit} USDC to ${p.name}'s main lending market on ${primary}; borrow a small amount against it and repay within the week so both sides register, keeping health factor above 2. Cost: ${money(3 * gas)} (3 transactions: supply, borrow, repay); principal recoverable. Time: about 15 minutes.` };
  }
  if (cat === 'Dexs') {
    return { txs: 2, text: `Swap half of the $${deposit} to ${primary}'s native asset on ${p.name} and add both sides to its deepest pool on ${primary}; remove and re-add once a month to stay active. Cost: ${money(2 * gas)} (2 transactions: swap + add liquidity); principal recoverable. Time: about 15 minutes.` };
  }
  if (cat === 'Derivatives' || cat === 'Interest Rate Derivatives') {
    return { txs: 2, text: `Open a small delta-neutral position on ${p.name} (${primary}): hold the spot equivalent and short the perp, sized to the $${deposit}; close and reopen monthly. Cost: ${money(2 * gas)} (2 transactions); margin recoverable, watch funding. Time: about 15 minutes.` };
  }
  if (cat === 'Staking Pool' || cat === 'Restaking') {
    return { txs: 2, text: `Stake $${deposit} worth of ${primary}'s native asset through ${p.name}; claim or restake rewards weekly and keep the receipt token in the farm wallet. Cost: ${money(2 * gas)} (2 transactions); principal recoverable subject to unbonding. Time: about 15 minutes.` };
  }
  if (rwa.includes(cat)) {
    return { txs: 1, text: `Buy $${deposit} of ${p.name}'s yield-bearing asset on ${primary} and hold it in the farm wallet; complete any KYC the issuer requires before depositing more. Cost: ${money(gas)} (1 transaction); principal recoverable on the issuer's redemption terms. Time: about 15 minutes.` };
  }
  if (cat === 'Prediction Market') {
    return { txs: 2, text: `Deposit $${deposit} USDC on ${p.name} (${primary}) and take small positions only on liquid markets you have a view on, each bet under 10% of the deposit. Cost: ${money(2 * gas)} (2 transactions: deposit + first position); each bet's stake is at risk. Time: about 15 minutes.` };
  }
  if (cat === 'Cross Chain Bridge') {
    return { txs: 2, text: `Bridge the $${deposit} across ${p.name}'s own route from ${primary} and back once a month; keep both transaction hashes in your log. Cost: ${money(2 * gas)} (2 transactions per round trip); principal recoverable. Time: about 15 minutes.` };
  }
  return { txs: 2, text: `Use ${p.name}'s core action on ${primary} with the $${deposit} — deposit, swap, stake or provide liquidity, whichever the protocol is for — and keep the position in the farm wallet. Cost: ${money(2 * gas)} (2 transactions); principal recoverable. Time: about 15 minutes.` };
}

export interface FarmPlan {
  steps: string[];
  stepCosts: number[];
  stepPoints: number[];
  cost: number;
  hours: number;
  primary: string;
  secondary: string | null;
  deposit: number;
  holdDays: number;
}

/**
 * Expected-points accrual share per farm step, in percent (sums to 100): the core
 * position and the weekly cadence carry most of the weight, setup and exit little.
 * An activity-weighted assumption, stated as such wherever the timeline renders.
 */
export const STEP_POINTS = [2, 3, 20, 35, 15, 5, 10, 2, 3, 5];

/**
 * A row's farm plan: 10 costed steps scaled per protocol. Capital comes from the
 * ranked-TVL percentile tier, hold days from category base x age factor, and every
 * step prices its gas from the chain table (capital stated once in step 1, then
 * referenced). Cost C sums step gas (capital principal is recoverable, excluded);
 * hours H sums active time with weekly cadence and points checks counted per session.
 */
export function farmPlan(p: SnapshotProtocol, capital: number, age: number | null): FarmPlan {
  const { primary, secondary } = farmChains(p);
  const gasP = gasFor(primary);
  const gasS = secondary !== null ? gasFor(secondary) : 0;
  const asset = GAS_ASSET[primary] ?? "the chain's gas asset";
  const action = categoryAction(p, capital, primary, gasP);
  const half = Math.round(capital / 2);
  const base = holdBaseDays(p.category);
  const factor = ageFactor(age);
  const hold = holdDaysFor(p.category, age);
  const ageText = age === null ? 'age unrecorded' : age < 180 ? 'tracked under 180 days' : age < 730 ? 'tracked 180-729 days' : 'tracked 2+ years';
  const weekly = Math.max(1, Math.ceil(hold / 7));
  const checks = Math.max(1, Math.round(hold / 14));
  const midDay = Math.max(7, Math.round(hold / 2));
  const steps: string[] = [];
  steps.push(`Size the position: commit $${capital} of farm capital on ${primary} (tier set by this protocol's ranked-TVL percentile) and hold ${hold} days = ${base}-day ${p.category ?? 'general'} base x ${factor} age factor (${ageText}). Use a fresh wallet; keep the recovery phrase offline. Cost: ${money(gasP)} (1 transaction to fund with ${asset} gas + USDC). Time: 10 minutes.`);
  let fundCost: number;
  if (secondary !== null) {
    fundCost = gasP + gasS;
    steps.push(`Bridge or fund: move $${half} of the capital to ${secondary} over a reputable route so the farm can register on both chains; keep the other $${capital - half} on ${primary}. Cost: ${money(fundCost)} (2 transactions: bridge out on ${primary}, settle on ${secondary}); principal recoverable. Time: about 10 minutes.`);
  } else {
    fundCost = gasP;
    steps.push(`Fund the farm wallet: move the $${capital} capital into USDC on ${primary} and leave a small ${asset} buffer for the plan's gas; do not mix this wallet with personal funds. Cost: ${money(fundCost)} (1 transaction on ${primary}); principal recoverable. Time: about 10 minutes.`);
  }
  steps.push(action.text);
  steps.push(`Weekly activity cadence across the ${hold}-day hold: rebalance or claim points, check ${p.name}'s rewards page, and screenshot balances for your log (${weekly} sessions); never pay to claim points. Cost: ${money(gasP)} per session (1 transaction on ${primary}), ${money(weekly * gasP)} in total. Time: 10 minutes a week (${weekly * 10} minutes total).`);
  let surfaceCost: number;
  if (secondary !== null) {
    surfaceCost = 2 * gasS;
    steps.push(`Second product surface: repeat the category action with $${half} on ${secondary} so activity spans two chains and two snapshot windows; keep both positions in the farm wallet. Cost: ${money(surfaceCost)} (2 transactions on ${secondary}); principal recoverable. Time: about 15 minutes.`);
  } else {
    surfaceCost = 2 * gasP;
    steps.push(`Second product surface: after 2 weeks, open a second position with $${half} on ${primary} (a different pool, vault or market of ${p.name}) so activity spans more than one snapshot window. Cost: ${money(surfaceCost)} (2 transactions on ${primary}); principal recoverable. Time: about 15 minutes.`);
  }
  steps.push(`Governance and community: vote on one live ${p.name} proposal or post a substantive comment in its forum or Discord, tied to the farm wallet where the program asks for it. Cost: $0.00 (gasless signature or forum post). Time: 10 minutes.`);
  steps.push(`Points check and top-up rule: every 2 weeks (${checks} checks) record your points or leaderboard share; top up by $25 only if TVL grew since entry and your share fell by half, otherwise hold size. Cost: ${money(checks * gasP)} budgeted (${checks} transactions on ${primary}). Time: 10 minutes per check.`);
  steps.push(`Risk review at day ${midDay}: check ${p.name}'s TVL trend, exploit or pause news, and any contract changes; exit early if TVL fell 40% from entry or a critical exploit is unpatched. Cost: $0.00 (read-only checks). Time: 15 minutes.`);
  steps.push(`Exit criteria: unwind when the ${hold}-day hold ends, when TVL drops 40% from entry, or when a snapshot is announced that your activity already qualifies for; keep tax records. Cost: ${money(gasP)} (1 transaction to withdraw on ${primary}). Time: 10 minutes.`);
  steps.push(`Claim window plan: watch ${p.name}'s official channels for the claim window, claim promptly from the official link only, compare the allocation's value with your farm cost, then sell or hold by your own rule. Cost: ${money(gasP)} claim gas (1 transaction). Time: 20 minutes.`);
  const stepCosts = [gasP, fundCost, action.txs * gasP, weekly * gasP, surfaceCost, 0, checks * gasP, 0, gasP, gasP];
  const cost = stepCosts.reduce((s, v) => s + v, 0);
  const hours = (10 + 10 + 15 + weekly * 10 + 15 + 10 + checks * 10 + 15 + 10 + 20) / 60;
  return { steps, stepCosts, stepPoints: [...STEP_POINTS], cost, hours, primary, secondary, deposit: capital, holdDays: hold };
}

// ---------------------------------------------------------------- held-out validation

/** Average ranks (1-based, ties averaged) for Spearman. */
function averageRanks(values: number[]): number[] {
  const order = values.map((v, i) => ({ v, i })).sort((x, y) => x.v - y.v);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]!.v === order[i]!.v) j++;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[order[k]!.i] = rank;
    i = j + 1;
  }
  return ranks;
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i++) {
    cov += (xs[i]! - mx) * (ys[i]! - my);
    vx += (xs[i]! - mx) * (xs[i]! - mx);
    vy += (ys[i]! - my) * (ys[i]! - my);
  }
  return vx === 0 || vy === 0 ? 0 : cov / Math.sqrt(vx * vy);
}

/** Indices sorted by value descending, slug ascending as the deterministic tie-break. */
function topIndices(values: number[], slugs: string[], k: number): number[] {
  return values
    .map((v, i) => ({ v, i }))
    .sort((x, y) => y.v - x.v || (slugs[x.i]! < slugs[y.i]! ? -1 : 1))
    .slice(0, k)
    .map((x) => x.i);
}

function metricsFor(pred: number[], actual: number[], slugs: string[]): MetricSet {
  const spearman = pearson(averageRanks(pred), averageRanks(actual));
  const predTop = new Set(topIndices(pred, slugs, 10));
  const actualTop = topIndices(actual, slugs, 10);
  const overlap = actualTop.filter((i) => predTop.has(i)).length / 10;
  const gain = (i: number): number => Math.log1p(actual[i]!);
  const dcg = topIndices(pred, slugs, 10).reduce((s, idx, pos) => s + gain(idx) / Math.log2(pos + 2), 0);
  const idcg = actualTop.reduce((s, idx, pos) => s + gain(idx) / Math.log2(pos + 2), 0);
  const logerr = pred.reduce((s, v, i) => s + Math.abs(Math.log(Math.max(v, 1e-9)) - Math.log(actual[i]!)), 0) / pred.length;
  return { spearman, top10: overlap, ndcg: idcg === 0 ? 0 : dcg / idcg, logerr };
}

/** AUC by Mann-Whitney U with ties counting one half. */
function aucOf(scores: number[], labels: number[]): number {
  let wins = 0;
  let pairs = 0;
  for (let i = 0; i < scores.length; i++) {
    if (labels[i] !== 1) continue;
    for (let j = 0; j < scores.length; j++) {
      if (labels[j] !== 0) continue;
      pairs++;
      if (scores[i]! > scores[j]!) wins += 1;
      else if (scores[i]! === scores[j]!) wins += 0.5;
    }
  }
  return pairs === 0 ? 0.5 : wins / pairs;
}

const meanOf = (values: number[]): number => values.reduce((s, v) => s + v, 0) / values.length;

function meanMetrics(all: MetricSet[]): MetricSet {
  return {
    spearman: meanOf(all.map((m) => m.spearman)),
    top10: meanOf(all.map((m) => m.top10)),
    ndcg: meanOf(all.map((m) => m.ndcg)),
    logerr: meanOf(all.map((m) => m.logerr)),
  };
}

/**
 * Held-out validation and every ship gate, computed on the launched peers.
 * Gate protocol: 20 seeded 50/50 splits plus one time split (train listed_at on
 * or before the median date, test after). A change ships only if mean |log
 * error| improves and NDCG@10 drops by at most 0.005 on the random splits; the
 * time split is printed either way.
 * Cap: Model A raw vs capped at 2.5xTVL (ships under the gate rule above).
 * Blend: value candidates wA in {0.6, 0.7} (geometric blend of the multiples
 * base and the curve base, row factors applied once) beside pure A, pure B and
 * TVL-only; the best-log-error blend passing the NDCG gate ships, else A stays.
 * Term ledger: each shipped-value term (momentum, maturity, breadth, category
 * offsets) is ablated on both splits beside a placebo (shuffled change_7d);
 * a term failing both splits beyond noise (NDCG gain <= 0.002 and log-error
 * gain <= 0.01 on each) is dropped, one helping a single split is shrunk to
 * half strength, one helping both is kept. Momentum is kept regardless (the
 * brief names 7-day growth) with its measured effect printed.
 * Gamma ledger: implied = value x odds^gamma for gamma in {0, .25, .5, .75, 1},
 * odds refit per split (train peers as positives, all no-token records as
 * negatives); the shipped gamma has the best random-split NDCG@10 among those
 * whose time-split NDCG@10 drops by at most 0.005 against gamma = 0.
 * Decile recalibration of Model A is re-tested cross-fitted (A vs A-recal) and
 * stays NOT shipped: the V6 verdict stands, the test is printed.
 * Odds check: 10 seeded splits of the 470-protocol population; the ridge
 * logistic model is refit on the train half and scored by AUC and Brier on the
 * held-out half.
 * Rank-range coverage: on the peer splits, 200 bootstrap refits (book + curve +
 * odds) rank the held-out peers by implied value; coverage is the fraction
 * whose realized cap-rank falls inside the 2.5-97.5% bootstrap rank range.
 * Calibration: held-out peers pooled over the splits, deciled by the shipped
 * value model's predicted multiple; median predicted vs median realized cap/TVL.
 */
export function runValidation(snapshot: Snapshot): Validation {
  const peers = snapshot.protocols.filter(isLaunched).sort(bySlugAsc);
  const negatives = snapshot.protocols.filter((p) => recordsNoToken(p) && p.tvl_usd > 0).sort(bySlugAsc);
  const aRawAll: MetricSet[] = [];
  const aCapAll: MetricSet[] = [];
  const bAll: MetricSet[] = [];
  const cAll: MetricSet[] = [];
  const blend06All: MetricSet[] = [];
  const blend07All: MetricSet[] = [];
  const splitsData: { train: SnapshotProtocol[]; test: SnapshotProtocol[] }[] = [];
  for (let seed = 0; seed < 20; seed++) {
    const rand = mulberry32(20261114 + seed);
    const mixed = shuffled(peers, rand);
    const half = Math.floor(mixed.length / 2);
    const train = mixed.slice(0, half);
    const test = mixed.slice(half);
    splitsData.push({ train, test });
    const book = buildBook(train);
    const curve = fitSizeCurve(train);
    const actual = test.map((p) => p.mcap_usd!);
    const slugs = test.map((p) => p.slug);
    aRawAll.push(metricsFor(test.map((p) => predictA(book, p, snapshot.as_of)), actual, slugs));
    aCapAll.push(metricsFor(test.map((p) => predictShipped(book, p, snapshot.as_of, true)), actual, slugs));
    bAll.push(metricsFor(test.map((p) => predictB(curve, p)), actual, slugs));
    cAll.push(metricsFor(test.map((p) => p.tvl_usd), actual, slugs));
    blend06All.push(metricsFor(test.map((p) => predictValue(book, curve, p, snapshot.as_of, 0.6, true, FULL_TERMS)), actual, slugs));
    blend07All.push(metricsFor(test.map((p) => predictValue(book, curve, p, snapshot.as_of, 0.7, true, FULL_TERMS)), actual, slugs));
  }
  const aRaw = meanMetrics(aRawAll);
  const aCap = meanMetrics(aCapAll);
  const capShipped = aRaw.ndcg - aCap.ndcg <= 0.005 && aCap.logerr <= aRaw.logerr;
  const aShipped = capShipped ? aCap : aRaw;
  const blend06 = meanMetrics(blend06All);
  const blend07 = meanMetrics(blend07All);
  const blendPasses = (m: MetricSet): boolean => m.logerr < aShipped.logerr && aShipped.ndcg - m.ndcg <= 0.005;
  const blendCandidates = [
    { w: 0.6, m: blend06 },
    { w: 0.7, m: blend07 },
  ].filter((c) => blendPasses(c.m));
  const shippedW: number | null =
    blendCandidates.length === 0 ? null : blendCandidates.sort((x, y) => x.m.logerr - y.m.logerr)[0]!.w;
  const valueW = shippedW ?? 1;
  // Time split structures, shared by the term ledger, the gamma ledger and the
  // printed time-split table: train on peers listed on or before the median
  // listed_at, test on the later cohort.
  const dated = peers.filter((p) => p.listed_at !== null).sort((x, y) => (x.listed_at! < y.listed_at! ? -1 : x.listed_at! > y.listed_at! ? 1 : bySlugAsc(x, y)));
  const medianListed = dated.length === 0 ? snapshot.as_of : dated[Math.floor(dated.length / 2)]!.listed_at!;
  const timeTrain = dated.filter((p) => p.listed_at! <= medianListed);
  const timeTest = dated.filter((p) => p.listed_at! > medianListed);
  const timeBook = buildBook(timeTrain);
  const timeCurve = fitSizeCurve(timeTrain);
  const timeActual = timeTest.map((p) => p.mcap_usd!);
  const timeSlugs = timeTest.map((p) => p.slug);
  const valueMetrics = (book: MultipleBook, curve: SizeCurve, test: SnapshotProtocol[], terms: TermScales, changes?: (number | null)[]): MetricSet =>
    metricsFor(
      test.map((p, i) => predictValue(book, curve, p, snapshot.as_of, valueW, capShipped, terms, changes === undefined ? undefined : changes[i]!)),
      test.map((p) => p.mcap_usd!),
      test.map((p) => p.slug),
    );
  // Term ledger: ablate each shipped-value term on both splits. Deltas read
  // full minus ablated for NDCG (positive helps) and ablated minus full for
  // log error (positive helps). The placebo shuffles change_7d across the test
  // peers (seeded) before the momentum factor reads it.
  const fullRandom = meanMetrics(splitsData.map(({ train, test }) => valueMetrics(buildBook(train), fitSizeCurve(train), test, FULL_TERMS)));
  const fullTime = valueMetrics(timeBook, timeCurve, timeTest, FULL_TERMS);
  const ablate = (terms: TermScales): { random: MetricSet; time: MetricSet } => ({
    random: meanMetrics(splitsData.map(({ train, test }) => valueMetrics(buildBook(train), fitSizeCurve(train), test, terms))),
    time: valueMetrics(timeBook, timeCurve, timeTest, terms),
  });
  const placeboChanges = (test: SnapshotProtocol[], seed: number): (number | null)[] => {
    const rand = mulberry32(20261114 + 900 + seed);
    return shuffled(test.map((p) => p.change_7d), rand);
  };
  const placeboRandom = meanMetrics(
    splitsData.map(({ train, test }, seed) => valueMetrics(buildBook(train), fitSizeCurve(train), test, FULL_TERMS, placeboChanges(test, seed))),
  );
  const placeboTime = valueMetrics(timeBook, timeCurve, timeTest, FULL_TERMS, placeboChanges(timeTest, 99));
  const termVerdict = (dNdcgR: number, dLogR: number, dNdcgT: number, dLogT: number): { verdict: string; scale: number } => {
    const helpsR = dNdcgR > 0.002 || dLogR > 0.01;
    const helpsT = dNdcgT > 0.002 || dLogT > 0.01;
    if (helpsR && helpsT) return { verdict: 'kept', scale: 1 };
    if (helpsR || helpsT) return { verdict: 'shrunk (half strength)', scale: 0.5 };
    return { verdict: 'dropped', scale: 0 };
  };
  const termRow = (term: string, ablated: { random: MetricSet; time: MetricSet }): TermRow & { scale: number } => {
    const dNdcgR = fullRandom.ndcg - ablated.random.ndcg;
    const dLogR = ablated.random.logerr - fullRandom.logerr;
    const dNdcgT = fullTime.ndcg - ablated.time.ndcg;
    const dLogT = ablated.time.logerr - fullTime.logerr;
    const v = termVerdict(dNdcgR, dLogR, dNdcgT, dLogT);
    return { term, d_ndcg_random: dNdcgR, d_ndcg_time: dNdcgT, d_logerr_random: dLogR, d_logerr_time: dLogT, verdict: v.verdict, scale: v.scale };
  };
  const momentumRow = termRow('momentum (0.30 tanh)', ablate({ ...FULL_TERMS, momentumWeight: 0 }));
  momentumRow.verdict = 'kept (brief names 7-day growth)';
  const maturityRow = termRow('maturity (time, no token)', ablate({ ...FULL_TERMS, maturityScale: 0 }));
  const breadthRow = termRow('breadth (chains)', ablate({ ...FULL_TERMS, breadthScale: 0 }));
  const offsetsRow = termRow('category offsets (curve)', ablate({ ...FULL_TERMS, offsetScale: 0 }));
  if (shippedW === null) offsetsRow.verdict = 'not in shipped model (pure A)';
  const placeboRow: TermRow & { scale: number } = {
    term: 'placebo: shuffled change_7d',
    d_ndcg_random: fullRandom.ndcg - placeboRandom.ndcg,
    d_ndcg_time: fullTime.ndcg - placeboTime.ndcg,
    d_logerr_random: placeboRandom.logerr - fullRandom.logerr,
    d_logerr_time: placeboTime.logerr - fullTime.logerr,
    verdict: 'placebo (must not help)',
    scale: 0,
  };
  const shippedTerms: TermScales = {
    momentumWeight: 0.3,
    maturityScale: maturityRow.scale,
    breadthScale: breadthRow.scale,
    offsetScale: shippedW === null ? 1 : offsetsRow.scale,
  };
  const valueRandom = meanMetrics(splitsData.map(({ train, test }) => valueMetrics(buildBook(train), fitSizeCurve(train), test, shippedTerms)));
  const valueTime = valueMetrics(timeBook, timeCurve, timeTest, shippedTerms);
  // Gamma ledger: rank held-out peers by value x odds^gamma. Odds are refit per
  // split on the train peers (positives) plus every no-token record (negatives),
  // so no test peer's label reaches its own odds.
  const gammas = [0, 0.25, 0.5, 0.75, 1];
  const gammaPred = (book: MultipleBook, curve: SizeCurve, odds: OddsModel, test: SnapshotProtocol[], gamma: number): number[] =>
    test.map((p) => predictValue(book, curve, p, snapshot.as_of, valueW, capShipped, shippedTerms) * Math.pow(oddsFor(odds, p, snapshot.as_of), gamma));
  const gammaRows: GammaRow[] = gammas.map((gamma) => {
    const random = meanMetrics(
      splitsData.map(({ train, test }) => {
        const odds = fitOdds([...train.map((p) => ({ p, label: 1 })), ...negatives.map((p) => ({ p, label: 0 }))], snapshot.as_of);
        return metricsFor(gammaPred(buildBook(train), fitSizeCurve(train), odds, test, gamma), test.map((p) => p.mcap_usd!), test.map((p) => p.slug));
      }),
    );
    const timeOdds = fitOdds([...timeTrain.map((p) => ({ p, label: 1 })), ...negatives.map((p) => ({ p, label: 0 }))], snapshot.as_of);
    const time = metricsFor(gammaPred(timeBook, timeCurve, timeOdds, timeTest, gamma), timeActual, timeSlugs);
    return { gamma, random, time };
  });
  const gammaBase = gammaRows[0]!;
  const shippedGamma = gammaRows
    .filter((r) => gammaBase.time.ndcg - r.time.ndcg <= 0.005)
    .sort((x, y) => y.random.ndcg - x.random.ndcg || x.gamma - y.gamma)[0]!.gamma;
  const gammaShippedRow = gammaRows.find((r) => r.gamma === shippedGamma)!;
  const oddsTermRow: TermRow = {
    term: `launch odds (gamma ${shippedGamma})`,
    d_ndcg_random: gammaShippedRow.random.ndcg - gammaBase.random.ndcg,
    d_ndcg_time: gammaShippedRow.time.ndcg - gammaBase.time.ndcg,
    d_logerr_random: gammaBase.random.logerr - gammaShippedRow.random.logerr,
    d_logerr_time: gammaBase.time.logerr - gammaShippedRow.time.logerr,
    verdict: shippedGamma === 0 ? 'dropped (gamma 0 won)' : 'kept (damped)',
  };
  const terms: TermRow[] = [momentumRow, maturityRow, breadthRow, offsetsRow, oddsTermRow, placeboRow].map(({ scale: _scale, ...row }) => row);
  // Decile recalibration of Model A, cross-fitted as in V6 and NOT shipped: the
  // V6 verdict stands. The A vs A-recal test is computed and printed either way.
  const aRecalAll: MetricSet[] = [];
  const pooledShipped: { pred: number; realized: number }[] = [];
  const pooledFinal: { pred: number; realized: number }[] = [];
  const pooledValue: { pred: number; realized: number }[] = [];
  for (const { train, test } of splitsData) {
    const book = buildBook(train);
    const curve = fitSizeCurve(train);
    const recal = fitRecalibration(train, snapshot.as_of, capShipped);
    const finalPred = test.map((p) => predictFinal(book, p, snapshot.as_of, capShipped, recal));
    aRecalAll.push(metricsFor(finalPred, test.map((p) => p.mcap_usd!), test.map((p) => p.slug)));
    test.forEach((p, i) => {
      pooledShipped.push({ pred: predictShipped(book, p, snapshot.as_of, capShipped) / p.tvl_usd, realized: p.mcap_usd! / p.tvl_usd });
      pooledFinal.push({ pred: finalPred[i]! / p.tvl_usd, realized: p.mcap_usd! / p.tvl_usd });
      pooledValue.push({ pred: predictValue(book, curve, p, snapshot.as_of, valueW, capShipped, shippedTerms) / p.tvl_usd, realized: p.mcap_usd! / p.tvl_usd });
    });
  }
  const aRecal = meanMetrics(aRecalAll);
  const recalShipped = false;
  // Calibration of the shipped value model: held-out peers pooled over the
  // splits, deciled by predicted multiple; median predicted vs median realized.
  const decileCalibration = (points: { pred: number; realized: number }[]): CalibrationBucket[] => {
    const sorted = [...points].sort((x, y) => x.pred - y.pred);
    const buckets: CalibrationBucket[] = [];
    for (let d = 0; d < 10; d++) {
      const lo = Math.floor((d * sorted.length) / 10);
      const hi = Math.floor(((d + 1) * sorted.length) / 10);
      const bucket = sorted.slice(lo, hi);
      buckets.push({
        decile: d + 1,
        pred: bucket.length === 0 ? 0 : median(bucket.map((b) => b.pred)),
        realized: bucket.length === 0 ? 0 : median(bucket.map((b) => b.realized)),
        n: bucket.length,
      });
    }
    return buckets;
  };
  const calibration = decileCalibration(pooledValue);
  const preTop = decileCalibration(pooledShipped)[9]!;
  const postTop = decileCalibration(pooledFinal)[9]!;
  // Rank-range coverage with the shipped EV ranking: bootstrap the train peers
  // 200 times (book + curve + odds refit on each resample; odds negatives stay
  // the full no-token set), rank the held-out peers by implied value, and ask
  // whether each peer's realized cap-rank lands inside its bootstrap range.
  let covered = 0;
  let total = 0;
  for (let seed = 0; seed < splitsData.length; seed++) {
    const { train, test } = splitsData[seed]!;
    const rand = mulberry32(20261114 + 500 + seed);
    const samples = new Map<string, number[]>();
    for (const p of test) samples.set(p.slug, []);
    for (let b = 0; b < 200; b++) {
      const resample: SnapshotProtocol[] = [];
      for (let i = 0; i < train.length; i++) resample.push(train[Math.floor(rand() * train.length)]!);
      const book = buildBook(resample);
      const curve = fitSizeCurve(resample);
      const odds = fitOdds([...resample.map((p) => ({ p, label: 1 })), ...negatives.map((p) => ({ p, label: 0 }))], snapshot.as_of);
      const scored = test
        .map((p) => ({ slug: p.slug, raw: predictValue(book, curve, p, snapshot.as_of, valueW, capShipped, shippedTerms) * Math.pow(oddsFor(odds, p, snapshot.as_of), shippedGamma) }))
        .sort((x, y) => y.raw - x.raw || (x.slug < y.slug ? -1 : 1));
      scored.forEach((entry, i) => samples.get(entry.slug)!.push(i + 1));
    }
    const realized = [...test].sort((x, y) => y.mcap_usd! - x.mcap_usd! || bySlugAsc(x, y));
    realized.forEach((p, i) => {
      const ranks = [...samples.get(p.slug)!].sort((x, y) => x - y);
      total++;
      if (i + 1 >= ranks[5]! && i + 1 <= ranks[194]!) covered++;
    });
  }
  const coveragePct = total === 0 ? 0 : (covered / total) * 100;
  const timeRecal = fitRecalibration(timeTrain, snapshot.as_of, capShipped);
  const time = {
    a: metricsFor(timeTest.map((p) => predictShipped(timeBook, p, snapshot.as_of, capShipped)), timeActual, timeSlugs),
    b: metricsFor(timeTest.map((p) => predictB(timeCurve, p)), timeActual, timeSlugs),
    c: metricsFor(timeTest.map((p) => p.tvl_usd), timeActual, timeSlugs),
    blend06: metricsFor(timeTest.map((p) => predictValue(timeBook, timeCurve, p, snapshot.as_of, 0.6, capShipped, FULL_TERMS)), timeActual, timeSlugs),
    blend07: metricsFor(timeTest.map((p) => predictValue(timeBook, timeCurve, p, snapshot.as_of, 0.7, capShipped, FULL_TERMS)), timeActual, timeSlugs),
    value: valueTime,
    train: timeTrain.length,
    test: timeTest.length,
    median_listed: medianListed,
    dated: dated.length,
  };
  const timeARecal = metricsFor(timeTest.map((p) => predictFinal(timeBook, p, snapshot.as_of, capShipped, timeRecal)), timeActual, timeSlugs);
  // Odds check: 10 seeded splits of the population; refit the logistic model on
  // the train half, score AUC and Brier on the held-out half.
  const population = oddsPopulation(snapshot);
  const aucs: number[] = [];
  const briers: number[] = [];
  for (let seed = 0; seed < 10; seed++) {
    const rand = mulberry32(20261214 + seed);
    const mixed = shuffled(population, rand);
    const half = Math.floor(mixed.length / 2);
    const train = mixed.slice(0, half);
    const test = mixed.slice(half);
    const model = fitOdds(train, snapshot.as_of);
    const probs = test.map(({ p }) => oddsFor(model, p, snapshot.as_of));
    aucs.push(aucOf(probs, test.map(({ label }) => label)));
    briers.push(meanOf(probs.map((pr, i) => (pr - test[i]!.label) * (pr - test[i]!.label))));
  }
  const fullOdds = fitOdds(population, snapshot.as_of);
  return {
    a: capShipped ? aCap : aRaw,
    b: meanMetrics(bAll),
    c: meanMetrics(cAll),
    blend06,
    blend07,
    value: valueRandom,
    time,
    calibration,
    coverage_pct: coveragePct,
    cap: {
      shipped: capShipped,
      ndcg_uncapped: aRaw.ndcg,
      ndcg_capped: aCap.ndcg,
      logerr_uncapped: aRaw.logerr,
      logerr_capped: aCap.logerr,
    },
    blend: { shipped_w: shippedW, rule: 'log error improves and NDCG@10 drop <= 0.005 vs A' },
    gamma: { rows: gammaRows, shipped: shippedGamma },
    terms,
    recal: {
      shipped: recalShipped,
      a_recal: aRecal,
      time_a_recal: timeARecal,
      pre_top: { pred: preTop.pred, realized: preTop.realized },
      post_top: { pred: postTop.pred, realized: postTop.realized },
    },
    odds: {
      auc: meanOf(aucs),
      brier: meanOf(briers),
      coef: { intercept: fullOdds.intercept, cat: fullOdds.bCat, age: fullOdds.bAge, size: fullOdds.bSize },
      n: population.length,
      positives: population.filter((r) => r.label === 1).length,
      splits: 10,
    },
    auc: meanOf(aucs),
    splits: 20,
    odds_seeds: 10,
    peers: peers.length,
  };
}

/** The shipped term scales and blend weight, read back from a validation run. */
export function shippedModel(validation: Validation): { wA: number; terms: TermScales } {
  const scaleOf = (name: string): number => {
    const row = validation.terms.find((t) => t.term.startsWith(name));
    if (row === undefined) return 1;
    if (row.verdict.startsWith('dropped')) return 0;
    if (row.verdict.startsWith('shrunk')) return 0.5;
    return 1;
  };
  return {
    wA: validation.blend.shipped_w ?? 1,
    terms: {
      momentumWeight: 0.3,
      maturityScale: scaleOf('maturity'),
      breadthScale: scaleOf('breadth'),
      offsetScale: validation.blend.shipped_w === null ? 1 : scaleOf('category offsets'),
    },
  };
}

// ---------------------------------------------------------------- board assembly

/**
 * Bootstrap rank and implied ranges: 200 seeded refits, range = sorted[5]..sorted[194].
 * Each refit resamples the launched peers (book + curve refit) and the odds
 * population (logistic refit), then ranks every board row by implied value
 * (value x odds^gamma), so the ranges carry book, curve and odds uncertainty.
 */
function bootstrapRanges(
  snapshot: Snapshot,
  rows: SnapshotProtocol[],
  capShipped: boolean,
  wA: number,
  terms: TermScales,
  gamma: number,
): Map<string, { rankLo: number; rankHi: number; impLo: number; impHi: number }> {
  const peers = snapshot.protocols.filter(isLaunched).sort(bySlugAsc);
  const population = oddsPopulation(snapshot);
  const rand = mulberry32(20261114);
  const rankSamples = new Map<string, number[]>();
  const impSamples = new Map<string, number[]>();
  for (const p of rows) {
    rankSamples.set(p.slug, []);
    impSamples.set(p.slug, []);
  }
  for (let b = 0; b < 200; b++) {
    const resample: SnapshotProtocol[] = [];
    for (let i = 0; i < peers.length; i++) resample.push(peers[Math.floor(rand() * peers.length)]!);
    const popResample: { p: SnapshotProtocol; label: number }[] = [];
    for (let i = 0; i < population.length; i++) popResample.push(population[Math.floor(rand() * population.length)]!);
    const book = buildBook(resample);
    const curve = fitSizeCurve(resample);
    const odds = fitOdds(popResample, snapshot.as_of);
    const scored = rows.map((p) => ({
      slug: p.slug,
      raw: predictValue(book, curve, p, snapshot.as_of, wA, capShipped, terms) * Math.pow(oddsFor(odds, p, snapshot.as_of), gamma),
    }));
    const ordered = [...scored].sort((x, y) => y.raw - x.raw || (x.slug < y.slug ? -1 : 1));
    ordered.forEach((entry, i) => {
      rankSamples.get(entry.slug)!.push(i + 1);
      impSamples.get(entry.slug)!.push(entry.raw);
    });
  }
  const out = new Map<string, { rankLo: number; rankHi: number; impLo: number; impHi: number }>();
  for (const p of rows) {
    const ranks = [...rankSamples.get(p.slug)!].sort((x, y) => x - y);
    const imps = [...impSamples.get(p.slug)!].sort((x, y) => x - y);
    out.set(p.slug, { rankLo: ranks[5]!, rankHi: ranks[194]!, impLo: Math.max(1, Math.round(imps[5]!)), impHi: Math.max(1, Math.round(imps[194]!)) });
  }
  return out;
}

/** Same-category launched peers, largest market cap first, for the detail view. */
function peersFor(peers: SnapshotProtocol[], category: string | null): PeerRef[] {
  if (category === null) return [];
  return peers
    .filter((p) => p.category === category)
    .sort((x, y) => y.mcap_usd! - x.mcap_usd! || bySlugAsc(x, y))
    .slice(0, 8)
    .map((p) => ({ slug: p.slug, name: p.name, mcap_usd: p.mcap_usd!, ratio: p.mcap_usd! / p.tvl_usd }));
}

/** One set-aside group: count, largest-TVL example names, and a category breakdown. */
function setAsideGroup(members: SnapshotProtocol[], exampleFilter: ((p: SnapshotProtocol) => boolean) | null): SetAsideGroup {
  const byTvl = [...members].sort((x, y) => y.tvl_usd - x.tvl_usd || bySlugAsc(x, y));
  const picked = exampleFilter === null ? byTvl : [...byTvl.filter(exampleFilter), ...byTvl.filter((p) => !exampleFilter(p))];
  const counts = new Map<string, number>();
  for (const p of members) counts.set(p.category ?? 'Uncategorised', (counts.get(p.category ?? 'Uncategorised') ?? 0) + 1);
  return {
    count: members.length,
    examples: picked.slice(0, 8).map((p) => p.name),
    by_category: [...counts.entries()].map(([category, count]) => ({ category, count })).sort((x, y) => y.count - x.count || (x.category < y.category ? -1 : 1)),
  };
}

/** Build the ranked board and everything the dashboard renders. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const peers = snapshot.protocols.filter(isLaunched).sort(bySlugAsc);
  const eligible = snapshot.protocols.filter(isEligible);
  const validation = runValidation(snapshot);
  const capShipped = validation.cap.shipped;
  const { wA, terms } = shippedModel(validation);
  const gamma = validation.gamma.shipped;
  const book = buildBook(peers);
  const curve = fitSizeCurve(peers);
  const oddsModel = fitOdds(oddsPopulation(snapshot), snapshot.as_of);
  const rates = launchRates(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  // The decile recalibration factors are fitted on all launched peers and
  // printed in the method view; V8 does not ship the recalibration (the V6
  // verdict stands), so no board number reads them.
  const recalFit = fitRecalibration(peers, snapshot.as_of, capShipped);
  const ranges = bootstrapRanges(snapshot, eligible, capShipped, wA, terms, gamma);

  // Capital tiers read the ranked-TVL percentile: position among eligible by TVL.
  const tvlOrder = [...eligible].sort((x, y) => y.tvl_usd - x.tvl_usd || bySlugAsc(x, y));
  const capitalOf = new Map<string, number>();
  tvlOrder.forEach((p, i) => capitalOf.set(p.slug, capitalFor(eligible.length === 0 ? 1 : i / eligible.length)));

  const scored = eligible.map((p) => {
    const info = multipleFor(book, p.category);
    const f = scaledFactors(p, snapshot.as_of, terms);
    const value = predictValue(book, curve, p, snapshot.as_of, wA, capShipped, terms);
    const odds = oddsFor(oddsModel, p, snapshot.as_of);
    const raw = value * Math.pow(odds, gamma);
    return { p, info, f, value, odds, raw };
  });
  scored.sort((x, y) => y.raw - x.raw || bySlugAsc(x.p, y.p));

  const board: BoardRow[] = scored.map((s, i) => {
    const p = s.p;
    const implied = Math.max(1, Math.round(s.raw));
    const rateInfo = rates.get(p.category ?? '') ?? rates.get('')!;
    const plan = farmPlan(p, capitalOf.get(p.slug)!, s.f.age);
    // Farm EV reads the fitted odds and the undamped launch value:
    // EV = odds x value_if_launches x 5% x share. Capital drag is the stated
    // opportunity cost of the deposit, 5% APR over the hold.
    const ev = s.odds * s.value * 0.05 * Math.sqrt(plan.deposit / p.tvl_usd);
    const evStrict = s.odds * s.value * 0.05 * (plan.deposit / p.tvl_usd);
    const capitalDrag = plan.deposit * 0.05 * (plan.holdDays / 365);
    const netPerHour = (ev - plan.cost - capitalDrag) / plan.hours;
    const netProrata = (evStrict - plan.cost - capitalDrag) / plan.hours;
    const range = ranges.get(p.slug)!;
    const signals: string[] = [];
    if (watchlist.has(p.slug)) signals.push('Watchlist');
    if (p.chains.length >= 4) signals.push(`${p.chains.length} chains`);
    if (s.f.age !== null && s.f.age >= 730) signals.push('2+ yrs, no token');
    if (s.info.catPeers <= 1) signals.push('thin evidence');
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: s.f.age,
      watchlist: watchlist.has(p.slug),
      multiple: s.info.multiple,
      momentum: s.f.momentum,
      maturity: s.f.maturity,
      breadth: s.f.breadth,
      recal_factor: 1,
      recal_decile: 0,
      value_usd: Math.max(1, Math.round(s.value)),
      odds: s.odds,
      implied_value_usd: implied,
      confidence: s.info.confidence,
      conf_level: confLevel(s.info.catPeers, range.rankLo, range.rankHi),
      basis: s.info.basis,
      cat_peers: s.info.catPeers,
      fam_peers: s.info.famPeers,
      family: s.info.family,
      med_g: s.info.medG,
      med_f: s.info.medF,
      med_c: s.info.medC,
      rank_lo: range.rankLo,
      rank_hi: range.rankHi,
      imp_lo: range.impLo,
      imp_hi: range.impHi,
      launch_rate: rateInfo.rate,
      launch_n: rateInfo.n,
      deposit: plan.deposit,
      capital: plan.deposit,
      hold_days: plan.holdDays,
      primary_chain: plan.primary,
      secondary_chain: plan.secondary,
      farm_cost: plan.cost,
      farm_hours: plan.hours,
      capital_drag: capitalDrag,
      ev,
      ev_strict: evStrict,
      net_per_hour: netPerHour,
      net_prorata: netProrata,
      verdict: netPerHour >= 10 ? 'FARM' : netPerHour >= 1 ? 'MAYBE' : 'SKIP',
      curve_pred: Math.max(1, Math.round(predictB(curve, p))),
      signals,
      peers: peersFor(peers, p.category),
      farm_steps: plan.steps,
      farm_step_costs: plan.stepCosts,
      farm_step_points: plan.stepPoints,
    };
  });

  const coverage = coverageBuckets(snapshot);
  const covered = snapshot.watchlist.filter((slug) => board.some((r) => r.slug === slug)).length;
  const excludedMembers = snapshot.protocols.filter((p) => p.tvl_usd > 0 && !isLaunched(p) && recordsNoToken(p) && !isEligible(p));
  const tokenNoCapMembers = snapshot.protocols.filter((p) => p.tvl_usd > 0 && !isLaunched(p) && !recordsNoToken(p));
  const noTvlMembers = snapshot.protocols.filter((p) => p.tvl_usd <= 0);
  const wrappedLike = (p: SnapshotProtocol): boolean =>
    (p.category !== null && ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC'].includes(p.category)) ||
    /\b(wrapped|staked|staking|bridge)\b/i.test(p.name) ||
    /^w[A-Z]/.test(p.name);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    total: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    peer_count: peers.length,
    median_multiple: median(board.map((r) => r.multiple)),
    coverage,
    curve: { a: curve.a, b: curve.b, offsets: curve.offsets, peer_count: peers.length },
    validation,
    self_check: {
      ranks_ok: board.every((r, i) => r.rank === i + 1),
      non_rising: board.every((r, i) => i === 0 || r.implied_value_usd <= board[i - 1]!.implied_value_usd),
      watchlist_covered: `${covered}/${snapshot.watchlist.length}`,
      farm_ok: board.every(
        (r) =>
          r.farm_steps.length === 10 &&
          r.farm_steps.every((s) => s.trim().length >= 20 && s.trim().length <= 600 && s.includes('Cost:') && s.includes('Time:')),
      ),
      coverage_ok: coverage.reduce((sum, b) => sum + b.count, 0) === snapshot.protocols.length,
    },
    gas: GAS_USD,
    categories: [...new Set(board.map((r) => r.category ?? 'Uncategorised'))].sort(),
    chains: [...new Set(board.flatMap((r) => r.chains))].sort(),
    cap_shipped: capShipped,
    model: {
      w_a: wA,
      blend_shipped: validation.blend.shipped_w !== null,
      gamma,
      momentum_weight: terms.momentumWeight,
      maturity_scale: terms.maturityScale,
      breadth_scale: terms.breadthScale,
      offset_scale: terms.offsetScale,
      odds_coef: validation.odds.coef,
    },
    recalibration: { shipped: false, factors: recalFit.factors, edges: recalFit.edges, n: recalFit.n },
    bootstrap_refits: 200,
    population: oddsPopulation(snapshot).map(({ p, label }) => ({
      slug: p.slug,
      category: p.category,
      tvl_usd: p.tvl_usd,
      age_days: ageDays(snapshot.as_of, p.listed_at),
      label,
    })),
    yardsticks: peers
      .map((p) => ({
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        mcap_usd: p.mcap_usd!,
        ratio: p.mcap_usd! / p.tvl_usd,
        listed_at: p.listed_at,
        held_out: p.listed_at !== null && p.listed_at > validation.time.median_listed,
      }))
      .sort((x, y) => y.mcap_usd - x.mcap_usd || (x.slug < y.slug ? -1 : 1)),
    set_aside: {
      excluded: setAsideGroup(excludedMembers, wrappedLike),
      token_no_cap: setAsideGroup(tokenNoCapMembers, null),
      no_tvl: setAsideGroup(noTvlMembers, null),
    },
    rows: board,
  };
  return { board, radar };
}

/** Why a board is not one the gate will take, or null. Mirrors the scorer's board checks. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const r of board) {
    if (!known.has(r.slug)) return `${r.slug} is not a snapshot protocol`;
    if (seen.has(r.slug)) return `${r.slug} appears twice`;
    seen.add(r.slug);
    if (r.name.trim().length === 0) return `${r.slug} has an empty name`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length !== 10) return `${r.slug} has ${r.farm_steps.length} farm steps, expected 10`;
    for (const s of r.farm_steps) {
      const len = s.trim().length;
      if (len < 20 || len > 600) return `${r.slug} has a farm step of ${len} characters`;
      if (!s.includes('Cost:') || !s.includes('Time:')) return `${r.slug} has a farm step without Cost and Time`;
    }
  }
  const missing = snapshot.watchlist.filter((s) => !seen.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((x, y) => x - y);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const byRank = [...board].sort((x, y) => x.rank - y.rank);
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `rank ${byRank[i]!.rank} outvalues rank ${byRank[i - 1]!.rank}`;
  }
  if (byRank.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) {
    return 'every row shares one implied value: a board that ranks nothing by value is not a ranking';
  }
  const coverage = coverageBuckets(snapshot);
  if (coverage.reduce((sum, b) => sum + b.count, 0) !== snapshot.protocols.length) return 'coverage buckets do not sum to the protocol total';
  return null;
}

/** The dashboard's data as one script assigning a global: no fetch, no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
