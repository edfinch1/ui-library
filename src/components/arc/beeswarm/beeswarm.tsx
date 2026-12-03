"use client";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent, type Ref } from "react";
import { AnimatePresence, motion, useInView, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { motionTokens } from "../lib/motion-tokens";
import styles from "./beeswarm.module.css";

export interface BeeswarmMetric {
  /** Key into each datum's values. */
  key: string;
  /** Name on the axis, in the tooltip, and in the data table, such as "MRR". */
  label: string;
  /** Log spreads values that span several orders of magnitude, such as revenue. */
  scale?: "linear" | "log";
  /** Formats values in the tooltip, table, and summary. */
  format?: (value: number) => string;
  /** Formats axis ticks. Defaults to format, then a compact number. */
  formatTick?: (value: number) => string;
}

export interface BeeswarmCategory {
  /** Matches each datum's category. Colors follow the category, never its rank. */
  key: string;
  label: string;
  /** Any CSS color. Defaults to the chart series in order, the first in the accent. */
  color?: string;
}

export interface BeeswarmDatum {
  /** Stable identity. A dot keeps its identity across metrics and groupings, so it flows to its new place. */
  id: string;
  /** Name in the tooltip and the data table. */
  label: string;
  /** Category key, which sets the dot's color and legend entry. */
  category: string;
  /** One value per metric key. */
  values: Record<string, number>;
  /** Attributes the swarm can be split into rows by, such as { region: "Europe" }. */
  groups?: Record<string, string>;
}

/** Use a beeswarm to show every item in a distribution at once, when individual outliers and clusters matter as much as the overall shape. */
export interface BeeswarmProps {
  data: BeeswarmDatum[];
  metrics: BeeswarmMetric[];
  /** Key of the metric on the x axis. Changing it re-sorts the swarm. */
  metric: string;
  categories: BeeswarmCategory[];
  /** Attribute key to split the swarm into rows, or null for one swarm. */
  groupBy?: string | null;
  /** Row order for each attribute. Unlisted values follow in order of appearance. */
  groupOrder?: Record<string, string[]>;
  /** What the dots are, such as "Customers by MRR". Names the chart for assistive technology. */
  label: string;
  /** Controlled selection as [low, high] in metric units, or null. */
  brush?: [number, number] | null;
  defaultBrush?: [number, number] | null;
  /** Called while a range is brushed, and with null when it clears. */
  onBrushChange?: (range: [number, number] | null, selected: BeeswarmDatum[]) => void;
  /** Controlled hidden category keys. */
  hiddenCategories?: string[];
  defaultHiddenCategories?: string[];
  onHiddenCategoriesChange?: (hidden: string[]) => void;
  /** The line above the plot. Receives the brushed items, or every shown item when nothing is brushed. */
  summarize?: (items: BeeswarmDatum[], brushed: boolean) => string;
  /** Plot height in pixels, shared by the rows. */
  height?: number;
  emptyLabel?: string;
  ref?: Ref<HTMLElement>;
  className?: string;
}

type Body = { x: number; y: number; s: number; vx: number; vy: number; vs: number; tx: number; ty: number; ts: number; at: number };
type Row = { key: string; label: string; top: number; bottom: number; center: number; count: number };
type Scale = { x: (value: number) => number; invert: (px: number) => number; ticks: number[] };
type Drag = { mode: "new" | "pan"; x0: number; from: [number, number] | null; anchor: number; moved: boolean };

const { spring, duration, ease, blur } = motionTokens;
const physical = ({ visualDuration, bounce }: { visualDuration: number; bounce: number }, restDelta = .01) => { const root = (2 * Math.PI) / (visualDuration * 1.2); return { type: "spring" as const, stiffness: root * root, damping: 2 * (1 - bounce) * root, restDelta, restSpeed: restDelta * 2 }; };
const glide = physical(spring.snappy);
const follow = { stiffness: glide.stiffness, damping: glide.damping, restDelta: .01 };
/** Every dot runs its own spring with a little life, released left to right so a re-sort reads as one sweeping wave. */
const K = 190, C = 2 * Math.sqrt(K) * .82, SWEEP = .3;
/** Categories take the chart series in order (the first in the accent). Past four they fall back to neutral steps. */
const SHADES = [46, 30];
const colorOf = (category: BeeswarmCategory | undefined, index: number) => category?.color ?? (index >= 0 && index < 4 ? `var(--series-${index + 1})` : `color-mix(in oklab, var(--foreground) ${SHADES[Math.max(0, index) % SHADES.length]}%, var(--surface))`);
const AXIS = 28, ROW_LABEL = 22, GAP = 12, HIT = 24;
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** A log axis on 1, 2, 5 steps, or a linear one on clean steps from zero, spanning the values with a little air. */
function makeScale(values: number[], type: "linear" | "log", left: number, right: number): Scale {
  const span = Math.max(1, right - left);
  if (type === "log") {
    const positive = values.filter(value => value > 0);
    const low = positive.length ? Math.min(...positive) : 1, high = positive.length ? Math.max(...positive, low * 10) : 10;
    const steps = [1, 2, 5];
    const down = (value: number) => { const e = Math.floor(Math.log10(value)); for (const step of [...steps].reverse()) if (step * 10 ** e <= value) return step * 10 ** e; return 10 ** e; };
    const up = (value: number) => { const e = Math.floor(Math.log10(value)); for (const step of [...steps, 10]) if (step * 10 ** e >= value) return step * 10 ** e; return 10 ** (e + 1); };
    const lo = Math.log10(down(low)), hi = Math.log10(up(high));
    const x = (value: number) => left + ((Math.log10(Math.max(value, 1e-9)) - lo) / (hi - lo || 1)) * span;
    const invert = (px: number) => 10 ** (lo + ((px - left) / span) * (hi - lo));
    const decades = hi - lo, ticks: number[] = [];
    for (let e = Math.floor(lo); e <= Math.ceil(hi); e++) for (const step of decades <= 2.2 ? steps : [1]) { const value = step * 10 ** e; if (Math.log10(value) >= lo - 1e-9 && Math.log10(value) <= hi + 1e-9) ticks.push(value); }
    return { x, invert, ticks };
  }
  const high = Math.max(...values, 1), magnitude = 10 ** Math.floor(Math.log10(high / 5));
  let step = magnitude, top = high;
  for (const factor of [1, 2, 2.5, 5, 10]) { step = factor * magnitude; top = Math.ceil(high / step) * step; if (top / step <= 6) break; }
  const x = (value: number) => left + (value / top) * span;
  const invert = (px: number) => ((px - left) / span) * top;
  return { x, invert, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, index) => Number((index * step).toPrecision(12))) };
}

