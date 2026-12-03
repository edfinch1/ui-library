"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from "react";
import styles from "./lens-range.module.css";

export interface LensRangePreset {
  /** A value the thumbs are drawn to while dragging. */
  value: number;
  /** Short text under the scale, such as Median. Press it to move the nearest thumb there. */
  label: string;
}

export interface LensRangeProps {
  /** Visible label above the scale. It also names the thumbs unless `thumbLabels` says otherwise. */
  label?: string;
  /** Controlled range. Pair with `onValueChange`. */
  value?: [number, number];
  /** Starting range when uncontrolled. Defaults to the middle half of the span. */
  defaultValue?: [number, number];
  /** Runs on every change while dragging or pressing keys. */
  onValueChange?: (value: [number, number]) => void;
  /** Runs once a drag is released, a key changes the value or a preset is pressed. */
  onValueCommit?: (value: [number, number]) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Page Up, Page Down and Shift with an arrow move this far. Defaults to a tenth of the span, rounded to a step. */
  largeStep?: number;
  /** The closest the two values may sit, in steps. 0 lets them meet on one value. */
  minStepsBetweenThumbs?: number;
  /** Values with a soft detent. A dragged thumb is drawn in when it comes near and has to be pulled free. */
  presets?: readonly LensRangePreset[];
  /** How far a preset reaches, in px. 0 turns the detents off. */
  magnet?: number;
  /** Formats the bubbles and the spoken values. */
  format?: (value: number) => string;
  /** Accessible names of the two thumbs. */
  thumbLabels?: [string, string];
  /** Any CSS color for the ticks inside the range and the fill. Defaults to the selection control color. */
  accent?: string;
  /** Submits the range with a form, one hidden input per thumb. */
  name?: string;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

/* Geometry in px. Keep in step with lens-range.module.css. */
/** The scale is inset by half a thumb plus a little, so the thumbs and bubbles stay inside the box at either end. */
const INSET = 14;
/** Space between ticks at rest. */
const PITCH = 7;
/** Reach of the lens: how far from a thumb ticks still swell and spread. */
const REACH = 30;
const BUBBLE_H = 28;
const BUBBLE_PAD = 11;
const MID = 100;
/** Gap under which the bubbles fuse into one, and over which they split again. */
const FUSE = 4, SPLIT = 14;

/* Springs, in px and seconds */
const K_THUMB = 520, C_THUMB = 38;
const K_LAG = 520, C_LAG = 40;
const K_BUBBLE = 380, C_BUBBLE = 26;
const K_WIDTH = 640, C_WIDTH = 46;
const K_LENS = 300, C_LENS = 26;
const K_PRESS = 700, C_PRESS = 38;
const K_MERGE = 360, C_MERGE = 30;
const K_PULSE = 520, C_PULSE = 16;
const SUB = 1 / 240;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const decimalsOf = (v: number) => (String(v).split(".")[1] ?? "").length;
const smooth = (t: number) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };

type Body = { x: number; v: number };
const body = (x = 0): Body => ({ x, v: 0 });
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
  (node as HTMLElement).style.setProperty(key, value);
}

interface Live {
  min: number; max: number; step: number; gap: number; large: number; decimals: number;
  values: [number, number]; reduced: boolean; disabled: boolean;
  presets: readonly LensRangePreset[]; magnet: number;
  emit: (index: number, next: number) => void;
  commit: () => void;
}

interface Nodes {
  root: RefObject<HTMLDivElement | null>;
  scale: RefObject<HTMLDivElement | null>;
  ticks: RefObject<(HTMLSpanElement | null)[]>;
  fill: RefObject<HTMLSpanElement | null>;
  knobs: RefObject<(HTMLDivElement | null)[]>;
  marks: RefObject<(HTMLElement | null)[]>;
  /** Pill pieces: left cap, middle and right cap of bubble A, then of bubble B, then the bridge between them. */
  pills: RefObject<(HTMLSpanElement | null)[]>;
  texts: RefObject<(HTMLSpanElement | null)[]>;
  pointers: RefObject<(HTMLSpanElement | null)[]>;
}

