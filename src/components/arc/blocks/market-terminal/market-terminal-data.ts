/**
 * Sample market data for the market terminal. Everything is deterministic (seeded by ticker and range), so the server and the first
 * client render draw the same candles. The session is fixed at Thursday, November 12, 2026, 14:05 New York time.
 */

export type RangeId = "1D" | "5D" | "1M" | "6M" | "1Y";

export interface Candle {
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  /** Full time for the readout, such as "Nov 12, 10:35" or "Nov 11, 2026". */
  label: string;
  /** Short axis label, such as "10:30", "Nov 11" or "Oct". */
  tick: string;
  /** Rank for axis labels: 2 starts a month (or a day on intraday ranges), 1 an ordinary slot. */
  rank: number;
  /** True for bars inside the current session, which live ticks update. */
  today: boolean;
}

export interface MarketSymbol {
  ticker: string;
  name: string;
  exchange: string;
  /** Last price at the start of the demo. */
  price: number;
  prevClose: number;
  /** Daily volatility as a fraction, such as .024. */
  vol: number;
  /** Average daily volume in shares. */
  avgVolume: number;
  /** Market capitalisation in dollars, shown in the quote header. */
  marketCap?: number;
  /** Price to earnings ratio, shown in the quote header. */
  pe?: number;
}

export interface RangeSpec {
  id: RangeId;
  label: string;
  /** Candle interval, spoken and shown in the chart description. */
  interval: string;
  /** Bars in the default view. */
  count: number;
  /** Extra history before the default view: moving averages start warm and panning left has somewhere to go. */
  warm: number;
  /** Minutes per bar, or 0 for daily bars. */
  minutes: number;
}

export interface Holding {
  ticker: string;
  shares: number;
  /** Average cost per share. Defaults to the previous close, so total return starts near zero. */
  cost?: number;
}

export interface OrderRecord {
  id: string;
  side: "buy" | "sell";
  type: "market" | "limit";
  ticker: string;
  shares: number;
  price: number;
  status: "filled" | "working" | "canceled";
  time: string;
}

export interface ActivityRecord {
  id: string;
  kind: "trade" | "dividend" | "transfer" | "interest";
  title: string;
  detail: string;
  /** Cash effect in dollars: negative for buys and withdrawals. */
  amount: number;
  /** Short date, such as "Nov 10". */
  date: string;
}

export interface Watchlist {
  id: string;
  name: string;
  tickers: string[];
}

export interface BrokerageAccount {
  id: string;
  /** Shown as the workspace name, such as "Individual" or "Roth IRA". */
  name: string;
  /** A second line in the account switcher, such as "Brokerage ···4821". */
  detail?: string;
  holdings: Holding[];
  buyingPower: number;
  orders: OrderRecord[];
  activity?: ActivityRecord[];
}

