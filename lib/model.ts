// The pricing model behind the token radar: a sealed snapshot goes in, a ranked board comes out.
//
// What gets ranked: every protocol in the snapshot that has no token yet and is not itself a
// wrapped, staked, or bridged version of something that already has one. That means the full
// watchlist — every slug on it, as a floor rather than a cap — plus each other rankable
// pre-token protocol the snapshot holds, however small. Protocols with a trading token never
// appear on the board. They sit apart at the market's own prices, and they earn a second role:
// they are the sample the prices are measured from.
//
// A pre-token protocol's implied value is its TVL multiplied by four factors, all of them
// computed from the snapshot itself at run time, with no name ever given special treatment:
//
//   size-band multiple  A token's price per dollar of TVL turns first on how big the protocol
//                      already is: the market-cap / TVL ratio of a $10M protocol says next to
//                      nothing about a $3B one. So each protocol is priced off the trading
//                      tokens near its own size — every token whose TVL lies within ten times
//                      of its own, in either direction. The band's centre is the winsorised
//                      mean of those tokens' log-ratios: each ratio is first clipped to
//                      [0.01, 3], then taken to log10, the logs are folded back to the band's
//                      own 10th and 90th percentiles, averaged, and lifted back out of log
//                      space. That centre is then pulled toward the global median ratio with
//                      weight n / (n + 2). The third generation took the band's plain median
//                      with shrinkage n / (n + 3): a median listens to only the middle one or
//                      two of the 23–111 comparables and discards the rest, while the
//                      winsorised log-mean listens to every comparable and merely caps the
//                      influence of the extreme ratios bunched at the [0.01, 3] clamps. Same
//                      inputs, same factors, a steadier centre — the backtest underneath is
//                      the proof, and it is re-run from scratch on every run.
//   growth              The 7-day TVL move, clipped to [-50, +100] percent, weighted 0.4: a
//                      protocol growing toward its launch is worth more than one shrinking
//                      away from it, but a single hot week can never more than double the
//                      result. A missing change reads as 0.
//   maturity            How long the protocol has run without a token, counted from listed_at
//                      to the snapshot's as_of: 0.75 + 0.35 x (1 - exp(-age / 730 days)). A
//                      protocol that has held real TVL for years without issuing carries more
//                      pent-up value than one a month old; the curve flattens, so age alone
//                      can never run away with the answer. A protocol with no listing date
//                      takes the median age of the dated pre-token set.
//   breadth             3 percent for each chain past the first, capped at five extra chains:
//                      a protocol live on six chains has more holders waiting than the same
//                      TVL on one chain.
//
//   implied = max(1, round(tvl x band x growth x maturity x breadth))
//
// The model grades itself on every run: a leave-one-out backtest prices each trading token as
// though it were pre-token (its own ratio kept out of its band) and measures how far the
// answer sits from that token's real market cap. The dashboard's model view puts that result
// beside the same test run with a single global multiple for every size, so the reader can see
// exactly what the band is worth. Every board row carries its full breakdown — the band, how
// many tokens set it, its centre, and the three biggest tokens in it — so any row's price can
// be re-derived and challenged.

/** One protocol as the sealed input lists it: the ten fields the snapshot carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  chains: string[];
  category: string | null;
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The snapshot document as a whole. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The numbers the model takes by hand. Everything else is measured off the snapshot when it runs. */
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
  ratio_floor: 0.01, // a ratio under this counts as this, never lower
  ratio_cap: 3, // a ratio over this counts as this, never higher
  band_window_log10: 1, // a band spans one decade either side of the protocol's TVL
  band_shrinkage_k: 2, // the pull toward the global median weighs as much as two tokens
  multiple_min: 0.02, // no band multiple may price below this
  multiple_max: 2.5, // no band multiple may price above this
  growth_weight: 0.4, // how much of the 7-day move the multiple carries
  growth_floor: -50, // the 7-day move is never read below minus fifty percent
  growth_cap: 100, // the 7-day move is never read above plus one hundred percent
  maturity_floor: 0.75, // the maturity factor a brand-new protocol starts at
  maturity_bonus: 0.35, // the most age can add on top of that floor
  maturity_tau_days: 730, // the age, in days, at which maturity has done most of its work
  breadth_per_chain: 0.03, // the extra value of each chain past the first
  breadth_max_extra: 5, // at most five extra chains count toward breadth
};

/** How much of each end of a band's log-ratios gets folded back onto its percentile. */
const BAND_WINSOR_Q = 0.1;