interface Thumb {
  pos: Body; goal: number; lag: Body;
  lens: Body; press: Body; bubble: Body;
  hover: boolean; focus: boolean;
  /** Index of the preset this thumb is held by, or -1. */
  caught: number;
}

function createEngine(live: RefObject<Live>, n: Nodes, setDragging: (index: number | null) => void) {
  const thumb = (): Thumb => ({ pos: body(), goal: 0, lag: body(), lens: body(.3), press: body(), bubble: body(), hover: false, focus: false, caught: -1 });
  const s = {
    w: 1, left: 0, rootW: 1, rootLeft: 0,
    thumbs: [thumb(), thumb()],
    widths: [body(), body(), body()], textW: [0, 0, 0],
    merge: body(), merged: false,
    pulses: [] as Body[],
    /** Centers of the preset labels, nudged apart where they would overlap. */
    labels: [] as number[],
    drag: null as null | { id: number; index: number | null; grab: number; x0: number; touch: boolean },
    running: false, frame: 0, last: 0, visible: true, disposed: false, measured: false,
  };

  const L = () => live.current;
  const px = (value: number) => ((value - L().min) / (L().max - L().min || 1)) * s.w;
  const valueAt = (x: number) => L().min + (x / s.w) * (L().max - L().min);
  const round = (v: number) => Number(v.toFixed(L().decimals));
  const snap = (value: number) => { const l = L(); return round(l.min + Math.round((value - l.min) / l.step) * l.step); };
  const lowOf = (i: number) => { const l = L(); return i === 1 ? round(l.values[0] + l.gap) : l.min; };
  const highOf = (i: number) => { const l = L(); return i === 0 ? round(l.values[1] - l.gap) : l.max; };
  const settle = (i: number, value: number) => clamp(snap(clamp(value, L().min, L().max)), lowOf(i), highOf(i));
  const lensTarget = (i: number) => { const t = s.thumbs[i]; return s.drag?.index === i ? 1 : t.hover || t.focus ? .72 : .3; };
  const drawn = (i: number) => s.thumbs[i].pos.x + s.thumbs[i].lag.x;

  function kick() {
    if (s.disposed || s.running) return;
    if (!s.visible) { rest(); paint(); return; }
    s.running = true;
    s.last = 0;
    s.frame = requestAnimationFrame(tick);
  }

  function tick(now: number) {
    const dt = s.last ? Math.min(.05, (now - s.last) / 1000) : 1 / 60;
    s.last = now;
    const alive = step(dt);
    paint();
    if (alive && s.visible && !s.disposed) s.frame = requestAnimationFrame(tick);
    else { s.running = false; s.last = 0; }
  }

  function rest() {
    s.thumbs.forEach((t, i) => {
      if (s.drag?.index !== i) { t.pos.x = t.goal; t.pos.v = 0; }
      t.lag.x = 0; t.lag.v = 0;
      t.lens.x = lensTarget(i); t.lens.v = 0;
      t.press.x = s.drag?.index === i ? 1 : 0; t.press.v = 0;
      t.bubble.x = drawn(i); t.bubble.v = 0;
    });
    s.widths.forEach((b, i) => { b.x = s.textW[i]; b.v = 0; });
    s.merge.x = s.merged ? 1 : 0; s.merge.v = 0;
    s.pulses.forEach(p => { p.x = 0; p.v = 0; });
  }

  function step(dt: number) {
    if (L().reduced) { rest(); updateMerge(); rest(); return !!s.drag; }
    const count = Math.min(24, Math.max(1, Math.ceil(dt / SUB - 1e-6)));
    const h = dt / count;
    for (let k = 0; k < count; k++) {
      s.thumbs.forEach((t, i) => {
        if (s.drag?.index !== i) spring(t.pos, t.goal, K_THUMB, C_THUMB, h);
        spring(t.lag, 0, K_LAG, C_LAG, h);
        spring(t.lens, lensTarget(i), K_LENS, C_LENS, h);
        spring(t.press, s.drag?.index === i ? 1 : 0, K_PRESS, C_PRESS, h);
        spring(t.bubble, t.pos.x + t.lag.x, K_BUBBLE, C_BUBBLE, h);
      });
      s.widths.forEach((b, i) => spring(b, s.textW[i], K_WIDTH, C_WIDTH, h));
      spring(s.merge, s.merged ? 1 : 0, K_MERGE, C_MERGE, h);
      s.pulses.forEach(p => spring(p, 0, K_PULSE, C_PULSE, h));
    }
    updateMerge();
    let alive = !!s.drag;
    s.thumbs.forEach((t, i) => {
      if ((s.drag?.index !== i && !still(t.pos, t.goal, .05)) || !still(t.lag, 0, .05) || !still(t.lens, lensTarget(i), .002) || !still(t.press, s.drag?.index === i ? 1 : 0, .002) || !still(t.bubble, drawn(i), .05)) alive = true;
    });
    s.widths.forEach((b, i) => { if (!still(b, s.textW[i], .05)) alive = true; });
    if (!still(s.merge, s.merged ? 1 : 0, .002)) alive = true;
    s.pulses.forEach(p => { if (!still(p, 0, .002)) alive = true; });
    if (!alive) rest();
    return alive;
  }

  /** Where each bubble would sit on its own, kept inside the component. */
  function bubbleCenters() {
    const off = INSET;
    const wa = Math.max(s.widths[0].x, BUBBLE_H), wb = Math.max(s.widths[1].x, BUBBLE_H);
    const ca = clamp(off + s.thumbs[0].bubble.x, wa / 2, s.rootW - wa / 2);
    const cb = clamp(off + s.thumbs[1].bubble.x, wb / 2, s.rootW - wb / 2);
    return { wa, wb, ca, cb };
  }

  function updateMerge() {
    const { wa, wb, ca, cb } = bubbleCenters();
    const gap = (cb - wb / 2) - (ca + wa / 2);
    if (!s.merged && gap < FUSE) s.merged = true;
    else if (s.merged && gap > SPLIT) s.merged = false;
  }

  function paint() {
    if (!s.measured) return;
    const l = L();
    const x0 = drawn(0), x1 = drawn(1);
    const lo = Math.min(x0, x1), hi = Math.max(x0, x1);

    /* The lens: ticks near a thumb spread apart like a fisheye and swell; ticks between the thumbs take the accent. */
    const ticks = n.ticks.current;
    const count = ticks.length;
    const amp = s.thumbs.map(t => .18 + .72 * t.lens.x);
    const swell = s.thumbs.map(t => .35 + .65 * t.lens.x);
    for (let i = 0; i < count; i++) {
      const node = ticks[i];
      if (!node) continue;
      const bx = count > 1 ? (i / (count - 1)) * s.w : 0;
      let x = bx, g = 0;
      for (let j = 0; j < 2; j++) {
        const d = bx - (j ? x1 : x0);
        const e = Math.exp(-(d * d) / (REACH * REACH));
        x += amp[j] * d * e;
        g = Math.max(g, swell[j] * Math.exp(-(d * d) / (REACH * REACH * .55)));
      }
      put(node, "transform", `translate3d(${x.toFixed(2)}px,0,0) scaleY(${(1 + g * 2.1).toFixed(4)})`);
      const inside = smooth((bx - lo + 2) / 4) * smooth((hi - bx + 2) / 4);
      put(node.firstElementChild, "opacity", inside.toFixed(3));
    }

    put(n.fill.current, "transform", `translate3d(${lo.toFixed(2)}px,0,0) scaleX(${(Math.max(0, hi - lo) / s.w).toFixed(5)})`);
    s.thumbs.forEach((t, i) => {
      put(n.knobs.current[i], "transform", `translate3d(${drawn(i).toFixed(2)}px,0,0)`);
      put(n.knobs.current[i]?.firstElementChild, "transform", `scale(${(1 + t.press.x * .1).toFixed(4)})`);
    });

    const marks = n.marks.current;
    l.presets.forEach((p, i) => {
      const pulse = s.pulses[i]?.x ?? 0;
      const held = s.thumbs.some(t => t.caught === i);
      put(marks[i], "transform", `translate3d(${(s.labels[i] ?? px(p.value)).toFixed(2)}px,0,0) translateX(-50%) scale(${(1 + pulse * .12).toFixed(4)})`);
      put(marks[i]?.firstElementChild, "opacity", held ? "1" : "0");
    });

    /* Bubbles: each pill is two caps and a stretched middle, so its width can spring; fused, a bridge joins the two into one pill. */
    const { wa, wb, ca, cb } = bubbleCenters();
    const m = clamp(s.merge.x, 0, 1.2);
    const wm = Math.max(s.widths[2].x, BUBBLE_H);
    const cm = clamp((ca + cb) / 2, wm / 2, s.rootW - wm / 2);
    const aL = ca - wa / 2 + (cm - wm / 2 - (ca - wa / 2)) * m;
    const aR = ca + wa / 2 + (cm - (ca + wa / 2)) * m;
    const bL = cb - wb / 2 + (cm - (cb - wb / 2)) * m;
    const bR = cb + wb / 2 + (cm + wm / 2 - (cb + wb / 2)) * m;
    const pills = n.pills.current;
    const pill = (k: number, left: number, right: number) => {
      const r = Math.max(right, left + BUBBLE_H);
      put(pills[k], "transform", `translate3d(${left.toFixed(2)}px,0,0)`);
      put(pills[k + 1], "transform", `translate3d(${(left + BUBBLE_H / 2).toFixed(2)}px,0,0) scaleX(${(Math.max(0, r - left - BUBBLE_H) / MID).toFixed(5)})`);
      put(pills[k + 2], "transform", `translate3d(${(r - BUBBLE_H).toFixed(2)}px,0,0)`);
    };
    pill(0, aL, aR);
    pill(3, bL, bR);
    const bridgeFrom = (aL + aR) / 2, bridgeTo = (bL + bR) / 2;
    put(pills[6], "transform", `translate3d(${bridgeFrom.toFixed(2)}px,0,0) scale(${(Math.max(0, bridgeTo - bridgeFrom) / MID).toFixed(5)},${clamp(m, 0, 1).toFixed(4)})`);
    put(pills[6], "opacity", m > .02 ? "1" : "0");
    const texts = n.texts.current;
    /* Text shows only where it fits: single values fade as their pills close in and while fusing, the range fades in once fused,
       and any text whose pill is still growing toward it waits until it fits, so a value never spills out of its bubble. */
    const gap = (cb - wb / 2) - (ca + wa / 2);
    const fit = (k: number) => smooth((16 - (s.textW[k] - s.widths[k].x)) / 8);
    const apart = smooth((gap - 2) / 12);
    const alone = smooth((.45 - m) / .45) * apart;
    const rise = smooth((m - .55) / .45);
    put(texts[0], "transform", `translate3d(${((aL + aR) / 2).toFixed(2)}px,0,0) translateX(-50%)`);
    put(texts[1], "transform", `translate3d(${((bL + bR) / 2).toFixed(2)}px,0,0) translateX(-50%)`);
    put(texts[2], "transform", `translate3d(${cm.toFixed(2)}px,0,0) translateX(-50%) scale(${(.94 + rise * .06).toFixed(4)})`);
    put(texts[0], "opacity", (alone * fit(0)).toFixed(3));
    put(texts[1], "opacity", (alone * fit(1)).toFixed(3));
    put(texts[2], "opacity", (rise * fit(2)).toFixed(3));
    s.thumbs.forEach((_, i) => {
      const x = INSET + drawn(i);
      const left = i ? bL : aL, right = i ? bR : aR;
      const tip = clamp(x, left + BUBBLE_H / 2 - 2, right - BUBBLE_H / 2 + 2);
      put(n.pointers.current[i], "transform", `translate3d(${tip.toFixed(2)}px,0,0) translateX(-50%)`);
    });
  }

  function measure() {
    const el = n.scale.current, root = n.root.current;
    if (!el || !root) return;
    const rect = el.getBoundingClientRect(), outer = root.getBoundingClientRect();
    s.w = Math.max(1, rect.width - INSET * 2);
    s.left = rect.left + INSET;
    s.rootW = outer.width;
    s.rootLeft = outer.left;
    const first = !s.measured;
    s.measured = true;
    const l = L();
    s.thumbs.forEach((t, i) => {
      t.goal = px(l.values[i]);
      if (first || s.drag?.index !== i) { t.pos.x = t.goal; t.pos.v = 0; t.bubble.x = t.goal; }
    });
    s.pulses = l.presets.map((_, i) => s.pulses[i] ?? body());
    layoutLabels();
    measureTexts(first);
    updateMerge();
    if (first) { s.merge.x = s.merged ? 1 : 0; }
    paint();
  }

  /** Centers each preset label under its value, then nudges neighbours apart until none overlap and all stay inside. */
  function layoutLabels() {
    const l = L();
    const items = l.presets.map((p, i) => ({ i, at: px(p.value), w: (n.marks.current[i]?.offsetWidth ?? 0) + 6 })).sort((a, b) => a.at - b.at);
    const x = items.map(item => item.at);
    for (let pass = 0; pass < 12; pass++) {
      for (let k = 1; k < items.length; k++) {
        const overlap = (x[k - 1] + items[k - 1].w / 2) - (x[k] - items[k].w / 2);
        if (overlap > 0) { x[k - 1] -= overlap / 2; x[k] += overlap / 2; }
      }
      items.forEach((item, k) => { x[k] = clamp(x[k], item.w / 2 - INSET, s.w + INSET - item.w / 2); });
    }
    s.labels = [];
    items.forEach((item, k) => { s.labels[item.i] = x[k]; });
  }

  function measureTexts(jump = false) {
    const texts = n.texts.current;
    for (let i = 0; i < 3; i++) {
      const w = (texts[i]?.offsetWidth ?? 0) + BUBBLE_PAD * 2;
      s.textW[i] = w;
      if (jump || !s.widths[i].x) { s.widths[i].x = w; s.widths[i].v = 0; }
    }
  }

  /** Values from props or keys: spring the thumbs to them from wherever they are. */
  function sync() {
    const l = L();
    s.thumbs.forEach((t, i) => { if (s.drag?.index !== i) t.goal = px(l.values[i]); });
    s.pulses = l.presets.map((_, i) => s.pulses[i] ?? body());
    measureTexts();
    kick();
  }

  function pulse(index: number) {
    const p = s.pulses[index];
    if (!p || L().reduced) return;
    p.v += 9;
    kick();
  }

  function focusKnob(i: number) { n.knobs.current[i]?.focus({ preventScroll: true }); }

  function begin(i: number, x: number, onThumb: boolean) {
    const d = s.drag;
    if (!d) return;
    const t = s.thumbs[i];
    const from = drawn(i);
    d.index = i;
    d.grab = onThumb ? x - t.pos.x : 0;
    if (!onThumb) {
      /* A press on the scale: the thumb jumps under the finger in value, and glides there on screen. */
      t.pos.x = x;
      t.lag.x = L().reduced ? 0 : from - x;
    }
    t.pos.v = 0;
    setDragging(i);
    focusKnob(i);
    follow(x);
  }

  /** Follows the finger, drawn into a preset near it: inside the reach the thumb lingers and then lets go. */
  function follow(x: number) {
    const d = s.drag;
    if (!d || d.index === null) return;
    const l = L();
    const i = d.index, t = s.thumbs[i];
    const lo = px(lowOf(i)), hi = px(highOf(i));
    const raw = clamp(x - d.grab, lo, hi);
    let pos = raw, value = settle(i, valueAt(raw)), caught = -1;
    if (l.magnet > 0) {
      let best = -1, bestD = Infinity;
      l.presets.forEach((p, k) => {
        if (p.value < lowOf(i) || p.value > highOf(i)) return;
        const dist = Math.abs(raw - px(p.value));
        if (dist < l.magnet && dist < bestD) { best = k; bestD = dist; }
      });
      if (best >= 0) {
        const at = px(l.presets[best].value), dd = raw - at;
        pos = at + Math.sign(dd) * l.magnet * Math.pow(Math.abs(dd) / l.magnet, 2.4);
        if (Math.abs(dd) < l.magnet * .55) { value = l.presets[best].value; caught = best; }
        else value = settle(i, valueAt(pos));
      }
    }
    t.pos.x = pos;
    t.goal = pos;
    if (caught !== t.caught) {
      if (caught >= 0) { pulse(caught); if (d.touch && !l.reduced) navigator.vibrate?.(6); }
      t.caught = caught;
    }
    l.emit(i, value);
  }

  function down(e: ReactPointerEvent<HTMLDivElement>) {
    const l = L();
    if (l.disabled || e.button !== 0 || !e.isPrimary || s.drag) return;
    measure();
    const x = e.clientX - s.left;
    const knob = (e.target as HTMLElement).closest<HTMLElement>("[data-index]");
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* best effort */ }
    s.drag = { id: e.pointerId, index: null, grab: 0, x0: e.clientX, touch: e.pointerType === "touch" };
    const stacked = l.values[1] - l.values[0] <= l.gap + 1e-9 && Math.abs(x - px(l.values[0])) < 16;
    if (stacked) { focusKnob(knob ? Number(knob.dataset.index) : 1); e.preventDefault(); return; }
    const i = knob ? Number(knob.dataset.index) : Math.abs(x - px(l.values[0])) <= Math.abs(x - px(l.values[1])) ? 0 : 1;
    begin(i, x, !!knob);
    e.preventDefault();
    kick();
  }

  function move(e: ReactPointerEvent<HTMLDivElement>) {
    const d = s.drag;
    if (!d) { hover(e.clientX); return; }
    if (d.id !== e.pointerId) return;
    const x = e.clientX - s.left;
    if (d.index === null) {
      const dx = e.clientX - d.x0;
      if (Math.abs(dx) < 2) return;
      begin(dx < 0 ? 0 : 1, x - dx, true);
    }
    follow(x);
    kick();
  }

  function up(e: ReactPointerEvent<HTMLDivElement>) {
    const d = s.drag;
    if (!d || d.id !== e.pointerId) return;
    s.drag = null;
    setDragging(null);
    const i = d.index;
    if (i === null) return;
    const t = s.thumbs[i];
    t.goal = px(L().values[i]);
    t.caught = -1;
    L().commit();
    kick();
  }

  function hover(clientX: number | null) {
    let changed = false;
    s.thumbs.forEach((t, i) => {
      const on = clientX !== null && Math.abs(clientX - s.left - drawn(i)) < 36;
      if (on !== t.hover) { t.hover = on; changed = true; }
    });
    if (changed) kick();
  }

  function focus(i: number, on: boolean) { s.thumbs[i].focus = on; kick(); }

  function key(i: number, e: ReactKeyboardEvent<HTMLDivElement>) {
    const l = L();
    if (l.disabled) return;
    const now = l.values[i];
    let wanted: number;
    const big = e.shiftKey ? l.large : l.step;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") wanted = now + big;
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") wanted = now - big;
    else if (e.key === "PageUp") wanted = now + l.large;
    else if (e.key === "PageDown") wanted = now - l.large;
    else if (e.key === "Home") wanted = lowOf(i);
    else if (e.key === "End") wanted = highOf(i);
    else return;
    e.preventDefault();
    const next = settle(i, wanted);
    if (next === now) {
      /* Pressing into a limit or the other thumb nudges the thumb against it. */
      if (!l.reduced) { s.thumbs[i].pos.v += Math.sign(wanted - now) * 180; kick(); }
      return;
    }
    const hit = l.presets.findIndex(p => p.value === next);
    if (hit >= 0) pulse(hit);
    l.emit(i, next);
    l.commit();
  }

  /** A preset label moves the nearest thumb onto it. */
  function choose(index: number) {
    const l = L();
    const p = l.presets[index];
    if (!p || l.disabled) return;
    const d0 = Math.abs(l.values[0] - p.value), d1 = Math.abs(l.values[1] - p.value);
    let i = d0 < d1 ? 0 : d1 < d0 ? 1 : p.value < l.values[0] ? 0 : 1;
    if (p.value < lowOf(i) || p.value > highOf(i)) i = 1 - i;
    if (p.value < lowOf(i) || p.value > highOf(i)) return;
    pulse(index);
    l.emit(i, p.value);
    l.commit();
  }

  function setVisible(visible: boolean) {
    if (visible === s.visible) return;
    s.visible = visible;
    if (!visible) { cancelAnimationFrame(s.frame); s.running = false; s.last = 0; rest(); paint(); return; }
    kick();
  }

  function dispose() { s.disposed = true; cancelAnimationFrame(s.frame); }

  return { measure, sync, kick, down, move, up, hover, focus, key, choose, setVisible, dispose };
}