export const SYMBOLS: MarketSymbol[] = [
  { ticker: "NVDA", name: "NVIDIA", exchange: "Nasdaq", price: 212.48, prevClose: 208.31, vol: .024, avgVolume: 176_000_000, marketCap: 5.18e12, pe: 52.4 },
  { ticker: "AAPL", name: "Apple", exchange: "Nasdaq", price: 268.12, prevClose: 270.05, vol: .014, avgVolume: 48_000_000, marketCap: 3.98e12, pe: 35.1 },
  { ticker: "MSFT", name: "Microsoft", exchange: "Nasdaq", price: 538.4, prevClose: 533.92, vol: .012, avgVolume: 20_000_000, marketCap: 4.0e12, pe: 38.6 },
  { ticker: "AMZN", name: "Amazon", exchange: "Nasdaq", price: 241.77, prevClose: 243.6, vol: .018, avgVolume: 39_000_000, marketCap: 2.58e12, pe: 34.2 },
  { ticker: "GOOGL", name: "Alphabet", exchange: "Nasdaq", price: 287.35, prevClose: 283.1, vol: .016, avgVolume: 30_000_000, marketCap: 3.47e12, pe: 27.8 },
  { ticker: "META", name: "Meta Platforms", exchange: "Nasdaq", price: 742.6, prevClose: 748.9, vol: .02, avgVolume: 11_000_000, marketCap: 1.87e12, pe: 27.3 },
  { ticker: "NFLX", name: "Netflix", exchange: "Nasdaq", price: 118.45, prevClose: 117.2, vol: .019, avgVolume: 36_000_000, marketCap: 5.03e11, pe: 48.9 },
  { ticker: "PLTR", name: "Palantir", exchange: "Nasdaq", price: 192.3, prevClose: 185.75, vol: .038, avgVolume: 61_000_000, marketCap: 4.55e11, pe: 410 },
  { ticker: "AMD", name: "AMD", exchange: "Nasdaq", price: 254.1, prevClose: 247.8, vol: .03, avgVolume: 52_000_000, marketCap: 4.12e11, pe: 118 },
  { ticker: "AVGO", name: "Broadcom", exchange: "Nasdaq", price: 371.25, prevClose: 366.4, vol: .022, avgVolume: 24_000_000, marketCap: 1.75e12, pe: 81.2 },
  { ticker: "TSLA", name: "Tesla", exchange: "Nasdaq", price: 438.9, prevClose: 451.2, vol: .035, avgVolume: 92_000_000, marketCap: 1.46e12, pe: 248 },
  { ticker: "COIN", name: "Coinbase", exchange: "Nasdaq", price: 318.6, prevClose: 326.1, vol: .04, avgVolume: 10_000_000, marketCap: 8.1e10, pe: 31.4 },
  { ticker: "JPM", name: "JPMorgan Chase", exchange: "NYSE", price: 312.45, prevClose: 310.8, vol: .013, avgVolume: 9_000_000, marketCap: 8.6e11, pe: 15.6 },
];

export const WATCHLISTS: Watchlist[] = [
  { id: "tech", name: "Tech leaders", tickers: ["NVDA", "AAPL", "MSFT", "AMZN", "GOOGL", "META", "NFLX"] },
  { id: "momentum", name: "Momentum", tickers: ["PLTR", "AMD", "AVGO", "TSLA", "COIN"] },
  { id: "income", name: "Dividend income", tickers: ["JPM", "MSFT", "AVGO", "AAPL"] },
];

export const RANGES: RangeSpec[] = [
  { id: "1D", label: "1D", interval: "5 minute", count: 56, warm: 40, minutes: 5 },
  { id: "5D", label: "5D", interval: "30 minute", count: 62, warm: 39, minutes: 30 },
  { id: "1M", label: "1M", interval: "daily", count: 21, warm: 50, minutes: 0 },
  { id: "6M", label: "6M", interval: "daily", count: 126, warm: 50, minutes: 0 },
  { id: "1Y", label: "1Y", interval: "daily", count: 252, warm: 50, minutes: 0 },
];

export const HOLDINGS: Holding[] = [
  { ticker: "NVDA", shares: 120, cost: 148.2 },
  { ticker: "AAPL", shares: 45, cost: 201.35 },
  { ticker: "PLTR", shares: 60, cost: 96.4 },
  { ticker: "MSFT", shares: 18, cost: 452.1 },
  { ticker: "AVGO", shares: 22, cost: 288.75 },
  { ticker: "TSLA", shares: 12, cost: 402.6 },
];

export const BUYING_POWER = 24_860.35;

export const ORDERS: OrderRecord[] = [
  { id: "o-4", side: "sell", type: "limit", ticker: "MSFT", shares: 4, price: 545, status: "working", time: "11:18" },
  { id: "o-3", side: "buy", type: "market", ticker: "NVDA", shares: 20, price: 209.64, status: "filled", time: "10:42" },
  { id: "o-2", side: "buy", type: "limit", ticker: "PLTR", shares: 15, price: 185, status: "working", time: "9:51" },
  { id: "o-1", side: "buy", type: "limit", ticker: "AMD", shares: 10, price: 238, status: "canceled", time: "Nov 11" },
];

