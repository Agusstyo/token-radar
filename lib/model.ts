// Launch Multiple Radar: one sealed DefiLlama snapshot in, one ranked board of pre-token
// protocols out.
//
// The idea in one paragraph. A protocol with no token has no price, so this model prices it the
// way the market already prices its launched peers: inside the same snapshot, every protocol
// whose token trades carries a market cap and a TVL, and the ratio of the two is what a dollar
// of TVL is worth in that line of business. The model takes the median of that ratio per
// category (in log space, so one moonshot cannot drag it), shrinks thin categories toward
// their family and then toward the whole market, and applies the result to each pre-token
// protocol's TVL. Three adjustments follow, all from the protocol's own record: a momentum
// factor from its 7-day TVL change (saturating, so one wild week cannot dominate), a maturity
// factor that rises with the years it has run with no token, and a small breadth factor for
// the chains it is live on. Nothing is keyed to a protocol's name: the same function prices
// every row, and the dashboard prints the arithmetic for each one.
//
// The board ranks every protocol the radar may rank, not a top slice: the snapshot's watchlist
// is the floor the gate checks, and below it every other pre-token protocol at or above the
// snapshot's own $5M floor that is not a wrapped, staked, bridged or versioned product of
// something else. Protocols whose token already trades are never ranked; the dashboard shows
// the largest of them separately, as the yardsticks the multiples came from.

/** One protocol of the sealed snapshot: exactly the ten fields the input carries. */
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

/** The sealed snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Why a snapshot cannot be scored. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isStrOrNull = (v: unknown): v is string | null => typeof v === 'string' || v === null;
const isNumOrNull = (v: unknown): v is number | null => v === null || isNum(v);

/** Read and validate the snapshot's JSON; the field guide in input/README.md is the contract. */
export function parseSnapshot(text: string): Snapshot {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new SnapshotError('the snapshot is not JSON');
  }
  if (!isRecord(doc)) throw new SnapshotError('the snapshot is not an object');
  if (typeof doc.as_of !== 'string' || typeof doc.source !== 'string' || !isNum(doc.floor_usd)) {
    throw new SnapshotError('the snapshot lacks as_of, source or floor_usd');
  }
  if (!Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) {
    throw new SnapshotError('the snapshot lacks protocols or watchlist');
  }
  const protocols: SnapshotProtocol[] = doc.protocols.map((raw, i) => {
    if (!isRecord(raw)) throw new SnapshotError(`protocols[${i}] is not an object`);
    const { slug, name, category, chains, tvl_usd, change_7d, mcap_usd, listed_at, gecko_id, symbol } = raw;
    if (
      typeof slug !== 'string' ||
      typeof name !== 'string' ||
      !isStrOrNull(category) ||
      !Array.isArray(chains) ||
      !chains.every((c) => typeof c === 'string') ||
      !isNum(tvl_usd) ||
      !isNumOrNull(change_7d) ||
      !isNumOrNull(mcap_usd) ||
      !isStrOrNull(listed_at) ||
      !isStrOrNull(gecko_id) ||
      !isStrOrNull(symbol)
    ) {
      throw new SnapshotError(`protocols[${i}] (${typeof slug === 'string' ? slug : '?'}) does not carry the ten fields`);
    }
    return { slug, name, category, chains: [...chains], tvl_usd, change_7d, mcap_usd, listed_at, gecko_id, symbol };
  });
  const seen = new Set<string>();
  for (const p of protocols) {
    if (seen.has(p.slug)) throw new SnapshotError(`slug ${p.slug} appears twice`);
    seen.add(p.slug);
  }
  const watchlist = doc.watchlist.map((w) => {
    if (typeof w !== 'string') throw new SnapshotError('the watchlist holds a non-string');
    return w;
  });
  return { as_of: doc.as_of, source: doc.source, floor_usd: doc.floor_usd, protocols, watchlist };
}

const DAY_MS = 86_400_000;

