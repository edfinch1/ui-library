"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ComponentType, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { AnimatePresence, Reorder, motion, useDragControls } from "motion/react";
import {
  ArrowDownRight, ArrowUpRight, Ban, ChartCandlestick, ChevronDown, ChevronUp, Check, Clock3, Eye, FileText, GripVertical, History, ListOrdered, LogOut, Maximize2, Pause, Plus,
  Radio, Star, Wallet, X, ZoomIn, ZoomOut,
} from "lucide-react";
import { ScreenShell, ScreenShellButton, ScreenShellMark, useScreenShell, type ScreenShellContextValue, type ScreenShellSection, type ScreenShellTone } from "../../screen-shell/screen-shell";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import { Badge } from "../../badge/badge";
import { Button } from "../../button/button";
import { DropdownMenu } from "../../dropdown-menu/dropdown-menu";
import { NumberField } from "../../number-field/number-field";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Tooltip } from "../../tooltip/tooltip";
import { motionTokens } from "../../lib/motion-tokens";
import { avatar } from "../../lib/media";
import {
  ACCOUNTS, AVERAGES, BUYING_POWER, HOLDINGS, ORDERS, RANGES, SYMBOLS, WATCHLISTS,
  alignSession, formatCap, formatMoney, formatPercent, formatPrice, formatSigned, formatSignedMoney, formatVolume, generateSeries,
  type ActivityRecord, type AverageId, type BrokerageAccount, type Candle, type Holding, type MarketSymbol, type OrderRecord, type RangeId, type RangeSpec, type Watchlist,
} from "./market-terminal-data";
import { PriceChart, clamp, rangeOf, seriesKey, useReducedFlag } from "./market-terminal-chart";
import { TickerMark } from "./market-terminal-logos";
import styles from "./market-terminal.module.css";

export type { ActivityRecord, AverageId, BrokerageAccount, Candle, Holding, MarketSymbol, OrderRecord, RangeId, Watchlist } from "./market-terminal-data";

export interface OrderRequest {
  side: "buy" | "sell";
  type: "market" | "limit";
  ticker: string;
  shares: number;
  /** Limit price for limit orders, the live price for market orders. */
  price: number;
}

export type MarketTerminalPage = "trade" | "positions" | "orders" | "activity";

export interface MarketTerminalProps {
  /** Every symbol the screen can quote. Each needs a price, previous close, daily volatility and average volume. */
  symbols?: MarketSymbol[];
  /** Watchlists in the sidebar, each a list of tickers from `symbols`. Defaults to one list of every symbol when you pass your own symbols. */
  watchlists?: Watchlist[];
  /** Brokerage accounts to switch between. Without it, `holdings`, `buyingPower` and `orders` make a single account. */
  accounts?: BrokerageAccount[];
  /** Shares held per ticker in the single account; selling more than you hold is blocked. */
  holdings?: Holding[];
  /** Cash available for buys in the single account. */
  buyingPower?: number;
  /** Orders in the single account, newest first. */
  orders?: OrderRecord[];
  /** The signed in person, shown at the bottom of the sidebar. */
  user?: { name: string; detail?: string; avatar?: string };
  /** Ticker charted on first render. Defaults to the first symbol of the first watchlist. */
  defaultTicker?: string;
  defaultRange?: RangeId;
  /** Page on first render. */
  defaultPage?: MarketTerminalPage;
  /** Moving averages drawn on first render. */
  defaultAverages?: AverageId[];
  /** Stream simulated ticks. Viewers can still pause them. */
  live?: boolean;
  /** Milliseconds between simulated ticks. */
  tickInterval?: number;
  /** Called when an order is submitted. Return a promise to keep the button pending; a rejection leaves the order unplaced. */
  onPlaceOrder?: (order: OrderRequest) => void | Promise<void>;
  /** Called when a working order is canceled. */
  onCancelOrder?: (order: OrderRecord) => void | Promise<void>;
  className?: string;
}

const { spring, duration, ease } = motionTokens;
const instant = { duration: 0 } as const;
/** The brokerage is Kestrel; each account gets the Kestrel terrace mark on its own tile colour. */
const PRODUCT = "Kestrel";
const accountTones: ScreenShellTone[] = ["green", "teal", "amber", "orchid"];
const TODAY_LABEL = "Nov 12";

type Side = "buy" | "sell";
type OrderType = "market" | "limit";
type Phase = { kind: "idle" } | { kind: "pending" } | { kind: "done"; text: string } | { kind: "error"; text: string };
type Lot = { shares: number; cost: number };
type AccountState = { id: string; name: string; detail?: string; holdings: Record<string, Lot>; buyingPower: number; orders: OrderRecord[]; activity: ActivityRecord[] };
type Position = { symbol: MarketSymbol; shares: number; cost: number; price: number; value: number; day: number; dayPercent: number; gain: number; gainPercent: number; share: number };
type SortKey = "symbol" | "value" | "day" | "gain";

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const gaussian = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, Math.random()))) * Math.cos(2 * Math.PI * Math.random());
const round2 = (value: number) => Math.round(value * 100) / 100;

/** The demo session opens at 14:05 New York time and runs on the viewer's clock from the moment the terminal mounts. */
const SESSION_START = 14 * 60 + 5;
const sessionClock = (mountedAt: number) => {
  const minute = Math.min(16 * 60, SESSION_START + Math.floor(((mountedAt ? Date.now() : 0) - mountedAt) / 60_000));
  return `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`;
};

function toState(account: BrokerageAccount, symbols: MarketSymbol[]): AccountState {
  const holdings: Record<string, Lot> = {};
  for (const item of account.holdings) {
    const symbol = symbols.find(entry => entry.ticker === item.ticker);
    holdings[item.ticker] = { shares: item.shares, cost: item.cost ?? symbol?.prevClose ?? 0 };
  }
  return { id: account.id, name: account.name, detail: account.detail, holdings, buyingPower: account.buyingPower, orders: account.orders, activity: account.activity ?? [] };
}

/** Applies a fill to an account: cash, shares, a running average cost and an activity line. */
function applyFill(account: AccountState, order: OrderRecord): AccountState {
  const lot = account.holdings[order.ticker] ?? { shares: 0, cost: order.price };
  const shares = lot.shares + (order.side === "buy" ? order.shares : -order.shares);
  const cost = order.side === "buy" ? (lot.shares * lot.cost + order.shares * order.price) / Math.max(1, shares) : lot.cost;
  const holdings = { ...account.holdings };
  if (shares > 0) holdings[order.ticker] = { shares, cost }; else delete holdings[order.ticker];
  const amount = (order.side === "buy" ? -1 : 1) * order.shares * order.price;
  const line: ActivityRecord = {
    id: `a-${order.id}`, kind: "trade", date: TODAY_LABEL, amount,
    title: `${order.side === "buy" ? "Bought" : "Sold"} ${order.shares} ${order.ticker}`,
    detail: `${order.type === "limit" ? "Limit" : "Market"} order at ${formatMoney(order.price)}`,
  };
  return { ...account, holdings, buyingPower: account.buyingPower + amount, activity: [line, ...account.activity] };
}