export const ACTIVITY: ActivityRecord[] = [
  { id: "a-8", kind: "trade", title: "Bought 20 NVDA", detail: "Market order at $209.64", amount: -4192.8, date: "Nov 12" },
  { id: "a-7", kind: "dividend", title: "Dividend from AAPL", detail: "45 shares at $0.26", amount: 11.7, date: "Nov 10" },
  { id: "a-6", kind: "transfer", title: "Deposit from checking ···2290", detail: "Recurring, every month on the 7th", amount: 2500, date: "Nov 7" },
  { id: "a-5", kind: "trade", title: "Sold 10 TSLA", detail: "Limit order at $452.00", amount: 4520, date: "Nov 5" },
  { id: "a-4", kind: "interest", title: "Interest on cash", detail: "3.75% APY for October", amount: 71.42, date: "Nov 2" },
  { id: "a-3", kind: "dividend", title: "Dividend from MSFT", detail: "18 shares at $0.91", amount: 16.38, date: "Oct 30" },
  { id: "a-2", kind: "trade", title: "Bought 15 AVGO", detail: "Market order at $352.10", amount: -5281.5, date: "Oct 28" },
  { id: "a-1", kind: "transfer", title: "Deposit from checking ···2290", detail: "Recurring, every month on the 7th", amount: 2500, date: "Oct 7" },
];

export const ACCOUNTS: BrokerageAccount[] = [
  { id: "individual", name: "Individual", detail: "Brokerage ···4821", holdings: HOLDINGS, buyingPower: BUYING_POWER, orders: ORDERS, activity: ACTIVITY },
  {
    id: "roth", name: "Roth IRA", detail: "Retirement ···0937", buyingPower: 6412.8,
    holdings: [
      { ticker: "MSFT", shares: 40, cost: 391.2 },
      { ticker: "AAPL", shares: 30, cost: 172.8 },
      { ticker: "GOOGL", shares: 20, cost: 168.55 },
      { ticker: "JPM", shares: 25, cost: 241.1 },
      { ticker: "AVGO", shares: 12, cost: 210.4 },
    ],
    orders: [
      { id: "r-1", side: "buy", type: "limit", ticker: "JPM", shares: 5, price: 305, status: "working", time: "10:05" },
    ],
    activity: [
      { id: "r-a3", kind: "dividend", title: "Dividend from JPM", detail: "25 shares at $1.50", amount: 37.5, date: "Oct 31" },
      { id: "r-a2", kind: "dividend", title: "Dividend from AVGO", detail: "12 shares at $0.59", amount: 7.08, date: "Sep 30" },
      { id: "r-a1", kind: "transfer", title: "Contribution for 2026", detail: "From checking ···2290", amount: 7000, date: "Jan 6" },
    ],
  },
];

/** Moving averages the chart can overlay, in draw order. */
export const AVERAGES = [
  { id: "ma20", period: 20, label: "MA 20" },
  { id: "ma50", period: 50, label: "MA 50" },
] as const;
export type AverageId = (typeof AVERAGES)[number]["id"];

/* ---------------------------------------------------------------- Calendar */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** US market holidays inside the generated history. */
const HOLIDAYS = new Set(["2025-09-01", "2025-11-27", "2025-12-25", "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07"]);
const TODAY = { y: 2026, m: 10, d: 12 };
/** The live session has printed up to 14:05. */
const NOW_MINUTE = 14 * 60 + 5;
const OPEN_MINUTE = 9 * 60 + 30;
const CLOSE_MINUTE = 16 * 60;