/** Whole days from the day DefiLlama began tracking a protocol to the snapshot's day; null when unknown. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A protocol records no token when all three token fields are null. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

// The exclusions below are the field guide's own reading of what is not a launch of its own:
// a wrapped, staked or bridged representation of an asset that already trades, a new version
// of a protocol that already exists, or an exchange's in-house product. The watchlist applies
// them above $50M of TVL; the radar applies them at every size, so the board's universe is
// stated in one rule and the watchlist is inside it by construction.
const DERIVATIVE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const DERIVATIVE_WORD = /\b(wrapped|staked|staking)\b/i;

/** Whether the radar may rank a protocol: pre-token, and not a derivative, version or exchange product. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!recordsNoToken(p)) return false;
  if (p.category !== null && DERIVATIVE_CATEGORIES.has(p.category)) return false;
  if (VERSIONED_NAME.test(p.name)) return false;
  if (DERIVATIVE_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIXES.some((x) => p.name.startsWith(x))) return false;
  return true;
}

// ------------------------------------------------------------ the multiples

/**
 * Economic families: categories whose launched tokens are priced alike. A category with few
 * launched peers borrows its family's median before it borrows the market's, because a lending
 * market and a curator vault do not price a dollar of TVL the same way.
 */
const FAMILIES: Record<string, string[]> = {
  'vaults and curators': ['Risk Curators', 'Onchain Capital Allocator', 'Yield', 'Yield Aggregator', 'Liquidity Manager', 'Leveraged Farming', 'Indexes', 'Basis Trading'],
  'lending and credit': ['Lending', 'CDP', 'Collateral Markets'],
  'trading venues': ['Dexs', 'Derivatives', 'Cross Chain Bridge'],
  'tokenized assets': ['RWA', 'Anchor BTC', 'Decentralized BTC', 'CeDeFi'],
  'staking services': ['Staking Pool', 'Restaking'],
};
const FAMILY_OF = new Map<string, string>();
for (const [family, cats] of Object.entries(FAMILIES)) for (const c of cats) FAMILY_OF.set(c, family);

/** The median of a non-empty list, in the order statistics sense. */
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** One level of the multiple hierarchy: a log-space median ratio and how many peers support it. */
interface MultipleLevel {
  logMedian: number;
  n: number;
}

interface MultipleBook {
  global: MultipleLevel;
  byCategory: Map<string, MultipleLevel>;
  byFamily: Map<string, MultipleLevel>;
}

/**
 * The launched peers' mcap/TVL ratios, gathered per category, per family and overall. A peer is
 * a protocol whose token trades: it records a market cap. Ratios are kept in log space so the
 * median is a geometric one and no single outlier can pull a category's price of TVL with it.
 */
function buildMultipleBook(snapshot: Snapshot): MultipleBook {
  const catLogs = new Map<string, number[]>();
  const famLogs = new Map<string, number[]>();
  const allLogs: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const log = Math.log(p.mcap_usd / p.tvl_usd);
    allLogs.push(log);
    if (p.category !== null) {
      const arr = catLogs.get(p.category) ?? [];
      arr.push(log);
      catLogs.set(p.category, arr);
      const family = FAMILY_OF.get(p.category);
      if (family !== undefined) {
        const farr = famLogs.get(family) ?? [];
        farr.push(log);
        famLogs.set(family, farr);
      }
    }
  }
  if (allLogs.length === 0) throw new SnapshotError('the snapshot carries no launched protocol to price TVL from');
  const level = (xs: number[]): MultipleLevel => ({ logMedian: median(xs), n: xs.length });
  return {
    global: level(allLogs),
    byCategory: new Map([...catLogs].map(([k, v]) => [k, level(v)])),
    byFamily: new Map([...famLogs].map(([k, v]) => [k, level(v)])),
  };
}

const MULT_FLOOR = 0.02;
const MULT_CAP = 2.5;
const GLOBAL_WEIGHT = 5;
const FAMILY_WEIGHT = 3;
const CATEGORY_WEIGHT_CAP = 8;

/**
 * What a dollar of this protocol's TVL is worth, by its category's launched peers, shrunk
 * toward the family and the market by how much evidence each level holds. A category with
 * eight or more peers stands nearly on its own; one with a single peer is mostly its family
 * and the market talking. The result is clamped to a band no launched category's median
 * leaves by much, so a thin or strange category cannot price TVL at an absurd rate.
 */