/** Marks a scroller's cut edges with data-fade-top and data-fade-bottom, without re-rendering. */
function useEdgeFade<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const top = element.scrollTop > 1, bottom = element.scrollTop + element.clientHeight < element.scrollHeight - 1;
      if (top) element.dataset.fadeTop = ""; else delete element.dataset.fadeTop;
      if (bottom) element.dataset.fadeBottom = ""; else delete element.dataset.fadeBottom;
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    for (const child of Array.from(element.children)) observer.observe(child);
    const mutations = new MutationObserver(update);
    mutations.observe(element, { childList: true, subtree: true });
    return () => { element.removeEventListener("scroll", update); observer.disconnect(); mutations.disconnect(); };
  }, []);
  return ref;
}

/** Moves focus between sibling controls with the arrow keys. Returns the newly focused element. */
function moveFocus(event: KeyboardEvent<HTMLElement>, selector: string, root: Element | null, axis: "y" | "x" = "y") {
  const keys = axis === "y" ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
  if (![...keys, "Home", "End"].includes(event.key) || !root) return null;
  const items = [...root.querySelectorAll<HTMLElement>(selector)];
  const index = items.indexOf(event.currentTarget);
  const target = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : clamp(index + (event.key === keys[1] ? 1 : -1), 0, items.length - 1);
  event.preventDefault();
  items[target]?.focus();
  return items[target] ?? null;
}

/* ================================================================ Small parts */

function Change({ value, percent, money, className }: { value: number; percent?: number; money?: boolean; className?: string }) {
  const up = value >= 0;
  return <span className={cx(styles.delta, className)} data-direction={up ? "up" : "down"}>
    {money ? formatSignedMoney(value) : formatSigned(value)}{percent !== undefined && <span className={styles.deltaPercent}>{formatPercent(percent)}</span>}
  </span>;
}

function FilledStar(props: { size?: number | string; strokeWidth?: number | string; className?: string }) { return <Star {...props} fill="currentColor" />; }
/** Live status is an icon, tinted with the success colour while prices stream. */
function LiveOn(props: { size?: number | string; strokeWidth?: number | string; className?: string }) { return <Radio {...props} className={cx(props.className, styles.liveIcon)} />; }

/** Hands the shell's context to the terminal from inside the sidebar, so a watchlist pick can close the phone sheet. */
function ShellBridge({ bridgeRef }: { bridgeRef: { current: ScreenShellContextValue | null } }) {
  const shell = useScreenShell();
  useEffect(() => { bridgeRef.current = shell; });
  return null;
}

/** A square icon button on Arc's Button, with its name in a tooltip. */
function IconAction({ label, icon: Icon, onClick, className }: { label: string; icon: ComponentType<{ size?: number; strokeWidth?: number }>; onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void; className?: string }) {
  return <Tooltip content={label}>
    <Button variant="ghost" size="sm" className={cx(styles.iconAction, className)} aria-label={label} onClick={onClick}><Icon size={16} strokeWidth={1.75} /></Button>
  </Tooltip>;
}

/* ================================================================ Quote header */

function QuoteHeader({ symbol, price, session }: { symbol: MarketSymbol; price: number; session: Candle[] }) {
  const change = price - symbol.prevClose;
  const percent = (change / symbol.prevClose) * 100;
  const up = change >= 0;
  const Arrow = up ? ArrowUpRight : ArrowDownRight;
  const high = Math.max(price, ...session.map(bar => bar.h)), low = Math.min(price, ...session.map(bar => bar.l));
  const volume = session.reduce((sum, bar) => sum + bar.v, 0);
  const stats: [string, string][] = [
    ["Open", formatPrice(session[0]?.o ?? symbol.prevClose)], ["High", formatPrice(high)], ["Low", formatPrice(low)], ["Volume", formatVolume(volume)],
    ...(symbol.marketCap ? [["Mkt cap", formatCap(symbol.marketCap)] as [string, string]] : []),
    ...(symbol.pe ? [["P/E", symbol.pe.toFixed(1)] as [string, string]] : []),
  ];
  return <div className={styles.quote}>
    <div className={styles.quoteMain}>
      <div className={styles.identity}>
        <TickerMark ticker={symbol.ticker} size={22} />
        <h2 className={styles.quoteName}>{symbol.name}</h2>
        <span className={styles.quoteTicker}>{symbol.ticker}, {symbol.exchange}</span>
      </div>
      <div className={styles.quoteLine}>
        <span className={styles.bigPrice}><AnimatedCounter value={price} prefix="$" decimals={2} /></span>
        <span className={styles.quoteChange} data-direction={up ? "up" : "down"}>
          <Arrow size={16} strokeWidth={1.75} aria-hidden="true" />
          <span className={styles.num}>{formatSigned(change)} ({formatPercent(percent)})</span>
          <span className={styles.quoteToday}>today</span>
        </span>
      </div>
    </div>
    <dl className={styles.stats}>
      {stats.map(([label, value]) => <div key={label} className={styles.stat}><dt>{label}</dt><dd className={styles.num}>{value}</dd></div>)}
    </dl>
  </div>;
}

/* ================================================================ Watchlist */

