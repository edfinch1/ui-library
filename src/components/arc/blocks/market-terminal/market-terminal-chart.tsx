"use client";

/* The market terminal's chart: one canvas engine for candles, volume, averages and the crosshair, plus the watchlist sparkline. */

import { useEffect, useId, useRef, useSyncExternalStore, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { useReducedMotion } from "motion/react";
import { motionTokens } from "../../lib/motion-tokens";
import {
  AVERAGES, RANGES,
  formatPercent, formatPrice, formatVolume, movingAverage, niceStep,
  type AverageId, type Candle, type MarketSymbol, type RangeId, type RangeSpec,
} from "./market-terminal-data";
import styles from "./market-terminal.module.css";

const { spring } = motionTokens;
/** Per-frame easing for the canvas: an exponential approach that never overshoots, timed from the smooth spring. */
const TAU = spring.smooth.visualDuration / 4;
const AXIS_W = 68, AXIS_H = 28, PAD_RIGHT = 3, MIN_SPAN = 12;
/** Below this chart width the OHLC readout sits above the canvas instead of over it (matches the container query in the CSS). */
const READOUT_INLINE = 640;
const COLOR_TOKENS = ["--foreground", "--text-secondary", "--text-muted", "--border", "--border-subtle", "--success", "--danger", "--accent", "--series-1", "--series-3", "--surface"] as const;
type Colors = Record<(typeof COLOR_TOKENS)[number], string>;

const subscribeNothing = () => () => {};
/** Reduced motion, read only after hydration so the server and first client render agree. */
export function useReducedFlag() {
  const hydrated = useSyncExternalStore(subscribeNothing, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}
export const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
export const seriesKey = (ticker: string, range: RangeId) => `${ticker}:${range}`;
export const rangeOf = (id: RangeId) => RANGES.find(range => range.id === id) ?? RANGES[3];

/* ================================================================ Chart engine */

type ReadoutNodes = { date: HTMLElement; o: HTMLElement; h: HTMLElement; l: HTMLElement; c: HTMLElement; change: HTMLElement; volume: HTMLElement; ma20: HTMLElement; ma50: HTMLElement };
type ChartNodes = { last: HTMLElement; crossPrice: HTMLElement; crossTime: HTMLElement; limit: HTMLElement; readout: ReadoutNodes; announce: HTMLElement };

/**
 * Draws candles, volume, averages and the crosshair on one canvas. All per-frame state lives here, outside React: the view window,
 * the price scale, the eased live price and pan momentum. React only hands it data, and a single rAF loop runs while anything moves.
 */
class ChartEngine {
  ctx: CanvasRenderingContext2D | null;
  bars: Candle[] = [];
  averages: Record<AverageId, (number | null)[]> = { ma20: [], ma50: [] };
  show = new Set<AverageId>();
  n = 0; count = 0;
  s = 0; e = 0; ts = 0; te = 0;
  lo = 0; hi = 1; vMax = 1; snapY = true;
  live = 0; shown = 0; prevClose = 0;
  alpha = 1; vel = 0;
  cross: { i: number; y: number | null } | null = null;
  limit: number | null = null;
  w = 0; h = 0; dpr = 1;
  colors: Colors | null = null;
  font = "Inter, sans-serif";
  reduced = false;
  raf = 0; lastT = 0;
  private text = new Map<HTMLElement, string>();
  private readIndex = -2;
  private readPrice = NaN;

  constructor(private canvas: HTMLCanvasElement, private nodes: ChartNodes) {
    this.ctx = canvas.getContext("2d");
  }

  get plotW() { return Math.max(1, this.w - AXIS_W); }
  get span() { return this.e - this.s; }
  get maxEnd() { return this.n + PAD_RIGHT; }
  /** Bars in the default view: the range's count, thinned on narrow plots so candles stay at least five pixels apart. */
  get viewCount() { return this.w ? Math.min(this.count, Math.max(MIN_SPAN, Math.floor(this.plotW / 5))) : this.count; }

  destroy() { cancelAnimationFrame(this.raf); this.raf = 0; }

  resize(w: number, h: number, dpr: number) {
    const first = !this.w;
    this.w = w; this.h = h; this.dpr = dpr;
    if (first && this.n) { this.ts = Math.max(0, this.n - this.viewCount); this.te = this.maxEnd; this.s = this.ts; this.e = this.te; this.snapY = true; }
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.invalidate(true);
  }

  setBars(bars: Candle[], count: number, live: number, prevClose: number, fade: boolean) {
    this.bars = bars; this.n = bars.length; this.count = count;
    this.live = live; this.shown = live; this.prevClose = prevClose;
    this.recompute();
    this.ts = Math.max(0, this.n - this.viewCount); this.te = this.maxEnd;
    this.s = this.ts; this.e = this.te;
    this.snapY = true; this.cross = null; this.vel = 0;
    this.alpha = fade && !this.reduced ? 0 : 1;
    this.readIndex = -2;
    this.invalidate();
  }

  setLive(live: number) {
    this.live = live;
    if (this.reduced) this.shown = live;
    this.recompute();
    this.invalidate();
  }

  recompute() {
    for (const average of AVERAGES) this.averages[average.id] = movingAverage(this.bars, average.period);
  }

  clampTarget() {
    const span = clamp(this.te - this.ts, Math.min(MIN_SPAN, this.maxEnd), this.maxEnd);
    let start = this.ts;
    if (start < 0) start = 0;
    if (start + span > this.maxEnd) start = this.maxEnd - span;
    const moved = start !== this.ts || start + span !== this.te;
    this.ts = start; this.te = start + span;
    return moved;
  }

  /** Scales the target window around a point given as a fraction of the plot width. Returns false at a zoom limit. */
  zoom(factor: number, anchor: number, immediate = false) {
    const span = this.te - this.ts;
    const next = clamp(span * factor, Math.min(MIN_SPAN, this.maxEnd), this.maxEnd);
    if (Math.abs(next - span) < 1e-6) return false;
    const pivot = this.ts + anchor * span;
    this.ts = pivot - anchor * next; this.te = this.ts + next;
    this.clampTarget();
    this.vel = 0;
    if (immediate || this.reduced) { this.s = this.ts; this.e = this.te; }
    this.invalidate();
    return true;
  }

  pan(bars: number, immediate = false) {
    this.ts += bars; this.te += bars;
    this.clampTarget();
    if (immediate || this.reduced) { this.s = this.ts; this.e = this.te; }
    this.invalidate();
  }

  reset() {
    this.ts = Math.max(0, this.n - this.viewCount); this.te = this.maxEnd; this.vel = 0;
    if (this.reduced) { this.s = this.ts; this.e = this.te; }
    this.invalidate();
  }

  indexAt(x: number) { return clamp(Math.floor(this.s + (x / this.plotW) * this.span), 0, this.n - 1); }
  /** Where a bar sits as a fraction of the plot, used as the zoom anchor for buttons and keys. */
  anchorFor(index: number) { return clamp((index + .5 - this.ts) / (this.te - this.ts), 0, 1); }

  setCross(x: number | null, y: number | null = null) {
    this.cross = x === null ? null : { i: this.indexAt(x), y };
    this.invalidate();
  }

  /** Keyboard inspection: steps the crosshair and keeps the bar inside the window. */
  step(delta: number | "first" | "last") {
    const from = this.cross?.i ?? this.n - 1;
    const i = delta === "first" ? 0 : delta === "last" ? this.n - 1 : clamp(from + delta, 0, this.n - 1);
    this.cross = { i, y: null };
    const span = this.te - this.ts;
    if (i < this.ts + 1) this.pan(i - 1 - this.ts);
    else if (i + 1 > this.te - PAD_RIGHT + 1) this.pan(Math.min(this.maxEnd, i + PAD_RIGHT) - this.te);
    else if (span <= 0) this.reset();
    this.invalidate();
    return i;
  }

  invalidate(now = false) {
    if (now) { this.frame(performance.now(), true); return; }
    if (!this.raf) { this.lastT = 0; this.raf = requestAnimationFrame(this.frame); }
  }

  private frame = (t: number, single = false) => {
    if (!single) this.raf = 0;
    const dt = this.lastT ? Math.min(.05, (t - this.lastT) / 1000) : 1 / 60;
    if (!single) this.lastT = t;
    const ease = (tau: number) => this.reduced ? 1 : 1 - Math.exp(-dt / tau);

    // Momentum after a flick, fading like a thrown card.
    if (this.vel) {
      this.ts += this.vel * dt; this.te += this.vel * dt;
      const hit = this.clampTarget();
      this.s = this.ts; this.e = this.te;
      this.vel *= Math.exp(-dt / .32);
      if (hit || Math.abs(this.vel) * (this.plotW / this.span) < 12) this.vel = 0;
    }
    this.s += (this.ts - this.s) * ease(TAU * .6);
    this.e += (this.te - this.e) * ease(TAU * .6);
    this.shown += (this.live - this.shown) * ease(TAU * 1.6);
    this.alpha += (1 - this.alpha) * ease(TAU * .9);

    // The scale follows the visible bars.
    const i0 = clamp(Math.floor(this.s), 0, this.n - 1), i1 = clamp(Math.ceil(this.e), 0, this.n - 1);
    let lo = Infinity, hi = -Infinity, vMax = 0;
    for (let i = i0; i <= i1; i++) {
      const bar = this.bars[i], last = i === this.n - 1;
      lo = Math.min(lo, last ? Math.min(bar.l, this.shown) : bar.l);
      hi = Math.max(hi, last ? Math.max(bar.h, this.shown) : bar.h);
      vMax = Math.max(vMax, bar.v);
    }
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    const pad = Math.max((hi - lo) * .08, hi * .002);
    const tLo = lo - pad, tHi = hi + pad;
    if (this.snapY) { this.lo = tLo; this.hi = tHi; this.vMax = vMax; this.snapY = false; }
    else {
      this.lo += (tLo - this.lo) * ease(TAU); this.hi += (tHi - this.hi) * ease(TAU);
      this.vMax += (vMax - this.vMax) * ease(TAU);
    }

    this.draw();

    const range = this.hi - this.lo;
    const moving = this.vel !== 0 || Math.abs(this.ts - this.s) > 1e-3 || Math.abs(this.te - this.e) > 1e-3 || Math.abs(this.live - this.shown) > .0005 || 1 - this.alpha > .002
      || Math.abs(tLo - this.lo) > range * 1e-4 || Math.abs(tHi - this.hi) > range * 1e-4 || Math.abs(vMax - this.vMax) > vMax * 1e-3;
    if (single) return;
    if (moving) this.raf = requestAnimationFrame(this.frame);
    else {
      this.s = this.ts; this.e = this.te; this.shown = this.live; this.alpha = 1; this.lo = tLo; this.hi = tHi; this.vMax = vMax;
      this.draw();
    }
  };

  private setText(node: HTMLElement, value: string) {
    if (this.text.get(node) === value) return;
    this.text.set(node, value);
    node.textContent = value;
  }

  private draw() {
    const ctx = this.ctx, colors = this.colors;
    if (!ctx || !colors || !this.w || !this.n) return;
    const { w, h, dpr, bars, n } = this;
    const plotW = this.plotW;
    const volBottom = h - AXIS_H, volH = clamp((h - AXIS_H) * .15, 36, 88), volTop = volBottom - volH, priceBottom = volTop - 14, priceTop = w < READOUT_INLINE ? 20 : 56;
    const slot = plotW / this.span;
    const x = (i: number) => (i - this.s + .5) * slot;
    const y = (price: number) => priceBottom - ((price - this.lo) / (this.hi - this.lo)) * (priceBottom - priceTop);
    const i0 = clamp(Math.floor(this.s) - 1, 0, n - 1), i1 = clamp(Math.ceil(this.e) + 1, 0, n - 1);
    const lastBar = bars[n - 1];
    const closeOf = (i: number) => i === n - 1 ? this.shown : bars[i].c;
    const highOf = (i: number) => i === n - 1 ? Math.max(bars[i].h, this.shown) : bars[i].h;
    const lowOf = (i: number) => i === n - 1 ? Math.min(bars[i].l, this.shown) : bars[i].l;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = `400 12px ${this.font}`;
    ctx.textBaseline = "middle";

    // Price grid and axis labels. A label that the live, crosshair or limit tag would cover steps aside.
    const up = this.shown >= this.prevClose;
    const lastY = clamp(y(this.shown), priceTop - 12, priceBottom + 12);
    const tagYs = [lastY];
    if (this.cross) tagYs.push(this.cross.y === null ? y(closeOf(clamp(this.cross.i, 0, n - 1))) : this.cross.y);
    const step = niceStep(this.hi - this.lo, Math.max(3, Math.floor((priceBottom - priceTop) / 64)));
    ctx.fillStyle = colors["--text-muted"];
    ctx.textAlign = "left";
    for (let price = Math.ceil(this.lo / step) * step; price <= this.hi; price += step) {
      const py = Math.round(y(price)) + .5;
      if (py < priceTop - 8 || py > priceBottom + 4) continue;
      ctx.fillStyle = colors["--border-subtle"];
      ctx.fillRect(0, py - .5, plotW, 1);
      if (tagYs.some(tagY => Math.abs(tagY - py) < 16)) continue;
      ctx.fillStyle = colors["--text-muted"];
      ctx.fillText(formatPrice(price), plotW + 12, py);
    }

    // Time labels: day or month starts first, then a steady stride keyed to the bar index so labels hold still while panning.
    const minGap = 76;
    const stride = [1, 2, 3, 4, 6, 12, 24, 48, 96, 192].find(item => item * slot >= minGap) ?? 384;
    const placed: number[] = [];
    const room = (px: number, gap: number) => placed.every(other => Math.abs(other - px) >= gap);
    ctx.textAlign = "center";
    for (const pass of [2, 1]) {
      for (let i = i0; i <= i1; i++) {
        const bar = bars[i];
        const eligible = pass === 2 ? bar.rank === 2 : bar.rank < 2 && i % stride === 0;
        if (!eligible) continue;
        const px = x(i);
        if (px < 24 || px > plotW - 24 || !room(px, pass === 2 ? minGap * .8 : minGap)) continue;
        placed.push(px);
        ctx.fillStyle = colors["--border-subtle"];
        ctx.fillRect(Math.round(px), priceTop - 8, 1, volBottom - priceTop + 8);
        ctx.fillStyle = pass === 2 ? colors["--text-secondary"] : colors["--text-muted"];
        ctx.fillText(bar.tick, px, volBottom + AXIS_H / 2 + 1);
      }
    }
    ctx.fillStyle = colors["--border"];
    ctx.fillRect(0, volBottom, plotW, 1);
    ctx.fillRect(plotW, priceTop - 8, 1, volBottom - priceTop + 8);

    // Hovered column.
    const cross = this.cross ? { i: clamp(this.cross.i, 0, n - 1), y: this.cross.y } : null;
    if (cross) {
      ctx.globalAlpha = .06;
      ctx.fillStyle = colors["--foreground"];
      ctx.fillRect(x(cross.i) - slot / 2, priceTop - 8, slot, volBottom - priceTop + 8);
      ctx.globalAlpha = 1;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotW, h);
    ctx.clip();
    ctx.globalAlpha = this.alpha;

    // Volume.
    const body = Math.max(1, Math.min(slot * .66, 16));
    ctx.globalAlpha = this.alpha * .34;
    for (let i = i0; i <= i1; i++) {
      const bh = Math.max(1, (bars[i].v / Math.max(1, this.vMax)) * (volH - 4));
      ctx.fillStyle = closeOf(i) >= bars[i].o ? colors["--success"] : colors["--danger"];
      ctx.fillRect(Math.round(x(i) - body / 2), volBottom - bh, Math.max(1, Math.round(body)), bh);
    }
    ctx.globalAlpha = this.alpha;

    // Moving averages.
    for (const average of AVERAGES) {
      if (!this.show.has(average.id)) continue;
      const values = this.averages[average.id];
      ctx.beginPath();
      let open = false;
      for (let i = i0; i <= i1; i++) {
        let value = values[i];
        if (value === null) { open = false; continue; }
        if (i === n - 1) value += (this.shown - lastBar.c) / average.period;
        if (open) ctx.lineTo(x(i), y(value)); else { ctx.moveTo(x(i), y(value)); open = true; }
      }
      ctx.lineWidth = 1.5;
      ctx.lineJoin = "round";
      ctx.strokeStyle = average.id === "ma20" ? colors["--series-1"] : colors["--series-3"];
      ctx.stroke();
    }

    // Candles: a one pixel wick and a body at least one pixel tall, snapped to device pixels.
    for (let i = i0; i <= i1; i++) {
      const o = bars[i].o, c = closeOf(i);
      ctx.fillStyle = c >= o ? colors["--success"] : colors["--danger"];
      const cx = Math.round(x(i));
      const top = y(highOf(i)), bottom = y(lowOf(i));
      ctx.fillRect(cx - (body > 3 ? .5 : 0), top, 1, Math.max(1, bottom - top));
      if (body > 1.5) {
        const by = Math.min(y(o), y(c)), bh = Math.max(1, Math.abs(y(o) - y(c)));
        const bw = Math.max(2, Math.round(body));
        ctx.fillRect(cx - Math.floor(bw / 2), by, bw, bh);
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // Live price line.
    ctx.setLineDash([2, 3]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = up ? colors["--success"] : colors["--danger"];
    ctx.globalAlpha = .7;
    ctx.beginPath(); ctx.moveTo(0, Math.round(lastY) + .5); ctx.lineTo(plotW, Math.round(lastY) + .5); ctx.stroke();
    ctx.globalAlpha = 1;
    this.nodes.last.style.transform = `translate3d(0, ${lastY}px, 0)`;
    this.nodes.last.dataset.direction = up ? "up" : "down";
    this.setText(this.nodes.last, formatPrice(this.shown));

    // Draft limit price.
    if (this.limit !== null) {
      const ly = clamp(y(this.limit), priceTop - 12, priceBottom + 12);
      ctx.strokeStyle = colors["--accent"];
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(0, Math.round(ly) + .5); ctx.lineTo(plotW, Math.round(ly) + .5); ctx.stroke();
      this.nodes.limit.style.transform = `translate3d(0, ${ly}px, 0)`;
      this.nodes.limit.dataset.visible = "";
      this.setText(this.nodes.limit, `Limit ${formatPrice(this.limit)}`);
    } else delete this.nodes.limit.dataset.visible;
    ctx.setLineDash([]);

    // Crosshair.
    if (cross) {
      const cx = Math.round(x(cross.i)) + .5;
      const cy = cross.y === null ? y(closeOf(cross.i)) : clamp(cross.y, priceTop, volBottom);
      ctx.strokeStyle = colors["--text-muted"];
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(cx, priceTop - 8); ctx.lineTo(cx, volBottom); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, Math.round(cy) + .5); ctx.lineTo(plotW, Math.round(cy) + .5); ctx.stroke();
      ctx.setLineDash([]);
      const price = this.lo + ((priceBottom - cy) / (priceBottom - priceTop)) * (this.hi - this.lo);
      this.nodes.crossPrice.style.transform = `translate3d(0, ${cy}px, 0)`;
      this.setText(this.nodes.crossPrice, cy <= priceBottom + 6 ? formatPrice(price) : formatVolume(((volBottom - cy) / volH) * this.vMax));
      this.nodes.crossPrice.dataset.visible = "";
      const tx = clamp(cx, 60, plotW - 60);
      this.nodes.crossTime.style.transform = `translate3d(${tx}px, 0, 0) translateX(-50%)`;
      this.setText(this.nodes.crossTime, bars[cross.i].label);
      this.nodes.crossTime.dataset.visible = "";
    } else {
      delete this.nodes.crossPrice.dataset.visible;
      delete this.nodes.crossTime.dataset.visible;
    }

    this.readout(cross ? cross.i : n - 1);
  }

  /** Writes the OHLC readout straight into its spans, only when the bar or the live price it shows has changed. */
  private readout(i: number) {
    const live = i === this.n - 1;
    if (i === this.readIndex && (!live || this.readPrice === this.shown)) return;
    this.readIndex = i; this.readPrice = this.shown;
    const bar = this.bars[i], r = this.nodes.readout;
    const c = live ? this.shown : bar.c, h = live ? Math.max(bar.h, c) : bar.h, l = live ? Math.min(bar.l, c) : bar.l;
    const base = i > 0 ? this.bars[i - 1].c : bar.o;
    const change = ((c - base) / base) * 100;
    this.setText(r.date, bar.label);
    this.setText(r.o, formatPrice(bar.o));
    this.setText(r.h, formatPrice(h));
    this.setText(r.l, formatPrice(l));
    this.setText(r.c, formatPrice(c));
    this.setText(r.change, formatPercent(change));
    r.change.dataset.direction = change >= 0 ? "up" : "down";
    this.setText(r.volume, formatVolume(bar.v));
    for (const average of AVERAGES) {
      const value = this.averages[average.id][i];
      const adjusted = value === null ? null : live ? value + (this.shown - bar.c) / average.period : value;
      this.setText(r[average.id], adjusted === null ? "n/a" : formatPrice(adjusted));
    }
  }

  /** A sentence for screen readers, spoken when the keyboard moves the crosshair. */
  describe(i: number) {
    const bar = this.bars[i];
    const live = i === this.n - 1;
    const c = live ? this.live : bar.c;
    const base = i > 0 ? this.bars[i - 1].c : bar.o;
    const change = ((c - base) / base) * 100;
    return `${bar.label}${live ? ", live" : ""}. Open ${formatPrice(bar.o)}, high ${formatPrice(Math.max(bar.h, c))}, low ${formatPrice(Math.min(bar.l, c))}, close ${formatPrice(c)}, ${change >= 0 ? "up" : "down"} ${Math.abs(change).toFixed(2)} percent. Volume ${formatVolume(bar.v)}.`;
  }
}

/* ================================================================ Chart */

interface PriceChartProps {
  bars: Candle[];
  seriesId: string;
  range: RangeSpec;
  symbol: MarketSymbol;
  live: number;
  averages: AverageId[];
  limit: number | null;
  reduced: boolean;
  zoomRef: RefObject<{ zoom: (factor: number) => void; reset: () => void } | null>;
}

export function PriceChart({ bars, seriesId, range, symbol, live, averages, limit, reduced, zoomRef }: PriceChartProps) {
  const surface = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const last = useRef<HTMLSpanElement>(null), crossPrice = useRef<HTMLSpanElement>(null), crossTime = useRef<HTMLSpanElement>(null), limitTag = useRef<HTMLSpanElement>(null);
  const announce = useRef<HTMLSpanElement>(null);
  const readoutRef = useRef<HTMLDivElement>(null);
  const engine = useRef<ChartEngine | null>(null);
  const firstData = useRef(true);
  const descriptionId = useId();

  // Create the engine once; colors follow the theme and accent through a probe element that resolves each token.
  useEffect(() => {
    const node = canvas.current, box = surface.current, probeNode = probe.current, readoutNode = readoutRef.current;
    if (!node || !box || !probeNode || !readoutNode) return;
    const cell = (key: keyof ReadoutNodes) => readoutNode.querySelector<HTMLElement>(`[data-read="${key}"]`)!;
    const nodes: ChartNodes = {
      last: last.current!, crossPrice: crossPrice.current!, crossTime: crossTime.current!, limit: limitTag.current!, announce: announce.current!,
      readout: { date: cell("date"), o: cell("o"), h: cell("h"), l: cell("l"), c: cell("c"), change: cell("change"), volume: cell("volume"), ma20: cell("ma20"), ma50: cell("ma50") },
    };
    const chart = new ChartEngine(node, nodes);
    engine.current = chart;
    const readColors = () => {
      const colors = {} as Colors;
      for (const token of COLOR_TOKENS) { probeNode.style.color = `var(${token})`; colors[token] = getComputedStyle(probeNode).color; }
      chart.colors = colors;
      chart.font = getComputedStyle(box).fontFamily || chart.font;
      chart.invalidate();
    };
    readColors();
    const themeObserver = new MutationObserver(readColors);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-accent", "class", "style"] });
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", readColors);
    const sizeObserver = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      chart.resize(width, height, Math.min(2, window.devicePixelRatio || 1));
    });
    sizeObserver.observe(box);
    return () => { themeObserver.disconnect(); scheme.removeEventListener("change", readColors); sizeObserver.disconnect(); chart.destroy(); engine.current = null; };
  }, []);

  useEffect(() => { if (engine.current) engine.current.reduced = reduced; }, [reduced]);
  // New symbol or range: swap the data and fade the candles in on a fresh scale.
  useEffect(() => {
    const chart = engine.current;
    if (!chart) return;
    chart.setBars(bars, range.count, live, symbol.prevClose, !firstData.current);
    firstData.current = false;
    // Live price changes arrive through the next effect; only a series change resets the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesId]);
  useEffect(() => { engine.current?.setLive(live); }, [live]);
  useEffect(() => { const chart = engine.current; if (!chart) return; chart.show = new Set(averages); chart.invalidate(); }, [averages]);
  useEffect(() => { const chart = engine.current; if (!chart) return; chart.limit = limit; chart.invalidate(); }, [limit]);

  // Toolbar zoom buttons act through this handle.
  useEffect(() => {
    zoomRef.current = {
      zoom: factor => { const chart = engine.current; if (chart) chart.zoom(factor, chart.anchorFor(chart.cross?.i ?? chart.n - 1)); },
      reset: () => engine.current?.reset(),
    };
    return () => { zoomRef.current = null; };
  }, [zoomRef]);

  // Wheel zooms around the pointer and sideways scroll pans. At a zoom limit the page scrolls instead of getting stuck.
  useEffect(() => {
    const box = surface.current;
    if (!box) return;
    const onWheel = (event: WheelEvent) => {
      const chart = engine.current;
      if (!chart) return;
      const rect = box.getBoundingClientRect();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
      const dx = event.deltaX * unit, dy = event.deltaY * unit;
      if (!event.ctrlKey && Math.abs(dx) > Math.abs(dy)) {
        event.preventDefault();
        chart.pan(dx / (chart.plotW / (chart.te - chart.ts)));
        return;
      }
      const anchor = clamp((event.clientX - rect.left) / chart.plotW, 0, 1);
      const factor = Math.exp(dy * (event.ctrlKey ? .012 : .0022));
      if (chart.zoom(factor, anchor)) event.preventDefault();
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  }, []);

  // Pointer: mouse hovers to inspect and drags to pan; touch drags to pan, taps to inspect, and pinches to zoom.
  const gesture = useRef<{ pointers: Map<number, { x: number; y: number }>; startX: number; startY: number; moved: boolean; pinch: { distance: number; span: number; pivot: number } | null; samples: { t: number; x: number }[] }>({ pointers: new Map(), startX: 0, startY: 0, moved: false, pinch: null, samples: [] });
  const local = (event: ReactPointerEvent) => { const rect = surface.current!.getBoundingClientRect(); return { x: event.clientX - rect.left, y: event.clientY - rect.top }; };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const chart = engine.current, g = gesture.current;
    if (!chart || (event.pointerType === "mouse" && event.button !== 0)) return;
    const point = local(event);
    g.pointers.set(event.pointerId, point);
    event.currentTarget.setPointerCapture(event.pointerId);
    chart.vel = 0;
    if (g.pointers.size === 1) { g.startX = point.x; g.startY = point.y; g.moved = false; g.samples = [{ t: event.timeStamp, x: point.x }]; }
    if (g.pointers.size === 2) {
      const [a, b] = [...g.pointers.values()];
      const mid = (a.x + b.x) / 2;
      g.pinch = { distance: Math.max(24, Math.abs(a.x - b.x)), span: chart.te - chart.ts, pivot: chart.ts + (mid / chart.plotW) * (chart.te - chart.ts) };
      g.moved = true;
      chart.setCross(null);
    }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const chart = engine.current, g = gesture.current;
    if (!chart) return;
    const point = local(event);
    if (!g.pointers.has(event.pointerId)) {
      if (event.pointerType === "mouse") chart.setCross(point.x < chart.plotW ? point.x : null, point.y);
      return;
    }
    const previous = g.pointers.get(event.pointerId)!;
    g.pointers.set(event.pointerId, point);
    if (g.pinch && g.pointers.size >= 2) {
      const [a, b] = [...g.pointers.values()];
      const mid = (a.x + b.x) / 2, distance = Math.max(24, Math.abs(a.x - b.x));
      const span = clamp(g.pinch.span * (g.pinch.distance / distance), Math.min(MIN_SPAN, chart.maxEnd), chart.maxEnd);
      chart.ts = g.pinch.pivot - (mid / chart.plotW) * span; chart.te = chart.ts + span;
      chart.clampTarget(); chart.s = chart.ts; chart.e = chart.te;
      chart.invalidate();
      return;
    }
    if (!g.moved && Math.abs(point.x - g.startX) < 6 && Math.abs(point.y - g.startY) < 6) return;
    if (!g.moved) { g.moved = true; if (event.pointerType !== "mouse") chart.setCross(null); }
    chart.pan(-(point.x - previous.x) / (chart.plotW / (chart.te - chart.ts)), true);
    if (event.pointerType === "mouse") chart.setCross(point.x < chart.plotW ? point.x : null, point.y);
    g.samples.push({ t: event.timeStamp, x: point.x });
    if (g.samples.length > 6) g.samples.shift();
  };
  const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const chart = engine.current, g = gesture.current;
    if (!chart || !g.pointers.has(event.pointerId)) return;
    const point = local(event);
    g.pointers.delete(event.pointerId);
    if (g.pointers.size === 1) { g.pinch = null; const rest = [...g.pointers.values()][0]; g.samples = [{ t: event.timeStamp, x: rest.x }]; return; }
    if (g.pointers.size > 0) return;
    g.pinch = null;
    if (event.type === "pointercancel") return;
    if (!g.moved) {
      if (event.pointerType !== "mouse") chart.setCross(chart.cross && chart.cross.i === chart.indexAt(point.x) ? null : point.x < chart.plotW ? point.x : null, point.y);
      return;
    }
    // Flick: carry the recent velocity forward, in bars per second.
    const first = g.samples[0], lastSample = g.samples[g.samples.length - 1];
    const elapsed = (lastSample.t - first.t) / 1000;
    if (!reduced && elapsed > 0 && event.timeStamp - lastSample.t < 80) {
      const pxPerSecond = (lastSample.x - first.x) / elapsed;
      chart.vel = -pxPerSecond / (chart.plotW / (chart.te - chart.ts));
      chart.invalidate();
    }
  };

  // Keyboard: arrows inspect bar by bar, plus and minus zoom, 0 resets, Escape clears.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const chart = engine.current;
    if (!chart) return;
    const key = event.key;
    let index: number | null = null;
    if (key === "ArrowLeft" || key === "ArrowRight") index = chart.step((key === "ArrowLeft" ? -1 : 1) * (event.shiftKey ? 10 : 1));
    else if (key === "Home") index = chart.step("first");
    else if (key === "End") index = chart.step("last");
    else if (key === "+" || key === "=") chart.zoom(.8, chart.anchorFor(chart.cross?.i ?? chart.n - 1));
    else if (key === "-" || key === "_") chart.zoom(1.25, chart.anchorFor(chart.cross?.i ?? chart.n - 1));
    else if (key === "0") chart.reset();
    else if (key === "Escape" && chart.cross) chart.setCross(null);
    else return;
    event.preventDefault();
    if (index !== null && announce.current) announce.current.textContent = chart.describe(index);
  };
  const onFocus = () => { const chart = engine.current; if (chart && !chart.cross && !gesture.current.pointers.size) chart.step("last"); };
  const onBlur = () => engine.current?.setCross(null);

  const lastBar = bars[bars.length - 1];
  const change = live - (bars.length > 1 ? bars[bars.length - 2].c : lastBar.o);
  return <div className={styles.chart}>
    <span ref={probe} className={styles.probe} aria-hidden="true" />
    <div ref={readoutRef} className={styles.readout} aria-hidden="true">
      <span data-read="date" className={styles.readDate}>{lastBar.label}</span>
      <span className={styles.readGroup}>
        <span className={styles.readItem}><span className={styles.readKey}>O</span><span data-read="o">{formatPrice(lastBar.o)}</span></span>
        <span className={styles.readItem}><span className={styles.readKey}>H</span><span data-read="h">{formatPrice(Math.max(lastBar.h, live))}</span></span>
        <span className={styles.readItem}><span className={styles.readKey}>L</span><span data-read="l">{formatPrice(Math.min(lastBar.l, live))}</span></span>
        <span className={styles.readItem}><span className={styles.readKey}>C</span><span data-read="c">{formatPrice(live)}</span></span>
        <span data-read="change" className={styles.readChange} data-direction={change >= 0 ? "up" : "down"}>{formatPercent((change / (live - change)) * 100)}</span>
      </span>
      <span className={styles.readGroup}>
        <span className={styles.readItem}><span className={styles.readKey}>Vol</span><span data-read="volume">{formatVolume(lastBar.v)}</span></span>
        {AVERAGES.map(average => <span key={average.id} className={styles.readItem} data-average={average.id} data-hidden={averages.includes(average.id) ? undefined : ""}>
          <span className={styles.readKey}>{average.label}</span><span data-read={average.id}>n/a</span>
        </span>)}
      </span>
    </div>
    <div
      ref={surface}
      className={styles.surface}
      tabIndex={0}
      role="img"
      aria-roledescription="interactive chart"
      aria-label={`${symbol.ticker} ${range.label} chart, ${range.interval} candles`}
      aria-describedby={descriptionId}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onPointerLeave={event => { if (event.pointerType === "mouse" && !gesture.current.pointers.size) engine.current?.setCross(null); }}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <canvas ref={canvas} className={styles.canvas} aria-hidden="true" />
      <span ref={last} className={styles.lastTag} aria-hidden="true">{formatPrice(live)}</span>
      <span ref={limitTag} className={styles.limitTag} aria-hidden="true" />
      <span ref={crossPrice} className={styles.crossPrice} aria-hidden="true" />
      <span ref={crossTime} className={styles.crossTime} aria-hidden="true" />
    </div>
    <span id={descriptionId} className={styles.srOnly}>Use left and right arrows to inspect candles, shift to move ten, plus and minus to zoom, and 0 to reset the view.</span>
    <span ref={announce} className={styles.srOnly} aria-live="polite" />
  </div>;
}