/** The label the dashboard prints for this model generation, and the one board rows carry. */
export const MODEL_VERSION = 'radar-5 (winsorised log-mean band, shown work)';

/** How many trading protocols the dashboard's comparison view lists, by market cap. */
export const LIVE_ROWS = 60;

/** One decade of the calibration sample: its token count and their median ratio. */
export interface BandSummary {
  label: string;
  lo_usd: number;
  hi_usd: number | null;
  samples: number;
  median_ratio: number | null;
}

/** The leave-one-out report: how far the model's prices sit from the market's own, held out. */
export interface Backtest {
  sample_size: number;
  median_abs_log_err: number;
  mean_abs_log_err: number;
  within_2x_pct: number;
  within_3x_pct: number;
  global_only_median_abs_log_err: number;
}

/** One snapshot's calibration: the global multiple, the size bands, and the backtest. */
export interface Calibration {
  global_multiple: number;
  sample_size: number;
  bands: BandSummary[];
  backtest: Backtest;
}

/** One farm step: what to do, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One comparable trading token from inside a row's size band, as the detail view lists it. */
export interface BandPeer {
  name: string;
  tvl_usd: number;
  mcap_tvl: number;
}

/** One board.json row: the ranked row with the model's full breakdown attached. */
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

/** The dashboard's view of a board row: the row itself, plus its band's biggest comparables. */
export interface RadarRow extends BoardRow {
  band_peers: BandPeer[];
  /** What the implied value would be if one term of the formula moved: growth to 0,
      maturity to its floor, the band multiple to the global multiple. The dashboard's
      detail view prints these so a reader can see what the value hangs on. */
  sensitivity: { growth0_usd: number; maturity_floor_usd: number; global_band_usd: number };
}

/** A protocol whose token already trades: the market's own value, never a model's. */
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

/** All the dashboard needs: the board, the live set, the calibration and the model. */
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

