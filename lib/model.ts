// Token Radar's model, fifth generation: one sealed snapshot in, one ranked board out.
//
// The board ranks every protocol that records no token yet and is not a wrapped, staked or
// bridged product of one that does: the whole watchlist (the floor, never a ceiling) plus every
// other rankable pre-token protocol in the snapshot, down to the smallest the snapshot carries.
// Protocols whose token already trades are never ranked. They are set aside at the market's own
// values, and they do a second job here: they are the evidence the model prices from.
//
// The implied value of a pre-token protocol is its TVL times four factors, every one derived
// from the snapshot's own figures at run time, with no protocol name ever special-cased:
//
//   size-band multiple  What a token trades for against TVL depends first of all on size: a
//                      $10M protocol's market-cap / TVL ratio says almost nothing about a $3B
//                      one. So a protocol is priced from the trading tokens of comparable
//                      size — every token whose TVL sits within a factor of ten of its own.
//                      The band's centre is the winsorised mean of those tokens' log-ratios:
//                      each ratio (itself winsorised to [0.01, 3]) is taken to log10, the logs
//                      are clamped to the band's own 10th and 90th percentiles, averaged, and
//                      carried back out of log space. The centre is then shrunk toward the
//                      global median ratio with weight n / (n + 2). The third generation used
//                      the band's plain median and a shrinkage of n / (n + 3): the median reads
//                      only the middle one or two of 23–111 comparable tokens and throws the
//                      rest of the band away, while the winsorised log-mean reads every
//                      comparable and only caps the say of the extreme ratios that pile up at
//                      the [0.01, 3] clamps. Same data, same factors, a steadier centre — the
//                      backtest below is the evidence, and it is re-measured on every run.
//   growth              The 7-day TVL change, clamped to [-50, +100] per cent, at weight 0.4:
//                      a protocol growing into its launch is worth more than a shrinking one,
//                      but one hot week never more than doubles the answer. Unreported change
//                      is 0.
//   maturity            How long the protocol has run with no token, from listed_at to the
//                      snapshot's as_of: 0.75 + 0.35 x (1 - exp(-age / 730 days)). A protocol
//                      that has held real TVL for years without issuing has more pent-up
//                      value than a month-old one; the curve saturates, so age alone cannot
//                      run away. An unknown listing date borrows the median age of the dated
//                      pre-token set.
//   breadth             3 per cent per chain beyond the first, up to five extra chains: a
//                      protocol live on six chains has more holders-in-waiting than the same
//                      TVL on one.
//
//   implied = max(1, round(tvl x band x growth x maturity x breadth))
//
// The model also marks its own homework on every run: a leave-one-out backtest prices each
// trading token as if it were pre-token (its own ratio left out of its band) and records how
// far the answer lands from that token's actual market cap. The dashboard's model view shows
// the result next to the same backtest run with a single global multiple, so the reader can
// see what the band buys. Every board row carries its whole breakdown — the band, its size,
// its centre and the three largest tokens in it — so any row's price can be recomputed and
// argued with.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's hand-set constants. Everything else is measured from the snapshot at run time. */
export interface ModelConstants {
  ratio_floor: number;
  ratio_cap: number;
  band_window_log10: number;
  band_shrinkage_k: number;
  multiple_min: number;
  multiple_max: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_bonus: number;
  maturity_tau_days: number;
  breadth_per_chain: number;
  breadth_max_extra: number;
}

export const MODEL: ModelConstants = {
  ratio_floor: 0.01,
  ratio_cap: 3,
  band_window_log10: 1,
  band_shrinkage_k: 2,
  multiple_min: 0.02,
  multiple_max: 2.5,
  growth_weight: 0.4,
  growth_floor: -50,
  growth_cap: 100,
  maturity_floor: 0.75,
  maturity_bonus: 0.35,
  maturity_tau_days: 730,
  breadth_per_chain: 0.03,
  breadth_max_extra: 5,
};

/** The share of each tail of a band's log-ratios that is folded back to its percentile. */
const BAND_WINSOR_Q = 0.1;

/** The model's version label: the dashboard names it and the board rows carry it. */
export const MODEL_VERSION = 'radar-5 (winsorised log-mean band, shown work)';

/** How many already-trading protocols the dashboard's comparison view carries, by market cap. */
export const LIVE_ROWS = 60;

/** One size decade of the calibration sample: how many tokens, and their median ratio. */
export interface BandSummary {
  label: string;
  lo_usd: number;
  hi_usd: number | null;
  samples: number;
  median_ratio: number | null;
}