interface WatchRowProps {
  symbol: MarketSymbol; price: number; selected: boolean; reduced: boolean;
  onSelect: () => void; onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

/** One live row in the sidebar watchlist: logo, ticker, last price and change today. The charted symbol takes a fill in place. */
function WatchRow({ symbol, price, selected, reduced, onSelect, onKeyDown }: WatchRowProps) {
  const flash = useRef<HTMLSpanElement>(null);
  const previous = useRef(price);
  const drag = useDragControls();
  // A tick flashes the price cell in the direction it moved: opacity only, fading from the moment of the change.
  useEffect(() => {
    const node = flash.current, before = previous.current;
    previous.current = price;
    if (!node || price === before) return;
    node.dataset.direction = price > before ? "up" : "down";
    node.getAnimations().forEach(animation => animation.cancel());
    // motion: a tick flash fades over about 700ms so it reads as "just changed"; reduced motion holds a static tint and drops it.
    node.animate(reduced ? [{ opacity: 1 }, { opacity: 1, offset: .99 }, { opacity: 0 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: duration.considered * (reduced ? 1250 : 1900), easing: `cubic-bezier(${ease.standard.join(",")})` });
  }, [price, reduced]);
  const change = price - symbol.prevClose;
  const percent = (change / symbol.prevClose) * 100;
  const up = change >= 0;
  return <Reorder.Item value={symbol.ticker} as="li" className={styles.watchItem} dragListener={false} dragControls={drag} transition={reduced ? instant : spring.smooth}
    whileDrag={{ zIndex: 2 }} layout="position">
    <button type="button" className={styles.watchRow} data-ticker={symbol.ticker} aria-current={selected ? "true" : undefined} onClick={onSelect} onKeyDown={onKeyDown}
      aria-label={`${symbol.ticker}, ${symbol.name}, ${formatPrice(price)}, ${up ? "up" : "down"} ${Math.abs(percent).toFixed(2)} percent today`}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown">
      <TickerMark ticker={symbol.ticker} size={16} />
      <span className={styles.watchTicker}>{symbol.ticker}</span>
      <span className={styles.watchPrice}><span ref={flash} className={styles.flash} aria-hidden="true" />{formatPrice(price)}</span>
      <span className={styles.watchChange} data-direction={up ? "up" : "down"}>{formatPercent(percent)}</span>
    </button>
    <span className={styles.grip} onPointerDown={event => { event.preventDefault(); drag.start(event); }} aria-hidden="true"><GripVertical size={12} strokeWidth={1.75} /></span>
  </Reorder.Item>;
}

/* ================================================================ Order ticket */

interface TicketProps {
  symbol: MarketSymbol;
  price: number;
  held: number;
  buyingPower: number;
  side: Side; setSide: (side: Side) => void;
  type: OrderType; setType: (type: OrderType) => void;
  shares: number; setShares: (value: number) => void;
  limit: number; setLimit: (value: number) => void;
  reduced: boolean;
  onSubmit: (request: OrderRequest) => Promise<string>;
}

function OrderTicket({ symbol, price, held, buyingPower, side, setSide, type, setType, shares, setShares, limit, setLimit, reduced, onSubmit }: TicketProps) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const execPrice = type === "limit" ? limit : price;
  const total = shares * execPrice;
  const problem = shares < 1 ? "Enter at least one share."
    : side === "buy" && total > buyingPower ? `This needs ${formatMoney(total)}. You have ${formatMoney(buyingPower)} to spend.`
      : side === "sell" && shares > held ? (held ? `You hold ${held} ${symbol.ticker} shares.` : `You hold no ${symbol.ticker} shares.`) : null;
  const heading = useId();

  useEffect(() => {
    if (phase.kind !== "done" && phase.kind !== "error") return;
    const timer = window.setTimeout(() => setPhase({ kind: "idle" }), 2400);
    return () => window.clearTimeout(timer);
  }, [phase]);

  const submit = async () => {
    if (problem || phase.kind === "pending") return;
    setPhase({ kind: "pending" });
    try { setPhase({ kind: "done", text: await onSubmit({ side, type, ticker: symbol.ticker, shares, price: execPrice }) }); }
    catch { setPhase({ kind: "error", text: "Order not placed. Try again." }); }
  };

  const label = phase.kind === "done" ? <><Check size={16} strokeWidth={1.75} aria-hidden="true" />{phase.text}</> : `${side === "buy" ? "Buy" : "Sell"} ${shares} ${symbol.ticker}`;
  return <section className={styles.ticket} aria-labelledby={heading} data-ticket="">
    <div className={styles.paneHead}>
      <h2 id={heading} className={styles.paneTitle}>Trade {symbol.ticker}</h2>
      <span className={styles.paneMeta}>{held ? `${held} shares held` : "No position"}</span>
    </div>
    <div className={styles.ticketBody}>
      <div className={styles.ticketSegs}>
        <SegmentedControl label="Side" value={side} onValueChange={value => setSide(value as Side)} options={[{ value: "buy", label: "Buy" }, { value: "sell", label: "Sell" }]} />
        <SegmentedControl label="Order type" value={type} onValueChange={value => setType(value as OrderType)} options={[{ value: "market", label: "Market" }, { value: "limit", label: "Limit" }]} />
      </div>
      <div className={styles.fields}>
        <NumberField label="Shares" size="sm" value={shares} onValueChange={setShares} min={0} max={100000} step={1} largeStep={10} />
        <AnimatePresence initial={false}>
          {type === "limit" && <motion.div key="limit" className={styles.limitField} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0, transition: reduced ? instant : { duration: duration.exit, ease: [...ease.exit] } }} transition={reduced ? instant : spring.smooth}>
            <div className={styles.limitInner}>
              <NumberField label="Limit price" size="sm" value={limit} onValueChange={setLimit} min={.01} max={100000} step={.01} largeStep={1} prefix="$" limitHint={false} />
            </div>
          </motion.div>}
        </AnimatePresence>
      </div>
      <dl className={styles.summary}>
        <div className={styles.summaryRow}><dt>Market price</dt><dd className={styles.num}>{formatMoney(price)}</dd></div>
        <div className={styles.summaryRow}><dt>{side === "buy" ? "Estimated cost" : "Estimated credit"}</dt><dd className={styles.num}>{formatMoney(total)}</dd></div>
        <div className={styles.summaryRow}><dt>Buying power</dt><dd className={styles.num}>{formatMoney(buyingPower)}</dd></div>
      </dl>
      <p className={styles.problem} role="status" data-visible={problem || phase.kind === "error" ? "" : undefined}>{phase.kind === "error" ? phase.text : problem ?? " "}</p>
      <Button className={styles.submit} size="md" loading={phase.kind === "pending"} disabled={!!problem && phase.kind !== "pending"} onClick={submit}>{label}</Button>
      <p className={styles.simulated}>{PRODUCT} paper trading. Orders are simulated.</p>
    </div>
  </section>;
}

/* ================================================================ Tables */

const sortLabels: Record<SortKey, string> = { symbol: "Symbol", value: "Market value", day: "Today", gain: "Total return" };

function SortHeader({ id, sort, setSort, className }: { id: SortKey; sort: { key: SortKey; dir: 1 | -1 }; setSort: (key: SortKey) => void; className?: string }) {
  const active = sort.key === id;
  const Icon = active && sort.dir === 1 ? ChevronUp : ChevronDown;
  return <th className={className} aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : undefined} scope="col">
    <button type="button" className={styles.sortButton} data-active={active ? "" : undefined} onClick={() => setSort(id)}>
      {sortLabels[id]}<Icon size={12} strokeWidth={2} className={styles.sortIcon} aria-hidden="true" />
    </button>
  </th>;
}

function PositionsTable({ rows, selected, onRow, sort, setSort, full }: { rows: Position[]; selected?: string; onRow: (ticker: string, element: HTMLElement) => void; sort: { key: SortKey; dir: 1 | -1 }; setSort: (key: SortKey) => void; full?: boolean }) {
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  if (!rows.length) return <p className={styles.empty}>No positions in this account yet. Place a buy from the ticket to open one.</p>;
  return <table className={styles.table} data-full={full ? "" : undefined}>
    <thead>
      <tr>
        <SortHeader id="symbol" sort={sort} setSort={setSort} className={styles.colSymbol} />
        <th scope="col" className={styles.right}>Shares</th>
        <th scope="col" className={cx(styles.right, styles.hideNarrow)}>Avg cost</th>
        <th scope="col" className={styles.right}>Price</th>
        <SortHeader id="value" sort={sort} setSort={setSort} className={styles.right} />
        <SortHeader id="day" sort={sort} setSort={setSort} className={cx(styles.right, styles.hidePhone)} />
        <SortHeader id="gain" sort={sort} setSort={setSort} className={cx(styles.right, styles.hidePhone)} />
        {full && <th scope="col" className={cx(styles.right, styles.hideNarrow)}>Allocation</th>}
      </tr>
    </thead>
    <tbody ref={bodyRef}>
      {rows.map(row => <tr key={row.symbol.ticker} className={styles.row} aria-selected={row.symbol.ticker === selected} onClick={event => onRow(row.symbol.ticker, event.currentTarget)}>
        <td className={styles.colSymbol}>
          <button type="button" className={styles.rowButton} data-row="" onClick={event => { event.stopPropagation(); onRow(row.symbol.ticker, event.currentTarget); }}
            onKeyDown={event => moveFocus(event, "[data-row]", bodyRef.current)} aria-label={`${row.symbol.ticker}, ${row.shares} shares, ${formatMoney(row.value)}`}>
            <TickerMark ticker={row.symbol.ticker} size={18} />
            <span className={styles.cellName}><span className={styles.cellTicker}>{row.symbol.ticker}</span><span className={styles.cellCompany}>{row.symbol.name}</span></span>
          </button>
        </td>
        <td className={cx(styles.right, styles.num)}>{row.shares}</td>
        <td className={cx(styles.right, styles.num, styles.hideNarrow, styles.muted)}>{formatPrice(row.cost)}</td>
        <td className={cx(styles.right, styles.num)}>{formatPrice(row.price)}</td>
        <td className={cx(styles.right, styles.num, styles.strong)}>{formatMoney(row.value)}</td>
        <td className={cx(styles.right, styles.hidePhone)}><Change value={row.day} percent={row.dayPercent} money /></td>
        <td className={cx(styles.right, styles.hidePhone)}><Change value={row.gain} percent={row.gainPercent} money /></td>
        {full && <td className={cx(styles.right, styles.hideNarrow)}>
          <span className={styles.alloc}><span className={styles.allocBar}><span className={styles.allocFill} style={{ width: `${row.share * 100}%` }} /></span><span className={styles.num}>{(row.share * 100).toFixed(1)}%</span></span>
        </td>}
      </tr>)}
    </tbody>
  </table>;
}