export function multipleFor(book: MultipleBook, category: string | null): { multiple: number; peers: number; basis: string } {
  let weight = GLOBAL_WEIGHT;
  let sum = GLOBAL_WEIGHT * book.global.logMedian;
  let basis = 'the whole market';
  let peers = book.global.n;
  if (category !== null) {
    const family = FAMILY_OF.get(category);
    const fam = family === undefined ? undefined : book.byFamily.get(family);
    if (fam !== undefined && fam.n > 0) {
      sum += FAMILY_WEIGHT * fam.logMedian;
      weight += FAMILY_WEIGHT;
      basis = `the ${family} family`;
      peers = fam.n;
    }
    const cat = book.byCategory.get(category);
    if (cat !== undefined && cat.n > 0) {
      const w = Math.min(cat.n, CATEGORY_WEIGHT_CAP);
      sum += w * cat.logMedian;
      weight += w;
      basis = `the ${category} category`;
      peers = cat.n;
    }
  }
  const multiple = Math.min(MULT_CAP, Math.max(MULT_FLOOR, Math.exp(sum / weight)));
  return { multiple, peers, basis };
}

/**
 * How much of a multiple is the protocol's own category talking, as opposed to its family or
 * the whole market: the share of the shrinkage weight the category and family levels carry.
 * A board that prints its confidence lets a reader discount the rows priced on thin evidence —
 * a category with one launched peer is mostly its family and the market talking.
 */
export function multipleConfidence(book: MultipleBook, category: string | null): 'high' | 'medium' | 'low' {
  if (category === null) return 'low';
  let weight = GLOBAL_WEIGHT;
  let own = 0;
  const family = FAMILY_OF.get(category);
  const fam = family === undefined ? undefined : book.byFamily.get(family);
  if (fam !== undefined && fam.n > 0) {
    weight += FAMILY_WEIGHT;
    own += FAMILY_WEIGHT;
  }
  const cat = book.byCategory.get(category);
  if (cat !== undefined && cat.n > 0) {
    const w = Math.min(cat.n, CATEGORY_WEIGHT_CAP);
    weight += w;
    own += w;
  }
  const share = own / weight;
  if (share >= 0.55) return 'high';
  if (share >= 0.3) return 'medium';
  return 'low';
}

// ------------------------------------------------------------ the adjustments

/** Momentum from the 7-day TVL change in per cent: saturating, so one wild week moves a rank, never the board. */
export function momentumFactor(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1;
  const f = 1 + 0.30 * Math.tanh(change7d / 25);
  return Math.min(1.5, Math.max(0.5, f));
}

export const MATURITY_BASE = 0.82;
export const MATURITY_SPAN = 0.33;
export const MATURITY_DAYS = 1460;
export const UNKNOWN_AGE_DAYS = 365;

/** Maturity: the longer a protocol has run with no token, the more of its record a launch would price in. */
export function maturityFactor(age: number | null): number {
  const days = Math.min(age ?? UNKNOWN_AGE_DAYS, MATURITY_DAYS);
  return MATURITY_BASE + (days / MATURITY_DAYS) * MATURITY_SPAN;
}

/** Breadth: a small premium per extra chain a protocol is live on, capped at five extra chains. */
export function breadthFactor(chainCount: number): number {
  return 1 + 0.04 * Math.min(Math.max(chainCount - 1, 0), 5);
}

export interface Valuation {
  multiple: number;
  peers: number;
  basis: string;
  confidence: 'high' | 'medium' | 'low';
  momentum: number;
  maturity: number;
  breadth: number;
  implied: number;
}

