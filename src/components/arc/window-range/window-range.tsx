"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { motionTokens } from "../lib/motion-tokens";
import styles from "./window-range.module.css";

export interface WindowRangeTick {
  /** Position on the domain, between min and max. */
  value: number;
  /** Short text under the chart, such as a month. */
  label: string;
}

export interface WindowRangeProps {
  /** The series behind the window, one number per point, spread evenly from min to max. Pass a new array to animate the chart to it. */
  data: readonly number[];
  /** Controlled window as [start, end]. Pair with `onValueChange`. */
  value?: [number, number];
  /** Starting window when uncontrolled. Defaults to the last quarter of the domain. */
  defaultValue?: [number, number];
  /** Runs on every change while dragging, coasting or pressing keys. */
  onValueChange?: (value: [number, number]) => void;
  /** Runs once the window has settled after a drag, a flick or a key. */
  onValueCommit?: (value: [number, number]) => void;
  /** Start of the domain. Defaults to 0. */
  min?: number;
  /** End of the domain. Defaults to the index of the last data point. */
  max?: number;
  /** Values snap to this step. Defaults to 1, one point. */
  step?: number;
  /** Page Up and Page Down move this far. Defaults to a tenth of the domain, rounded to a step. */
  largeStep?: number;
  /** The narrowest window, in domain units. Defaults to one step. */
  minSpan?: number;
  /** The widest window, in domain units. Defaults to the whole domain. */
  maxSpan?: number;
  /** Formats the start and end readouts and the spoken values, for example a day index as a date. */
  format?: (value: number) => string;
  /** Formats the length of the window in the middle readout. Pass null to hide it. */
  formatSpan?: ((span: number) => string) | null;
  /** Labels under the chart, such as the first day of each month. */
  ticks?: readonly WindowRangeTick[];
  /** Names the group and prefixes the names of the handles. */
  label?: string;
  /** Pulses a dot on the latest point to show the series is live. */
  live?: boolean;
  /** Any CSS color for the frame and the line. Defaults to the selection control color and the first chart series. */
  accent?: string;
  /** Height of the chart in px, from 64 to 240. */
  height?: number;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

/* Geometry in px. Keep in step with window-range.module.css (--wr-handle is HANDLE). */
const HANDLE = 12;
/** Base width of the band element that is scaled to the window. */
const BAND = 100;
const PAD_TOP = 10;
const PAD_BOTTOM = 2;

/* Springs, in px and seconds. */
const K_EDGE = 520, C_EDGE = 40;
const K_GLIDE = 260, C_GLIDE = 29;
const K_PRESS = 700, C_PRESS = 40;
const K_CHART = 180, C_CHART = 24;
/** Time constant of the flick coast. A flick travels about its speed times this before it settles. */
const TAU = .2;
const SUB = 1 / 240;
const STRETCH = 18;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const decimalsOf = (v: number) => (String(v).split(".")[1] ?? "").length;
const rubber = (d: number, limit = STRETCH) => Math.sign(d) * (1 - 1 / (Math.abs(d) * .55 / limit + 1)) * limit;

type Body = { x: number; v: number };
const spring = (b: Body, target: number, k: number, c: number, h: number) => { b.v += (-k * (b.x - target) - c * b.v) * h; b.x += b.v * h; };
const still = (b: Body, target: number, eps: number) => Math.abs(b.x - target) < eps && Math.abs(b.v) < eps * 20;

const REDUCE = "(prefers-reduced-motion: reduce)";
const subscribeReduced = (onChange: () => void) => {
  const query = window.matchMedia(REDUCE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const useReducedFlag = () => useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCE).matches, () => false);

/** Writes a style or attribute only when it changed, so a still frame touches nothing. */
const written = new WeakMap<Element, Record<string, string>>();
function put(node: Element | null | undefined, key: string, value: string) {
  if (!node) return;
  let seen = written.get(node);
  if (!seen) { seen = {}; written.set(node, seen); }
  if (seen[key] === value) return;
  seen[key] = value;
  if (key === "transform" || key === "opacity") (node as HTMLElement).style.setProperty(key, value);
  else node.setAttribute(key, value);
}

/** A smooth path through the points that never overshoots between them (monotone cubic). */
function linePath(xs: number[], ys: number[]) {
  const n = xs.length;
  if (!n) return "";
  if (n === 1) return `M${xs[0]},${ys[0]}`;
  const d: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i] || 1));
  m.push(d[0]);
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
  m.push(d[n - 2]);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  let out = `M${xs[0].toFixed(2)},${ys[0].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = (xs[i + 1] - xs[i]) / 3;
    out += `C${(xs[i] + h).toFixed(2)},${(ys[i] + m[i] * h).toFixed(2)} ${(xs[i + 1] - h).toFixed(2)},${(ys[i + 1] - m[i + 1] * h).toFixed(2)} ${xs[i + 1].toFixed(2)},${ys[i + 1].toFixed(2)}`;
  }
  return out;
}

/** Scales a series into the 0 to 100 chart box, top down, with headroom above the peak. */
function normalize(data: readonly number[]) {
  let hi = -Infinity, lo = Infinity;
  for (const v of data) { if (v > hi) hi = v; if (v < lo) lo = v; }
  if (!Number.isFinite(hi)) return [];
  const floor = Math.min(0, lo), top = hi + (hi - floor) * .12 || 1;
  return data.map(v => 100 - ((v - floor) / (top - floor || 1)) * 100);
}

const rollVariants = {
  enter: (dir: number) => ({ y: dir >= 0 ? "72%" : "-72%", opacity: 0 }),
  center: { y: "0%", opacity: 1 },
  exit: (dir: number) => ({ y: dir >= 0 ? "-72%" : "72%", opacity: 0 }),
};
const ROLL_SPRING = motionTokens.spring.snappy;

/** Splits text into digits and the runs between them, keyed from the right by kind so digits keep their slots as the text grows. */
function tokens(text: string) {
  const parts = text.match(/\d|\D+/g) ?? [];
  let digits = 0, words = 0;
  return parts.reverse().map(part => ({ part, key: /\d/.test(part) ? `d${digits++}` : `w${words++}` })).reverse();
}

/**
 * Text whose changed digits roll up when the value grows and down when it shrinks; words such as a month roll as one piece.
 * While a finger drags, values change faster than a roll can land, so they swap in place and roll again once the window rests.
 */
function Roll({ text, dir, still, className }: { text: string; dir: number; still: boolean; className?: string }) {
  const classes = [styles.roll, className].filter(Boolean).join(" ");
  if (still) return <span className={classes}>{text}</span>;
  return <span className={classes}>
    {tokens(text).map(({ part, key }) => <span key={key} className={styles.slot}>
      <AnimatePresence initial={false} mode="popLayout" custom={dir}>
        <motion.span key={part} className={styles.char} custom={dir} variants={rollVariants} initial="enter" animate="center" exit="exit" transition={ROLL_SPRING}>
          {part.replace(/ /g, "\u00a0")}
        </motion.span>
      </AnimatePresence>
    </span>)}
  </span>;
}

interface Live {
  min: number; max: number; step: number; large: number; decimals: number;
  minSpan: number; maxSpan: number;
  values: [number, number]; reduced: boolean; disabled: boolean;
  emit: (next: [number, number]) => void;
  commit: () => void;
}

type Mode = "idle" | "start" | "end" | "pan" | "coast";
type Part = "start" | "end" | "pan";

interface Nodes {
  plot: RefObject<HTMLDivElement | null>;
  /** The clip that reveals the full color chart inside the window, and its counter-scaled content. */
  clip: RefObject<HTMLDivElement | null>;
  clipInner: RefObject<HTMLDivElement | null>;
  edges: RefObject<(HTMLDivElement | null)[]>;
  band: RefObject<HTMLDivElement | null>;
  body: RefObject<HTMLDivElement | null>;
  lines: RefObject<(SVGPathElement | null)[]>;
  areas: RefObject<(SVGPathElement | null)[]>;
  dot: RefObject<HTMLSpanElement | null>;
}

function createEngine(live: RefObject<Live>, n: Nodes, setMode: (mode: Mode) => void) {
  type Drag = { id: number; mode: Part; grab: number; from: [number, number]; follow: boolean; samples: { t: number; x: number }[] };
  const s = {
    /** Width of the domain on screen, the plot size and its left edge, in px. */
    w: 1, pw: 1, ph: 1, left: 0,
    edges: [{ x: 0, v: 0 }, { x: 0, v: 0 }] as Body[],
    goals: [0, 0],
    /** A softer spring for flicks, keys and new values; the stiff one answers the fingers. */
    glide: false,
    press: [{ x: 0, v: 0 }, { x: 0, v: 0 }, { x: 0, v: 0 }] as Body[],
    drag: null as null | Drag,
    /** Chart morph from the old shape to the new one. */
    ys: [] as number[], from: [] as number[], to: [] as number[], morph: { x: 1, v: 0 } as Body,
    /** The last values the engine sent, so they are not animated again when they come back as props. */
    emitted: null as null | [number, number],
    /** While a flicked window coasts, its length in domain units stays fixed and its start follows the frame. */
    coastSpan: null as null | number,
    settling: false,
    running: false, frame: 0, last: 0, visible: true, disposed: false, measured: false,
  };

  const L = () => live.current;
  const px = (value: number) => ((value - L().min) / (L().max - L().min || 1)) * s.w;
  const valueAt = (x: number) => L().min + (x / s.w) * (L().max - L().min);
  const snap = (value: number) => { const l = L(); return Number((l.min + Math.round((value - l.min) / l.step) * l.step).toFixed(l.decimals)); };
  const round = (value: number) => Number(value.toFixed(L().decimals));
  const spanPx = (value: number) => (value / (L().max - L().min || 1)) * s.w;
  const pressTarget = (i: number) => {
    const m = s.drag?.mode;
    return (i === 0 && m === "start") || (i === 1 && m === "end") || (i === 2 && m === "pan") ? 1 : 0;
  };
  const springing = () => !s.drag || s.drag.follow;

  function kick() {
    if (s.disposed || s.running) return;
    if (!s.visible) { snapAll(); drawChart(); paint(); return; }
    s.running = true;
    s.last = 0;
    s.frame = requestAnimationFrame(tick);
  }

  function snapAll() {
    if (springing()) s.edges.forEach((b, i) => { b.x = s.goals[i]; b.v = 0; });
    s.morph.x = 1; s.morph.v = 0;
    s.ys = s.to.slice();
    s.press.forEach((b, i) => { b.x = pressTarget(i); b.v = 0; });
    if (s.settling && !s.drag) finish();
  }

  function tick(now: number) {
    const dt = s.last ? Math.min(.05, (now - s.last) / 1000) : 1 / 60;
    s.last = now;
    const alive = step(dt);
    paint();
    if (alive && s.visible && !s.disposed) s.frame = requestAnimationFrame(tick);
    else { s.running = false; s.last = 0; }
  }

  function finish() {
    if (s.coastSpan !== null) setMode("idle");
    s.settling = false;
    s.glide = false;
    s.coastSpan = null;
    L().commit();
  }

  function step(dt: number) {
    const calm = L().reduced;
    const count = Math.min(24, Math.max(1, Math.ceil(dt / SUB - 1e-6)));
    const h = dt / count;
    const k = s.glide ? K_GLIDE : K_EDGE, c = s.glide ? C_GLIDE : C_EDGE;
    const moveEdges = springing();
    for (let j = 0; j < count; j++) {
      if (moveEdges) s.edges.forEach((b, i) => { if (calm) { b.x = s.goals[i]; b.v = 0; } else spring(b, s.goals[i], k, c, h); });
      s.press.forEach((b, i) => { if (calm) { b.x = pressTarget(i); b.v = 0; } else spring(b, pressTarget(i), K_PRESS, C_PRESS, h); });
      if (s.morph.x !== 1) { if (calm) { s.morph.x = 1; s.morph.v = 0; } else spring(s.morph, 1, K_CHART, C_CHART, h); }
    }

    if (s.coastSpan !== null && !s.drag) {
      const l = L();
      const start = clamp(snap(valueAt(s.edges[0].x)), l.min, round(l.max - s.coastSpan));
      out([start, round(start + s.coastSpan)]);
    }

    let alive = !!s.drag;
    if (moveEdges) s.edges.forEach((b, i) => { if (!still(b, s.goals[i], .05)) alive = true; });
    s.press.forEach((b, i) => { if (!still(b, pressTarget(i), .002)) alive = true; });
    if (s.morph.x !== 1) {
      if (still(s.morph, 1, .0005)) { s.morph.x = 1; s.morph.v = 0; } else alive = true;
      s.ys = s.to.map((y, i) => (s.from[i] ?? y) + (y - (s.from[i] ?? y)) * s.morph.x);
      drawChart();
    }
    if (!alive) {
      s.edges.forEach((b, i) => { b.x = s.goals[i]; b.v = 0; });
      if (s.settling) finish();
    }
    return alive;
  }

  function out(next: [number, number]) {
    if (s.emitted && s.emitted[0] === next[0] && s.emitted[1] === next[1]) return;
    s.emitted = next;
    L().emit(next);
  }

  function drawChart() {
    const ys = s.ys;
    const count = ys.length;
    if (!count || !s.measured) return;
    const xs = ys.map((_, i) => (count === 1 ? .5 : i / (count - 1)) * 1000);
    const d = linePath(xs, ys);
    const fillD = `${d}L1000,100L0,100Z`;
    n.lines.current.forEach(node => put(node, "d", d));
    n.areas.current.forEach(node => put(node, "d", fillD));
    const y = PAD_TOP + (ys[count - 1] / 100) * (s.ph - PAD_TOP - PAD_BOTTOM);
    put(n.dot.current, "transform", `translate3d(${(HANDLE + s.w).toFixed(2)}px,${y.toFixed(2)}px,0)`);
  }

  function paint() {
    if (!s.measured) return;
    const l = L();
    let a = s.edges[0].x, b = s.edges[1].x;
    /* Past either end the whole frame rubber bands instead of leaving the chart. */
    if (!l.reduced) {
      if (a < 0) { const span = b - a; a = rubber(a); b = a + span; }
      if (b > s.w) { const span = b - a; b = s.w + rubber(b - s.w); a = b - span; }
    } else { a = clamp(a, 0, s.w); b = clamp(b, 0, s.w); }
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const [pl, pr, pp] = s.press.map(p => p.x);
    /* The clip is scaled to the window and its content scaled back, so the full color chart shows through it undistorted. */
    const k = Math.max(.5, hi - lo) / s.w;
    put(n.clip.current, "transform", `translate3d(${lo.toFixed(2)}px,0,0) scaleX(${k.toFixed(6)})`);
    put(n.clipInner.current, "transform", `scaleX(${(1 / k).toFixed(6)}) translate3d(${(-lo).toFixed(2)}px,0,0)`);
    put(n.edges.current[0], "transform", `translate3d(${lo.toFixed(2)}px,0,0)`);
    put(n.edges.current[1], "transform", `translate3d(${(hi + HANDLE).toFixed(2)}px,0,0)`);
    put(n.edges.current[0]?.firstElementChild, "transform", `scaleY(${(1 + pl * .4 + pp * .12).toFixed(4)})`);
    put(n.edges.current[1]?.firstElementChild, "transform", `scaleY(${(1 + pr * .4 + pp * .12).toFixed(4)})`);
    const band = `translate3d(${(lo + HANDLE).toFixed(2)}px,0,0) scaleX(${(Math.max(0, hi - lo) / BAND).toFixed(5)})`;
    put(n.band.current, "transform", band);
    put(n.body.current, "transform", band);
    put(n.band.current?.firstElementChild, "opacity", (pp * .06).toFixed(3));
  }

  function measure() {
    const el = n.plot.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    s.pw = Math.max(1, rect.width);
    s.ph = Math.max(1, rect.height);
    s.w = Math.max(1, rect.width - HANDLE * 2);
    s.left = rect.left + HANDLE;
    const first = !s.measured;
    s.measured = true;
    const l = L();
    if (first) s.emitted = l.values;
    if (!s.drag && s.coastSpan === null) {
      s.goals = [px(l.values[0]), px(l.values[1])];
      if (first || !s.running) s.edges.forEach((b, i) => { b.x = s.goals[i]; b.v = 0; });
    }
    drawChart();
    paint();
  }

  /** Values from props spring the frame to them, unless they are the ones the engine just sent. */
  function sync() {
    const v = L().values;
    if (s.emitted && s.emitted[0] === v[0] && s.emitted[1] === v[1]) return;
    s.emitted = v;
    if (s.drag || s.coastSpan !== null) setMode("idle");
    s.drag = null;
    s.coastSpan = null;
    glideTo(v);
  }

  function glideTo(v: [number, number]) {
    s.goals = [px(v[0]), px(v[1])];
    s.glide = true;
    s.settling = false;
    kick();
  }

  function setData(data: readonly number[]) {
    const to = normalize(data);
    if (!s.ys.length || L().reduced || to.length !== s.ys.length || !s.visible) {
      s.from = to.slice(); s.to = to; s.ys = to.slice(); s.morph.x = 1; s.morph.v = 0;
      drawChart();
      return;
    }
    s.from = s.ys.slice();
    s.to = to;
    s.morph.x = 0; s.morph.v = 0;
    kick();
  }

  function begin(id: number, x: number, mode: Part, follow: boolean) {
    s.drag = { id, mode, grab: x, from: [s.edges[0].x, s.edges[1].x], follow, samples: [{ t: performance.now(), x }] };
    s.settling = false;
    s.coastSpan = null;
    s.glide = false;
    /* Catching a coasting window stops it where it is. */
    if (!follow) s.edges.forEach(b => { b.v = 0; });
    setMode(mode);
  }

  function down(e: ReactPointerEvent<HTMLDivElement>) {
    const l = L();
    if (l.disabled || e.button !== 0 || !e.isPrimary || s.drag) return;
    measure();
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-part]");
    const part = target?.dataset.part;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* best effort */ }
    const x = e.clientX - s.left;
    if (part === "start" || part === "end" || part === "pan") {
      begin(e.pointerId, x, part, false);
      target?.focus({ preventScroll: true });
    } else {
      /* A press outside the window glides it to center on the finger; dragging on moves it from there. */
      const width = s.goals[1] - s.goals[0];
      const a = clamp(x - width / 2, 0, s.w - width);
      s.goals = [a, a + width];
      begin(e.pointerId, x, "pan", true);
      s.drag!.from = [a, a + width];
      const spanV = l.values[1] - l.values[0];
      const start = clamp(snap(valueAt(a)), l.min, round(l.max - spanV));
      out([start, round(start + spanV)]);
      n.body.current?.focus({ preventScroll: true });
    }
    e.preventDefault();
    kick();
  }

  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const d = s.drag;
    if (!d || d.id !== e.pointerId) return;
    const l = L();
    const x = e.clientX - s.left;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    if (events.length > 1) for (const ev of events) d.samples.push({ t: ev.timeStamp, x: ev.clientX - s.left });
    else d.samples.push({ t: e.timeStamp || performance.now(), x });
    while (d.samples.length > 16) d.samples.shift();
    const dx = x - d.grab;
    if (d.mode === "pan") {
      const width = d.from[1] - d.from[0];
      const a = d.from[0] + dx;
      if (d.follow) s.goals = [a, a + width];
      else { s.edges[0].x = a; s.edges[1].x = a + width; }
      const spanV = l.values[1] - l.values[0];
      const start = clamp(snap(valueAt(a)), l.min, round(l.max - spanV));
      out([start, round(start + spanV)]);
    } else {
      const i = d.mode === "start" ? 0 : 1;
      const other = s.edges[1 - i].x;
      const minGap = spanPx(l.minSpan), maxGap = spanPx(l.maxSpan);
      const lo = i === 0 ? Math.max(0, other - maxGap) : other + minGap;
      const hi = i === 0 ? other - minGap : Math.min(s.w, other + maxGap);
      const raw = d.from[i] + dx;
      const edge = clamp(raw, lo, hi);
      s.edges[i].x = l.reduced ? edge : edge + rubber(raw - edge, 10);
      const [a, b] = l.values;
      const v = i === 0 ? clamp(snap(valueAt(raw)), Math.max(l.min, round(b - l.maxSpan)), round(b - l.minSpan)) : clamp(snap(valueAt(raw)), round(a + l.minSpan), Math.min(l.max, round(a + l.maxSpan)));
      out(i === 0 ? [v, b] : [a, v]);
    }
    kick();
  }

  function velocity(d: Drag) {
    const list = d.samples, last = list[list.length - 1];
    if (!last || list.length < 2 || performance.now() - last.t > 90) return 0;
    let first = list[0];
    for (const p of list) if (last.t - p.t <= 90) { first = p; break; }
    const span = (last.t - first.t) / 1000;
    return span > .008 ? (last.x - first.x) / span : 0;
  }

  function up(e: ReactPointerEvent<HTMLDivElement>) {
    const d = s.drag;
    if (!d || d.id !== e.pointerId) return;
    s.drag = null;
    const l = L();
    setMode("idle");
    if (d.mode === "pan") {
      const spanV = l.values[1] - l.values[0];
      const v = e.type === "pointerup" && !l.reduced ? clamp(velocity(d), -6000, 6000) : 0;
      /* Project where the flick would coast to, snap that to a step and spring there, starting at the flick's speed. */
      const from = d.follow ? s.goals[0] : s.edges[0].x;
      const start = clamp(snap(valueAt(from + v * TAU)), l.min, round(l.max - spanV));
      s.goals = [px(start), px(round(start + spanV))];
      if (!d.follow) s.edges.forEach(b => { b.v = v; });
      s.glide = true;
      s.coastSpan = spanV;
      setMode("coast");
    } else {
      s.goals = [px(l.values[0]), px(l.values[1])];
      s.glide = false;
    }
    s.settling = true;
    kick();
  }

  function key(part: Part, e: ReactKeyboardEvent<HTMLDivElement>) {
    const l = L();
    if (l.disabled) return;
    const [a, b] = l.values;
    const width = b - a;
    const big = e.shiftKey ? l.large : l.step;
    let delta = 0, next: [number, number] | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") delta = big;
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") delta = -big;
    else if (e.key === "PageUp") delta = l.large;
    else if (e.key === "PageDown") delta = -l.large;
    else if (e.key === "Home") next = part === "start" ? [Math.max(l.min, b - l.maxSpan), b] : part === "end" ? [a, a + l.minSpan] : [l.min, l.min + width];
    else if (e.key === "End") next = part === "start" ? [b - l.minSpan, b] : part === "end" ? [a, Math.min(l.max, a + l.maxSpan)] : [l.max - width, l.max];
    else return;
    e.preventDefault();
    if (!next) {
      if (part === "pan") { const start = clamp(a + delta, l.min, l.max - width); next = [start, start + width]; }
      else if (part === "start") next = [clamp(a + delta, Math.max(l.min, b - l.maxSpan), b - l.minSpan), b];
      else next = [a, clamp(b + delta, a + l.minSpan, Math.min(l.max, a + l.maxSpan))];
    }
    const fixed: [number, number] = part === "pan" ? [snap(next[0]), round(snap(next[0]) + width)] : [snap(next[0]), snap(next[1])];
    if (fixed[0] === a && fixed[1] === b) {
      /* Pressing into a limit knocks the frame against it. */
      if (!l.reduced) {
        const push = Math.sign(delta || (e.key === "Home" ? -1 : 1)) * 260;
        if (part !== "end") s.edges[0].v += push;
        if (part !== "start") s.edges[1].v += push;
        s.glide = false;
        kick();
      }
      return;
    }
    s.emitted = fixed;
    l.emit(fixed);
    glideTo(fixed);
    s.glide = part === "pan" || Math.abs(delta) > l.step || !delta;
    l.commit();
  }

  function setVisible(visible: boolean) {
    if (visible === s.visible) return;
    s.visible = visible;
    if (!visible) { cancelAnimationFrame(s.frame); s.running = false; s.last = 0; snapAll(); drawChart(); paint(); return; }
    kick();
  }

  function dispose() { s.disposed = true; cancelAnimationFrame(s.frame); }

  return { measure, sync, kick, down, move, up, key, setData, setVisible, dispose };
}

type Engine = ReturnType<typeof createEngine>;

/**
 * A time window over a live area chart. Drag either edge to resize the window, drag inside it to pan and flick to let it coast,
 * press outside to glide it there. The chart outside the window dims, and the start, end and length readouts roll to their
 * new values. Every part is a keyboard slider: the edges resize, the window pans.
 */
export function WindowRange({
  data,
  value,
  defaultValue,
  onValueChange,
  onValueCommit,
  min = 0,
  max: maxProp,
  step: stepProp = 1,
  largeStep,
  minSpan: minSpanProp,
  maxSpan: maxSpanProp,
  format,
  formatSpan,
  ticks,
  label = "Date range",
  live: isLive = false,
  accent,
  height = 112,
  disabled = false,
  className,
  style,
}: WindowRangeProps) {
  const reduced = useReducedFlag();
  const max = maxProp ?? Math.max(min + 1, min + data.length - 1);
  const step = stepProp > 0 ? stepProp : 1;
  const decimals = Math.max(decimalsOf(step), decimalsOf(min));
  const span = max - min || 1;
  const large = largeStep ?? Math.max(step, Math.round(span / 10 / step) * step);
  const minSpan = clamp(minSpanProp ?? step, step, span);
  const maxSpan = clamp(maxSpanProp ?? span, minSpan, span);
  const fix = (v: [number, number]): [number, number] => {
    let a = clamp(Math.min(v[0], v[1]), min, max), b = clamp(Math.max(v[0], v[1]), min, max);
    if (b - a < minSpan) { b = Math.min(max, a + minSpan); a = b - minSpan; }
    if (b - a > maxSpan) a = b - maxSpan;
    return [a, b];
  };
  const [internal, setInternal] = useState<[number, number]>(() => fix(defaultValue ?? [max - Math.round(span / 4 / step) * step, max]));
  const values = value ? fix(value) : internal;
  const [mode, setMode] = useState<Mode>("idle");
  const formatValue = format ?? ((v: number) => v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
  const spanValue = Number((values[1] - values[0]).toFixed(decimals));
  const spanText = formatSpan === null ? null : formatSpan ? formatSpan(spanValue) : `${formatValue(spanValue)} wide`;

  /* Direction of the last change for each readout, so digits roll the way the value moved. */
  const [dirs, setDirs] = useState({ values, d: [1, 1, 1] });
  if (dirs.values[0] !== values[0] || dirs.values[1] !== values[1]) {
    const d0 = Math.sign(values[0] - dirs.values[0]) || dirs.d[0];
    const d1 = Math.sign(values[1] - dirs.values[1]) || dirs.d[1];
    const ds = Math.sign((values[1] - values[0]) - (dirs.values[1] - dirs.values[0])) || dirs.d[2];
    setDirs({ values, d: [d0, d1, ds] });
  }

  const latest = useRef(values);
  const live = useRef<Live>(null as unknown as Live);
  const commitRef = useRef(onValueCommit);
  const changeRef = useRef(onValueChange);
  const controlled = value !== undefined;
  const controlledRef = useRef(controlled);
  const [emit] = useState(() => (next: [number, number]) => {
    const current = latest.current;
    if (current[0] === next[0] && current[1] === next[1]) return;
    latest.current = next;
    if (live.current) live.current.values = next;
    if (!controlledRef.current) setInternal(next);
    changeRef.current?.(next);
  });
  const [commit] = useState(() => () => commitRef.current?.(latest.current));

  const plot = useRef<HTMLDivElement>(null);
  const clip = useRef<HTMLDivElement>(null);
  const clipInner = useRef<HTMLDivElement>(null);
  const edges = useRef<(HTMLDivElement | null)[]>([]);
  const band = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const lines = useRef<(SVGPathElement | null)[]>([]);
  const areas = useRef<(SVGPathElement | null)[]>([]);
  const dot = useRef<HTMLSpanElement>(null);
  const engine = useRef<Engine | null>(null);

  useLayoutEffect(() => {
    latest.current = values;
    commitRef.current = onValueCommit;
    changeRef.current = onValueChange;
    controlledRef.current = controlled;
    live.current = { min, max, step, large, decimals, minSpan, maxSpan, values, reduced, disabled, emit, commit };
    engine.current?.sync();
  });

  useLayoutEffect(() => {
    const e = createEngine(live, { plot, clip, clipInner, edges, band, body, lines, areas, dot }, setMode);
    engine.current = e;
    e.measure();
    const node = plot.current;
    const resize = new ResizeObserver(() => e.measure());
    if (node) resize.observe(node);
    let inView = true;
    const update = () => e.setVisible(inView && document.visibilityState === "visible");
    const io = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; update(); });
    if (node) io.observe(node);
    document.addEventListener("visibilitychange", update);
    return () => { resize.disconnect(); io.disconnect(); document.removeEventListener("visibilitychange", update); e.dispose(); engine.current = null; };
  }, []);

  useLayoutEffect(() => { engine.current?.setData(data); }, [data]);
  useEffect(() => { engine.current?.measure(); }, [min, max, height]);

  const h = clamp(height, 64, 240);
  const rootStyle = { ...(accent ? { "--wr-accent": accent, "--wr-line": accent } : null), "--wr-height": `${h}px`, ...style } as CSSProperties;
  const startText = formatValue(values[0]), endText = formatValue(values[1]);
  const still = reduced || mode !== "idle";
  const shownTicks = useMemo(() => (ticks ?? []).filter(t => t.value >= min && t.value <= max), [ticks, min, max]);

  const common = {
    role: "slider" as const,
    tabIndex: disabled ? -1 : 0,
    "aria-orientation": "horizontal" as const,
    "aria-disabled": disabled || undefined,
  };

  return <div className={[styles.root, className].filter(Boolean).join(" ")} style={rootStyle} role="group" aria-label={label} data-disabled={disabled || undefined} data-mode={mode}>
    <div className={styles.readouts} aria-hidden="true">
      <Roll text={startText} dir={dirs.d[0]} still={still} className={styles.start} />
      {spanText ? <Roll text={spanText} dir={dirs.d[2]} still={still} className={styles.span} /> : <span />}
      <Roll text={endText} dir={dirs.d[1]} still={still} className={styles.end} />
    </div>
    <div
      ref={plot}
      className={styles.plot}
      onPointerDown={e => engine.current?.down(e)}
      onPointerMove={e => engine.current?.move(e)}
      onPointerUp={e => engine.current?.up(e)}
      onPointerCancel={e => engine.current?.up(e)}
      onLostPointerCapture={e => engine.current?.up(e)}
    >
      {[0, 1].map(i => {
        const chart = <svg className={styles.chart} data-muted={i === 0 || undefined} viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <path ref={node => { areas.current[i] = node; }} className={styles.area} />
          <path ref={node => { lines.current[i] = node; }} className={styles.line} vectorEffect="non-scaling-stroke" />
        </svg>;
        return i === 0 ? <div key={i} className={styles.base}>{chart}</div> : <div key={i} ref={clip} className={styles.clip} aria-hidden="true"><div ref={clipInner} className={styles.clipInner}>{chart}</div></div>;
      })}
      {isLive ? <span ref={dot} className={styles.dot} aria-hidden="true"><span className={styles.pulse} /></span> : null}
      <div ref={band} className={styles.band} aria-hidden="true"><span className={styles.tint} /></div>
      <div ref={node => { edges.current[0] = node; }} className={styles.edge} data-side="start" {...common} data-part="start" onKeyDown={e => engine.current?.key("start", e)} aria-label={`${label}, start`} aria-valuemin={Math.max(min, Number((values[1] - maxSpan).toFixed(decimals)))} aria-valuemax={Number((values[1] - minSpan).toFixed(decimals))} aria-valuenow={values[0]} aria-valuetext={startText}>
        <span className={styles.grip} />
      </div>
      <div ref={body} className={styles.body} {...common} data-part="pan" onKeyDown={e => engine.current?.key("pan", e)} aria-label={`${label}, window`} aria-valuemin={min} aria-valuemax={Number((max - (values[1] - values[0])).toFixed(decimals))} aria-valuenow={values[0]} aria-valuetext={`${startText} to ${endText}`} />
      <div ref={node => { edges.current[1] = node; }} className={styles.edge} data-side="end" {...common} data-part="end" onKeyDown={e => engine.current?.key("end", e)} aria-label={`${label}, end`} aria-valuemin={Number((values[0] + minSpan).toFixed(decimals))} aria-valuemax={Math.min(max, Number((values[0] + maxSpan).toFixed(decimals)))} aria-valuenow={values[1]} aria-valuetext={endText}>
        <span className={styles.grip} />
      </div>
    </div>
    {shownTicks.length ? <div className={styles.axis} aria-hidden="true">
      {shownTicks.map(t => <span key={`${t.value}-${t.label}`} className={styles.tick} style={{ left: `calc(${HANDLE}px + (100% - ${HANDLE * 2}px) * ${((t.value - min) / span).toFixed(5)})` }}>{t.label}</span>)}
    </div> : null}
  </div>;
}

export default WindowRange;