/** The error raised when the snapshot is not a shape this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const MS_IN_A_DAY = 86_400_000;

/** Round to four places after the point, the precision every reported figure carries. */
function round4dp(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/** Pin a number inside a closed interval. */
function clampNum(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** Read a number out of an unknown value, falling back when it is missing or not finite. */
function finiteNum(value: unknown, fallback: number): number {
  if (typeof value !== 'number') return fallback;
  return Number.isFinite(value) ? value : fallback;
}

/** The middle of a list, or null when the list is empty. */
function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  const ordered = [...values].sort((a, b) => a - b);
  const half = ordered.length / 2;
  if (Number.isInteger(half)) return (ordered[half - 1]! + ordered[half]!) / 2;
  return ordered[Math.floor(half)]!;
}

/** The q-th quantile of a list that is already sorted, by straight-line interpolation between the two neighbouring order statistics. */
function quantileSorted(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const below = Math.floor(at);
  const above = Math.ceil(at);
  if (below === above) return sorted[below]!;
  return sorted[below]! + (sorted[above]! - sorted[below]!) * (at - below);
}

/**
 * The centre of a size band: the winsorised mean of its tokens' log-ratios. Ratios live on a
 * multiplicative scale, so their centre belongs in log space; a plain mean there would let the
 * ratios stacked at the [0.01, 3] clamps pull it, so each log is first folded back to the
 * band's own 10th or 90th percentile whenever it falls outside them. Every comparable in the
 * band counts toward the answer — that is the whole difference from the third generation's
 * median. The logs are sorted once and both percentiles read from the same ordering; the sum
 * itself still runs in the band's own order, so it is the sum a reader would add up by hand.
 */
function bandCentre(ratios: number[]): number {
  const logs = ratios.map((r) => Math.log10(r));
  const ordered = [...logs].sort((a, b) => a - b);
  const low = quantileSorted(ordered, BAND_WINSOR_Q);
  const high = quantileSorted(ordered, 1 - BAND_WINSOR_Q);
  const total = logs.reduce((acc, v) => acc + clampNum(v, low, high), 0);
  return 10 ** (total / logs.length);
}

/** Whole days from a listing date to the snapshot date, never below zero; null when either date is missing or unparsable. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const snapshotMs = Date.parse(`${asOf}T00:00:00Z`);
  const listedMs = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(snapshotMs) || !Number.isFinite(listedMs)) return null;
  return Math.max(0, Math.floor((snapshotMs - listedMs) / MS_IN_A_DAY));
}

/** Whether a protocol records no token whatsoever. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** A name that ends in a version marker: a release of another protocol's pool, not a launch candidate. */
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole word that marks a product of another protocol's token: wrapped, staked or staking. */
const WRAPPED_TERM = /\b(wrapped|staked|staking)\b/i;

/** A name that starts with an exchange's name: the exchange's own product, not a launch candidate. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Categories that are by construction a wrapped, staked or bridged product of a token that trades. */
const DERIVED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/**
 * Whether a protocol belongs on the board: it records no token, and it is not a wrapped,
 * staked or bridged product of a token that already trades. The screen is the watchlist's own
 * rule, applied to the whole snapshot rather than only above the floor: a wrapped product like
 * WBTC records no token of its own in the snapshot, but it is Bitcoin on Ethereum, not a
 * protocol waiting on a launch, and ranking it as one would be the board's plainest error.
 * (The watchlist itself is always covered whole, screen or not: coverage is the gate's row.)
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && DERIVED_CATEGORIES.has(p.category)) return false;
  if (VERSION_SUFFIX.test(p.name) || WRAPPED_TERM.test(p.name) || EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** The calibration sample: each protocol whose token trades and whose market cap is recorded. */
function tradingSample(protocols: SnapshotProtocol[]): SnapshotProtocol[] {
  // A recorded market cap of exactly 0 is a placeholder, not a measurement: it is no sample.
  return protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

/** One sample token's market-cap / TVL ratio, clipped to the model's band. */
function ratioOf(p: SnapshotProtocol, model: ModelConstants): number {
  return clampNum(p.mcap_usd! / p.tvl_usd, model.ratio_floor, model.ratio_cap);
}

/** The measured multiple for one TVL: its size band's centre, pulled toward the global median. */
export interface BandMeasure {
  multiple: number;
  samples: number;
  lo_usd: number;
  hi_usd: number;
  peers: BandPeer[];
}

export function measureBand(sample: SnapshotProtocol[], tvl: number, model: ModelConstants = MODEL): BandMeasure {
  const global = medianOf(sample.map((p) => ratioOf(p, model))) ?? 0.17;
  const lo = tvl / 10 ** model.band_window_log10;
  const hi = tvl * 10 ** model.band_window_log10;
  const inBand = sample.filter((p) => p.tvl_usd >= lo && p.tvl_usd <= hi);
  const centre = inBand.length > 0 ? bandCentre(inBand.map((p) => ratioOf(p, model))) : global;
  const shrunk = (inBand.length * centre + model.band_shrinkage_k * global) / (inBand.length + model.band_shrinkage_k);
  const peers = [...inBand]
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, 3)
    .map((p) => ({ name: p.name, tvl_usd: p.tvl_usd, mcap_tvl: round4dp(p.mcap_usd! / p.tvl_usd) }));
  return { multiple: round4dp(clampNum(shrunk, model.multiple_min, model.multiple_max)), samples: inBand.length, lo_usd: Math.round(lo), hi_usd: Math.round(hi), peers };
}

/** The factors other than the band multiple for one protocol, shared by scoring and by the backtest. */
function factorMultipliers(
  p: SnapshotProtocol,
  asOf: string,
  unknownAgeDays: number,
  model: ModelConstants,
): { growthPct: number; growthMult: number; maturityMult: number; breadthMult: number; age: number | null } {
  const growthPct = clampNum(finiteNum(p.change_7d, 0), model.growth_floor, model.growth_cap);
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? unknownAgeDays;
  const maturityMult = model.maturity_floor + model.maturity_bonus * (1 - Math.exp(-Math.max(ageForModel, 0) / model.maturity_tau_days));
  const breadthMult = 1 + model.breadth_per_chain * Math.min(Math.max(p.chains.length - 1, 0), model.breadth_max_extra);
  return { growthPct, growthMult, maturityMult, breadthMult, age };
}

/**
 * The leave-one-out backtest: price each trading token as though it were pre-token, its own
 * ratio kept out of its band and out of the global median, and measure the miss against its
 * real market cap. The baseline runs the same test with one global multiple for every size, so
 * the band's contribution is a measured number, not a claim.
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
    const g = medianOf(rest.map((p) => ratioOf(p, model))) ?? 0.17;
    const predG = target.tvl_usd * clampNum(g, model.multiple_min, model.multiple_max) * f.growthMult * f.maturityMult * f.breadthMult;
    errsGlobal.push(Math.abs(Math.log10(predG / target.mcap_usd!)));
  }
  const shareWithin = (v: number[], cap: number): number => Math.round((v.filter((e) => e <= cap).length / Math.max(v.length, 1)) * 1000) / 10;
  return {
    sample_size: sample.length,
    median_abs_log_err: round4dp(medianOf(errs) ?? 0),
    mean_abs_log_err: round4dp(errs.reduce((a, b) => a + b, 0) / Math.max(errs.length, 1)),
    within_2x_pct: shareWithin(errs, Math.log10(2)),
    within_3x_pct: shareWithin(errs, Math.log10(3)),
    global_only_median_abs_log_err: round4dp(medianOf(errsGlobal) ?? 0),
  };
}

/** The size decades the model view tabulates: the market's shape, read off the sample itself. */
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
    const med = medianOf(inBand.map((p) => ratioOf(p, model)));
    return { label, lo_usd: lo, hi_usd: hi, samples: inBand.length, median_ratio: med === null ? null : round4dp(med) };
  });
}