/** One protocol's implied value and the pieces it is made of, so the dashboard can show the arithmetic. */
export function valueProtocol(book: MultipleBook, p: SnapshotProtocol, asOf: string): Valuation {
  const { multiple, peers, basis } = multipleFor(book, p.category);
  const confidence = multipleConfidence(book, p.category);
  const momentum = momentumFactor(p.change_7d);
  const maturity = maturityFactor(ageDays(asOf, p.listed_at));
  const breadth = breadthFactor(p.chains.length);
  const raw = p.tvl_usd * multiple * momentum * maturity * breadth;
  const implied = Math.max(1, Math.min(Math.round(raw), Math.round(2.5 * p.tvl_usd)));
  return { multiple, peers, basis, confidence, momentum, maturity, breadth, implied };
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;
const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;

// ------------------------------------------------------------ farm plans

/** The playbook a protocol's farm plan follows, from its category. */
type Playbook = 'vault' | 'lending' | 'dex' | 'perps' | 'rwa' | 'staking' | 'chain' | 'generic';

function playbookFor(category: string | null): Playbook {
  const c = (category ?? '').toLowerCase();
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield') || c.includes('liquidity manager') || c.includes('leveraged') || c.includes('index') || c.includes('basis')) return 'vault';
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'lending';
  if (c.includes('dex')) return 'dex';
  if (c.includes('derivat') || c.includes('perpetual')) return 'perps';
  if (c.includes('rwa') || c.includes('btc') || c.includes('cedefi')) return 'rwa';
  if (c.includes('staking') || c.includes('restaking')) return 'staking';
  if (c === 'chain') return 'chain';
  return 'generic';
}

/** What one transaction roughly costs on a chain, in words a farmer can budget with. */
function gasFor(chain: string): string {
  switch (chain) {
    case 'Ethereum':
      return 'about $6-14 of ETH in gas per transaction';
    case 'Solana':
      return 'a few cents of SOL in fees per transaction';
    case 'Tron':
      return 'about $1 of TRX in fees per transaction';
    case 'Bitcoin':
      return 'about $1-3 of BTC in fees per transaction';
    case 'Stellar':
      return 'a few cents of XLM in fees per transaction';
    default:
      return 'under $1 of gas per transaction';
  }
}

/** The position size the plan works with, scaled to the protocol's own TVL so small farms stay proportionate. */
function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 250;
  if (tvl >= 250_000_000) return 150;
  if (tvl >= 50_000_000) return 100;
  if (tvl >= 10_000_000) return 75;
  return 50;
}