type Engine = ReturnType<typeof createEngine>;

/**
 * A two thumb range on a fine scale that works like a magnifying lens: ticks near a thumb spread apart and swell, as in a dock,
 * so the value under the finger is easy to read. Presets are soft detents that draw a thumb in and hold it until it is pulled
 * free. The value bubbles follow the thumbs, stretch to fit their text and fuse into one pill when they meet.
 */
export function LensRange({
  label = "Range",
  value,
  defaultValue,
  onValueChange,
  onValueCommit,
  min = 0,
  max = 100,
  step: stepProp = 1,
  largeStep,
  minStepsBetweenThumbs = 0,
  presets = [],
  magnet = 16,
  format,
  thumbLabels,
  accent,
  name,
  disabled = false,
  className,
  style,
}: LensRangeProps) {
  const reduced = useReducedFlag();
  const step = stepProp > 0 ? stepProp : 1;
  const decimals = Math.max(decimalsOf(step), decimalsOf(min));
  const span = max - min || 1;
  const large = largeStep ?? Math.max(step, Math.round(span / 10 / step) * step);
  const gap = Math.max(0, minStepsBetweenThumbs) * step;
  const fix = (v: [number, number]): [number, number] => [clamp(Math.min(v[0], v[1]), min, max), clamp(Math.max(v[0], v[1]), min, max)];
  const [internal, setInternal] = useState<[number, number]>(() => fix(defaultValue ?? [min + Math.round(span / 4 / step) * step, max - Math.round(span / 4 / step) * step]));
  const values = value ? fix(value) : internal;
  const [dragging, setDragging] = useState<number | null>(null);
  const [tickCount, setTickCount] = useState(41);
  const formatValue = format ?? ((v: number) => v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
  const shownPresets = presets.filter(p => p.value >= min && p.value <= max);

  const latest = useRef(values);
  const live = useRef<Live>(null as unknown as Live);
  const commitRef = useRef(onValueCommit);
  const changeRef = useRef(onValueChange);
  const controlledRef = useRef(value !== undefined);
  const [emit] = useState(() => (index: number, next: number) => {
    const current = latest.current;
    if (current[index] === next) return;
    const updated: [number, number] = index === 0 ? [next, current[1]] : [current[0], next];
    latest.current = updated;
    if (live.current) live.current.values = updated;
    if (!controlledRef.current) setInternal(updated);
    changeRef.current?.(updated);
  });
  const [commit] = useState(() => () => commitRef.current?.(latest.current));

  const root = useRef<HTMLDivElement>(null);
  const scale = useRef<HTMLDivElement>(null);
  const ticks = useRef<(HTMLSpanElement | null)[]>([]);
  const fill = useRef<HTMLSpanElement>(null);
  const knobs = useRef<(HTMLDivElement | null)[]>([]);
  const marks = useRef<(HTMLElement | null)[]>([]);
  const pills = useRef<(HTMLSpanElement | null)[]>([]);
  const texts = useRef<(HTMLSpanElement | null)[]>([]);
  const pointers = useRef<(HTMLSpanElement | null)[]>([]);
  const engine = useRef<Engine | null>(null);

  useLayoutEffect(() => {
    latest.current = values;
    commitRef.current = onValueCommit;
    changeRef.current = onValueChange;
    controlledRef.current = value !== undefined;
    live.current = { min, max, step, gap, large, decimals, values, reduced, disabled, presets: shownPresets, magnet, emit, commit };
    engine.current?.sync();
  });

  useLayoutEffect(() => {
    const e = createEngine(live, { root, scale, ticks, fill, knobs, marks, pills, texts, pointers }, setDragging);
    engine.current = e;
    const node = scale.current;
    const fit = () => {
      const width = node?.getBoundingClientRect().width ?? 0;
      const next = clamp(Math.round((width - INSET * 2) / PITCH) + 1, 12, 121);
      setTickCount(current => current === next ? current : next);
      e.measure();
    };
    fit();
    const resize = new ResizeObserver(fit);
    if (node) resize.observe(node);
    let inView = true;
    const update = () => e.setVisible(inView && document.visibilityState === "visible");
    const io = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; update(); });
    if (node) io.observe(node);
    document.addEventListener("visibilitychange", update);
    return () => { resize.disconnect(); io.disconnect(); document.removeEventListener("visibilitychange", update); e.dispose(); engine.current = null; };
  }, []);

  useEffect(() => { engine.current?.measure(); }, [min, max, tickCount]);

  const names = thumbLabels ?? [`${label}, minimum`, `${label}, maximum`];
  const texts3 = [formatValue(values[0]), formatValue(values[1]), values[0] === values[1] ? formatValue(values[0]) : `${formatValue(values[0])} – ${formatValue(values[1])}`];
  const rootStyle = { ...(accent ? { "--lr-accent": accent } : null), ...style } as CSSProperties;

  return <div ref={root} className={[styles.root, className].filter(Boolean).join(" ")} style={rootStyle} role="group" aria-label={label} data-disabled={disabled || undefined} data-dragging={dragging !== null || undefined}>
    <span className={styles.label}>{label}</span>
    <div className={styles.bubbles} aria-hidden="true">
      {[0, 1, 2, 3, 4, 5].map(k => <span key={k} ref={node => { pills.current[k] = node; }} className={k % 3 === 1 ? styles.mid : styles.cap} />)}
      <span ref={node => { pills.current[6] = node; }} className={styles.bridge} />
      {[0, 1].map(i => <span key={`p${i}`} ref={node => { pointers.current[i] = node; }} className={styles.pointer} />)}
      {texts3.map((text, i) => <span key={`t${i}`} ref={node => { texts.current[i] = node; }} className={styles.text}>{text}</span>)}
    </div>
    <div
      ref={scale}
      className={styles.scale}
      onPointerDown={e => engine.current?.down(e)}
      onPointerMove={e => engine.current?.move(e)}
      onPointerUp={e => engine.current?.up(e)}
      onPointerCancel={e => engine.current?.up(e)}
      onLostPointerCapture={e => engine.current?.up(e)}
      onPointerLeave={() => engine.current?.hover(null)}
    >
      <div className={styles.ticks} aria-hidden="true">
        {Array.from({ length: tickCount }, (_, i) => <span key={i} ref={node => { ticks.current[i] = node; if (i === tickCount - 1) ticks.current.length = tickCount; }} className={styles.tick}><span className={styles.tickOn} /></span>)}
      </div>
      <span className={styles.track} aria-hidden="true">
        <span ref={fill} className={styles.fill} />
        {shownPresets.map(p => <span key={p.value} className={styles.stop} style={{ left: `${((p.value - min) / span) * 100}%` }} />)}
      </span>
      <div className={styles.knobs}>
        {[0, 1].map(i => <div
          key={i}
          ref={node => { knobs.current[i] = node; }}
          role="slider"
          data-index={i}
          className={styles.knob}
          tabIndex={disabled ? -1 : 0}
          aria-label={names[i]}
          aria-valuemin={i === 0 ? min : Number((values[0] + gap).toFixed(decimals))}
          aria-valuemax={i === 0 ? Number((values[1] - gap).toFixed(decimals)) : max}
          aria-valuenow={values[i]}
          aria-valuetext={formatValue(values[i])}
          aria-orientation="horizontal"
          aria-disabled={disabled || undefined}
          onKeyDown={e => engine.current?.key(i, e)}
          onFocus={() => engine.current?.focus(i, true)}
          onBlur={() => engine.current?.focus(i, false)}
        ><span className={styles.knobFace} /></div>)}
      </div>
    </div>
    {shownPresets.length ? <div className={styles.presets}>
      {shownPresets.map((p, i) => <button
        key={`${p.value}-${p.label}`}
        ref={node => { marks.current[i] = node; }}
        type="button"
        className={styles.preset}
        disabled={disabled}
        onClick={() => engine.current?.choose(i)}
        aria-label={`${p.label}, ${formatValue(p.value)}`}
      ><span className={styles.presetDot} aria-hidden="true" />{p.label}</button>)}
    </div> : null}
    {name ? values.map((v, i) => <input key={i} type="hidden" name={name} value={v} disabled={disabled} />) : null}
  </div>;
}

export default LensRange;