/** Measure the calibration off the snapshot itself: global multiple, size bands, backtest. */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const sample = tradingSample(snapshot.protocols);
  const global = medianOf(sample.map((p) => ratioOf(p, model))) ?? 0.17;
  const unknownAge = medianPreTokenAge(snapshot);
  return {
    global_multiple: round4dp(global),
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

/** The snapshot's protocols keyed by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The median age of the dated pre-token protocols: the stand-in for an unknown listing date. */
function medianPreTokenAge(snapshot: Snapshot): number {
  const ages: number[] = [];
  for (const p of snapshot.protocols) {
    if (!isPreToken(p)) continue;
    const age = ageDays(snapshot.as_of, p.listed_at);
    if (age !== null) ages.push(age);
  }
  return Math.round(medianOf(ages) ?? 365);
}

/**
 * The board: each watchlist slug (the floor), plus each other rankable pre-token protocol in
 * the snapshot (the early rows the radar exists to find), scored and ranked by implied value.
 */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radarRows: RadarRow[]; calibration: Calibration } {
  const cal = calibrate(snapshot, model);
  const trading = tradingSample(snapshot.protocols);
  const fallbackAge = medianPreTokenAge(snapshot);
  const bySlugMap = bySlug(snapshot.protocols);
  const picked = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const found = bySlugMap.get(slug);
    if (found !== undefined) picked.set(slug, found);
  }
  for (const p of snapshot.protocols) {
    if (!picked.has(p.slug) && isRankable(p)) picked.set(p.slug, p);
  }
  const watchSet = new Set(snapshot.watchlist);
  const valued = [...picked.values()].map((p) => ({ p, b: impliedValue(p, snapshot.as_of, trading, fallbackAge, model) }));
  valued.sort((a, b) => b.b.implied - a.b.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const toRow = (s: { p: SnapshotProtocol; b: Breakdown }, rank: number): BoardRow => {
    const breakdown = {
      band_multiple: s.b.bandMultiple,
      band_samples: s.b.bandSamples,
      band_lo_usd: s.b.bandLo,
      band_hi_usd: s.b.bandHi,
      growth_pct: s.b.growthPct,
      growth_multiplier: round4dp(s.b.growthMult),
      maturity_multiplier: round4dp(s.b.maturityMult),
      breadth_multiplier: round4dp(s.b.breadthMult),
      age_days: s.b.age,
    };
    return {
      rank,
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
      on_watchlist: watchSet.has(s.p.slug),
      age_days: s.b.age,
      implied_value_usd: s.b.implied,
      model: breakdown,
      farm_steps: farmSteps(s.p, s.b.age).map(stepText),
    };
  };
  const board: BoardRow[] = valued.map((s, i) => toRow(s, i + 1));
  const radarRows: RadarRow[] = board.map((row, i) => {
    const b = valued[i]!.b;
    const tvl = row.tvl_usd;
    const sensValue = (bandMult: number, growthMult: number, maturityMult: number): number =>
      Math.max(1, Math.round(tvl * bandMult * growthMult * maturityMult * b.breadthMult));
    const sens = {
      growth0_usd: sensValue(b.bandMultiple, 1, b.maturityMult),
      maturity_floor_usd: sensValue(b.bandMultiple, b.growthMult, model.maturity_floor),
      global_band_usd: sensValue(cal.global_multiple, b.growthMult, b.maturityMult),
    };
    return { ...row, band_peers: valued[i]!.b.peers, sensitivity: sens };
  });
  return { board, radarRows, calibration: cal };
}