/** The model's leave-one-out report: how far its prices land from the market's own, held out. */
export interface Backtest {
  sample_size: number;
  median_abs_log_err: number;
  mean_abs_log_err: number;
  within_2x_pct: number;
  within_3x_pct: number;
  global_only_median_abs_log_err: number;
}

/** The calibration of one snapshot: the global multiple, the size bands, and the backtest. */
export interface Calibration {
  global_multiple: number;
  sample_size: number;
  bands: BandSummary[];
  backtest: Backtest;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One comparable trading token inside a row's size band, as the detail view shows it. */
export interface BandPeer {
  name: string;
  tvl_usd: number;
  mcap_tvl: number;
}

/** One row of board.json: the ranked board's row, with the model's whole breakdown. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  on_watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    band_multiple: number;
    band_samples: number;
    band_lo_usd: number;
    band_hi_usd: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one board row: the row whole, plus its band's largest comparables. */
export interface RadarRow extends BoardRow {
  band_peers: BandPeer[];
  /** What the implied value would be if one term of the formula moved: growth to 0,
      maturity to its floor, the band multiple to the global multiple. The dashboard's
      detail view shows these so a reader can see what the value hangs on. */
  sensitivity: { growth0_usd: number; maturity_floor_usd: number; global_band_usd: number };
}

/** An already-trading protocol: the market's own value, never a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  mcap_tvl: number | null;
}

/** Everything the dashboard needs: the board, the live set, the calibration and the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  calibration: Calibration;
  protocols_size: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty list, or null for an empty one. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A quantile of an already-sorted non-empty list, linearly interpolated between the bracketing order statistics. */
function quantileOfSorted(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? sorted[lo]! : sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/**
 * A size band's centre: the winsorised mean of its tokens' log-ratios. Ratios live on a
 * multiplicative scale, so their centre belongs in log space; the plain mean there would let
 * the ratios stacked at the [0.01, 3] clamps drag it, so each log is first folded back to the
 * band's own 10th or 90th percentile when it lies outside them. Every comparable in the band
 * counts toward the result — that is the whole difference from the third generation's median.
 * The logs are sorted once and both percentiles read off the same ordering; the average itself
 * still runs in the band's own order, so the sum is the one a reader would compute by hand.
 */
function bandLocation(ratios: number[]): number {
  const logs = ratios.map((r) => Math.log10(r));
  const sorted = [...logs].sort((a, b) => a - b);
  const lo = quantileOfSorted(sorted, BAND_WINSOR_Q);
  const hi = quantileOfSorted(sorted, 1 - BAND_WINSOR_Q);
  let sum = 0;
  for (const v of logs) sum += clamp(v, lo, hi);
  return 10 ** (sum / logs.length);
}

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole word wrapped, staked or staking in a name: a product of another protocol's token. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** A name that begins with an exchange's name: the exchange's own product, not a launch candidate. */
const EXCHANGE_LEAD = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Categories that are by construction a wrapped, staked or bridged product of a token that trades. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/**
 * Whether a protocol is one the board may rank: it records no token, and it is not a wrapped,
 * staked or bridged product of a token that already trades. The screen is the watchlist's own
 * rule, applied to the whole snapshot rather than only above the floor: a wrapped product like
 * WBTC records no token of its own in the snapshot, but it is Bitcoin on Ethereum, not a protocol
 * waiting on a launch, and ranking it as one would be the board's plainest error. (The watchlist
 * itself is always covered whole, screen or not: coverage is the gate's row.)
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || WRAPPED_WORD.test(p.name) || EXCHANGE_LEAD.test(p.name)) return false;
  return true;
}

/** The calibration sample: every protocol whose token trades and whose market cap is recorded. */
function tradingSample(protocols: SnapshotProtocol[]): SnapshotProtocol[] {
  // A recorded market cap of exactly 0 is a placeholder, not a measurement: it is no sample.
  return protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

/** One sample token's market-cap / TVL ratio, winsorised to the model's band. */
function ratioOf(p: SnapshotProtocol, model: ModelConstants): number {
  return clamp(p.mcap_usd! / p.tvl_usd, model.ratio_floor, model.ratio_cap);
}

/** The measured multiple for one TVL: its size band's centre, shrunk toward the global median. */
export interface BandMeasure {
  multiple: number;
  samples: number;
  lo_usd: number;
  hi_usd: number;
  peers: BandPeer[];
}

export function measureBand(sample: SnapshotProtocol[], tvl: number, model: ModelConstants = MODEL): BandMeasure {
  const global = median(sample.map((p) => ratioOf(p, model))) ?? 0.17;
  const lo = tvl / 10 ** model.band_window_log10;
  const hi = tvl * 10 ** model.band_window_log10;
  const inBand = sample.filter((p) => p.tvl_usd >= lo && p.tvl_usd <= hi);
  const centre = inBand.length > 0 ? bandLocation(inBand.map((p) => ratioOf(p, model))) : global;
  const shrunk = (inBand.length * centre + model.band_shrinkage_k * global) / (inBand.length + model.band_shrinkage_k);
  const peers = [...inBand]
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, 3)
    .map((p) => ({ name: p.name, tvl_usd: p.tvl_usd, mcap_tvl: round4(p.mcap_usd! / p.tvl_usd) }));
  return { multiple: round4(clamp(shrunk, model.multiple_min, model.multiple_max)), samples: inBand.length, lo_usd: Math.round(lo), hi_usd: Math.round(hi), peers };
}

/** The non-multiple factors of one protocol, shared by scoring and by the backtest. */
function factorMultipliers(
  p: SnapshotProtocol,
  asOf: string,
  unknownAgeDays: number,
  model: ModelConstants,
): { growthPct: number; growthMult: number; maturityMult: number; breadthMult: number; age: number | null } {
  const growthPct = clamp(finite(p.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? unknownAgeDays;
  const maturityMult = model.maturity_floor + model.maturity_bonus * (1 - Math.exp(-Math.max(ageForModel, 0) / model.maturity_tau_days));
  const breadthMult = 1 + model.breadth_per_chain * Math.min(Math.max(p.chains.length - 1, 0), model.breadth_max_extra);
  return { growthPct, growthMult, maturityMult, breadthMult, age };
}

/**
 * The leave-one-out backtest: price every trading token as if it were pre-token, its own ratio
 * left out of its band and of the global median, and measure the miss against its real market
 * cap. The baseline runs the same test with one global multiple for every size, so the band's
 * contribution is a measured number, not a claim.
 */
function runBacktest(sample: SnapshotProtocol[], asOf: string, unknownAgeDays: number, model: ModelConstants): Backtest {
  const errs: number[] = [];
  const errsGlobal: number[] = [];
  for (let i = 0; i < sample.length; i++) {
    const target = sample[i]!;
    const rest = sample.filter((_, j) => j !== i);
    const f = factorMultipliers(target, asOf, unknownAgeDays, model);
    const band = measureBand(rest, target.tvl_usd, model);
    const pred = target.tvl_usd * band.multiple * f.growthMult * f.maturityMult * f.breadthMult;
    errs.push(Math.abs(Math.log10(pred / target.mcap_usd!)));
    const g = median(rest.map((p) => ratioOf(p, model))) ?? 0.17;
    const predG = target.tvl_usd * clamp(g, model.multiple_min, model.multiple_max) * f.growthMult * f.maturityMult * f.breadthMult;
    errsGlobal.push(Math.abs(Math.log10(predG / target.mcap_usd!)));
  }
  const pct = (v: number[], cap: number): number => Math.round((v.filter((e) => e <= cap).length / Math.max(v.length, 1)) * 1000) / 10;
  return {
    sample_size: sample.length,
    median_abs_log_err: round4(median(errs) ?? 0),
    mean_abs_log_err: round4(errs.reduce((a, b) => a + b, 0) / Math.max(errs.length, 1)),
    within_2x_pct: pct(errs, Math.log10(2)),
    within_3x_pct: pct(errs, Math.log10(3)),
    global_only_median_abs_log_err: round4(median(errsGlobal) ?? 0),
  };
}

/** The size decades the model view tabulates: the market's shape, from the sample itself. */
function bandSummaries(sample: SnapshotProtocol[], model: ModelConstants): BandSummary[] {
  const decades: Array<[string, number, number | null]> = [
    ['$1M – $10M', 1_000_000, 10_000_000],
    ['$10M – $100M', 10_000_000, 100_000_000],
    ['$100M – $1B', 100_000_000, 1_000_000_000],
    ['$1B – $10B', 1_000_000_000, 10_000_000_000],
    ['$10B and up', 10_000_000_000, null],
  ];
  return decades.map(([label, lo, hi]) => {
    const inBand = sample.filter((p) => p.tvl_usd >= lo && (hi === null || p.tvl_usd < hi));
    const med = median(inBand.map((p) => ratioOf(p, model)));
    return { label, lo_usd: lo, hi_usd: hi, samples: inBand.length, median_ratio: med === null ? null : round4(med) };
  });
}

/** Measure the calibration from the snapshot itself: global multiple, size bands, backtest. */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const sample = tradingSample(snapshot.protocols);
  const global = median(sample.map((p) => ratioOf(p, model))) ?? 0.17;
  const unknownAge = medianPreTokenAge(snapshot);
  return {
    global_multiple: round4(global),
    sample_size: sample.length,
    bands: bandSummaries(sample, model),
    backtest: runBacktest(sample, snapshot.as_of, unknownAge, model),
  };
}

/** The full breakdown of one protocol's implied value under the model. */
export interface Breakdown {
  implied: number;
  bandMultiple: number;
  bandSamples: number;
  bandLo: number;
  bandHi: number;
  peers: BandPeer[];
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  breadthMult: number;
  age: number | null;
}

/** Score one protocol: TVL x band multiple x growth x maturity x breadth, all from the snapshot. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  sample: SnapshotProtocol[],
  unknownAgeDays: number,
  model: ModelConstants = MODEL,
): Breakdown {
  const band = measureBand(sample, protocol.tvl_usd, model);
  const f = factorMultipliers(protocol, asOf, unknownAgeDays, model);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * band.multiple * f.growthMult * f.maturityMult * f.breadthMult));
  return {
    implied,
    bandMultiple: band.multiple,
    bandSamples: band.samples,
    bandLo: band.lo_usd,
    bandHi: band.hi_usd,
    peers: band.peers,
    growthPct: f.growthPct,
    growthMult: f.growthMult,
    maturityMult: f.maturityMult,
    breadthMult: f.breadthMult,
    age: f.age,
  };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The median age of the dated pre-token protocols: the model's stand-in for an unknown listing date. */
function medianPreTokenAge(snapshot: Snapshot): number {
  const ages: number[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    const age = ageDays(snapshot.as_of, p.listed_at);
    if (age !== null) ages.push(age);
  }
  return Math.round(median(ages) ?? 365);
}

/**
 * The board: every watchlist slug (the floor), plus every other rankable pre-token protocol in the
 * snapshot (the early rows the radar exists to find), scored and ranked by implied value.
 */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radarRows: RadarRow[]; calibration: Calibration } {
  const calibration = calibrate(snapshot, model);
  const sample = tradingSample(snapshot.protocols);
  const unknownAge = medianPreTokenAge(snapshot);
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const watchlist = new Set(snapshot.watchlist);
  const scored = [...chosen.values()].map((p) => ({ p, b: impliedValue(p, snapshot.as_of, sample, unknownAge, model) }));
  scored.sort((a, b) => b.b.implied - a.b.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const base = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    on_watchlist: watchlist.has(s.p.slug),
    age_days: s.b.age,
    implied_value_usd: s.b.implied,
    model: {
      band_multiple: s.b.bandMultiple,
      band_samples: s.b.bandSamples,
      band_lo_usd: s.b.bandLo,
      band_hi_usd: s.b.bandHi,
      growth_pct: s.b.growthPct,
      growth_multiplier: round4(s.b.growthMult),
      maturity_multiplier: round4(s.b.maturityMult),
      breadth_multiplier: round4(s.b.breadthMult),
      age_days: s.b.age,
    },
    farm_steps: farmSteps(s.p, s.b.age).map(stepText),
  }));
  const board: BoardRow[] = base;
  const radarRows: RadarRow[] = base.map((row, i) => {
    const b = scored[i]!.b;
    const tvl = row.tvl_usd;
    const sens = {
      growth0_usd: Math.max(1, Math.round(tvl * b.bandMultiple * 1 * b.maturityMult * b.breadthMult)),
      maturity_floor_usd: Math.max(1, Math.round(tvl * b.bandMultiple * b.growthMult * model.maturity_floor * b.breadthMult)),
      global_band_usd: Math.max(1, Math.round(tvl * calibration.global_multiple * b.growthMult * b.maturityMult * b.breadthMult)),
    };
    return { ...row, band_peers: scored[i]!.b.peers, sensitivity: sens };
  });
  return { board, radarRows, calibration };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The second chain a protocol names, when it serves more than one. */
function secondChainOf(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/** The wallet family a chain's accounts live in, as a farmer sets one up. */
function walletFor(chain: string): string {
  if (chain === 'Solana') return 'a fresh Solana wallet';
  if (chain === 'Bitcoin') return 'a fresh Bitcoin wallet';
  if (chain === 'Tron') return 'a fresh Tron wallet';
  if (chain === 'Sui') return 'a fresh Sui wallet';
  if (chain === 'Aptos') return 'a fresh Aptos wallet';
  return 'a fresh EVM wallet';
}

/** What one transaction roughly costs in network fees on a chain, as a farmer budgets it. */
function gasFor(chain: string): string {
  switch (chain) {
    case 'Ethereum': return 'about $3-10 of gas per transaction at ordinary fees';
    case 'Solana': return 'under $0.05 of network fees per transaction';
    case 'Base': return 'under $0.20 of gas per transaction';
    case 'Arbitrum': return 'under $0.30 of gas per transaction';
    case 'Binance': return 'about $0.10-0.25 of gas per transaction';
    case 'Polygon': return 'under $0.10 of gas per transaction';
    case 'Avalanche': return 'about $0.15-0.50 of gas per transaction';
    case 'Optimism': return 'under $0.25 of gas per transaction';
    case 'Bitcoin': return 'about $1-4 of network fee per transaction';
    case 'Tron': return 'about $0.30-1.00 of network fee per transaction, paid as energy';
    default: return 'about $1 of network fees per transaction';
  }
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 2_500_000_000) return 400;
  if (p.tvl_usd >= 750_000_000) return 250;
  if (p.tvl_usd >= 200_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  if (age < 730) return 35;
  return 30;
}

/** One protocol family's working vocabulary: its core actions, its weekly habit, its watchpoint, its launch signal. */
interface FamilyPlan {
  primary: (name: string, capital: number, chain: string) => string;
  deepen: (name: string, capital: number, chain: string) => string;
  weekly: (name: string) => string;
  watchpoint: string;
  signal: string;
}

const FAMILIES: Array<{ match: string[]; plan: FamilyPlan }> = [
  {
    match: ['lend', 'cdp', 'collateral', 'uncollateralized'],
    plan: {
      primary: (n, c, ch) => `Supply $${c} of USDC to ${n} on ${ch} and leave the supply earning; do not borrow against it in the first week.`,
      deepen: (n, c) => `Borrow no more than 35% of the supply's value, re-supply half of that borrow, and keep the rest unborrowed as a health buffer.`,
      weekly: (n) => `Check the position's health factor and top the supply up or repay a slice so the health factor stays comfortably above 1.5.`,
      watchpoint: 'its liquidation price: if the collateral asset moves 20% against the position, repay or add collateral the same day',
      signal: 'its governance forum and its markets page',
    },
  },
  {
    match: ['dex', 'liquidity', 'swap'],
    plan: {
      primary: (n, c, ch) => `Add $${c} of liquidity to ${n}'s deepest USDC or ETH pool on ${ch}; if the pool is concentrated, set a range about 10% either side of the current price.`,
      deepen: (n, c) => `Claim the fees the position has earned and re-add them to the same pool, so the position compounds instead of idling.`,
      weekly: (n) => `Check whether the price is still inside the position's range; if it has left the range, withdraw and re-add around the new price.`,
      watchpoint: 'the pool price against the position range: an out-of-range position earns nothing and still carries the market risk',
      signal: 'its governance page and the pool list in its own app',
    },
  },
  {
    match: ['derivative', 'perpetual', 'perp', 'options', 'synthetic'],
    plan: {
      primary: (n, c, ch) => `Deposit $${c} of USDC as margin on ${n} and open one small position, hedged with an equal spot holding elsewhere, so the account trades without carrying outright price risk.`,
      deepen: (n, c) => `Close and re-open the hedge once at a similar size, so the account shows completed round trips rather than a single open.`,
      weekly: (n) => `Roll the hedged position once with a small trade, keeping weekly volume steady rather than in one burst.`,
      watchpoint: 'the funding rate on the open position: if funding turns sharply against the hedge for two days running, close and re-open smaller',
      signal: 'its announcements feed and its listing page',
    },
  },
  {
    match: ['staking', 'restak'],
    plan: {
      primary: (n, c, ch) => `Stake $${c} worth of the chain's staking asset through ${n} on ${ch} and keep the receipt token in the same wallet, unstaked nowhere else.`,
      deepen: (n, c) => `Put the receipt token to work in one of ${n}'s integrated vaults if it offers one, keeping that second position open alongside the stake.`,
      weekly: (n) => `Claim any staking rewards that have accrued and restake them into the same position.`,
      watchpoint: 'the unbonding period: know exactly how many days an exit takes before the capital might be needed elsewhere',
      signal: 'its staking dashboard and its governance page',
    },
  },
  {
    match: ['curator', 'allocator', 'yield', 'vault'],
    plan: {
      primary: (n, c, ch) => `Deposit $${c} into the vault with the most deposits on ${ch} and hold the vault shares untouched.`,
      deepen: (n, c) => `Add a second, smaller deposit of $${Math.round(c / 2)} to a different ${n} vault on the same chain, so the wallet is spread across two strategies.`,
      weekly: (n) => `Read the vault's weekly report or share-price update and note the share price in the farm log.`,
      watchpoint: 'the vault share price: a fall of more than a few per cent in a week, without a market-wide move, is a reason to read the curator\u2019s own notes before adding more',
      signal: 'its curator notes and its vault pages',
    },
  },
  {
    match: ['rwa', 'real world'],
    plan: {
      primary: (n, c, ch) => `Complete ${n}'s onboarding on ${ch} and subscribe $${c} to its yield asset, holding the asset in the wallet rather than moving it on.`,
      deepen: (n, c) => `Hold through one full distribution or reporting date, then reinvest the distribution into the same asset.`,
      weekly: (n) => `Check for a new report or distribution notice from ${n} and record the date in the farm log.`,
      watchpoint: 'the redemption terms: notice periods on real-world assets are long, so treat the position as locked for the full hold',
      signal: 'its investor reporting page',
    },
  },
  {
    match: ['stable'],
    plan: {
      primary: (n, c, ch) => `Mint $${c} of ${n}'s stable asset on ${ch} against the collateral it asks for, and hold at least half of what is minted.`,
      deepen: (n, c) => `Place the rest into ${n}'s own stability or savings pool if it offers one, and keep both legs open.`,
      weekly: (n) => `Check the stable asset's price against its peg and the collateral ratio the protocol publishes.`,
      watchpoint: 'the peg: a depeg of more than 2% that lasts a day is a reason to exit to the collateral side rather than wait it out',
      signal: 'its governance forum and its mint page',
    },
  },
  {
    match: ['prediction'],
    plan: {
      primary: (n, c, ch) => `Fund the account with $${c} on ${n} and take one small position in each of two liquid markets, sized so neither can cost more than a fifth of the funds.`,
      deepen: (n, c) => `When the first market settles, roll the proceeds into one new market rather than withdrawing, so the account keeps trading.`,
      weekly: (n) => `Settle or roll every position whose market has closed, so the record shows completed trades, not only deposits.`,
      watchpoint: 'market liquidity at exit: a position in a thin market may only be saleable at a steep discount near settlement',
      signal: 'its market calendar',
    },
  },
  {
    match: ['insurance'],
    plan: {
      primary: (n, c, ch) => `Buy $${c} of cover from ${n} on ${ch} against a position actually held in another protocol, and keep the policy to its full term.`,
      deepen: (n, c) => `Stake a smaller amount into ${n}'s underwriting pool if it offers one, and keep the stake through one full epoch.`,
      weekly: (n) => `Confirm the cover is still active and the covered position still matches what the policy names.`,
      watchpoint: 'the policy expiry date: cover that lapses mid-hold leaves the underlying position uninsured without any signal',
      signal: 'its cover book and governance page',
    },
  },
  {
    match: ['launchpad', 'sale'],
    plan: {
      primary: (n, c, ch) => `Register the wallet with ${n} and take one ticket of about $${c} in the next launch it runs on ${ch}, following its published allocation rules.`,
      deepen: (n, c) => `Hold whatever the launch issues for at least two weeks instead of selling on the first day, so the wallet reads as a holder.`,
      weekly: (n) => `Check ${n}'s calendar for the next launch window and note its registration deadline in the farm log.`,
      watchpoint: 'the vesting schedule of anything launched: a cliff can leave the position unsaleable for months after the event',
      signal: 'its launch calendar',
    },
  },
  {
    match: ['chain', 'layer', 'rollup'],
    plan: {
      primary: (n, c, ch) => `Bridge $${c} of USDC or ETH onto ${n}'s chain and make three ordinary transactions there in its native apps — a swap, a transfer between own wallets, and one app deposit.`,
      deepen: (n, c) => `Leave at least half of the bridged funds on the chain, working in one of its native apps, rather than bridging straight back.`,
      weekly: (n) => `Make one more transaction on the chain each week, rotating between its native apps, so the wallet's activity spans months.`,
      watchpoint: 'the bridge back: keep enough of the chain\'s gas token in the wallet to pay the return trip at any time',
      signal: 'its ecosystem page and its bridge announcements',
    },
  },
  {
    match: ['basis'],
    plan: {
      primary: (n, c, ch) => `Open a small delta-neutral basis position through ${n} on ${ch}: buy $${c} of the asset spot and short the same size in its perpetual market, so the two legs cancel each other's price move.`,
      deepen: (n, c) => `Roll the hedge once at a similar size when the funding rate turns, keeping the position delta-neutral rather than letting one leg run.`,
      weekly: (n) => `Check the funding rate on the short leg and the spot holding once a week; if funding has run against the hedge for two days, close and re-open smaller.`,
      watchpoint: 'the funding rate on the short leg: a rate that stays against the hedge eats the basis a little every day',
      signal: 'its announcements feed and its markets page',
    },
  },
  {
    match: ['farm', 'leveraged'],
    plan: {
      primary: (n, c, ch) => `Deposit $${c} of USDC into ${n}'s main farm pool on ${ch} and, where the farm offers it, borrow against the deposit to add a second leg of at most the same size.`,
      deepen: (n, c) => `Claim the farm's accrued rewards once and re-deposit them into the same pool, so the position compounds instead of idling.`,
      weekly: (n) => `Check the pool's reward rate and the health of any borrowed leg once a week; repay a slice if the borrowed leg grows past half the deposit.`,
      watchpoint: 'the borrowed leg: a leveraged farm that drifts past its target leverage can liquidate on an ordinary market move',
      signal: 'its farm page and its announcements',
    },
  },
  {
    match: ['payment'],
    plan: {
      primary: (n, c, ch) => `Fund the account with $${c} on ${n} and send one ordinary payment through ${n} on ${ch} to a second wallet you control, then send it back the same day.`,
      deepen: (n, c) => `Make a second payment of $${Math.round(c / 2)} a week later through the same route, so the wallet shows repeated use rather than a single transfer.`,
      weekly: (n) => `Check ${n}'s own activity or rewards page once a week and note any new payment option it lists.`,
      watchpoint: 'the payment route\'s fees: a route whose fee climbs past a few per cent of the payment is a reason to wait for a cheaper window',
      signal: 'its announcements page',
    },
  },
  {
    match: ['cedefi'],
    plan: {
      primary: (n, c, ch) => `Complete ${n}'s onboarding on ${ch} and deposit $${c} into its main product, holding the position in the wallet rather than moving it on.`,
      deepen: (n, c) => `Add a second, smaller deposit of $${Math.round(c / 2)} two weeks later, so the wallet shows returning activity.`,
      weekly: (n) => `Read ${n}'s weekly update or product notice and note any change to the product's terms in the farm log.`,
      watchpoint: 'the product\'s withdrawal terms: centralised legs can carry notice periods, so read them before the hold begins, not during it',
      signal: 'its announcements page',
    },
  },
  {
    match: ['otc'],
    plan: {
      primary: (n, c, ch) => `Register the wallet with ${n} and take one small trade of about $${c} through its OTC desk on ${ch}, following its published settlement rules.`,
      deepen: (n, c) => `Settle a second trade of $${Math.round(c / 2)} a week later rather than withdrawing, so the account keeps trading.`,
      weekly: (n) => `Check ${n}'s desk for new listings once a week and note the next settlement window in the farm log.`,
      watchpoint: 'the settlement terms: an OTC trade settles on the desk\'s schedule, not the chain\'s, so treat the funds as committed until settlement',
      signal: 'its market calendar',
    },
  },
  {
    match: ['anchor btc', 'decentralized btc'],
    plan: {
      primary: (n, c, ch) => `Deposit $${c} of BTC into ${n}'s BTC product on ${ch} and hold the position in the same wallet, untouched for the first two weeks.`,
      deepen: (n, c) => `Add a second deposit of $${Math.round(c / 2)} of BTC two weeks after the first, so the wallet shows returning activity.`,
      weekly: (n) => `Check the BTC product's own page once a week and note the position's state in the farm log.`,
      watchpoint: 'the redemption terms: know exactly how the BTC comes back before the capital might be needed elsewhere',
      signal: 'its announcements page',
    },
  },
  {
    match: ['governance'],
    plan: {
      primary: (n, c, ch) => `Lock $${c} into ${n}'s governance position on ${ch} and vote in the next proposal it puts up, following its published voting rules.`,
      deepen: (n, c) => `Hold the position through one full voting cycle, then add $${Math.round(c / 2)} if a new proposal opens.`,
      weekly: (n) => `Check ${n}'s governance page once a week for new proposals and note their voting deadlines in the farm log.`,
      watchpoint: 'the lock-up on the governance position: votes are counted from locked tokens, so treat the position as committed for the full cycle',
      signal: 'its governance forum',
    },
  },
  {
    match: ['card'],
    plan: {
      primary: (n, c, ch) => `Order ${n}'s card and load it with $${c} on ${ch}, then spend once on an ordinary purchase so the card reads as active.`,
      deepen: (n, c) => `Load a second $${Math.round(c / 2)} two weeks later and spend it the same way, so the card shows repeated use.`,
      weekly: (n) => `Check the card's balance and any cashback or rewards it reports once a week and note them in the farm log.`,
      watchpoint: 'the card\'s load and spend limits: a load past the limit can sit unsettled, so keep each load inside the published cap',
      signal: 'its announcements page',
    },
  },
];

const DEFAULT_PLAN: FamilyPlan = {
  primary: (n, c, ch) => `Deposit $${c} of USDC into ${n}'s main product on ${ch} and keep the position open and untouched for the first two weeks.`,
  deepen: (n, c) => `Make a second deposit of $${Math.round(c / 2)} two weeks after the first, so the wallet shows returning activity rather than a single visit.`,
  weekly: (n) => `Use one of ${n}'s core functions once — the action its own front page leads with — so the wallet's activity matches the product.`,
  watchpoint: 'the position\'s own terms: withdrawal queues and lock-ups differ by protocol, so read them before the hold begins, not during it',
  signal: 'its own announcements page',
};

/** The plan family a protocol's category names, or the default when it names none of them. */
function familyFor(p: SnapshotProtocol): FamilyPlan {
  const c = (p.category ?? '').toLowerCase();
  for (const f of FAMILIES) if (f.match.some((m) => c.includes(m))) return f.plan;
  return DEFAULT_PLAN;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. Every step is built
 * from the protocol's own record — its chains by name, its category's working actions, its TVL's
 * capital tier, its age's hold — so two protocols' plans differ wherever their records differ,
 * and nothing in a plan is written for one named protocol.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = secondChainOf(p);
  const gas = gasFor(chain);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const fam = familyFor(p);
  const multi = p.chains.length > 1 ? ` This plan works ${chain} first${second ? ` and ${second} second` : ''}.` : '';
  const steps: FarmStep[] = [
    {
      text: `Set up ${walletFor(chain)} for ${p.name} alone, fund it only with what this plan uses, and keep its seed phrase offline on paper, never in a screenshot or a cloud note.${p.chains.length > 1 ? ` It serves ${p.chains.length} chains; this plan starts on ${chain}.` : ` It serves ${chain} alone, so this one wallet is the whole setup.`}`,
      cost: 'nothing to create, and never a fee to receive funds',
      time: '5 minutes',
    },
    {
      text: `Move $${capital} of USDC plus a little fee money into the wallet on ${chain}.${multi}`,
      cost: gas,
      time: '10 minutes',
    },
    { text: fam.primary(p.name, capital, chain), cost: `$${capital} of capital in the position, plus ${gas}`, time: '15 minutes to set up' },
  ];
  if (second !== null) {
    steps.push({
      text: `Repeat the same core action on ${second}, ${p.name}'s second chain, with $${Math.round(capital / 2)}: the same product used from a second chain is the clearest sign of a real user.`,
      cost: `$${Math.round(capital / 2)} of capital in the second position, plus ${gasFor(second)}`,
      time: '15 minutes',
    });
  } else {
    steps.push({ text: fam.deepen(p.name, capital, chain), cost: `gas only, ${gas}, unless the step names its own amount`, time: '10 minutes' });
  }
  steps.push(
    { text: fam.weekly(p.name), cost: `${gas}, once a week`, time: '10 minutes a week' },
    {
      text: `Hold the position for at least ${hold} days. Halfway through, re-check ${fam.watchpoint}. At the end of the hold, check ${p.name}'s own points or rewards page — only from a link the protocol itself publishes — and claim nothing that asks for a fee.`,
      cost: `the $${capital} stays in the position for the hold`,
      time: `${hold} days`,
    },
    {
      text: `Keep a farm log with the wallet, the dates and every transaction hash, and re-check the position monthly. If a token is announced, the first signal usually surfaces on ${fam.signal}; follow only the announcement on ${p.name}'s own page, and weigh any claim against this board's implied value before selling a single token.`,
      cost: 'nothing but the log',
      time: '5 minutes a month',
    },
  );
  return steps;
}

/** The already-trading protocols with a recorded market value, by market cap: set aside from the board. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      mcap_tvl: p.mcap_usd !== null && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const { board, radarRows, calibration } = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !r.on_watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    calibration,
    protocols_size: snapshot.protocols.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: radarRows,
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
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
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'a slug appears on the board twice';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (typeof r.name !== 'string' || r.name.length === 0) return `${r.slug} has no name`;
    if (!/^\S{1,128}$/.test(r.slug)) return `${r.slug} is not a gate-shaped slug`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