/** Places each dot, in x order, at the free height nearest its row's centre line. Neighbours closer than a diameter rule out a band of heights. */
function swarm(xs: { id: string; x: number }[], r: number) {
  const d = 2 * r + 1, placed: { x: number; y: number }[] = [], out = new Map<string, number>();
  let start = 0, extent = 0;
  for (const item of [...xs].sort((a, b) => a.x - b.x)) {
    while (start < placed.length && placed[start].x < item.x - d) start++;
    const blocked: [number, number][] = [];
    for (let at = start; at < placed.length; at++) { const dx = item.x - placed[at].x, reach = Math.sqrt(Math.max(0, d * d - dx * dx)); blocked.push([placed[at].y - reach, placed[at].y + reach]); }
    const candidates = [0, ...blocked.flatMap(([low, high]) => [low - .001, high + .001])].sort((a, b) => Math.abs(a) - Math.abs(b));
    const y = candidates.find(value => blocked.every(([low, high]) => value <= low || value >= high)) ?? 0;
    placed.push({ x: item.x, y });
    out.set(item.id, y);
    extent = Math.max(extent, Math.abs(y));
  }
  return { offsets: out, extent };
}

const subscribeNothing = () => () => {};
function useReducedMotionSafe() {
  const hydrated = useSyncExternalStore(subscribeNothing, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}

export function Beeswarm({ data, metrics, metric, categories, groupBy = null, groupOrder, label, brush, defaultBrush = null, onBrushChange, hiddenCategories, defaultHiddenCategories, onHiddenCategoriesChange, summarize, height = 340, emptyLabel = "Nothing to show", ref, className }: BeeswarmProps) {
  const reduced = useReducedMotionSafe();
  const figure = useRef<HTMLElement>(null);
  const plot = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const circles = useRef(new Map<string, SVGCircleElement>());
  const bodies = useRef(new Map<string, Body>());
  useImperativeHandle(ref, () => figure.current as HTMLElement);
  const inView = useInView(figure, { once: true, amount: .25 });
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = plot.current;
    if (!node) return;
    setWidth(node.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(node.clientWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const [ownHidden, setOwnHidden] = useState<string[]>(defaultHiddenCategories ?? []);
  const hidden = hiddenCategories ?? ownHidden;
  const toggle = (key: string) => {
    const next = hidden.includes(key) ? hidden.filter(item => item !== key) : [...hidden, key];
    if (hiddenCategories === undefined) setOwnHidden(next);
    onHiddenCategoriesChange?.(next);
  };
  const [ownBrush, setOwnBrush] = useState<[number, number] | null>(defaultBrush);
  const range = brush !== undefined ? brush : ownBrush;
  const current = metrics.find(item => item.key === metric) ?? metrics[0];
  const shown = useMemo(() => data.filter(item => !hidden.includes(item.category) && Number.isFinite(item.values[current?.key ?? ""])), [data, hidden, current]);
  const setRange = (next: [number, number] | null) => {
    if (brush === undefined) setOwnBrush(next);
    onBrushChange?.(next, next ? shown.filter(item => { const value = item.values[current.key]; return value >= next[0] && value <= next[1]; }) : []);
  };
  // A new metric speaks in other units, so its brush lets go.
  const [seenMetric, setSeenMetric] = useState(metric);
  if (seenMetric !== metric) { setSeenMetric(metric); if (brush === undefined) setOwnBrush(null); }
  const onBrush = useRef(onBrushChange);
  useLayoutEffect(() => { onBrush.current = onBrushChange; });
  const metricMounted = useRef(false);
  useEffect(() => { if (metricMounted.current && brush) onBrush.current?.(null, []); metricMounted.current = true; }, [metric]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rows, the scale, and every dot's resting place. Radius shrinks until the densest row fits its band.
  const layout = useMemo(() => {
    if (!width || !current) return null;
    const rowKeys: string[] = [];
    if (groupBy) {
      for (const key of groupOrder?.[groupBy] ?? []) if (data.some(item => item.groups?.[groupBy] === key)) rowKeys.push(key);
      for (const item of data) { const key = item.groups?.[groupBy]; if (key && !rowKeys.includes(key)) rowKeys.push(key); }
    }
    if (!rowKeys.length) rowKeys.push("");
    const plotH = height - AXIS;
    const band = plotH / rowKeys.length;
    let r = clamp(width / 128, 2.4, 4.6);
    const scale = makeScale(data.map(item => item.values[current.key]).filter(Number.isFinite), current.scale ?? "linear", 8, width - 8);
    const members = rowKeys.map(key => shown.filter(item => !groupBy || item.groups?.[groupBy] === key));
    let placed = members.map(list => swarm(list.map(item => ({ id: item.id, x: scale.x(item.values[current.key]) })), r));
    const room = (band - (groupBy ? ROW_LABEL : 8)) / 2 - 2;
    for (let tries = 0; tries < 8 && placed.some(result => result.extent + r > room); tries++) { r = Math.max(1.4, r * .88); placed = members.map(list => swarm(list.map(item => ({ id: item.id, x: scale.x(item.values[current.key]) })), r)); }
    const positions = new Map<string, { x: number; y: number }>();
    const rows: Row[] = rowKeys.map((key, at) => {
      const top = at * band, center = top + (groupBy ? ROW_LABEL : 0) + (band - (groupBy ? ROW_LABEL : 0)) / 2;
      for (const item of members[at]) positions.set(item.id, { x: scale.x(item.values[current.key]), y: center + clamp(placed[at].offsets.get(item.id) ?? 0, -room + r, room - r) });
      return { key, label: key, top, bottom: top + band, center, count: members[at].length };
    });
    return { positions, rows, r, scale, plotH };
  }, [width, current, groupBy, groupOrder, data, shown, height]);

  // The physics loop: every dot springs to its place, starting when the sweep reaches its new x.
  const frame = useRef(0);
  /** The shared dot radius springs too, without overshoot, so a denser grouping shrinks every dot together instead of snapping. */
  const radius = useRef({ r: 3, v: 0, t: 3 });
  const tick = useCallback(() => {
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(.032, (now - last) / 1000);
      last = now;
      let moving = false;
      const size = radius.current;
      if (size.r !== size.t) {
        size.v += (K * (size.t - size.r) - 2 * Math.sqrt(K) * size.v) * dt;
        size.r += size.v * dt;
        if (Math.abs(size.t - size.r) < .005 && Math.abs(size.v) < .01) { size.r = size.t; size.v = 0; } else moving = true;
      }
      for (const [id, body] of bodies.current) {
        if (now < body.at) { moving = true; const node = circles.current.get(id); if (node && body.s > 0) node.setAttribute("r", Math.max(0, size.r * body.s).toFixed(2)); continue; }
        const ax = K * (body.tx - body.x) - C * body.vx, ay = K * (body.ty - body.y) - C * body.vy, as = K * (body.ts - body.s) - C * body.vs;
        body.vx += ax * dt; body.vy += ay * dt; body.vs += as * dt;
        body.x += body.vx * dt; body.y += body.vy * dt; body.s += body.vs * dt;
        if (Math.abs(body.tx - body.x) + Math.abs(body.ty - body.y) > .05 || Math.abs(body.vx) + Math.abs(body.vy) > .05 || Math.abs(body.ts - body.s) > .002 || Math.abs(body.vs) > .01) moving = true;
        else { body.x = body.tx; body.y = body.ty; body.s = body.ts; body.vx = body.vy = body.vs = 0; }
        const node = circles.current.get(id);
        if (node) { node.setAttribute("cx", body.x.toFixed(2)); node.setAttribute("cy", body.y.toFixed(2)); node.setAttribute("r", Math.max(0, size.r * body.s).toFixed(2)); }
      }
      frame.current = moving ? requestAnimationFrame(step) : 0;
    };
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(step);
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const started = useRef(false);
  useEffect(() => {
    if (!layout || (!inView && !reduced)) return;
    const now = performance.now(), first = !started.current;
    radius.current.t = layout.r;
    if (first || reduced) { radius.current.r = layout.r; radius.current.v = 0; }
    started.current = true;
    const ids = new Set(data.map(item => item.id));
    for (const id of [...bodies.current.keys()]) if (!ids.has(id)) bodies.current.delete(id);
    for (const item of data) {
      const target = layout.positions.get(item.id);
      let body = bodies.current.get(item.id);
      if (!body) {
        // The first time, dots unfurl from their row's centre line; later arrivals grow in place.
        const row = target ? layout.rows.find(item => target.y >= item.top && target.y < item.bottom) : undefined;
        body = { x: target?.x ?? width / 2, y: first && row ? row.center : target?.y ?? 0, s: 0, vx: 0, vy: 0, vs: 0, tx: 0, ty: 0, ts: 0, at: 0 };
        bodies.current.set(item.id, body);
      }
      if (target) { body.tx = target.x; body.ty = target.y; body.ts = 1; } else { body.ts = 0; }
      body.at = reduced ? 0 : now + (target ? target.x / Math.max(1, width) : .5) * SWEEP * 1000 * (first ? 1.6 : 1);
      if (reduced) { body.x = body.tx; body.y = body.ty; body.s = body.ts; body.vx = body.vy = body.vs = 0; }
    }
    tick();
  }, [layout, inView, reduced, data, tick, width]);

  // Hover and keyboard focus pick one dot; the tooltip glides to it and never leaves the plot.
  const [active, setActive] = useState<string | null>(null);
  const [legendKey, setLegendKey] = useState<string | null>(null);
  const activeItem = active ? shown.find(item => item.id === active) ?? null : null;
  const nearest = (px: number, py: number) => {
    let best: string | null = null, distance = HIT;
    for (const item of shown) { const body = bodies.current.get(item.id); if (!body) continue; const d = Math.hypot(body.tx - px, body.ty - py); if (d < distance) { distance = d; best = item.id; } }
    return best;
  };
  const tipX = useMotionValue(0), tipY = useMotionValue(0);
  const tipSpringX = useSpring(tipX, follow), tipSpringY = useSpring(tipY, follow);
  const wasActive = useRef(false);
  useLayoutEffect(() => {
    const bubble = tip.current, target = activeItem && layout?.positions.get(activeItem.id);
    if (!bubble || !target || !layout) { wasActive.current = false; return; }
    const tw = bubble.offsetWidth, th = bubble.offsetHeight;
    let left = target.x + GAP;
    if (left + tw > width) left = target.x - GAP - tw;
    let top = target.y - th - GAP;
    if (top < 0) top = target.y + GAP;
    tipX.set(clamp(left, 0, Math.max(0, width - tw))); tipY.set(clamp(top, 0, Math.max(0, height - th)));
    if (!wasActive.current || reduced) { tipSpringX.jump(tipX.get()); tipSpringY.jump(tipY.get()); }
    wasActive.current = true;
  });

  // Brushing: drag across the plot to select a range, drag inside it to move it, tap outside to clear.
  const drag = useRef<Drag | null>(null);
  const local = (clientX: number, clientY: number) => { const rect = plot.current?.getBoundingClientRect(); return rect ? { x: clientX - rect.left, y: clientY - rect.top } : { x: 0, y: 0 }; };
  const toValue = (px: number) => layout ? layout.scale.invert(clamp(px, 8, width - 8)) : 0;
  const brushPx = range && layout ? [layout.scale.x(range[0]), layout.scale.x(range[1])] as const : null;
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!layout || event.button > 0) return;
    const { x, y } = local(event.clientX, event.clientY);
    const inside = brushPx && x >= brushPx[0] && x <= brushPx[1];
    drag.current = { mode: inside ? "pan" : "new", x0: x, from: range, anchor: x, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (event.pointerType !== "mouse") setActive(nearest(x, y));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const { x, y } = local(event.clientX, event.clientY);
    const current = drag.current;
    if (!current) { if (event.pointerType === "mouse") setActive(nearest(x, y)); return; }
    if (!current.moved && Math.abs(x - current.x0) < 4) return;
    current.moved = true;
    setActive(null);
    if (current.mode === "pan" && current.from && brushPx && layout) {
      const a = layout.scale.x(current.from[0]), b = layout.scale.x(current.from[1]), shift = clamp(x - current.x0, 8 - a, width - 8 - b);
      setRange([toValue(a + shift), toValue(b + shift)]);
    } else setRange([toValue(Math.min(current.anchor, x)), toValue(Math.max(current.anchor, x))]);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    drag.current = null;
    if (!current || current.moved) return;
    const { x, y } = local(event.clientX, event.clientY);
    if (range && current.mode === "new") setRange(null);
    if (event.pointerType !== "mouse") setActive(nearest(x, y));
  };

  // Keyboard: arrows walk the dots in x order, up and down switch rows, Shift extends a brush from where it started.
  const order = useMemo(() => layout ? [...shown].sort((a, b) => a.values[current.key] - b.values[current.key]) : [], [layout, shown, current]);
  const keyAnchor = useRef<number | null>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!layout || !order.length) return;
    if (event.key === "Escape") { if (active || range) { event.preventDefault(); setActive(null); if (range) setRange(null); keyAnchor.current = null; } return; }
    const at = active ? order.findIndex(item => item.id === active) : -1;
    let next = at;
    if (event.key === "ArrowRight") next = at < 0 ? 0 : Math.min(order.length - 1, at + 1);
    else if (event.key === "ArrowLeft") next = at < 0 ? order.length - 1 : Math.max(0, at - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = order.length - 1;
    else if ((event.key === "ArrowUp" || event.key === "ArrowDown") && at >= 0) {
      const here = layout.positions.get(order[at].id)!, rowIndex = layout.rows.findIndex(row => here.y >= row.top && here.y < row.bottom);
      const target = layout.rows[rowIndex + (event.key === "ArrowDown" ? 1 : -1)];
      if (target) { let best = at, distance = Infinity; order.forEach((item, index) => { const p = layout.positions.get(item.id)!; if (p.y >= target.top && p.y < target.bottom && Math.abs(p.x - here.x) < distance) { distance = Math.abs(p.x - here.x); best = index; } }); next = best; }
    } else return;
    event.preventDefault();
    const item = order[next];
    setActive(item.id);
    if (event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      if (keyAnchor.current === null) keyAnchor.current = at >= 0 ? order[at].values[current.key] : item.values[current.key];
      const value = item.values[current.key];
      setRange([Math.min(keyAnchor.current, value), Math.max(keyAnchor.current, value)]);
    } else keyAnchor.current = null;
  };

  const format = (value: number, item: BeeswarmMetric = current) => item.format ? item.format(value) : compact.format(value);
  const tickFormat = (value: number) => current.formatTick ? current.formatTick(value) : format(value);
  const inBrush = (item: BeeswarmDatum) => !range || (item.values[current.key] >= range[0] && item.values[current.key] <= range[1]);
  const selected = range ? shown.filter(inBrush) : shown;
  const readout = summarize ? summarize(selected, !!range) : `${selected.length} ${range ? "selected" : "shown"}`;
  const catIndex = (key: string) => categories.findIndex(item => item.key === key);
  const focusCategory = legendKey ?? null;
  const describe = (item: BeeswarmDatum) => `${item.label}, ${current.label} ${format(item.values[current.key])}, ${categories.find(category => category.key === item.category)?.label ?? item.category}${groupBy && item.groups?.[groupBy] ? `, ${item.groups[groupBy]}` : ""}`;

  return <figure ref={figure} className={[styles.figure, className].filter(Boolean).join(" ")} aria-label={label}>
    <div className={styles.header}>
      <div className={styles.legend} role="group" aria-label={`${label} categories`} onPointerLeave={() => setLegendKey(null)}>
        {categories.map((category, at) => <button key={category.key} type="button" className={styles.toggle} aria-pressed={!hidden.includes(category.key)} data-dim={(focusCategory !== null && focusCategory !== category.key) || undefined} onClick={() => toggle(category.key)}
          onPointerEnter={event => { if (event.pointerType === "mouse") setLegendKey(category.key); }} onFocus={event => { if (event.currentTarget.matches(":focus-visible")) setLegendKey(category.key); }} onBlur={() => setLegendKey(null)}
          style={{ "--dot": colorOf(category, at) } as CSSProperties}>
          <span className={styles.swatch} aria-hidden="true" />
          <span className={styles.toggleLabel}>{category.label}</span>
          <span className={styles.count}>{data.filter(item => item.category === category.key).length}</span>
        </button>)}
      </div>
      <p className={styles.readout} aria-live="polite">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={readout} className={styles.readoutText} initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6, filter: `blur(${blur.subtle}px)` }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6, filter: `blur(${blur.subtle}px)` }} transition={{ duration: duration.exit, ease: [...ease.standard] }}>{readout}</motion.span>
        </AnimatePresence>
      </p>
    </div>
    <div className={styles.chart} data-active={activeItem ? true : undefined} data-brushing={range ? true : undefined} data-focus={focusCategory ? true : undefined}>
      <div ref={plot} className={styles.plot} style={{ height }} role="group" tabIndex={shown.length ? 0 : -1} aria-roledescription="beeswarm" aria-label={`${label}. Arrow keys move between items, Shift with an arrow selects a range, Escape clears.`}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { drag.current = null; }} onPointerLeave={event => { if (event.pointerType === "mouse" && !drag.current) setActive(null); }}
        onKeyDown={onKeyDown} onBlur={() => setActive(null)} onDoubleClick={() => setRange(null)}>
        <svg className={styles.svg} width="100%" height={height} aria-hidden="true" focusable="false">
          {layout?.rows.map((row, at) => at > 0 && <line key={`${groupBy}:${row.key}`} className={styles.rowRule} x1={0} x2="100%" y1={Math.round(row.top) + .5} y2={Math.round(row.top) + .5} />)}
          <AnimatePresence initial={false}>
            {layout?.scale.ticks.map(value => { const x = Math.round(layout.scale.x(value)) + .5; return <motion.line key={`${current.key}:${value}`} className={styles.grid} x1={x} x2={x} y1={0} y2={layout.plotH} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: duration.standard, ease: [...ease.standard] }} />; })}
          </AnimatePresence>
          {brushPx && <rect className={styles.brush} x={brushPx[0]} y={0} width={Math.max(1, brushPx[1] - brushPx[0])} height={layout!.plotH} rx={6} />}
          <g className={styles.dots} style={{ strokeWidth: layout && layout.r < 3 ? .75 : 1.25 }}>
            {data.map(item => { const at = catIndex(item.category); return <circle key={item.id} ref={node => { if (node) circles.current.set(item.id, node); else circles.current.delete(item.id); }} className={styles.dot} r={0} data-active={active === item.id || undefined} data-out={!inBrush(item) || undefined} data-dim={(focusCategory !== null && focusCategory !== item.category) || undefined} style={{ "--dot": colorOf(categories[at], at) } as CSSProperties} />; })}
          </g>
          {activeItem && layout?.positions.get(activeItem.id) && <circle className={styles.halo} style={{ "--dot": colorOf(categories[catIndex(activeItem.category)], catIndex(activeItem.category)) } as CSSProperties} cx={layout.positions.get(activeItem.id)!.x} cy={layout.positions.get(activeItem.id)!.y} r={layout.r + 4} />}
        </svg>
        {groupBy && layout?.rows.map(row => <span key={`${groupBy}:${row.key}`} className={styles.rowLabel} style={{ top: row.top + 4 }}>{row.label}<span className={styles.rowCount}>{row.count}</span></span>)}
        <div className={styles.axis} aria-hidden="true">
          <AnimatePresence initial={false}>
            {layout?.scale.ticks.map((value, at, list) => { const x = layout.scale.x(value); return <motion.span key={`${current.key}:${value}`} className={styles.tick} style={{ left: x, translate: at === 0 ? "0 0" : at === list.length - 1 ? "-100% 0" : "-50% 0" }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: duration.standard, ease: [...ease.standard] }}>{tickFormat(value)}</motion.span>; })}
          </AnimatePresence>
        </div>
        <motion.div ref={tip} className={styles.tooltip} style={{ x: reduced ? tipX : tipSpringX, y: reduced ? tipY : tipSpringY }} aria-hidden="true">
          {activeItem && <>
            <p className={styles.tipTitle}>{activeItem.label}</p>
            <p className={styles.tipValue}>{`${format(activeItem.values[current.key])} ${current.label}`}</p>
            <p className={styles.tipMeta} style={{ "--dot": colorOf(categories[catIndex(activeItem.category)], catIndex(activeItem.category)) } as CSSProperties}><span className={styles.tipDot} />{[...new Set([categories[catIndex(activeItem.category)]?.label, ...Object.values(activeItem.groups ?? {})].filter(Boolean))].join(", ")}</p>
            {metrics.filter(item => item.key !== current.key).map(item => <p key={item.key} className={styles.tipRow}><span>{item.label}</span><span className={styles.tipRowValue}>{format(activeItem.values[item.key], item)}</span></p>)}
          </>}
        </motion.div>
        {!shown.length && <p className={styles.message}>{emptyLabel}</p>}
      </div>
    </div>
    <p className={styles.srOnly} aria-live="polite" aria-atomic="true">{activeItem ? describe(activeItem) : ""}</p>
    <div className={styles.srOnly}><table>
      <caption>{label}</caption>
      <thead><tr><th scope="col">Name</th><th scope="col">Category</th>{groupBy && <th scope="col">{groupBy}</th>}{metrics.map(item => <th key={item.key} scope="col">{item.label}</th>)}</tr></thead>
      <tbody>{order.map(item => <tr key={item.id}><th scope="row">{item.label}</th><td>{categories.find(category => category.key === item.category)?.label ?? item.category}</td>{groupBy && <td>{item.groups?.[groupBy] ?? ""}</td>}{metrics.map(metricItem => <td key={metricItem.key}>{format(item.values[metricItem.key], metricItem)}</td>)}</tr>)}</tbody>
    </table></div>
  </figure>;
}

export default Beeswarm;
