// Token Radar V3 model: one frozen DefiLlama snapshot in, one ranked board out.
//
// The radar prices protocols that record no token yet. It learns what a launch has been
// worth from the snapshot's own launched peers (protocols with both TVL and a market cap),
// then applies that evidence to pre-token protocols:
//
//   Model A (ranking): implied = TVL x multiple x momentum x maturity x breadth
//     multiple  = exp(shrunk weighted mean of peer log cap/TVL medians:
//                 market median weight 5, family median weight 3,
//                 category median weight min(category peers, 8))
//     momentum  = 1 + 0.30 x tanh(change_7d / 25)
//     maturity  = 0.82 + 0.33 x min(age_days / 1460, 1)
//     breadth   = 1 + 0.04 x min(chains - 1, 5)
//   Model B (cross-check): Huber fit of ln(mcap) on ln(TVL) plus shrunk category offsets.
//   Uncertainty: 60 seeded bootstrap refits of Model A's multiple book give rank ranges.
//   Launch rates: category launch shares shrunk toward the market base rate (k = 6).
//   Farm economics: EV = launch_rate x implied x 5% pool x sqrt(deposit / TVL).
//
// Every number the dashboard prints is computed here from the snapshot, including the
// held-out validation (runValidation), so the page and the board cannot drift apart.
// No protocol name is special-cased in pricing: categories and families are the only tables.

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
  implied_value_usd: number;
  confidence: string;
  basis: string;
  cat_peers: number;
  fam_peers: number;
  family: string | null;
  rank_lo: number;
  rank_hi: number;
  imp_lo: number;
  imp_hi: number;
  launch_rate: number;
  launch_n: number;
  deposit: number;
  primary_chain: string;
  secondary_chain: string | null;
  farm_cost: number;
  farm_hours: number;
  ev: number;
  ev_strict: number;
  net_per_hour: number;
  verdict: string;
  curve_pred: number;
  signals: string[];
  peers: PeerRef[];
  farm_steps: string[];
}

export interface MetricSet {
  spearman: number;
  top10: number;
  ndcg: number;
  logerr: number;
}