type OrderFilter = "all" | "working" | "filled" | "canceled";

/** Order status as an Arc badge with a status icon: filled, working or canceled. */
function StatusBadge({ status }: { status: OrderRecord["status"] }) {
  return status === "filled" ? <Badge size="sm" tone="success" icon={<Check size={12} strokeWidth={2} />}>Filled</Badge>
    : status === "working" ? <Badge size="sm" tone="info" icon={<Clock3 size={12} strokeWidth={2} />}>Working</Badge>
      : <Badge size="sm" tone="neutral" icon={<Ban size={12} strokeWidth={2} />}>Canceled</Badge>;
}

/** Working orders under the ticket: what is waiting to fill, with a cancel on each. */
function OpenOrders({ orders, onCancel, onRow, reduced }: { orders: OrderRecord[]; onCancel: (order: OrderRecord) => void; onRow: (ticker: string) => void; reduced: boolean }) {
  const heading = useId();
  return <section className={styles.open} aria-labelledby={heading}>
    <div className={styles.paneHead}>
      <h2 id={heading} className={styles.paneTitle}>Open orders</h2>
      <span className={styles.paneMeta}>{orders.length || "None"}</span>
    </div>
    {orders.length
      ? <ul className={styles.openList}>
        <AnimatePresence initial={false}>
          {orders.map(order => <motion.li key={order.id} className={styles.openItem} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: reduced ? instant : { duration: duration.exit } }} transition={reduced ? instant : { duration: duration.standard }}>
            <button type="button" className={styles.openRow} onClick={() => onRow(order.ticker)} aria-label={`${order.side === "buy" ? "Buy" : "Sell"} ${order.shares} ${order.ticker}, limit ${formatMoney(order.price)}, chart ${order.ticker}`}>
              <TickerMark ticker={order.ticker} size={18} />
              <span className={styles.cellName}>
                <span className={styles.cellTicker}><span className={styles.orderSide} data-side={order.side}>{order.side === "buy" ? "Buy" : "Sell"}</span> {order.shares} {order.ticker}</span>
                <span className={styles.cellCompany}>{order.type === "limit" ? "Limit" : "Market"} at {formatMoney(order.price)}, placed {order.time}</span>
              </span>
            </button>
            <IconAction icon={X} label={`Cancel ${order.side} ${order.shares} ${order.ticker}`} onClick={() => onCancel(order)} />
          </motion.li>)}
        </AnimatePresence>
      </ul>
      : <p className={styles.openEmpty}>Limit orders that have not filled wait here.</p>}
  </section>;
}

function OrdersTable({ orders, onCancel, onRow, reduced }: { orders: OrderRecord[]; onCancel: (order: OrderRecord) => void; onRow: (ticker: string) => void; reduced: boolean }) {
  if (!orders.length) return <p className={styles.empty}>No orders match this filter.</p>;
  return <table className={styles.table}>
    <thead>
      <tr>
        <th scope="col" className={styles.colSymbol}>Order</th>
        <th scope="col" className={cx(styles.hidePhone)}>Type</th>
        <th scope="col" className={styles.right}>Price</th>
        <th scope="col" className={cx(styles.right, styles.hidePhone)}>Total</th>
        <th scope="col" className={cx(styles.right, styles.hideNarrow)}>Time</th>
        <th scope="col" className={styles.right}>Status</th>
        <th scope="col" className={styles.colAction}><span className={styles.srOnly}>Actions</span></th>
      </tr>
    </thead>
    <tbody>
      <AnimatePresence initial={false}>
        {orders.map(order => <motion.tr key={order.id} className={styles.row} data-status={order.status} onClick={() => onRow(order.ticker)}
          initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: reduced ? instant : { duration: duration.exit } }} transition={reduced ? instant : { duration: duration.standard }}>
          <td className={styles.colSymbol}>
            <span className={styles.orderCell}>
              <TickerMark ticker={order.ticker} size={18} />
              <span className={styles.cellName}>
                <span className={styles.cellTicker}><span className={styles.orderSide} data-side={order.side}>{order.side === "buy" ? "Buy" : "Sell"}</span> {order.shares} {order.ticker}</span>
              </span>
            </span>
          </td>
          <td className={cx(styles.muted, styles.hidePhone)}>{order.type === "limit" ? "Limit" : "Market"}</td>
          <td className={cx(styles.right, styles.num)}>{formatPrice(order.price)}</td>
          <td className={cx(styles.right, styles.num, styles.hidePhone)}>{formatMoney(order.price * order.shares)}</td>
          <td className={cx(styles.right, styles.num, styles.muted, styles.hideNarrow)}>{order.time}</td>
          <td className={styles.right}><StatusBadge status={order.status} /></td>
          <td className={styles.colAction}>
            {order.status === "working" && <IconAction icon={X} label={`Cancel ${order.side} ${order.shares} ${order.ticker}`} onClick={event => { event.stopPropagation(); onCancel(order); }} />}
          </td>
        </motion.tr>)}
      </AnimatePresence>
    </tbody>
  </table>;
}

type ActivityFilter = "all" | "trade" | "dividend" | "transfer";

function ActivityList({ items }: { items: ActivityRecord[] }) {
  if (!items.length) return <p className={styles.empty}>Nothing here yet.</p>;
  const groups: { date: string; items: ActivityRecord[] }[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last?.date === item.date) last.items.push(item); else groups.push({ date: item.date, items: [item] });
  }
  return <div className={styles.activity}>
    {groups.map(group => <section key={group.date} className={styles.activityGroup} aria-label={group.date === TODAY_LABEL ? "Today" : group.date}>
      <h3 className={styles.activityDate}>{group.date === TODAY_LABEL ? "Today" : group.date}</h3>
      <ul className={styles.activityItems}>
        {group.items.map(item => <li key={item.id} className={styles.activityItem}>
          <span className={styles.activityKind} data-kind={item.kind}>{item.kind === "trade" ? "Trade" : item.kind === "dividend" ? "Dividend" : item.kind === "interest" ? "Interest" : "Transfer"}</span>
          <span className={styles.cellName}><span className={styles.cellTicker}>{item.title}</span><span className={styles.cellCompany}>{item.detail}</span></span>
          <span className={cx(styles.num, styles.activityAmount)} data-direction={item.amount >= 0 ? "up" : "down"}>{formatSignedMoney(item.amount)}</span>
        </li>)}
      </ul>
    </section>)}
  </div>;
}

/* ================================================================ Portfolio summary */