/** How long a position should run, from the protocol's age: younger protocols need the longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 120) return 75;
  if (age < 365) return 60;
  if (age < 730) return 45;
  return 30;
}

const CORE_ACTION: Record<Playbook, (name: string, chain: string, cap: number) => string> = {
  vault: (n, ch, c) => `Deposit $${c} of USDC into a ${n} vault on ${ch}; pick the vault whose strategy you can explain in one sentence, and keep the vault shares in the same wallet.`,
  lending: (n, ch, c) => `Supply $${c} of USDC as collateral on ${n} on ${ch}, then borrow about $${Math.round(c / 3)} of a second stablecoin against it so both sides of the market see your wallet.`,
  dex: (n, ch, c) => `Add $${c} of liquidity to ${n}'s busiest stablecoin or ETH pool on ${ch}, in range if the pool is concentrated, and leave the position open.`,
  perps: (n, ch, c) => `Deposit $${c} of USDC as margin on ${n} on ${ch} and open one small hedged pair (long and short different assets) so the account books real trading volume without directional risk.`,
  rwa: (n, ch, c) => `Mint $${c} of ${n}'s yield-bearing asset on ${ch} with USDC and hold the asset in your wallet; if minting needs allowlist approval, complete it before you size up.`,
  staking: (n, ch, c) => `Stake $${c} of the chain's native staking asset through ${n} on ${ch} and keep the receipt token unsold; an unstake you reverse a week later counts for little.`,
  chain: (n, ch, c) => `Bridge $${c} of USDC to ${ch} and put it to work in ${n}'s own apps: one swap, one deposit, one contract interaction a week, so the wallet reads as a real user of the chain.`,
  generic: (n, ch, c) => `Deposit $${c} of USDC into ${n}'s main product on ${ch} and keep the position open; if it offers several products, use the one holding most of its TVL.`,
};

const SECOND_ACTION: Record<Playbook, (name: string, chain: string) => string> = {
  vault: (n) => `Split a second, smaller deposit into a different ${n} vault with a different strategy, so your activity is not riding on a single curator's book.`,
  lending: (n) => `Repay and re-borrow once every two weeks on ${n} to keep the position active, and never let the health factor drift near liquidation while you sleep.`,
  dex: (n) => `Make two or three swaps a week through ${n}'s own interface, in the same pool you provide liquidity to, so the wallet shows both sides of the venue.`,
  perps: (n) => `Close and reopen one leg of the hedge each week on ${n}; steady, boring volume over many weeks is what these farms reward.`,
  rwa: (n) => `Move a small part of the position through ${n}'s secondary or redemption path once, so your wallet has touched both the mint and the exit.`,
  staking: (n) => `Claim and restake the staking rewards on ${n} once a month instead of selling them, compounding the position the farm is measured on.`,
  chain: (n) => `Use one native ${n} dapp you have not touched before each week; breadth across the chain's own apps is the signal being farmed.`,
  generic: (n) => `Repeat ${n}'s core action in a second week with a small top-up deposit, so the wallet's history is a pattern, not a single visit.`,
};

const CADENCE_ACTION: Record<Playbook, (name: string) => string> = {
  vault: (n) => `rebalance between ${n} vaults or top up the better-performing one`,
  lending: (n) => `check the health factor on ${n} and top up collateral if it thins`,
  dex: (n) => `check the ${n} position is still in range and earning fees`,
  perps: (n) => `roll the hedge on ${n} and confirm the margin is still balanced`,
  rwa: (n) => `confirm the ${n} asset's yield is still accruing and no redemption window opened`,
  staking: (n) => `confirm the ${n} stake is still active and rewards are compounding`,
  chain: (n) => `make one more native transaction so the ${n} wallet never goes quiet`,
  generic: (n) => `repeat one small action on ${n} so the wallet never goes quiet`,
};

/**
 * A protocol's farm plan: six steps, each an action with its cost and its time, built from the
 * protocol's own record — its category's playbook, its first chain's gas prices, a position
 * sized to its TVL, a hold matched to its age, and a second-chain step when it runs on several.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const book = playbookFor(p.category);
  const chain = p.chains[0] ?? 'its main chain';
  const gas = gasFor(chain);
  const cap = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const steps: string[] = [
    `Start with a fresh wallet used only for this farm, seed it with the gas asset for ${chain} plus $${cap + 50} of USDC, and keep its recovery phrase offline. Cost: ${gas}, paid once to fund. Time: 10 minutes.`,
    `${CORE_ACTION[book](p.name, chain, cap)} Cost: $${cap} of capital plus ${gas}. Time: 15 minutes to set up.`,
    `${SECOND_ACTION[book](p.name, chain)} Cost: ${gas}. Time: 10 minutes.`,
    `Every week, ${CADENCE_ACTION[book](p.name)}; then open ${p.name}'s own points or rewards page, if it runs one, and screenshot your balance for your log. Cost: ${gas} a week. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days without a full withdrawal, so it appears in more than one weekly snapshot of ${p.name}'s TVL. Cost: the $${cap} stays deployed and earns whatever the position earns. Time: ${hold} days.`,
    `Keep a farm log with the wallet, the dates and the transaction hashes, and unwind by reversing step 2 in one visit when you decide to leave; claim any reward only from a link ${p.name} itself publishes, and never pay a fee to claim. Cost: nothing but the log. Time: 10 minutes.`,
  ];
  if (p.chains.length > 1) {
    const second = p.chains[1]!;
    steps[2] = `Repeat the core position with $${Math.max(25, Math.round(cap / 2))} on ${second}, ${p.name}'s second chain, so the farm is not riding on one network; multi-chain users are the ones these launches usually count first. Cost: $${Math.max(25, Math.round(cap / 2))} of capital plus ${gasFor(second)}. Time: 15 minutes.`;
  }
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

// ------------------------------------------------------------ the board

/** One row of board.json: the ranked claim, the figures behind it and its farm plan. */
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
  implied_value_usd: number;
  model: {
    multiple: number;
    peers: number;
    basis: string;
    confidence: 'high' | 'medium' | 'low';
    momentum_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
  };
  farm_steps: string[];
}

/** A launched peer the dashboard shows beside a protocol: the yardsticks its multiple came from. */
export interface PeerRow {
  name: string;
  symbol: string | null;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

/** A launched protocol for the dashboard's yardstick strip: it already trades, so it is never ranked. */
export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  ratio: number;
}