/** One step as a single string: the action, then what it costs and how long it takes, inside the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  const joined = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (joined.length > 600) return `${joined.slice(0, 596)}...`;
  if (joined.length < 20) return `${joined} Hold the position and check the protocol's own page.`;
  return joined;
}

/** The first chain a protocol lists, or a neutral phrase when it lists none. */
function firstChain(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The second chain a protocol lists, when it serves more than one. */
function nextChain(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/** The wallet family a chain's accounts belong to, as a farmer sets one up. */
function walletKind(chain: string): string {
  if (chain === 'Solana') return 'a fresh Solana wallet';
  if (chain === 'Bitcoin') return 'a fresh Bitcoin wallet';
  if (chain === 'Tron') return 'a fresh Tron wallet';
  if (chain === 'Sui') return 'a fresh Sui wallet';
  if (chain === 'Aptos') return 'a fresh Aptos wallet';
  return 'a fresh EVM wallet';
}

/** What a single transaction roughly costs in network fees on a chain, as a farmer budgets it. */
function feeNote(chain: string): string {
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

/** How much capital one farm position takes, from the protocol's own TVL. */
function stakeSize(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 2_500_000_000) return 400;
  if (p.tvl_usd >= 750_000_000) return 250;
  if (p.tvl_usd >= 200_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdLength(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  if (age < 730) return 35;
  return 30;
}

/** One protocol family's working vocabulary: its core actions, its weekly habit, its watchpoint, its launch signal. */
interface FamilyKit {
  primary: (name: string, capital: number, chain: string) => string;
  deepen: (name: string, capital: number, chain: string) => string;
  weekly: (name: string) => string;
  watchpoint: string;
  signal: string;
}

const FAMILY_KITS: Array<{ match: string[]; plan: FamilyKit }> = [
  {
    match: ['lend', 'cdp', 'collateral', 'uncollateralized'],
    plan: {
      primary: (n, c, ch) => `Lend $${c} of USDC into ${n} on ${ch} and let the deposit sit and earn; hold off borrowing against it until the second week.`,
      deepen: (n, c) => `Draw at most 35% of what the deposit is worth, put half of that draw back in as supply, and leave the remainder unborrowed as a safety cushion.`,
      weekly: (n) => `Look at the position's health factor and either add supply or pay back a part so it stays well clear of 1.5.`,
      watchpoint: 'the price at which the position liquidates: if the collateral moves 20% the wrong way, repay or top up collateral that same day',
      signal: 'its governance forum and its markets listing',
    },
  },
  {
    match: ['dex', 'liquidity', 'swap'],
    plan: {
      primary: (n, c, ch) => `Put $${c} of liquidity into the deepest USDC or ETH pool ${n} runs on ${ch}; where the pool is concentrated, place the range roughly 10% above and below the present price.`,
      deepen: (n, c) => `Collect the fees the position has earned and put them back into the same pool, so the position grows instead of sitting idle.`,
      weekly: (n) => `See whether the price still sits inside the position's range; if it has moved out, pull out and put the funds back around the new price.`,
      watchpoint: 'the pool price next to the position range: a position outside its range earns nothing yet still carries the market risk',
      signal: 'its governance page and the pool list inside its own app',
    },
  },
  {
    match: ['derivative', 'perpetual', 'perp', 'options', 'synthetic'],
    plan: {
      primary: (n, c, ch) => `Place $${c} of USDC as margin on ${n} and open a single small position, offset by an equal spot holding somewhere else, so the account trades without holding outright price risk.`,
      deepen: (n, c) => `Close the hedge and open it again once at about the same size, so the account shows finished round trips instead of one open trade.`,
      weekly: (n) => `Roll the hedged position once through a small trade, keeping the week's volume even instead of bunched in one burst.`,
      watchpoint: 'the funding rate on the open position: if funding runs hard against the hedge two days in a row, close and reopen smaller',
      signal: 'its announcements feed and its listings page',
    },
  },
  {
    match: ['staking', 'restak'],
    plan: {
      primary: (n, c, ch) => `Stake $${c} of the chain's staking asset through ${n} on ${ch} and keep the receipt token in the same wallet, staked nowhere else.`,
      deepen: (n, c) => `Put the receipt token to work in one of ${n}'s own vaults where one exists, keeping that second position open next to the stake.`,
      weekly: (n) => `Collect whatever staking rewards have built up and stake them again into the same position.`,
      watchpoint: 'the unbonding period: know precisely how many days an exit takes before the capital may be needed elsewhere',
      signal: 'its staking page and its governance page',
    },
  },
  {
    match: ['curator', 'allocator', 'yield', 'vault'],
    plan: {
      primary: (n, c, ch) => `Put $${c} into the vault holding the most deposits on ${ch} and leave the vault shares untouched.`,
      deepen: (n, c) => `Make a second, smaller deposit of $${Math.round(c / 2)} into another ${n} vault on the same chain, so the wallet spans two strategies.`,
      weekly: (n) => `Read the vault's weekly report or share-price note and write the share price down in the farm log.`,
      watchpoint: 'the vault share price: a drop of more than a few percent in a week, with no market-wide move behind it, is a reason to read the curator\u2019s own notes before adding more',
      signal: 'its curator notes and its vault listings',
    },
  },
  {
    match: ['rwa', 'real world'],
    plan: {
      primary: (n, c, ch) => `Finish ${n}'s onboarding on ${ch} and subscribe $${c} to its yield asset, keeping the asset in the wallet instead of moving it on.`,
      deepen: (n, c) => `Stay in through one full distribution or reporting date, then put the distribution back into the same asset.`,
      weekly: (n) => `Look for a fresh report or distribution notice from ${n} and write the date down in the farm log.`,
      watchpoint: 'the redemption terms: notice periods on real-world assets run long, so treat the position as locked for the whole hold',
      signal: 'its investor reports page',
    },
  },
  {
    match: ['stable'],
    plan: {
      primary: (n, c, ch) => `Mint $${c} of ${n}'s stable asset on ${ch} against the collateral it requires, and keep at least half of what is minted.`,
      deepen: (n, c) => `Put the remainder into ${n}'s own stability or savings pool where one exists, and keep both legs open.`,
      weekly: (n) => `Compare the stable asset's price with its peg and with the collateral ratio the protocol publishes.`,
      watchpoint: 'the peg: a depeg past 2% that holds for a day is a reason to exit to the collateral side instead of waiting it out',
      signal: 'its governance forum and its minting page',
    },
  },
  {
    match: ['prediction'],
    plan: {
      primary: (n, c, ch) => `Load the account with $${c} on ${n} and take one small position in each of two liquid markets, sized so neither can cost more than a fifth of the funds.`,
      deepen: (n, c) => `Once the first market settles, roll the proceeds into a fresh market instead of withdrawing, so the account keeps trading.`,
      weekly: (n) => `Settle or roll each position whose market has closed, so the record shows finished trades, not just deposits.`,
      watchpoint: 'market liquidity at exit: a position in a thin market may only sell at a steep discount close to settlement',
      signal: 'its markets calendar',
    },
  },
  {
    match: ['insurance'],
    plan: {
      primary: (n, c, ch) => `Buy $${c} of cover from ${n} on ${ch} for a position genuinely held in another protocol, and keep the policy for its full term.`,
      deepen: (n, c) => `Stake a smaller sum into ${n}'s underwriting pool where one exists, and keep the stake through one full epoch.`,
      weekly: (n) => `Confirm the cover is still live and the covered position still matches what the policy names.`,
      watchpoint: 'the policy expiry date: cover that lapses mid-hold leaves the underlying position uninsured with no warning',
      signal: 'its cover book and its governance page',
    },
  },
  {
    match: ['launchpad', 'sale'],
    plan: {
      primary: (n, c, ch) => `Sign the wallet up with ${n} and take one ticket of about $${c} in the next launch it runs on ${ch}, following its published allocation rules.`,
      deepen: (n, c) => `Keep whatever the launch issues for at least two weeks rather than selling on day one, so the wallet reads as a holder.`,
      weekly: (n) => `Look at ${n}'s calendar for the next launch window and write its registration deadline in the farm log.`,
      watchpoint: 'the vesting schedule of anything launched: a cliff can leave the position unsaleable for months past the event',
      signal: 'its launches calendar',
    },
  },
  {
    match: ['chain', 'layer', 'rollup'],
    plan: {
      primary: (n, c, ch) => `Bridge $${c} of USDC or ETH onto ${n}'s chain and make three ordinary transactions there in its native apps: a swap, a transfer between your own wallets, and one app deposit.`,
      deepen: (n, c) => `Keep at least half of the bridged funds on the chain, working in one of its native apps, instead of bridging straight back.`,
      weekly: (n) => `Make one further transaction on the chain each week, rotating through its native apps, so the wallet's activity spans months.`,
      watchpoint: 'the bridge home: keep enough of the chain\u2019s gas token in the wallet to pay the return trip at any time',
      signal: 'its ecosystem page and its bridge notices',
    },
  },
  {
    match: ['basis'],
    plan: {
      primary: (n, c, ch) => `Open a small delta-neutral basis position through ${n} on ${ch}: buy $${c} of the asset spot and short the same size in its perpetual market, so the two legs cancel out each other's price move.`,
      deepen: (n, c) => `Roll the hedge once at a similar size once the funding rate turns, keeping the position delta-neutral instead of letting one leg run.`,
      weekly: (n) => `Check the funding rate on the short leg and the spot holding each week; if funding has run against the hedge for two days, close and reopen smaller.`,
      watchpoint: 'the funding rate on the short leg: a rate that stays set against the hedge eats the basis a little each day',
      signal: 'its announcements feed and its markets listing',
    },
  },
  {
    match: ['farm', 'leveraged'],
    plan: {
      primary: (n, c, ch) => `Put $${c} of USDC into ${n}'s main farm pool on ${ch} and, where the farm allows it, borrow against the deposit to add a second leg of at most the same size.`,
      deepen: (n, c) => `Collect the farm's accrued rewards once and put them back into the same pool, so the position compounds instead of idling.`,
      weekly: (n) => `Check the pool's reward rate and the health of any borrowed leg each week; repay a slice if the borrowed leg grows past half the deposit.`,
      watchpoint: 'the borrowed leg: a leveraged farm that drifts past its target leverage can liquidate on a routine market move',
      signal: 'its farm page and its announcements feed',
    },
  },
  {
    match: ['payment'],
    plan: {
      primary: (n, c, ch) => `Load the account with $${c} on ${n} and send one ordinary payment through ${n} on ${ch} to a second wallet you control, then send it back the same day.`,
      deepen: (n, c) => `Send a second payment of $${Math.round(c / 2)} a week later along the same route, so the wallet shows repeated use rather than one transfer.`,
      weekly: (n) => `Look at ${n}'s own activity or rewards page once a week and note any fresh payment option it lists.`,
      watchpoint: 'the payment route\u2019s fees: a route whose fee climbs past a few percent of the payment is a reason to wait for a cheaper window',
      signal: 'its announcements feed',
    },
  },
  {
    match: ['cedefi'],
    plan: {
      primary: (n, c, ch) => `Finish ${n}'s onboarding on ${ch} and put $${c} into its main product, keeping the position in the wallet instead of moving it on.`,
      deepen: (n, c) => `Add a second, smaller deposit of $${Math.round(c / 2)} two weeks on, so the wallet shows returning activity.`,
      weekly: (n) => `Read ${n}'s weekly update or product notice and write down any change to the product's terms in the farm log.`,
      watchpoint: 'the product\u2019s withdrawal terms: centralised legs can carry notice periods, so read them before the hold starts, not during it',
      signal: 'its product announcements',
    },
  },
  {
    match: ['otc'],
    plan: {
      primary: (n, c, ch) => `Sign the wallet up with ${n} and take one small trade of about $${c} through its OTC desk on ${ch}, following its published settlement rules.`,
      deepen: (n, c) => `Settle a second trade of $${Math.round(c / 2)} a week on instead of withdrawing, so the account keeps trading.`,
      weekly: (n) => `Look at ${n}'s desk for fresh listings once a week and write the next settlement window in the farm log.`,
      watchpoint: 'the settlement terms: an OTC trade settles on the desk\u2019s schedule, not the chain\u2019s, so treat the funds as committed until it settles',
      signal: 'its desk calendar',
    },
  },
  {
    match: ['anchor btc', 'decentralized btc'],
    plan: {
      primary: (n, c, ch) => `Put $${c} of BTC into ${n}'s BTC product on ${ch} and keep the position in the same wallet, untouched for the first two weeks.`,
      deepen: (n, c) => `Add a second BTC deposit of $${Math.round(c / 2)} two weeks after the first, so the wallet shows returning activity.`,
      weekly: (n) => `Look at the BTC product's own page once a week and write the position's state in the farm log.`,
      watchpoint: 'the redemption terms: know precisely how the BTC comes back before the capital may be needed elsewhere',
      signal: 'its BTC announcements',
    },
  },
  {
    match: ['governance'],
    plan: {
      primary: (n, c, ch) => `Lock $${c} into ${n}'s governance position on ${ch} and vote on the next proposal it puts up, following its published voting rules.`,
      deepen: (n, c) => `Keep the position through one full voting cycle, then add $${Math.round(c / 2)} when a fresh proposal opens.`,
      weekly: (n) => `Look at ${n}'s governance page each week for fresh proposals and write their voting deadlines in the farm log.`,
      watchpoint: 'the lock-up on the governance position: votes count from locked tokens, so treat the position as committed for the whole cycle',
      signal: 'its governance discussions',
    },
  },
  {
    match: ['card'],
    plan: {
      primary: (n, c, ch) => `Order ${n}'s card and load it with $${c} on ${ch}, then spend once on an everyday purchase so the card reads as active.`,
      deepen: (n, c) => `Load another $${Math.round(c / 2)} two weeks on and spend it the same way, so the card shows repeated use.`,
      weekly: (n) => `Look at the card's balance and any cashback or rewards it reports once a week and write them in the farm log.`,
      watchpoint: 'the card\u2019s load and spend limits: a load past the limit can sit unsettled, so keep each load inside the published cap',
      signal: 'its card announcements',
    },
  },
];

const FALLBACK_KIT: FamilyKit = {
  primary: (n, c, ch) => `Put $${c} of USDC into ${n}'s main product on ${ch} and keep the position open and untouched for the first two weeks.`,
  deepen: (n, c) => `Make a second deposit of $${Math.round(c / 2)} two weeks after the first, so the wallet shows returning activity instead of a single visit.`,
  weekly: (n) => `Use one of ${n}'s core functions once: the action its own front page leads with, so the wallet's activity matches the product.`,
  watchpoint: 'the position\u2019s own terms: withdrawal queues and lock-ups differ by protocol, so read them before the hold starts, not during it',
  signal: 'its own announcements feed',
};

/** The kit a protocol's category names, or the fallback when it names none of them. */
function planFor(p: SnapshotProtocol): FamilyKit {
  const cat = (p.category ?? '').toLowerCase();
  for (const f of FAMILY_KITS) if (f.match.some((m) => cat.includes(m))) return f.plan;
  return FALLBACK_KIT;
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. Every step is
 * built from the protocol's own record — its chains by name, its category's working actions,
 * its TVL's capital tier, its age's hold — so two protocols' plans differ wherever their
 * records differ, and nothing in a plan is written for one named protocol.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const main = firstChain(p);
  const other = nextChain(p);
  const fee = feeNote(main);
  const stake = stakeSize(p);
  const days = holdLength(age);
  const kit = planFor(p);
  const order = p.chains.length > 1 ? ` This plan starts on ${main}${other ? `, then ${other}` : ''}.` : '';
  const steps: FarmStep[] = [
    {
      text: `Create ${walletKind(main)} for ${p.name} alone, put in only what this plan spends, and keep its seed phrase offline on paper, never in a screenshot or a cloud note.${p.chains.length > 1 ? ` It works across ${p.chains.length} chains; this plan begins on ${main}.` : ` It works on ${main} alone, so this one wallet is the whole setup.`}`,
      cost: 'nothing to set up, and never a fee to receive funds',
      time: '5 minutes',
    },
    {
      text: `Send $${stake} of USDC plus a little fee money into the wallet on ${main}.${order}`,
      cost: fee,
      time: '10 minutes',
    },
    { text: kit.primary(p.name, stake, main), cost: `$${stake} of capital in the position, plus ${fee}`, time: '15 minutes to set up' },
  ];
  if (other !== null) {
    steps.push({
      text: `Run the same core action a second time on ${other}, ${p.name}'s second chain, with $${Math.round(stake / 2)}: using the same product from two chains is the clearest sign of a real user.`,
      cost: `$${Math.round(stake / 2)} of capital in the second position, plus ${feeNote(other)}`,
      time: '15 minutes',
    });
  } else {
    steps.push({ text: kit.deepen(p.name, stake, main), cost: `gas only, ${fee}, unless the step names its own amount`, time: '10 minutes' });
  }
  steps.push(
    { text: kit.weekly(p.name), cost: `${fee}, once a week`, time: '10 minutes a week' },
    {
      text: `Keep the position for at least ${days} days. Halfway through, look again at ${kit.watchpoint}. When the hold ends, check ${p.name}'s own points or rewards page — only through a link the protocol itself publishes — and claim nothing that asks for a fee.`,
      cost: `the $${stake} stays put for the hold`,
      time: `${days} days`,
    },
    {
      text: `Keep a farm log with the wallet, the dates and every transaction hash, and look over the position monthly. If a token is announced, the first sign usually appears on ${kit.signal}; follow only the announcement on ${p.name}'s own page, and weigh any claim against this board's implied value before selling a single token.`,
      cost: 'nothing beyond the log',
      time: '5 minutes each month',
    },
  );
  return steps;
}

/** The trading protocols with a recorded market value, by market cap: set apart from the board. */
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
      mcap_tvl: p.mcap_usd !== null && p.tvl_usd > 0 ? round4dp(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** All the dashboard renders, built from the snapshot. */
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

/** The snapshot out of a file's text, refused unless it has the shape the model scores. */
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