function Summary({ positions, buyingPower }: { positions: Position[]; buyingPower: number }) {
  const invested = positions.reduce((sum, row) => sum + row.value, 0);
  const total = invested + buyingPower;
  const day = positions.reduce((sum, row) => sum + row.day, 0);
  const gain = positions.reduce((sum, row) => sum + row.gain, 0);
  const basis = positions.reduce((sum, row) => sum + row.cost * row.shares, 0);
  const prevValue = invested - day;
  return <div className={styles.summaryBlock}>
    <dl className={styles.kpis}>
      <div className={styles.kpi}><dt>Account value</dt><dd className={styles.kpiValue}><AnimatedCounter value={total} prefix="$" decimals={2} /></dd></div>
      <div className={styles.kpi}><dt>Today</dt><dd><Change value={day} percent={prevValue ? (day / prevValue) * 100 : 0} money className={styles.kpiDelta} /></dd></div>
      <div className={styles.kpi}><dt>Total return</dt><dd><Change value={gain} percent={basis ? (gain / basis) * 100 : 0} money className={styles.kpiDelta} /></dd></div>
      <div className={styles.kpi}><dt>Buying power</dt><dd className={cx(styles.num, styles.kpiPlain)}>{formatMoney(buyingPower)}</dd></div>
    </dl>
  </div>;
}

/* ================================================================ Position drawer */