/** The dashboard's row: the board row's display fields, with the plan it shares with board.json. */
export interface RadarRow extends Omit<BoardRow, 'model'> {
  multiple: number;
  peers: number;
  basis: string;
  confidence: 'high' | 'medium' | 'low';
  momentum_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
}

/** Everything the dashboard renders. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  scanned: number;
  pre_token: number;
  watchlist_size: number;
  board_size: number;
  global_multiple: number;
  rows: RadarRow[];
  peers: Record<string, PeerRow[]>;
  live: LiveRow[];
}

export const MODEL_VERSION = 'launch-multiple-2';

/** The whole radar: the ranked board, the dashboard's data, and the multiples book behind both. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const book = buildMultipleBook(snapshot);
  const watch = new Set(snapshot.watchlist);
  const chosen = snapshot.protocols.filter(isRankable);
  const scored = chosen.map((p) => ({ p, v: valueProtocol(book, p, snapshot.as_of), age: ageDays(snapshot.as_of, p.listed_at) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : 1));
  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.age,
    watchlist: watch.has(s.p.slug),
    implied_value_usd: s.v.implied,
    model: {
      multiple: round3(s.v.multiple),
      peers: s.v.peers,
      basis: s.v.basis,
      confidence: s.v.confidence,
      momentum_multiplier: round4(s.v.momentum),
      maturity_multiplier: round4(s.v.maturity),
      breadth_multiplier: round4(s.v.breadth),
    },
    farm_steps: farmSteps(s.p, s.age),
  }));

  const peers: Record<string, PeerRow[]> = {};
  const boardCats = new Set(board.map((r) => r.category));
  for (const cat of boardCats) {
    if (cat === null) continue;
    peers[cat] = snapshot.protocols
      .filter((p) => p.category === cat && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
      .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
      .slice(0, 4)
      .map((p) => ({ name: p.name, symbol: p.symbol, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!, ratio: round3(p.mcap_usd! / p.tvl_usd) }));
  }

  const live: LiveRow[] = snapshot.protocols
    .filter((p) => !recordsNoToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, 18)
    .map((p) => ({ slug: p.slug, name: p.name, symbol: p.symbol, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!, ratio: round3(p.mcap_usd! / p.tvl_usd) }));

  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    scanned: snapshot.protocols.length,
    pre_token: snapshot.protocols.filter(recordsNoToken).length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    global_multiple: round3(Math.exp(book.global.logMedian)),
    rows: board.map((r) => ({
      ...r,
      multiple: r.model.multiple,
      peers: r.model.peers,
      basis: r.model.basis,
      confidence: r.model.confidence,
      momentum_multiplier: r.model.momentum_multiplier,
      maturity_multiplier: r.model.maturity_multiplier,
      breadth_multiplier: r.model.breadth_multiplier,
    })),
    peers,
    live,
  };
  return { board, radar };
}

/** The dashboard's data as a script the page loads: one global, no network, no clock. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR_DATA = ${JSON.stringify(radar)};\n`;
}

/**
 * The gate's board rules, checked before anything is written: a board the gate would refuse is
 * a bug in the model, and it is cheaper to fail here than at the scorer. Returns the first
 * problem, or null when the board is within every rule the gate states.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100 to 4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let prev = Number.POSITIVE_INFINITY;
  let allSame = board.length > 1;
  const firstValue = board[0]?.implied_value_usd;
  for (const [i, row] of board.entries()) {
    if (!slugs.has(row.slug)) return `row ${i + 1} names ${row.slug}, which the snapshot does not carry`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.rank !== i + 1) return `row ${i + 1} carries rank ${row.rank}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd <= 0 || row.implied_value_usd > 100_000_000_000_000) {
      return `row ${row.slug} carries implied value ${row.implied_value_usd}`;
    }
    if (row.implied_value_usd > prev) return `implied value rises at rank ${row.rank}`;
    prev = row.implied_value_usd;
    if (row.implied_value_usd !== firstValue) allSame = false;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${row.slug} holds ${row.farm_steps.length} farm steps`;
    for (const step of row.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `row ${row.slug} holds a farm step of ${len} characters`;
    }
  }
  if (allSame) return 'every implied value is the same: the board ranks nothing';
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `the watchlist slug ${slug} is missing from the board`;
  }
  return null;
}