export interface Validation {
  a: MetricSet;
  b: MetricSet;
  c: MetricSet;
  auc: number;
  splits: number;
  odds_seeds: number;
  peers: number;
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
  peers_all: { slug: string; name: string; category: string | null; tvl_usd: number; mcap_usd: number }[];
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
  return { multiple, catPeers, famPeers, family, confidence, basis };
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

/** Deposit tier by TVL: bigger protocols get a bigger (still small) farm deposit. */
export function depositFor(tvl: number): number {
  if (tvl >= 500_000_000) return 250;
  if (tvl >= 100_000_000) return 150;
  if (tvl >= 25_000_000) return 100;
  return 50;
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
  cost: number;
  hours: number;
  primary: string;
  secondary: string | null;
  deposit: number;
}

/**
 * A row's farm plan: six costed steps over a 90-day holding period. Cost C sums step gas
 * (the deposit principal is recoverable and excluded); hours H sums active time with
 * step 4 counted as 4 weekly sessions and step 5 as 3 monthly sessions.
 */
export function farmPlan(p: SnapshotProtocol): FarmPlan {
  const deposit = depositFor(p.tvl_usd);
  const { primary, secondary } = farmChains(p);
  const gasP = gasFor(primary);
  const asset = GAS_ASSET[primary] ?? "the chain's gas asset";
  const action = categoryAction(p, deposit, primary, gasP);
  const half = Math.round(deposit / 2);
  const steps: string[] = [];
  steps.push(`Create a fresh wallet used only for ${p.name}; seed it with ${asset} for gas on ${primary} plus $${deposit} in USDC, and keep the recovery phrase offline on paper. Cost: ${money(gasP)} (1 transaction to fund). Time: 10 minutes.`);
  steps.push(action.text);
  let step3Cost: number;
  let step3Minutes: number;
  if (secondary !== null) {
    const gasS = gasFor(secondary);
    step3Cost = 2 * gasS;
    step3Minutes = 15;
    steps.push(`Move $${half} of the deposit into the same category action on ${secondary} so the farm registers on two chains; keep it in the same farm wallet. Cost: ${money(step3Cost)} (2 transactions on ${secondary}); principal recoverable. Time: about 15 minutes.`);
  } else {
    step3Cost = gasP;
    step3Minutes = 10;
    steps.push(`After 2 weeks, move $${half} of the deposit into a second position on ${primary} so activity spans more than one snapshot window. Cost: ${money(step3Cost)} (1 transaction on ${primary}); principal recoverable. Time: about 10 minutes.`);
  }
  steps.push(`Weekly: rebalance or claim points, check ${p.name}'s rewards page, and screenshot balances for your log; never pay to claim. Cost: ${money(gasP)} per session (1 transaction on ${primary}); 4 sessions in the plan. Time: 10 minutes a week.`);
  steps.push(`Monthly: review ${p.name}'s TVL trend and your share; top up or trim to keep the position sized, and keep records for taxes. Cost: ${money(gasP)} per session (1 transaction on ${primary}); 3 sessions in the plan. Time: 15 minutes a month.`);
  steps.push(`At launch: claim any allocation promptly from ${p.name}'s official link, compare its value with your farm cost, then sell or hold by your own rule; skip post-launch tasks costing more than they return. Cost: ${money(gasP)} claim gas (1 transaction). Time: 20 minutes.`);
  const cost = gasP + action.txs * gasP + step3Cost + 4 * gasP + 3 * gasP + gasP;
  const hours = (10 + 15 + step3Minutes + 4 * 10 + 3 * 15 + 20) / 60;
  return { steps, cost, hours, primary, secondary, deposit };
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
 * Held-out validation of the shipped models on the launched peers. Value check: 20 seeded
 * 50/50 splits; Model A and Model B are refit on the train half only, Model C is TVL alone.
 * Odds check: 10 seeded splits of launched vs records-no-token protocols; the score is
 * logit(shrunk category launch rate from the train half) + 0.35 log1p(age years)
 * + 0.25 (log10 TVL - 6), scored by AUC on the held-out half.
 */
export function runValidation(snapshot: Snapshot): Validation {
  const peers = snapshot.protocols.filter(isLaunched).sort(bySlugAsc);
  const aAll: MetricSet[] = [];
  const bAll: MetricSet[] = [];
  const cAll: MetricSet[] = [];
  for (let seed = 0; seed < 20; seed++) {
    const rand = mulberry32(20261114 + seed);
    const mixed = shuffled(peers, rand);
    const half = Math.floor(mixed.length / 2);
    const train = mixed.slice(0, half);
    const test = mixed.slice(half);
    const book = buildBook(train);
    const curve = fitSizeCurve(train);
    const actual = test.map((p) => p.mcap_usd!);
    const slugs = test.map((p) => p.slug);
    aAll.push(metricsFor(test.map((p) => predictA(book, p, snapshot.as_of)), actual, slugs));
    bAll.push(metricsFor(test.map((p) => predictB(curve, p)), actual, slugs));
    cAll.push(metricsFor(test.map((p) => p.tvl_usd), actual, slugs));
  }
  const population = snapshot.protocols
    .filter((p) => isLaunched(p) || (recordsNoToken(p) && p.tvl_usd > 0))
    .sort(bySlugAsc)
    .map((p) => ({ p, label: isLaunched(p) ? 1 : 0 }));
  const aucs: number[] = [];
  for (let seed = 0; seed < 10; seed++) {
    const rand = mulberry32(20261214 + seed);
    const mixed = shuffled(population, rand);
    const half = Math.floor(mixed.length / 2);
    const train = mixed.slice(0, half);
    const test = mixed.slice(half);
    const perCat = new Map<string, { l: number; p: number }>();
    let totalL = 0;
    let totalP = 0;
    for (const { p, label } of train) {
      if (label === 1) totalL++;
      else totalP++;
      if (p.category === null) continue;
      const entry = perCat.get(p.category) ?? { l: 0, p: 0 };
      if (label === 1) entry.l++;
      else entry.p++;
      perCat.set(p.category, entry);
    }
    const base = totalL + totalP === 0 ? 0.5 : totalL / (totalL + totalP);
    const score = (p: SnapshotProtocol): number => {
      const entry = p.category !== null ? perCat.get(p.category) : undefined;
      const rate = entry === undefined ? base : (entry.l + 6 * base) / (entry.l + entry.p + 6);
      const clipped = Math.min(0.999, Math.max(0.001, rate));
      const ageYears = (ageDays(snapshot.as_of, p.listed_at) ?? 0) / 365.25;
      return Math.log(clipped / (1 - clipped)) + 0.35 * Math.log1p(ageYears) + 0.25 * (Math.log10(p.tvl_usd) - 6);
    };
    aucs.push(aucOf(test.map(({ p }) => score(p)), test.map(({ label }) => label)));
  }
  return { a: meanMetrics(aAll), b: meanMetrics(bAll), c: meanMetrics(cAll), auc: meanOf(aucs), splits: 20, odds_seeds: 10, peers: peers.length };
}

// ---------------------------------------------------------------- board assembly

/** Bootstrap rank and implied ranges: 60 seeded refits of the multiple book. */
function bootstrapRanges(peers: SnapshotProtocol[], rows: SnapshotProtocol[], asOf: string): Map<string, { rankLo: number; rankHi: number; impLo: number; impHi: number }> {
  const rand = mulberry32(20261114);
  const rankSamples = new Map<string, number[]>();
  const impSamples = new Map<string, number[]>();
  for (const p of rows) {
    rankSamples.set(p.slug, []);
    impSamples.set(p.slug, []);
  }
  const baseFactors = rows.map((p) => {
    const f = factorsFor(p, asOf);
    return p.tvl_usd * f.momentum * f.maturity * f.breadth;
  });
  for (let b = 0; b < 60; b++) {
    const resample: SnapshotProtocol[] = [];
    for (let i = 0; i < peers.length; i++) resample.push(peers[Math.floor(rand() * peers.length)]!);
    const book = buildBook(resample);
    const scored = rows.map((p, i) => ({ slug: p.slug, raw: baseFactors[i]! * multipleFor(book, p.category).multiple }));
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
    out.set(p.slug, { rankLo: ranks[2]!, rankHi: ranks[57]!, impLo: Math.max(1, Math.round(imps[2]!)), impHi: Math.max(1, Math.round(imps[57]!)) });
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

/** Build the ranked board and everything the dashboard renders. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const peers = snapshot.protocols.filter(isLaunched).sort(bySlugAsc);
  const eligible = snapshot.protocols.filter(isEligible);
  const book = buildBook(peers);
  const curve = fitSizeCurve(peers);
  const rates = launchRates(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const ranges = bootstrapRanges(peers, eligible, snapshot.as_of);

  const scored = eligible.map((p) => {
    const info = multipleFor(book, p.category);
    const f = factorsFor(p, snapshot.as_of);
    const raw = p.tvl_usd * info.multiple * f.momentum * f.maturity * f.breadth;
    return { p, info, f, raw };
  });
  scored.sort((x, y) => y.raw - x.raw || bySlugAsc(x.p, y.p));

  const board: BoardRow[] = scored.map((s, i) => {
    const p = s.p;
    const implied = Math.max(1, Math.round(s.raw));
    const rateInfo = rates.get(p.category ?? '') ?? rates.get('')!;
    const plan = farmPlan(p);
    const ev = rateInfo.rate * implied * 0.05 * Math.sqrt(plan.deposit / p.tvl_usd);
    const evStrict = rateInfo.rate * implied * 0.05 * (plan.deposit / p.tvl_usd);
    const netPerHour = (ev - plan.cost) / plan.hours;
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
      implied_value_usd: implied,
      confidence: s.info.confidence,
      basis: s.info.basis,
      cat_peers: s.info.catPeers,
      fam_peers: s.info.famPeers,
      family: s.info.family,
      rank_lo: range.rankLo,
      rank_hi: range.rankHi,
      imp_lo: range.impLo,
      imp_hi: range.impHi,
      launch_rate: rateInfo.rate,
      launch_n: rateInfo.n,
      deposit: plan.deposit,
      primary_chain: plan.primary,
      secondary_chain: plan.secondary,
      farm_cost: plan.cost,
      farm_hours: plan.hours,
      ev,
      ev_strict: evStrict,
      net_per_hour: netPerHour,
      verdict: netPerHour >= 10 ? 'FARM' : netPerHour >= 1 ? 'MAYBE' : 'SKIP',
      curve_pred: Math.max(1, Math.round(predictB(curve, p))),
      signals,
      peers: peersFor(peers, p.category),
      farm_steps: plan.steps,
    };
  });

  const coverage = coverageBuckets(snapshot);
  const covered = snapshot.watchlist.filter((slug) => board.some((r) => r.slug === slug)).length;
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
    validation: runValidation(snapshot),
    self_check: {
      ranks_ok: board.every((r, i) => r.rank === i + 1),
      non_rising: board.every((r, i) => i === 0 || r.implied_value_usd <= board[i - 1]!.implied_value_usd),
      watchlist_covered: `${covered}/${snapshot.watchlist.length}`,
      farm_ok: board.every((r) => r.farm_steps.length >= 3 && r.farm_steps.length <= 12 && r.farm_steps.every((s) => s.trim().length >= 20 && s.trim().length <= 600)),
      coverage_ok: coverage.reduce((sum, b) => sum + b.count, 0) === snapshot.protocols.length,
    },
    gas: GAS_USD,
    categories: [...new Set(board.map((r) => r.category ?? 'Uncategorised'))].sort(),
    chains: [...new Set(board.flatMap((r) => r.chains))].sort(),
    peers_all: peers.map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd! })),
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
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const len = s.trim().length;
      if (len < 20 || len > 600) return `${r.slug} has a farm step of ${len} characters`;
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