type Day = { y: number; m: number; d: number };
const dayKey = ({ y, m, d }: Day) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
function previousTradingDay(day: Day): Day {
  const date = new Date(Date.UTC(day.y, day.m, day.d));
  do date.setUTCDate(date.getUTCDate() - 1);
  while (date.getUTCDay() === 0 || date.getUTCDay() === 6 || HOLIDAYS.has(date.toISOString().slice(0, 10)));
  return { y: date.getUTCFullYear(), m: date.getUTCMonth(), d: date.getUTCDate() };
}
const clock = (minute: number) => `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`;

type Slot = { day: Day; minute: number };
/** Bar start times, newest first. Intraday bars run 9:30 to 16:00 and the current session stops at the live bar. */
function slotsFor(range: RangeSpec, total: number): Slot[] {
  const slots: Slot[] = [];
  let day: Day = TODAY;
  if (!range.minutes) {
    while (slots.length < total) { slots.push({ day, minute: 0 }); day = previousTradingDay(day); }
    return slots;
  }
  let minute = OPEN_MINUTE + Math.floor((NOW_MINUTE - OPEN_MINUTE) / range.minutes) * range.minutes;
  while (slots.length < total) {
    slots.push({ day, minute });
    minute -= range.minutes;
    if (minute < OPEN_MINUTE) { day = previousTradingDay(day); minute = CLOSE_MINUTE - range.minutes; }
  }
  return slots;
}

/* ---------------------------------------------------------------- Random */