function PositionDrawer({ position, onClose, onTrade, onChart, reduced }: { position: Position; onClose: () => void; onTrade: (side: Side) => void; onChart: () => void; reduced: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const bodyRef = useEdgeFade<HTMLDivElement>();
  const heading = useId();
  useEffect(() => { ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true }); }, [position.symbol.ticker]);
  // Two tax lots, split deterministically so the drawer reads like a real cost basis.
  const first = Math.max(1, Math.round(position.shares * .62)), second = position.shares - first;
  const lots = second > 0
    ? [{ date: "Mar 4, 2025", shares: first, cost: round2(position.cost * .94) }, { date: "Aug 19, 2025", shares: second, cost: round2((position.cost * position.shares - position.cost * .94 * first) / second) }]
    : [{ date: "Mar 4, 2025", shares: first, cost: position.cost }];
  return <motion.div ref={ref} className={styles.drawer} role="dialog" aria-modal="false" aria-labelledby={heading}
    initial={reduced ? false : { opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={reduced ? { opacity: 0, transition: instant } : { opacity: 0, x: 12, transition: { duration: duration.exit, ease: [...ease.exit] } }}
    transition={reduced ? instant : spring.smooth} onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
    <div className={styles.drawerHead}>
      <TickerMark ticker={position.symbol.ticker} size={22} />
      <span className={styles.cellName}><h2 id={heading} className={styles.drawerTitle}>{position.symbol.name}</h2><span className={styles.cellCompany}>{position.shares} shares of {position.symbol.ticker}</span></span>
      <Button variant="ghost" size="sm" className={styles.iconAction} onClick={onClose} aria-label="Close position details" data-autofocus=""><X size={16} strokeWidth={1.75} /></Button>
    </div>
    <div ref={bodyRef} className={cx(styles.drawerBody, styles.fade)}>
      <div className={styles.drawerValue}>
        <span className={styles.bigPrice}><AnimatedCounter value={position.value} prefix="$" decimals={2} /></span>
        <Change value={position.gain} percent={position.gainPercent} money className={styles.kpiDelta} />
      </div>
      <dl className={styles.facts}>
        <div><dt>Today</dt><dd><Change value={position.day} percent={position.dayPercent} money /></dd></div>
        <div><dt>Average cost</dt><dd className={styles.num}>{formatMoney(position.cost)}</dd></div>
        <div><dt>Cost basis</dt><dd className={styles.num}>{formatMoney(position.cost * position.shares)}</dd></div>
        <div><dt>Last price</dt><dd className={styles.num}>{formatMoney(position.price)}</dd></div>
        <div><dt>Share of portfolio</dt><dd className={styles.num}>{(position.share * 100).toFixed(1)}%</dd></div>
      </dl>
      <h3 className={styles.drawerSub}>Tax lots</h3>
      <ul className={styles.lots}>
        {lots.map(lot => <li key={lot.date} className={styles.lot}>
          <span className={styles.cellName}><span className={styles.cellTicker}>{lot.shares} shares</span><span className={styles.cellCompany}>Bought {lot.date}, long term</span></span>
          <span className={styles.lotRight}><span className={styles.num}>{formatMoney(lot.cost)}</span><Change value={(position.price - lot.cost) * lot.shares} money /></span>
        </li>)}
      </ul>
    </div>
    <div className={styles.drawerActions}>
      <Button variant="secondary" size="md" onClick={onChart}>View chart</Button>
      <Button variant="secondary" size="md" onClick={() => onTrade("sell")}>Sell</Button>
      <Button size="md" onClick={() => onTrade("buy")}>Buy more</Button>
    </div>
  </motion.div>;
}

/* ================================================================ Terminal */

/** Series are generated on first use and kept, so live ticks keep extending the same bars across range and symbol switches. */
class SeriesStore {
  private map = new Map<string, Candle[]>();
  peek(ticker: string, range: RangeId) { return this.map.get(seriesKey(ticker, range)); }
  get(symbol: MarketSymbol, spec: RangeSpec): Candle[] {
    let series = this.peek(symbol.ticker, spec.id);
    if (!series) {
      series = generateSeries(symbol, spec);
      // Coarser ranges fold in the five minute session so today's bars agree everywhere.
      if (spec.id !== "1D") alignSession(series, this.get(symbol, rangeOf("1D")), spec.minutes);
      this.map.set(seriesKey(symbol.ticker, spec.id), series);
    }
    return series;
  }
}

const pageTitles: Record<MarketTerminalPage, string> = { trade: "Trade", positions: "Positions", orders: "Orders", activity: "Activity" };

export function MarketTerminal({
  symbols = SYMBOLS,
  watchlists: watchlistsProp,
  accounts: accountsProp,
  holdings: holdingsProp,
  buyingPower: buyingPowerProp,
  orders: ordersProp,
  user = { name: "Ava Mitchell", detail: "ava.mitchell@fastmail.com", avatar: avatar("ava-mitchell") },
  defaultTicker,
  defaultRange = "6M",
  defaultPage = "trade",
  defaultAverages = ["ma20", "ma50"],
  live = true,
  tickInterval = 1200,
  onPlaceOrder,
  onCancelOrder,
  className,
}: MarketTerminalProps) {
  const reduced = useReducedFlag();
  const ownSymbols = symbols !== SYMBOLS;
  const [lists, setLists] = useState<Watchlist[]>(() => watchlistsProp ?? (ownSymbols ? [{ id: "watchlist", name: "Watchlist", tickers: symbols.map(item => item.ticker) }] : WATCHLISTS));
  const [accounts, setAccounts] = useState<AccountState[]>(() => {
    const source = accountsProp ?? (holdingsProp || buyingPowerProp !== undefined || ordersProp
      ? [{ id: "account", name: "Individual", holdings: holdingsProp ?? HOLDINGS, buyingPower: buyingPowerProp ?? BUYING_POWER, orders: ordersProp ?? ORDERS }]
      : ACCOUNTS);
    return source.map(account => toState(account, symbols));
  });
  const [accountId, setAccountId] = useState(() => accounts[0]?.id ?? "");
  const [listId, setListId] = useState(() => lists[0]?.id ?? "");
  const [page, setPage] = useState<MarketTerminalPage>(defaultPage);
  const [ticker, setTicker] = useState(defaultTicker ?? lists[0]?.tickers[0] ?? symbols[0]?.ticker ?? "");
  const [rangeId, setRangeId] = useState<RangeId>(defaultRange);
  const [averages, setAverages] = useState<AverageId[]>(defaultAverages);
  const [paused, setPaused] = useState(false);
  const [clock, setClock] = useState(() => sessionClock(0));
  const [signedOut, setSignedOut] = useState(false);
  const [prices, setPrices] = useState<Record<string, number>>(() => Object.fromEntries(symbols.map(symbol => [symbol.ticker, symbol.price])));
  const [side, setSide] = useState<Side>("buy");
  const [orderType, setOrderType] = useState<OrderType>("market");
  const [shares, setShares] = useState(10);
  const [limits, setLimits] = useState<Record<string, number>>({});
  const [orderFilter, setOrderFilter] = useState<OrderFilter>("all");
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [sort, setSortState] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "value", dir: -1 });
  const [drawer, setDrawer] = useState<string | null>(null);
  const drawerReturn = useRef<HTMLElement | null>(null);
  const zoomRef = useRef<{ zoom: (factor: number) => void; reset: () => void } | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const mountedAt = useRef(0);
  useEffect(() => { mountedAt.current = Date.now(); }, []);

  const bySymbol = useMemo(() => new Map(symbols.map(item => [item.ticker, item])), [symbols]);
  const symbol = bySymbol.get(ticker) ?? symbols[0];
  const range = rangeOf(rangeId);
  const price = prices[symbol.ticker] ?? symbol.price;
  const account = accounts.find(item => item.id === accountId) ?? accounts[0];
  const list = lists.find(item => item.id === listId) ?? lists[0];
  const listSymbols = (list?.tickers ?? []).map(item => bySymbol.get(item)).filter((item): item is MarketSymbol => !!item);

  const [store] = useState(() => new SeriesStore());
  const bars = store.get(symbol, range);
  const session = store.get(symbol, rangeOf("1D")).filter(bar => bar.today);

  // Live ticks: a small random walk that leans back toward each symbol's anchor, written into every cached series of that symbol.
  const pricesRef = useRef(prices);
  const tickerRef = useRef(ticker);
  useEffect(() => { pricesRef.current = prices; tickerRef.current = ticker; });
  const streaming = live && !paused && !signedOut;
  useEffect(() => {
    if (!streaming) return;
    const tick = () => {
      if (document.hidden) return;
      const next = { ...pricesRef.current };
      for (const item of symbols) {
        if (item.ticker !== tickerRef.current && Math.random() > .45) continue;
        const current = next[item.ticker] ?? item.price;
        const r = item.vol * .055 * gaussian() - .06 * Math.log(current / item.price);
        const value = Math.max(.01, round2(current * Math.exp(r)));
        if (value === current) continue;
        next[item.ticker] = value;
        const volume = Math.round(item.avgVolume / 78 * .04 * (.5 + Math.random()));
        for (const spec of RANGES) {
          const series = store.peek(item.ticker, spec.id);
          const bar = series?.[series.length - 1];
          if (!bar) continue;
          bar.c = value; bar.h = Math.max(bar.h, value); bar.l = Math.min(bar.l, value); bar.v += volume;
        }
      }
      pricesRef.current = next;
      setPrices(next);
      // Working limit orders fill when the live price crosses them, in every account.
      const time = sessionClock(mountedAt.current);
      setClock(time);
      setAccounts(all => {
        let changed = false;
        const result = all.map(item => {
          const fills = item.orders.filter(order => order.status === "working" && next[order.ticker] !== undefined && (order.side === "buy" ? next[order.ticker] <= order.price : next[order.ticker] >= order.price));
          if (!fills.length) return item;
          changed = true;
          let updated: AccountState = { ...item, orders: item.orders.map(order => fills.some(fill => fill.id === order.id) ? { ...order, status: "filled" as const, time } : order) };
          for (const fill of fills) updated = applyFill(updated, fill);
          return updated;
        });
        return changed ? result : all;
      });
    };
    const timer = window.setInterval(tick, tickInterval);
    return () => window.clearInterval(timer);
  }, [streaming, symbols, tickInterval, store]);

  // A draft limit starts one percent through the market and then holds still while prices tick, until the side or symbol changes.
  const draftLimit = (item: string, nextSide: Side, map: Record<string, number> = prices) => round2((map[item] ?? price) * (nextSide === "buy" ? .99 : 1.01));
  const limit = limits[symbol.ticker] ?? draftLimit(symbol.ticker, side);
  const setLimit = (value: number) => setLimits(map => ({ ...map, [symbol.ticker]: value }));
  const seedLimit = (item: string, nextSide: Side) => setLimits(map => ({ ...map, [item]: draftLimit(item, nextSide, pricesRef.current) }));
  const changeSide = (next: Side) => { setSide(next); seedLimit(symbol.ticker, next); };
  const changeType = (next: OrderType) => { setOrderType(next); if (next === "limit" && limits[symbol.ticker] === undefined) seedLimit(symbol.ticker, side); };
  const selectTicker = (next: string) => { setTicker(next); if (orderType === "limit" && limits[next] === undefined) seedLimit(next, side); };

  const updateAccount = useCallback((id: string, fn: (item: AccountState) => AccountState) => setAccounts(all => all.map(item => item.id === id ? fn(item) : item)), []);
  const submit = async (request: OrderRequest) => {
    const target = account.id;
    await Promise.all([onPlaceOrder?.(request), new Promise(resolve => window.setTimeout(resolve, 650))]);
    const now = pricesRef.current[request.ticker] ?? request.price;
    const marketable = request.type === "market" || (request.side === "buy" ? now <= request.price : now >= request.price);
    // A marketable limit fills at the better of the limit and the live price.
    const fillPrice = request.type === "market" ? now : !marketable ? request.price : request.side === "buy" ? Math.min(request.price, now) : Math.max(request.price, now);
    const record: OrderRecord = { id: `o-${Date.now()}`, side: request.side, type: request.type, ticker: request.ticker, shares: request.shares, price: round2(fillPrice), status: marketable ? "filled" : "working", time: sessionClock(mountedAt.current) };
    updateAccount(target, item => {
      const withOrder = { ...item, orders: [record, ...item.orders] };
      return marketable ? applyFill(withOrder, record) : withOrder;
    });
    return marketable ? `Filled at ${formatMoney(record.price)}` : "Order placed";
  };
  const cancel = (order: OrderRecord) => {
    void onCancelOrder?.(order);
    updateAccount(account.id, item => ({ ...item, orders: item.orders.map(entry => entry.id === order.id ? { ...entry, status: "canceled" } : entry) }));
  };

  // Positions, valued at the live price.
  const positions: Position[] = useMemo(() => {
    const rows = Object.entries(account.holdings).flatMap(([key, lot]) => {
      const item = bySymbol.get(key);
      if (!item || lot.shares <= 0) return [];
      const last = prices[key] ?? item.price;
      const value = last * lot.shares;
      return [{ symbol: item, shares: lot.shares, cost: lot.cost, price: last, value, day: (last - item.prevClose) * lot.shares, dayPercent: (last / item.prevClose - 1) * 100, gain: (last - lot.cost) * lot.shares, gainPercent: (last / lot.cost - 1) * 100, share: 0 }];
    });
    const total = rows.reduce((sum, row) => sum + row.value, 0) + account.buyingPower;
    for (const row of rows) row.share = row.value / total;
    return rows;
  }, [account, bySymbol, prices]);
  const sortedPositions = useMemo(() => [...positions].sort((a, b) => {
    const value = sort.key === "symbol" ? a.symbol.ticker.localeCompare(b.symbol.ticker) : sort.key === "value" ? a.value - b.value : sort.key === "day" ? a.day - b.day : a.gain - b.gain;
    return value * sort.dir;
  }), [positions, sort]);
  const setSort = (key: SortKey) => setSortState(current => current.key === key ? { key, dir: current.dir === 1 ? -1 : 1 } : { key, dir: key === "symbol" ? 1 : -1 });
  const accountValue = positions.reduce((sum, row) => sum + row.value, 0) + account.buyingPower;
  const working = account.orders.filter(order => order.status === "working").length;
  const filteredOrders = orderFilter === "all" ? account.orders : account.orders.filter(order => order.status === orderFilter);
  const filteredActivity = activityFilter === "all" ? account.activity : account.activity.filter(item => activityFilter === "transfer" ? item.kind === "transfer" || item.kind === "interest" : item.kind === activityFilter);
  const held = account.holdings[symbol.ticker]?.shares ?? 0;

  // Navigation: the four pages. A watchlist row in the sidebar charts its symbol on the trade page.
  const navigate = (id: string) => {
    setDrawer(null);
    setPage(id as MarketTerminalPage);
  };
  const chart = (key: string) => { selectTicker(key); if (page !== "trade") navigate("trade"); };
  const addList = () => {
    const n = lists.length + 1;
    const id = `list-${Date.now().toString(36)}`;
    setLists(all => [...all, { id, name: `Watchlist ${n}`, tickers: [] }]);
    setListId(id);
  };
  const inList = !!list?.tickers.includes(symbol.ticker);
  const toggleWatch = () => {
    if (!list) return;
    setLists(all => all.map(item => item.id !== list.id ? item : { ...item, tickers: inList ? item.tickers.filter(entry => entry !== symbol.ticker) : [...item.tickers, symbol.ticker] }));
  };
  const reorder = (tickers: string[]) => { if (list) setLists(all => all.map(item => item.id === list.id ? { ...item, tickers } : item)); };

  // Watchlist keyboard: arrows move between rows; Alt with an arrow moves the focused row.
  const listRef = useRef<HTMLUListElement>(null);
  const onRowKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown") && list) {
      event.preventDefault();
      const current = event.currentTarget.dataset.ticker!;
      const index = list.tickers.indexOf(current), target = clamp(index + (event.key === "ArrowDown" ? 1 : -1), 0, list.tickers.length - 1);
      if (index === target) return;
      const next = [...list.tickers];
      next.splice(index, 1); next.splice(target, 0, current);
      reorder(next);
      requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-ticker="${current}"]`)?.focus());
      return;
    }
    moveFocus(event, "button[data-ticker]", listRef.current);
  };

  const openDrawer = (key: string, element: HTMLElement) => { drawerReturn.current = element.closest("tr")?.querySelector<HTMLElement>("[data-row]") ?? element; setDrawer(key); };
  const closeDrawer = () => { setDrawer(null); requestAnimationFrame(() => drawerReturn.current?.focus({ preventScroll: true })); };
  const tradeFromDrawer = (nextSide: Side) => {
    const row = positions.find(item => item.symbol.ticker === drawer);
    if (!row) return;
    selectTicker(row.symbol.ticker);
    setSide(nextSide);
    seedLimit(row.symbol.ticker, nextSide);
    setShares(nextSide === "sell" ? row.shares : 10);
    setDrawer(null);
    // The ticket sits beside the drawer on wide frames and further down the page on narrow ones: bring it into view, then focus it.
    requestAnimationFrame(() => {
      const ticket = pageRef.current?.querySelector<HTMLElement>("[data-ticket]");
      ticket?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
      ticket?.querySelector<HTMLElement>("[role=radio], button")?.focus({ preventScroll: true });
    });
  };
  const drawerPosition = positions.find(item => item.symbol.ticker === drawer) ?? null;

  const toggleAverage = (id: AverageId) => setAverages(all => all.includes(id) ? all.filter(item => item !== id) : [...all, id]);
  const pageRefFade = useEdgeFade<HTMLDivElement>();
  const shellRef = useRef<ScreenShellContextValue | null>(null);
  const mainFade = useEdgeFade<HTMLDivElement>();
  const openOrders = account.orders.filter(order => order.status === "working");
  const invested = positions.reduce((sum, row) => sum + row.value, 0);
  const dayChange = positions.reduce((sum, row) => sum + row.day, 0);
  const accountIndex = Math.max(0, accounts.findIndex(item => item.id === account.id));

  // The sidebar's one section is the live watchlist: a list switcher and every symbol with its last price, charted on click.
  const watchContent = <div className={styles.watch}>
    <ShellBridge bridgeRef={shellRef} />
    <div className={styles.watchSwitch}>
      <DropdownMenu label={list?.name ?? "Watchlist"} items={[
        ...lists.map(item => ({ label: item.name, icon: item.id === list?.id ? <Check size={16} strokeWidth={1.75} /> : <span className={styles.menuSpacer} />, onSelect: () => setListId(item.id) })),
        { label: "New watchlist", icon: <Plus size={16} strokeWidth={1.75} />, separatorBefore: true, onSelect: addList },
      ]} />
      <span className={styles.watchCount}>{listSymbols.length} {listSymbols.length === 1 ? "symbol" : "symbols"}</span>
    </div>
    {listSymbols.length
      ? <Reorder.Group as="ul" axis="y" values={list.tickers} onReorder={reorder} ref={listRef} className={styles.watchList} aria-label={`${list.name} symbols`}>
        {listSymbols.map(item => <WatchRow key={item.ticker} symbol={item} price={prices[item.ticker] ?? item.price} selected={page === "trade" && item.ticker === symbol.ticker}
          reduced={reduced} onSelect={() => { chart(item.ticker); if (shellRef.current?.compact) shellRef.current.closeSidebar(); }} onKeyDown={onRowKey} />)}
      </Reorder.Group>
      : <div className={styles.emptyList}>
        <p>No symbols in this list yet.</p>
        <Button variant="secondary" size="sm" onClick={toggleWatch}><Plus size={16} strokeWidth={1.75} aria-hidden="true" />Add {symbol.ticker}</Button>
      </div>}
  </div>;

  const sections: ScreenShellSection[] = [{ id: "watchlist", label: "Watchlist", icon: Eye, items: [], content: watchContent }];

  // The footer keeps the account's value in view on every page.
  const sidebarFooter = <button type="button" className={styles.valueLine} onClick={() => navigate("positions")} aria-label={`Account value ${formatMoney(accountValue)}, open positions`}>
    <span className={styles.valueLabel}>Account value</span>
    <span className={styles.valueRow}>
      <span className={styles.valueAmount}><AnimatedCounter value={accountValue} prefix="$" decimals={2} /></span>
      <span className={styles.valueDelta} data-direction={dayChange >= 0 ? "up" : "down"}>{formatPercent(invested - dayChange ? (dayChange / (invested - dayChange)) * 100 : 0)} today</span>
    </span>
  </button>;

  const headerActions = <>
    {page === "trade" && list && <ScreenShellButton variant="ghost" iconOnly icon={inList ? FilledStar : Star} aria-pressed={inList} onClick={toggleWatch}
      aria-label={inList ? `Remove ${symbol.ticker} from ${list.name}` : `Add ${symbol.ticker} to ${list.name}`} title={inList ? `Remove from ${list.name}` : `Add to ${list.name}`} className={styles.starButton} />}
    <ScreenShellButton variant="secondary" icon={streaming ? LiveOn : Pause} onClick={() => setPaused(value => !value)} disabled={!live || signedOut} aria-pressed={!streaming}
      aria-label={streaming ? "Pause live prices" : "Resume live prices"} title={streaming ? "Pause live prices" : "Resume live prices"} className={styles.liveButton}>
      <span className={styles.liveText}>{streaming ? "Live" : "Paused"}</span>
    </ScreenShellButton>
  </>;

  const side_ = <aside className={styles.side} aria-label="Order ticket and open orders">
    <OrderTicket symbol={symbol} price={price} held={held} buyingPower={account.buyingPower} side={side} setSide={changeSide} type={orderType} setType={changeType}
      shares={shares} setShares={setShares} limit={limit} setLimit={setLimit} reduced={reduced} onSubmit={submit} />
    {page !== "orders" && <OpenOrders orders={openOrders} onCancel={cancel} onRow={chart} reduced={reduced} />}
  </aside>;

  const ordersFilter = <SegmentedControl label="Filter orders" value={orderFilter} onValueChange={value => setOrderFilter(value as OrderFilter)}
    options={[{ value: "all", label: "All" }, { value: "working", label: "Working" }, { value: "filled", label: "Filled" }, { value: "canceled", label: "Canceled" }]} />;
  const activityFilterControl = <SegmentedControl label="Filter activity" value={activityFilter} onValueChange={value => setActivityFilter(value as ActivityFilter)}
    options={[{ value: "all", label: "All" }, { value: "trade", label: "Trades" }, { value: "dividend", label: "Dividends" }, { value: "transfer", label: "Cash" }]} />;

  const tradePage = <div className={styles.left}>
    <QuoteHeader symbol={symbol} price={price} session={session} />
    <div className={styles.toolbar}>
      <SegmentedControl label="Time range" value={rangeId} onValueChange={value => setRangeId(value as RangeId)} options={RANGES.map(item => ({ value: item.id, label: item.label }))} />
      <div className={styles.tools}>
        <div className={styles.toggles} role="group" aria-label="Moving averages">
          {AVERAGES.map(average => <button key={average.id} type="button" className={styles.toggle} data-average={average.id} aria-pressed={averages.includes(average.id)} onClick={() => toggleAverage(average.id)}>
            <span className={styles.swatch} aria-hidden="true" />{average.label}
          </button>)}
        </div>
        <div className={styles.zoom} role="group" aria-label="Zoom">
          <IconAction icon={ZoomIn} label="Zoom in" onClick={() => zoomRef.current?.zoom(.7)} />
          <IconAction icon={ZoomOut} label="Zoom out" onClick={() => zoomRef.current?.zoom(1.45)} />
          <IconAction icon={Maximize2} label="Reset view" onClick={() => zoomRef.current?.reset()} />
        </div>
      </div>
    </div>
    <div className={styles.chartWrap}>
      <PriceChart bars={bars} seriesId={seriesKey(symbol.ticker, range.id)} range={range} symbol={symbol} live={price} averages={averages} limit={orderType === "limit" ? limit : null} reduced={reduced} zoomRef={zoomRef} />
    </div>
  </div>;

  const accountPage = <div ref={mainFade} className={cx(styles.left, styles.pageScroll, styles.fade)}>
    <Summary positions={sortedPositions} buyingPower={account.buyingPower} />
    <div className={styles.pageSection}>
      <div className={styles.sectionHead}>
        <h2 className={styles.paneTitle}>{page === "positions" ? `${positions.length} positions` : page === "orders" ? `${account.orders.length} orders` : "Recent activity"}</h2>
        {page === "orders" ? ordersFilter : page === "activity" ? activityFilterControl : <span className={styles.bottomMeta}>Select a position for details</span>}
      </div>
      {page === "positions" && <PositionsTable rows={sortedPositions} selected={drawer ?? undefined} onRow={openDrawer} sort={sort} setSort={setSort} full />}
      {page === "orders" && <OrdersTable orders={filteredOrders} onCancel={cancel} onRow={chart} reduced={reduced} />}
      {page === "activity" && <ActivityList items={filteredActivity} />}
    </div>
  </div>;

  return <div className={cx(styles.root, className)}>
    <div className={styles.fill}>
      <ScreenShell
        aria-label={`${PRODUCT} brokerage`}
        workspace={{
          name: account.name,
          options: accounts.map((item, index) => ({
            id: item.id, name: item.name, detail: item.detail ? `${PRODUCT} ${item.detail.charAt(0).toLowerCase()}${item.detail.slice(1)}` : PRODUCT,
            mark: <ScreenShellMark name={PRODUCT} variant="terrace" tone={accountTones[index % accountTones.length]} />,
          })),
          activeId: account.id,
          mark: <ScreenShellMark name={PRODUCT} variant="terrace" tone={accountTones[accountIndex % accountTones.length]} />,
          onSelect: id => { setAccountId(id); setDrawer(null); },
        }}
        nav={[
          { id: "trade", label: "Trade", icon: ChartCandlestick },
          { id: "positions", label: "Positions", icon: Wallet, count: positions.length },
          { id: "orders", label: "Orders", icon: ListOrdered, count: working || undefined },
          { id: "activity", label: "Activity", icon: History },
        ]}
        sections={sections}
        activeId={page}
        onNavigate={id => navigate(id)}
        account={{
          name: user.name, detail: user.detail, avatar: user.avatar,
          menu: [
            { id: "statements", label: "Statements and activity", icon: FileText, onSelect: () => navigate("activity") },
            { id: "signout", label: "Sign out", icon: LogOut, danger: true, separatorBefore: true, onSelect: () => { setSignedOut(true); setDrawer(null); } },
          ],
        }}
        header={{
          breadcrumbs: [{ id: "account", label: account.name }],
          title: pageTitles[page],
          meta: <span className={styles.clock}>Market open, <span className={styles.num}>{clock}</span> ET</span>,
          actions: headerActions,
        }}
        sidebarFooter={sidebarFooter}
        scroll={false}
        padding="none"
      >
        <div ref={pageRef} className={styles.page}>
          <div ref={pageRefFade} className={cx(styles.layout, styles.fade)} data-page={page}>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div key={page === "trade" ? "trade" : "account"} className={styles.leftSlot}
                initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: reduced ? instant : { duration: duration.exit } }} transition={reduced ? instant : { duration: duration.standard }}>
                {page === "trade" ? tradePage : accountPage}
              </motion.div>
            </AnimatePresence>
            {side_}
          </div>
          <AnimatePresence>
            {drawerPosition && page === "positions" && <PositionDrawer key="drawer" position={drawerPosition} reduced={reduced} onClose={closeDrawer} onTrade={tradeFromDrawer}
              onChart={() => chart(drawerPosition.symbol.ticker)} />}
          </AnimatePresence>
          <AnimatePresence>
            {signedOut && <motion.div key="signed-out" className={styles.signedOut} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: reduced ? instant : { duration: duration.exit } }} transition={reduced ? instant : { duration: duration.standard }}>
              <h2 className={styles.signedTitle}>You are signed out</h2>
              <p className={styles.signedBody}>Prices are paused. Your orders stay as they were.</p>
              <Button size="md" onClick={() => setSignedOut(false)}>Sign in as {user.name}</Button>
            </motion.div>}
          </AnimatePresence>
        </div>
      </ScreenShell>
    </div>
  </div>;
}

export default MarketTerminal;