function seedOf(text: string) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return hash >>> 0;
}
function mulberry(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gaussian(random: () => number) {
  const u = Math.max(1e-9, random()), v = random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/* ---------------------------------------------------------------- Series */

const round = (value: number) => Math.round(value * 100) / 100;

/** Intraday volume runs in a smile: heavy at the open, quiet at lunch, busy into the close. */
function smile(minute: number) {
  const t = (minute - OPEN_MINUTE) / (CLOSE_MINUTE - OPEN_MINUTE);
  return .62 + 1.5 * (t - .5) ** 2 * 4 * (t < .5 ? 1.25 : .9);
}

/**
 * Candles for one symbol and range, oldest first. The session's bars follow a Brownian bridge from the previous close to the
 * current price, so the day's change is exact; history walks backward from the previous close with a slow drift so trends read.
 */
export function generateSeries(symbol: MarketSymbol, range: RangeSpec): Candle[] {
  const total = range.count + range.warm;
  const slots = slotsFor(range, total).reverse();
  const random = mulberry(seedOf(`${symbol.ticker}:${range.id}`));
  const perDay = range.minutes ? (CLOSE_MINUTE - OPEN_MINUTE) / range.minutes : 1;
  const sigma = symbol.vol / Math.sqrt(perDay);
  const todayKey = dayKey(TODAY);
  const isToday = slots.map(slot => dayKey(slot.day) === todayKey);
  const firstToday = isToday.indexOf(true);
  const closes = new Array<number>(total);

  // Today: a bridge from the previous close to the live price.
  const steps = total - firstToday;
  const walk = [0];
  for (let index = 1; index <= steps; index++) walk.push(walk[index - 1] + gaussian(random));
  const drift = Math.log(symbol.price / symbol.prevClose);
  for (let index = 1; index <= steps; index++) {
    const bridge = walk[index] - (index / steps) * walk[steps];
    closes[firstToday + index - 1] = symbol.prevClose * Math.exp((index / steps) * drift + bridge * sigma * .9);
  }
  // History: walk backward from the previous close.
  const phase = random() * 10;
  let close = symbol.prevClose;
  for (let index = firstToday - 1; index >= 0; index--) {
    closes[index] = close;
    const trend = .32 * Math.sin(index / 19 + phase) + .18 * Math.sin(index / 7.3 + phase * 2);
    close = close / Math.exp(sigma * (gaussian(random) + trend * .6));
  }

  return slots.map((slot, index) => {
    const c = closes[index];
    const newDay = index === 0 || dayKey(slots[index - 1].day) !== dayKey(slot.day);
    const previous = index === 0 ? c / Math.exp(sigma * gaussian(random)) : closes[index - 1];
    const gap = range.minutes && !newDay ? 0 : sigma * (range.minutes ? 1.6 : .35) * gaussian(random);
    const o = index === firstToday ? symbol.prevClose * Math.exp(gap * .5) : previous * Math.exp(gap);
    const wick = sigma * .55;
    const h = Math.max(o, c) * Math.exp(Math.abs(gaussian(random)) * wick);
    const l = Math.min(o, c) * Math.exp(-Math.abs(gaussian(random)) * wick);
    const move = Math.abs(Math.log(c / o)) / sigma;
    const base = symbol.avgVolume / perDay * (range.minutes ? smile(slot.minute) : 1);
    const v = Math.round(base * Math.exp(.28 * gaussian(random)) * (.75 + .25 * move));
    const { y, m, d } = slot.day;
    const date = `${MONTHS[m]} ${d}`;
    const newMonth = index === 0 || slots[index - 1].day.m !== m;
    return {
      o: round(o), h: round(h), l: round(l), c: round(c), v,
      label: range.minutes ? `${date}, ${clock(slot.minute)}` : `${date}, ${y}`,
      tick: range.minutes ? (newDay ? date : clock(slot.minute)) : newMonth ? (m === 0 ? String(y) : MONTHS[m]) : date,
      rank: range.minutes ? (newDay ? 2 : slot.minute % 60 === 0 ? 1 : 0) : newMonth ? 2 : 1,
      today: isToday[index],
    };
  });
}

/** Folds today's five minute bars into the current bar of a coarser series so the session reads the same on every range. */
export function alignSession(series: Candle[], session: Candle[], minutes: number) {
  const today = session.filter(bar => bar.today);
  if (!today.length) return;
  const target = series.filter(bar => bar.today);
  const group = minutes ? minutes / 5 : today.length;
  target.forEach((bar, index) => {
    const slice = today.slice(index * group, (index + 1) * group);
    if (!slice.length) return;
    bar.o = slice[0].o;
    bar.c = slice[slice.length - 1].c;
    bar.h = Math.max(...slice.map(item => item.h));
    bar.l = Math.min(...slice.map(item => item.l));
    bar.v = slice.reduce((sum, item) => sum + item.v, 0);
  });
}

/** Simple moving average of closes; null until the window fills. */
export function movingAverage(bars: Candle[], period: number): (number | null)[] {
  const out: (number | null)[] = new Array(bars.length).fill(null);
  let sum = 0;
  for (let index = 0; index < bars.length; index++) {
    sum += bars[index].c;
    if (index >= period) sum -= bars[index - period].c;
    if (index >= period - 1) out[index] = sum / period;
  }
  return out;
}

/* ---------------------------------------------------------------- Format */

const priceFormat = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const moneyFormat = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const formatPrice = (value: number) => priceFormat.format(value);
export const formatMoney = (value: number) => moneyFormat.format(value);
export const formatSigned = (value: number) => `${value >= 0 ? "+" : "−"}${priceFormat.format(Math.abs(value))}`;
export const formatPercent = (value: number) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(2)}%`;
export const formatSignedMoney = (value: number) => `${value >= 0 ? "+" : "−"}${moneyFormat.format(Math.abs(value))}`;
export function formatCap(value: number) {
  if (value >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
  return `${(value / 1e6).toFixed(0)}M`;
}
export function formatVolume(value: number) {
  if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(value >= 1e8 ? 0 : 1)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(0)}K`;
  return String(Math.round(value));
}

/** A tidy step for about `count` grid lines across `span`. */
export function niceStep(span: number, count: number) {
  const raw = span / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit < 1.5 ? 1 : unit < 3 ? 2 : unit < 7 ? 5 : 10) * power;
}
