"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import { Archive, Check, FolderPlus, Heart, Link2, Share } from "lucide-react";
import { motionTokens } from "../lib/motion-tokens";
import styles from "./gesture-onboarding.module.css";

/* ---------------------------------------------------------------------------------------------- */
/* Public API */

/** The gestures a step can teach. Each one comes with its own practice scene. */
export type GestureKind = "swipe" | "hold" | "double-tap" | "pull";

export interface GestureStep {
  id: string;
  gesture: GestureKind;
  /** Short name in the step list, such as "Swipe". */
  label: string;
  title: string;
  description: string;
  /** What to try, shown until the gesture is done. */
  prompt: string;
  /** Confirmation once the gesture is done, such as "Archived". */
  success: string;
}

export interface GestureOnboardingLabels {
  skip?: string;
  next?: string;
  finish?: string;
  restart?: string;
  doneTitle?: string;
  doneDescription?: string;
  steps?: string;
}

/** An onboarding carousel where each slide teaches one gesture. A hand shows the gesture on a real piece of interface, and the slide completes when you do it yourself. */
export interface GestureOnboardingProps {
  steps?: GestureStep[];
  /** Index of the first slide. */
  defaultStep?: number;
  /** Move to the next slide on its own a moment after a gesture is done. */
  autoAdvance?: boolean;
  /** Speed of the hand hint. 1 is natural; 0 holds it. */
  speed?: number;
  /** Holds the hand hint in its key pose. Gestures still work. */
  paused?: boolean;
  /** Color of the prompt, touch ripples, progress, and done marks. Defaults to the accent token. */
  accent?: string;
  labels?: GestureOnboardingLabels;
  /** Accessible name of the carousel. */
  label?: string;
  onStepComplete?: (step: GestureStep, index: number) => void;
  /** Called when the last slide is passed and the summary shows. */
  onComplete?: () => void;
  className?: string;
  style?: CSSProperties;
}

export const defaultGestureSteps: GestureStep[] = [
  { id: "swipe", gesture: "swipe", label: "Swipe", title: "Swipe to archive", description: "Slide a message to the left to clear it from your inbox. It stays safe in Archive.", prompt: "Swipe the unread message left", success: "Archived" },
  { id: "hold", gesture: "hold", label: "Press and hold", title: "Press and hold to peek", description: "Hold a photo to preview it with quick actions, without leaving the album.", prompt: "Hold the middle photo until the ring fills", success: "Preview open" },
  { id: "double-tap", gesture: "double-tap", label: "Double tap", title: "Double tap to like", description: "Tap a post twice, quickly, to like it. The heart below shows it counted.", prompt: "Tap the photo twice", success: "Liked" },
  { id: "pull", gesture: "pull", label: "Pull to refresh", title: "Pull to refresh", description: "Drag a list down from the top and let go to check for new activity.", prompt: "Pull the list down and let go", success: "Up to date" },
];

const KEY_HINTS: Record<GestureKind, string> = {
  "swipe": "With a keyboard, press the left arrow key.",
  "hold": "With a keyboard, hold Space.",
  "double-tap": "With a keyboard, press Enter twice.",
  "pull": "With a keyboard, press the down arrow key.",
};

/* ---------------------------------------------------------------------------------------------- */
/* Sample content. Every scene is laid out in stage units: the stage is 100 wide and 90 tall, and 1 unit is 1cqi. */

const ROW = 18;
const INBOX = [
  { id: "emma-collins", name: "Emma Collins", text: "Moodboard for the spring launch", time: "9:41" },
  { id: "marcus-johnson", name: "Marcus Johnson", text: "Build 2.4 is ready to test", time: "9:12", unread: true },
  { id: "jasmine-brooks", name: "Jasmine Brooks", text: "Notes from Thursday's critique", time: "Yesterday" },
  { id: "olivia-bennett", name: "Olivia Bennett", text: "Staging database is back up", time: "Yesterday" },
  { id: "daniel-kim", name: "Daniel Kim", text: "Lunch on Friday?", time: "Mon" },
];
const ACTIVITY = [
  { id: "sofia-ramirez", name: "Sofia Ramirez", text: "Commented on Hero banner v3", time: "Now" },
  { id: "chloe-nguyen", name: "Chloe Nguyen", text: "Shared the Q3 retention report", time: "2m" },
  { id: "ryan-sullivan", name: "Ryan Sullivan", text: "Assigned you Pricing page copy", time: "18m" },
  { id: "hannah-walsh", name: "Hannah Walsh", text: "Replied in Design critique", time: "1h" },
  { id: "ava-mitchell", name: "Ava Mitchell", text: "Invited you to Launch plan", time: "3h" },
];
const ALBUM = ["lisbon-tram", "lisbon-bridge", "coastline", "terracotta-waves", "sea-at-dusk", "curved-facade", "salmon-dinner", "wine-bar", "lisbon-rooftops"];
const ALBUM_TARGET = 4;
/** A 3 by 3 album centered on the stage: 25 unit photos on a 28 unit pitch, so the grid is 81 square. */
const THUMB = 25;
const PITCH = 28;
const thumbAt = (i: number) => ({ x: 9.5 + (i % 3) * PITCH, y: 4.5 + Math.floor(i / 3) * PITCH });
const ALBUM_CENTER = { x: 50, y: 45 };
const POST_CENTER = { x: 50, y: 46 };
const PREVIEW = { x: 24, y: 5, size: 52 };
const portrait = (id: string) => `/media/people/portrait/${id}.svg`;
const photoSrc = (id: string) => `/media/photos/${id}.jpg`;

/* ---------------------------------------------------------------------------------------------- */
/* Math and a tiny spring integrator. Values are plain numbers stepped inside one rAF loop. */

const TAU = Math.PI * 2;
/** Angular frequencies taken from the motion tokens: smooth and snappy, both without bounce. */
const W_SMOOTH = TAU / (motionTokens.spring.smooth.visualDuration * 1.2);
const W_SNAPPY = TAU / (motionTokens.spring.snappy.visualDuration * 1.2);
// motion: fling follows released gesture velocity; hold time and idle delay are gesture logic, not animation timing.
const W_FLING = 17;
const HOLD_TIME = .6;
const IDLE = 2.4;
const HAND = .34;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const clamp01 = (v: number) => clamp(v, 0, 1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const seg = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const out = (p: number) => 1 - (1 - p) ** 3;
const inOut = (p: number) => (p < .5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
const rubber = (d: number, dim: number, c = .55) => Math.sign(d) * (Math.abs(d) * dim * c) / (dim + c * Math.abs(d));
const f = (n: number) => (Math.abs(n) < .005 ? "0" : n.toFixed(2));

class Spring {
  x: number;
  v = 0;
  target: number;
  constructor(value: number, public omega = W_SMOOTH, public zeta = 1) {
    this.x = value;
    this.target = value;
  }
  to(target: number, velocity?: number) {
    this.target = target;
    if (velocity !== undefined) this.v = velocity;
  }
  set(value: number) {
    this.x = value;
    this.target = value;
    this.v = 0;
  }
  /** Returns true while it is still moving. */
  step(dt: number, reduced: boolean) {
    if (reduced || (Math.abs(this.x - this.target) < 1e-3 && Math.abs(this.v) < 1e-2)) {
      this.x = this.target;
      this.v = 0;
      return false;
    }
    let left = dt;
    while (left > 0) {
      const h = Math.min(1 / 240, left);
      const a = -this.omega * this.omega * (this.x - this.target) - 2 * this.zeta * this.omega * this.v;
      this.v += a * h;
      this.x += this.v * h;
      left -= h;
    }
    return true;
  }
}

/** Writes a style property (or an attribute, prefixed with @) only when its value changed. */
const written = new WeakMap<Element, Map<string, string>>();
function put(el: Element | null | undefined, key: string, value: string) {
  if (!el) return;
  let map = written.get(el);
  if (!map) written.set(el, map = new Map());
  if (map.get(key) === value) return;
  map.set(key, value);
  if (key === "#text") el.textContent = value;
  else if (key.startsWith("@")) el.setAttribute(key.slice(1), value);
  else (el as HTMLElement).style.setProperty(key, value);
}

/* ---------------------------------------------------------------------------------------------- */
/* Hint poses: where the hand is at time t of a seamless loop. Every pose starts and ends at rest. */

interface Pose {
  x: number; y: number; scale: number; press: number; opacity: number;
  /** Scene specific ghost value: how far the target follows the hand. */
  ghost: number;
  ring: number; ringOpacity: number;
  trail: number; x0: number; y0: number;
  ripples: number[];
}

function pose(kind: GestureKind, t: number): Pose {
  if (kind === "swipe") {
    const appear = out(seg(t, 0, .42)), fade = 1 - seg(t, 2.1, 2.5);
    const press = out(seg(t, .32, .46)) * (1 - out(seg(t, 1.55, 1.72)));
    const m = inOut(seg(t, .5, 1.4)), lift = out(seg(t, 1.55, 2.3));
    return {
      x: 78 - 32 * m - 3 * lift, y: 38 - 3 * lift, scale: 1 + .12 * (1 - appear) - .08 * press, press, opacity: appear * fade,
      ghost: -32 * m * (1 - inOut(seg(t, 1.58, 2.2))), ring: 0, ringOpacity: 0,
      trail: seg(t, .5, .62) * (1 - seg(t, 1.55, 1.95)), x0: 78, y0: 38, ripples: [.4],
    };
  }
  if (kind === "hold") {
    const appear = out(seg(t, 0, .42)), fade = 1 - seg(t, 2, 2.4);
    const press = out(seg(t, .32, .46)) * (1 - out(seg(t, 1.45, 1.62)));
    const lift = out(seg(t, 1.45, 2.2));
    return {
      x: 51 + 4 * (1 - appear) - 2 * lift, y: 47 + 4 * (1 - appear) - 3 * lift, scale: 1 + .12 * (1 - appear) - .08 * press, press, opacity: appear * fade,
      ghost: .12 * out(seg(t, 1.1, 1.3)) * (1 - inOut(seg(t, 1.45, 1.85))), ring: seg(t, .5, .5 + HOLD_TIME), ringOpacity: 1 - seg(t, 1.45, 1.7),
      trail: 0, x0: 0, y0: 0, ripples: [.4],
    };
  }
  if (kind === "double-tap") {
    const appear = out(seg(t, 0, .36)), fade = 1 - seg(t, 1.45, 1.85);
    const press = Math.max(out(seg(t, .3, .38)) * (1 - out(seg(t, .44, .52))), out(seg(t, .62, .7)) * (1 - out(seg(t, .76, .84))));
    const lift = out(seg(t, .9, 1.6));
    return {
      x: 58 - 1.5 * lift, y: 46 - 3 * lift, scale: 1 + .12 * (1 - appear) - .08 * press, press, opacity: appear * fade,
      ghost: 0, ring: 0, ringOpacity: 0, trail: 0, x0: 0, y0: 0, ripples: [.33, .65],
    };
  }
  const appear = out(seg(t, 0, .42)), fade = 1 - seg(t, 2.1, 2.5);
  const press = out(seg(t, .32, .46)) * (1 - out(seg(t, 1.55, 1.72)));
  const m = inOut(seg(t, .5, 1.4)), dy = 26 * m, lift = out(seg(t, 1.55, 2.3));
  return {
    x: 60 + 1.5 * lift, y: 24 + dy - 3 * lift, scale: 1 + .12 * (1 - appear) - .08 * press, press, opacity: appear * fade,
    ghost: rubber(dy, 60) * (1 - inOut(seg(t, 1.58, 2.2))), ring: 0, ringOpacity: 0,
    trail: seg(t, .5, .62) * (1 - seg(t, 1.55, 1.95)), x0: 60, y0: 24, ripples: [.4],
  };
}
const PERIOD: Record<GestureKind, number> = { "swipe": 3.1, "hold": 3, "double-tap": 2.7, "pull": 3.1 };
/** The frame shown when motion is reduced or the hint is paused: mid gesture, so it still explains itself. */
const KEY_TIME: Record<GestureKind, number> = { "swipe": 1.3, "hold": .9, "double-tap": .8, "pull": 1.3 };

/* ---------------------------------------------------------------------------------------------- */
/* Scenes. Each one owns its physics and writes its own DOM; React only renders the static markup. */

type Pt = { x: number; y: number };
interface Env { clock: number; reduced: boolean }

abstract class Scene {
  abstract readonly kind: GestureKind;
  done = false;
  interacting = false;
  /** False once the person touches the scene, so the hint never pulls the target out from under them. */
  ghostOn = true;
  master = new Spring(0, W_SNAPPY);
  hintT = 0;
  stage: HTMLElement | null = null;
  ripples: { x: number; y: number; t: number }[] = [];
  complete: () => void = () => {};
  private parts = new Map<string, Element | null>();

  bind(stage: HTMLElement | null) {
    this.stage = stage;
    this.parts.clear();
  }
  el(name: string) {
    if (!this.parts.has(name)) this.parts.set(name, this.stage?.querySelector(`[data-part="${name}"]`) ?? null);
    return this.parts.get(name) ?? null;
  }
  finish() {
    if (this.done) return;
    this.done = true;
    this.complete();
  }
  touch(p: Pt, env: Env) {
    if (env.reduced) return;
    this.ripples.push({ x: p.x, y: p.y, t: env.clock });
    if (this.ripples.length > 2) this.ripples.shift();
  }
  reset() {
    this.done = false;
    this.interacting = false;
    this.ghostOn = true;
    this.ripples = [];
    this.hintT = 0;
  }
  abstract down(p: Pt, onTarget: boolean, env: Env): boolean;
  abstract move(p: Pt, env: Env): void;
  abstract up(p: Pt, cancelled: boolean, env: Env): void;
  abstract key(e: KeyboardEvent, env: Env): boolean;
  abstract keyUp(e: KeyboardEvent, env: Env): void;
  abstract step(dt: number, env: Env): boolean;
  abstract draw(p: Pose, mix: number, env: Env): void;

  /** The hand, its contact shadow, the trail it leaves, and touch ripples, shared by every scene. */
  drawHand(p: Pose, mix: number, t: number, env: Env) {
    const o = p.opacity * mix;
    const hand = this.el("hand");
    put(hand, "@transform", `translate(${f(p.x)} ${f(p.y)}) scale(${f(HAND * p.scale)}) translate(-15 -3)`);
    put(hand, "opacity", f(o));
    const dot = this.el("contact");
    put(dot, "@cx", f(p.x));
    put(dot, "@cy", f(p.y));
    put(dot, "opacity", f(o * p.press * .5));
    const trail = this.el("trail");
    put(trail, "@d", p.trail > 0 ? `M${f(p.x0)} ${f(p.y0)}L${f(p.x)} ${f(p.y)}` : "M0 0");
    put(trail, "opacity", f(o * p.trail * .55));
    const rings: { x: number; y: number; age: number; o: number }[] = [];
    if (o > .01) for (const start of p.ripples) rings.push({ x: p.x, y: p.y, age: t - start, o });
    for (const r of this.ripples) rings.push({ x: r.x, y: r.y, age: env.clock - r.t, o: 1 });
    const live = rings.filter(r => r.age >= 0 && r.age < .55).slice(-2);
    for (let i = 0; i < 2; i++) {
      const el = this.el(`ripple-${i}`), r = live[i];
      if (!r) { put(el, "opacity", "0"); continue; }
      const k = r.age / .55;
      put(el, "@cx", f(r.x));
      put(el, "@cy", f(r.y));
      put(el, "@r", f(2 + 7 * out(k)));
      put(el, "opacity", f(.6 * (1 - k) * r.o));
    }
  }
}

class SwipeScene extends Scene {
  readonly kind = "swipe" as const;
  row = new Spring(0, W_SMOOTH);
  collapse = new Spring(0, W_SMOOTH);
  arm = new Spring(0, W_SNAPPY, .55);
  armed = false;
  archived = false;
  drag: { start: number; base: number; lastX: number; lastT: number; v: number } | null = null;
  lastGhost = 0;

  down(p: Pt, _onTarget: boolean, env: Env) {
    // The row's band, not its element: while the hint has it pulled aside, pressing the revealed action still grabs the row.
    const top = 9 + ROW;
    if (this.archived || p.y < top || p.y > top + ROW || p.x < 6 || p.x > 94) return false;
    this.row.set(this.row.x + this.lastGhost);
    this.drag = { start: p.x, base: this.row.x, lastX: this.row.x, lastT: performance.now(), v: 0 };
    this.touch(p, env);
    return true;
  }
  move(p: Pt) {
    const d = this.drag;
    if (!d) return;
    const raw = d.base + p.x - d.start;
    const x = raw > 0 ? rubber(raw, 24) : raw >= -84 ? raw : -84 + rubber(raw + 84, 16);
    const now = performance.now(), dt = (now - d.lastT) / 1000;
    if (dt > 0) d.v = d.v * .5 + ((x - d.lastX) / dt) * .5;
    d.lastX = x;
    d.lastT = now;
    this.row.set(x);
    const armed = x < -34;
    if (armed !== this.armed) {
      this.armed = armed;
      this.arm.to(armed ? 1 : 0);
    }
  }
  up(_p: Pt, cancelled: boolean) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    const v = performance.now() - d.lastT > 80 ? 0 : d.v;
    if (!cancelled && (this.armed || (v < -90 && this.row.x < -8))) this.archive(v);
    else {
      this.armed = false;
      this.arm.to(0);
      this.row.to(0, v);
    }
  }
  key(e: KeyboardEvent) {
    if (this.archived || !["ArrowLeft", "Delete", "Backspace"].includes(e.key)) return false;
    this.archive(-160);
    return true;
  }
  keyUp() {}
  archive(v: number) {
    this.archived = true;
    this.armed = true;
    this.arm.to(1);
    this.row.omega = W_FLING;
    this.row.to(-108, Math.min(v, -120));
    this.finish();
  }
  step(dt: number, env: Env) {
    let moving = this.row.step(dt, env.reduced);
    if (this.archived && this.row.x < -70 && this.collapse.target === 0) this.collapse.to(1);
    moving = this.collapse.step(dt, env.reduced) || moving;
    moving = this.arm.step(dt, env.reduced) || moving;
    return moving || this.drag !== null;
  }
  draw(p: Pose, mix: number) {
    this.lastGhost = this.ghostOn ? p.ghost * mix : 0;
    const x = this.row.x + this.lastGhost, c = this.collapse.x;
    put(this.el("row-1"), "transform", `translate3d(${f(x)}cqi, ${ROW}cqi, 0)`);
    for (let s = 2; s < INBOX.length; s++) put(this.el(`row-${s}`), "transform", `translate3d(0, ${f((s - c) * ROW)}cqi, 0)`);
    const reveal = clamp01(-x / 18);
    put(this.el("action"), "opacity", f(Math.min(1 - c, clamp01(-x / 1.5))));
    const icon = this.el("action-icon");
    put(icon, "opacity", f(reveal));
    put(icon, "transform", `translate3d(${f((1 - reveal) * 4)}cqi, 0, 0) scale(${f(.86 + .14 * reveal + .14 * this.arm.x)})`);
  }
  reset() {
    super.reset();
    this.row = new Spring(0, W_SMOOTH);
    this.collapse.set(0);
    this.arm.set(0);
    this.armed = false;
    this.archived = false;
    this.drag = null;
  }
}

class HoldScene extends Scene {
  readonly kind = "hold" as const;
  lift = new Spring(0, W_SMOOTH * .95, .8);
  ring = new Spring(0, W_SNAPPY);
  hold: { start: number; x: number; y: number } | null = null;
  ringPt: Pt = ALBUM_CENTER;
  flashAt = -10;
  open = false;
  closing = false;

  down(p: Pt, onTarget: boolean, env: Env) {
    if (this.open) {
      this.closing = true;
      return true;
    }
    if (!onTarget) return false;
    this.begin(p, env);
    this.touch(p, env);
    return true;
  }
  begin(p: Pt, env: Env) {
    this.hold = { start: env.clock, x: p.x, y: p.y };
    this.ringPt = p;
  }
  move(p: Pt) {
    if (this.hold && Math.hypot(p.x - this.hold.x, p.y - this.hold.y) > 6) this.cancel();
  }
  up() {
    if (this.closing) {
      this.closing = false;
      this.open = false;
      this.lift.to(0);
      return;
    }
    this.cancel();
  }
  cancel() {
    if (!this.hold) return;
    this.hold = null;
    this.ring.to(0);
  }
  key(e: KeyboardEvent, env: Env) {
    if (e.key === "Escape" && this.open) {
      this.open = false;
      this.lift.to(0);
      return true;
    }
    if (e.key !== " " && e.key !== "Enter") return false;
    if (e.repeat) return true;
    if (this.open) {
      this.open = false;
      this.lift.to(0);
    } else this.begin(ALBUM_CENTER, env);
    return true;
  }
  keyUp(e: KeyboardEvent) {
    if (e.key === " " || e.key === "Enter") this.cancel();
  }
  step(dt: number, env: Env) {
    if (this.hold) {
      const progress = (env.clock - this.hold.start) / HOLD_TIME;
      this.ring.set(Math.min(1, progress));
      if (progress >= 1) {
        this.hold = null;
        this.ring.set(0);
        this.flashAt = env.clock;
        this.open = true;
        this.lift.to(1);
        this.finish();
      }
    }
    let moving = this.ring.step(dt, env.reduced);
    moving = this.lift.step(dt, env.reduced) || moving;
    return moving || this.hold !== null || env.clock - this.flashAt < .5;
  }
  draw(p: Pose, mix: number, env: Env) {
    const ghost = this.ghostOn ? mix : 0;
    const lift = this.lift.x + p.ghost * ghost;
    const pressure = Math.max(this.ring.x, p.ring * p.opacity * ghost) * (1 - clamp01(this.lift.x));
    const size = PREVIEW.size * lerp(THUMB / PREVIEW.size, 1, lift) * (1 - .06 * pressure);
    const from = thumbAt(ALBUM_TARGET);
    const cx = lerp(from.x + THUMB / 2, PREVIEW.x + PREVIEW.size / 2, lift), cy = lerp(from.y + THUMB / 2, PREVIEW.y + PREVIEW.size / 2, lift);
    put(this.el("card"), "transform", `translate3d(${f(cx - size / 2 - PREVIEW.x)}cqi, ${f(cy - size / 2 - PREVIEW.y)}cqi, 0) scale(${(size / PREVIEW.size).toFixed(4)})`);
    const l = clamp01(lift);
    put(this.el("card-shade"), "opacity", f(l));
    put(this.el("dim"), "opacity", f(l));
    const m = clamp01((lift - .35) / .65);
    const menu = this.el("menu");
    put(menu, "opacity", f(m));
    put(menu, "transform", `translate3d(0, ${f((1 - m) * -3)}cqi, 0) scale(${f(.94 + .06 * m)})`);
    put(menu, "visibility", m > 0 ? "visible" : "hidden");
    // The ring: the person's own hold when there is one, otherwise the hint's.
    const age = env.clock - this.flashAt;
    let value = 0, x = this.ringPt.x, y = this.ringPt.y, scale = 1, opacity = 0;
    if (age < .45 && !env.reduced) { value = 1; scale = 1 + .5 * out(age / .45); opacity = 1 - age / .45; }
    else if (this.ring.x > .002) { value = this.ring.x; opacity = 1; }
    else if (ghost > 0) { value = p.ring; x = p.x; y = p.y; opacity = p.ringOpacity * p.opacity * mix * (p.ring > 0 ? 1 : 0); }
    const ring = this.el("ring");
    put(ring, "@transform", `translate(${f(x)} ${f(y)}) scale(${f(scale)})`);
    put(ring, "opacity", f(opacity));
    put(this.el("ring-arc"), "stroke-dashoffset", f(100 - 100 * value));
  }
  reset() {
    super.reset();
    this.lift.set(0);
    this.ring.set(0);
    this.hold = null;
    this.flashAt = -10;
    this.open = false;
    this.closing = false;
  }
}

class TapScene extends Scene {
  readonly kind = "double-tap" as const;
  press = new Spring(0, W_SNAPPY);
  pop = new Spring(0, 15, .42);
  likeScale = new Spring(1, 19, .38);
  burstAt = -10;
  burst: Pt = POST_CENTER;
  liked = false;
  count = 1284;
  downAt: { t: number; x: number; y: number } | null = null;
  lastTap: { t: number; x: number; y: number } | null = null;
  lastKey = -10;

  down(p: Pt, onTarget: boolean, env: Env) {
    if (!onTarget) return false;
    this.press.to(1);
    this.downAt = { t: env.clock, ...p };
    this.touch(p, env);
    return true;
  }
  move() {}
  up(p: Pt, cancelled: boolean, env: Env) {
    this.press.to(0);
    const d = this.downAt;
    this.downAt = null;
    if (cancelled || !d || env.clock - d.t > .35 || Math.hypot(p.x - d.x, p.y - d.y) > 6) return;
    const last = this.lastTap;
    if (last && env.clock - last.t < .38 && Math.hypot(p.x - last.x, p.y - last.y) < 14) {
      this.lastTap = null;
      this.like(p, env);
    } else this.lastTap = { t: env.clock, ...p };
  }
  key(e: KeyboardEvent, env: Env) {
    if (e.key !== "Enter" && e.key !== " ") return false;
    if (e.repeat) return true;
    this.press.to(1);
    if (env.clock - this.lastKey < .45) {
      this.lastKey = -10;
      this.like(POST_CENTER, env);
    } else this.lastKey = env.clock;
    return true;
  }
  keyUp() {
    this.press.to(0);
  }
  like(p: Pt, env: Env) {
    this.burstAt = env.clock;
    this.burst = p;
    this.pop.set(0);
    this.pop.to(1, 4);
    if (!this.liked) {
      this.liked = true;
      this.count += 1;
    }
    this.likeScale.v = 12;
    this.finish();
  }
  step(dt: number, env: Env) {
    let moving = this.press.step(dt, env.reduced);
    moving = this.pop.step(dt, env.reduced) || moving;
    moving = this.likeScale.step(dt, env.reduced) || moving;
    return moving || env.clock - this.burstAt < 1.1;
  }
  draw(_p: Pose, _mix: number, env: Env) {
    put(this.el("photo"), "transform", `scale(${(1 - .02 * this.press.x).toFixed(4)})`);
    const a = env.clock - this.burstAt, burst = this.el("burst");
    if (a < 1.1) {
      const k = seg(a, env.reduced ? .8 : .62, 1.02);
      put(burst, "@transform", `translate(${f(this.burst.x)} ${f(this.burst.y - 6 * inOut(k))}) scale(${f(this.pop.x * (1 - .2 * k) * .95)}) translate(-12 -12)`);
      put(burst, "opacity", f(1 - k));
    } else put(burst, "opacity", "0");
    const likes = this.el("likes");
    put(likes, "@data-liked", this.liked ? "true" : "false");
    put(this.el("like-icon"), "transform", `scale(${f(this.likeScale.x)})`);
    put(this.el("like-count"), "#text", this.count.toLocaleString("en-US"));
  }
  reset() {
    super.reset();
    this.press.set(0);
    this.pop.set(0);
    this.likeScale.set(1);
    this.burstAt = -10;
    this.liked = false;
    this.count = 1284;
    this.downAt = null;
    this.lastTap = null;
  }
}

class PullScene extends Scene {
  readonly kind = "pull" as const;
  pull = new Spring(0, W_SMOOTH);
  shift = new Spring(0, W_SMOOTH);
  arm = new Spring(0, W_SNAPPY, .5);
  armed = false;
  spin = 0;
  refreshAt = -1;
  refreshed = false;
  drag: { start: number; base: number; last: number; lastT: number; v: number } | null = null;
  lastGhost = 0;

  down(p: Pt, onTarget: boolean, env: Env) {
    if (!onTarget || this.refreshAt >= 0) return false;
    this.pull.set(this.pull.x + this.lastGhost);
    const base = this.pull.x > 0 ? this.pull.x * 2.2 : 0;
    this.drag = { start: p.y, base, last: this.pull.x, lastT: performance.now(), v: 0 };
    this.touch(p, env);
    return true;
  }
  move(p: Pt) {
    const d = this.drag;
    if (!d) return;
    const raw = d.base + p.y - d.start;
    const y = raw > 0 ? rubber(raw, 60) : rubber(raw, 6, .3);
    const now = performance.now(), dt = (now - d.lastT) / 1000;
    if (dt > 0) d.v = d.v * .5 + ((y - d.last) / dt) * .5;
    d.last = y;
    d.lastT = now;
    this.pull.set(y);
    const armed = y >= 15;
    if (armed !== this.armed) {
      this.armed = armed;
      this.arm.to(armed ? 1 : 0);
    }
  }
  up(_p: Pt, cancelled: boolean, env: Env) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (!cancelled && this.armed) this.refresh(env);
    else this.pull.to(0, performance.now() - d.lastT > 80 ? 0 : d.v);
  }
  key(e: KeyboardEvent, env: Env) {
    if (!["ArrowDown", "Enter", " "].includes(e.key)) return false;
    if (this.refreshAt < 0) this.refresh(env);
    return true;
  }
  keyUp() {}
  refresh(env: Env) {
    this.refreshAt = env.clock;
    this.armed = true;
    this.arm.to(1);
    this.pull.to(12);
  }
  step(dt: number, env: Env) {
    let moving = this.drag !== null;
    if (this.refreshAt >= 0) {
      moving = true;
      this.spin += dt * 420;
      if (env.clock - this.refreshAt > 1.05) {
        this.refreshAt = -1;
        this.armed = false;
        this.arm.to(0);
        this.pull.to(0);
        if (!this.refreshed) {
          this.refreshed = true;
          this.shift.to(1);
        }
        this.finish();
      }
    }
    moving = this.pull.step(dt, env.reduced) || moving;
    moving = this.shift.step(dt, env.reduced) || moving;
    moving = this.arm.step(dt, env.reduced) || moving;
    return moving;
  }
  draw(p: Pose, mix: number, env: Env) {
    this.lastGhost = this.ghostOn ? p.ghost * mix : 0;
    const y = this.pull.x + this.lastGhost, s = this.shift.x, refreshing = this.refreshAt >= 0;
    put(this.el("list"), "transform", `translate3d(0, ${f(Math.max(y, -3))}cqi, 0)`);
    for (let i = 0; i < ACTIVITY.length; i++) put(this.el(`row-${i}`), "transform", `translate3d(0, ${f((i - 1 + s) * ROW)}cqi, 0)`);
    put(this.el("row-0"), "opacity", f(s));
    const progress = clamp01(y / 15);
    const spinner = this.el("spinner");
    put(spinner, "opacity", f(refreshing ? 1 : clamp01((y - 2) / 6)));
    put(spinner, "transform", `translate3d(0, ${f(y / 2 - 3.2)}cqi, 0) scale(${f(.7 + .3 * progress + .16 * this.arm.x)})`);
    put(spinner, "@data-armed", this.armed ? "true" : "false");
    put(this.el("spinner-svg"), "transform", `rotate(${f(refreshing && !env.reduced ? this.spin : progress * 250)}deg)`);
    put(this.el("spinner-arc"), "stroke-dasharray", `${f(refreshing ? 72 : 80 * progress)} 100`);
  }
  reset() {
    super.reset();
    this.pull.set(0);
    this.shift.set(0);
    this.arm.set(0);
    this.armed = false;
    this.refreshAt = -1;
    this.refreshed = false;
    this.drag = null;
  }
}

const makeScene = (kind: GestureKind): Scene =>
  kind === "swipe" ? new SwipeScene() : kind === "hold" ? new HoldScene() : kind === "double-tap" ? new TapScene() : new PullScene();

/* ---------------------------------------------------------------------------------------------- */
/* The engine: one rAF loop for the carousel, every scene, and every hint. It sleeps when nothing moves, when the component is off screen, and in hidden tabs. */

class Engine {
  scenes: Scene[];
  pos: Spring;
  index: number;
  clock = 0;
  raf = 0;
  last = 0;
  onScreen = true;
  reduced = false;
  paused = false;
  speed = 1;
  lastInteract = -Infinity;
  summaryT = 0;
  active: { scene: Scene; id: number; rect: DOMRect } | null = null;
  keyScene: Scene | null = null;
  onDone: (i: number) => void = () => {};
  private cleanup: () => void;
  private slides: HTMLElement[];
  private copies: HTMLElement[];

  constructor(public root: HTMLElement, kinds: GestureKind[], index: number) {
    this.index = index;
    this.pos = new Spring(index, W_SMOOTH * .9);
    this.slides = [...root.querySelectorAll<HTMLElement>("[data-slide]")];
    this.copies = [...root.querySelectorAll<HTMLElement>("[data-copy]")];
    this.scenes = kinds.map((kind, i) => {
      const scene = makeScene(kind);
      scene.bind(root.querySelector<HTMLElement>(`[data-stage="${i}"]`));
      scene.complete = () => this.onDone(i);
      return scene;
    });
    const io = new IntersectionObserver(entries => {
      this.onScreen = entries[0]?.isIntersecting ?? true;
      if (this.onScreen) this.wake();
      else this.sleep();
    });
    io.observe(root);
    const visibility = () => (document.hidden ? this.sleep() : this.wake());
    document.addEventListener("visibilitychange", visibility);
    this.cleanup = () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", visibility);
    };
    this.render();
    this.wake();
  }
  get env(): Env {
    return { clock: this.clock, reduced: this.reduced };
  }
  get staticHint() {
    return this.reduced || this.paused || this.speed <= 0;
  }
  wake = () => {
    if (this.raf || !this.onScreen || document.hidden) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  };
  sleep() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
  destroy() {
    this.sleep();
    this.cleanup();
  }
  go(index: number) {
    if (index === this.index) return;
    this.index = index;
    this.pos.to(index);
    const scene = this.scenes[index];
    if (scene) scene.hintT = 0;
    this.summaryT = 0;
    this.wake();
  }
  reset() {
    this.scenes.forEach(scene => scene.reset());
    this.lastInteract = -Infinity;
    this.wake();
  }
  point(e: { clientX: number; clientY: number }, rect: DOMRect): Pt {
    const unit = rect.width / 100;
    return { x: (e.clientX - rect.left) / unit, y: (e.clientY - rect.top) / unit };
  }
  interacted(scene: Scene) {
    scene.ghostOn = false;
    this.lastInteract = this.clock;
    this.wake();
  }
  down(i: number, e: ReactPointerEvent<HTMLElement>) {
    const scene = this.scenes[i];
    if (!scene || i !== this.index || this.active || e.button > 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const onTarget = !!(e.target as Element).closest("[data-target]");
    const p = this.point(e, rect);
    if (!scene.down(p, onTarget, this.env)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    this.active = { scene, id: e.pointerId, rect };
    scene.interacting = true;
    this.interacted(scene);
  }
  move(e: ReactPointerEvent<HTMLElement>) {
    const a = this.active;
    if (!a || a.id !== e.pointerId) return;
    a.scene.move(this.point(e, a.rect), this.env);
    this.wake();
  }
  up(e: ReactPointerEvent<HTMLElement>, cancelled: boolean) {
    const a = this.active;
    if (!a || a.id !== e.pointerId) return;
    this.active = null;
    a.scene.up(this.point(e, a.rect), cancelled, this.env);
    a.scene.interacting = false;
    this.interacted(a.scene);
  }
  key(i: number, e: ReactKeyboardEvent<HTMLElement>) {
    const scene = this.scenes[i];
    if (!scene || i !== this.index || !scene.key(e.nativeEvent, this.env)) return;
    e.preventDefault();
    scene.interacting = true;
    this.keyScene = scene;
    this.interacted(scene);
  }
  keyUp(i: number, e: ReactKeyboardEvent<HTMLElement>) {
    const scene = this.scenes[i];
    if (!scene || scene !== this.keyScene) return;
    scene.keyUp(e.nativeEvent, this.env);
    scene.interacting = false;
    this.keyScene = null;
    this.interacted(scene);
  }

  frame = (now: number) => {
    this.raf = 0;
    const dt = Math.min(1 / 30, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.clock += dt;
    let moving = this.pos.step(dt, this.reduced);
    const live = !this.staticHint;
    this.scenes.forEach((scene, i) => {
      if (scene.step(dt, this.env)) moving = true;
      const want = i === this.index && !scene.done && !scene.interacting && this.clock - this.lastInteract > IDLE && Math.abs(this.pos.x - i) < .35;
      if (want && scene.master.x < .01 && scene.master.target === 0) {
        scene.hintT = 0;
        scene.ghostOn = true;
      }
      scene.master.to(want ? 1 : 0);
      if (scene.master.step(dt, this.reduced)) moving = true;
      if (live && (want || scene.master.x > .001)) {
        scene.hintT = (scene.hintT + dt * this.speed) % PERIOD[scene.kind];
        moving = true;
      }
      // Waiting out the idle delay before the hint comes back.
      if (i === this.index && !scene.done && !scene.interacting && scene.master.target === 0) moving = true;
    });
    if (this.index === this.scenes.length && this.summaryT < 1.2) {
      this.summaryT += dt;
      moving = true;
    }
    this.render();
    if (moving) this.raf = requestAnimationFrame(this.frame);
  };

  render() {
    const pos = this.pos.x;
    this.slides.forEach(slide => {
      const offset = Number(slide.dataset.slide) - pos, d = Math.min(1, Math.abs(offset));
      put(slide, "transform", `translate3d(calc(${f(offset * 100)}% + ${f(offset * 16)}px), 0, 0) scale(${(1 - .06 * d).toFixed(4)})`);
      put(slide, "opacity", f(1 - .5 * d));
      put(slide, "visibility", Math.abs(offset) < 1.02 ? "visible" : "hidden");
    });
    this.copies.forEach(copy => {
      const offset = Number(copy.dataset.copy) - pos, o = clamp01(1 - Math.abs(offset) * 1.8);
      put(copy, "opacity", f(o));
      put(copy, "transform", `translate3d(${f(offset * 28)}px, 0, 0)`);
      put(copy, "visibility", o > 0 ? "visible" : "hidden");
    });
    this.scenes.forEach((scene, i) => {
      if (Math.abs(pos - i) > 1.05 && scene.master.x < .001) return;
      const t = this.staticHint ? KEY_TIME[scene.kind] : scene.hintT;
      const p = pose(scene.kind, t);
      const mix = scene.master.x;
      scene.draw(p, mix, this.env);
      scene.drawHand(p, mix, t, this.env);
    });
    const k = this.reduced ? 1 : this.summaryT;
    put(this.root.querySelector("[data-part=\"summary-circle\"]"), "stroke-dashoffset", f(100 - 100 * out(seg(k, .1, .6))));
    put(this.root.querySelector("[data-part=\"summary-check\"]"), "stroke-dashoffset", f(100 - 100 * out(seg(k, .45, .85))));
  }
}

/* ---------------------------------------------------------------------------------------------- */
/* Scene markup */

function Avatar({ id }: { id: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- registry components stay framework agnostic.
  return <img className={styles.avatar} src={portrait(id)} alt="" draggable={false} decoding="async" loading="lazy" />;
}

function ListRow({ item, part, y, children }: { item: { id: string; name: string; text: string; time: string; unread?: boolean }; part: string; y: number; children?: ReactNode }) {
  return <div className={styles.row} data-part={part} data-unread={item.unread ? "" : undefined} style={{ transform: `translate3d(0, ${y}cqi, 0)` }} {...(item.unread ? { "data-target": "" } : {})}>
    <Avatar id={item.id} />
    <span className={styles.rowText}>
      <span className={styles.rowName}>{item.name}</span>
      <span className={styles.rowSub}>{item.text}</span>
    </span>
    <span className={styles.rowMeta}>
      <span className={styles.rowTime}>{item.time}</span>
      {item.unread && <span className={styles.unreadDot} />}
    </span>
    {children}
  </div>;
}

interface SceneProps { active: boolean; describedBy: string; onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => void; onKeyUp: (e: ReactKeyboardEvent<HTMLElement>) => void }

function SwipeMarkup({ active, describedBy, onKeyDown, onKeyUp }: SceneProps) {
  const target = INBOX[1];
  return <>
    <span className={styles.sceneTitle} aria-hidden="true">Inbox</span>
    <div className={styles.panel} role="button" tabIndex={active ? 0 : -1} aria-label={`Unread message from ${target.name}: ${target.text}`} aria-describedby={describedBy} onKeyDown={onKeyDown} onKeyUp={onKeyUp}>
      <div className={styles.swipeAction} data-part="action" aria-hidden="true">
        <span className={styles.actionIcon} data-part="action-icon"><Archive size={16} strokeWidth={1.75} />Archive</span>
      </div>
      {INBOX.map((item, i) => <ListRow key={item.id} item={item} part={`row-${i}`} y={i * ROW} />)}
    </div>
  </>;
}

function HoldMarkup({ active, describedBy, onKeyDown, onKeyUp }: SceneProps) {
  const from = thumbAt(ALBUM_TARGET);
  return <>
    {ALBUM.map((id, i) => {
      if (i === ALBUM_TARGET) return null;
      const at = thumbAt(i);
      // eslint-disable-next-line @next/next/no-img-element -- registry components stay framework agnostic.
      return <img key={id} className={styles.thumb} src={photoSrc(id)} alt="" draggable={false} decoding="async" loading="lazy" style={{ left: `${at.x}cqi`, top: `${at.y}cqi` }} />;
    })}
    <div className={styles.dim} data-part="dim" aria-hidden="true" />
    <div className={styles.card} data-part="card" data-target="" role="button" tabIndex={active ? 0 : -1} aria-label="Photo: the sea at dusk, Lisbon" aria-describedby={describedBy} onKeyDown={onKeyDown} onKeyUp={onKeyUp}
      style={{ transform: `translate3d(${from.x - PREVIEW.x}cqi, ${from.y - PREVIEW.y}cqi, 0) scale(${(THUMB / PREVIEW.size).toFixed(4)})` }}>
      <span className={styles.cardShade} data-part="card-shade" aria-hidden="true" />
      {/* eslint-disable-next-line @next/next/no-img-element -- registry components stay framework agnostic. */}
      <img className={styles.cardImage} src={photoSrc(ALBUM[ALBUM_TARGET])} alt="" draggable={false} decoding="async" loading="lazy" />
    </div>
    <div className={styles.menu} data-part="menu" aria-hidden="true">
      <span className={styles.menuItem}>Share<Share size={15} strokeWidth={1.75} /></span>
      <span className={styles.menuItem}>Add to album<FolderPlus size={15} strokeWidth={1.75} /></span>
      <span className={styles.menuItem}>Copy link<Link2 size={15} strokeWidth={1.75} /></span>
    </div>
  </>;
}

function TapMarkup({ active, describedBy, onKeyDown, onKeyUp }: SceneProps) {
  return <>
    <div className={styles.postHeader} aria-hidden="true">
      <Avatar id="mateo-alvarez" />
      <span className={styles.rowText}>
        <span className={styles.rowName}>Mateo Alvarez</span>
        <span className={styles.rowSub}>Lisbon, Portugal</span>
      </span>
    </div>
    <div className={styles.photo} data-part="photo" data-target="" role="button" tabIndex={active ? 0 : -1} aria-label="Post by Mateo Alvarez: rooftops of Lisbon" aria-describedby={describedBy} onKeyDown={onKeyDown} onKeyUp={onKeyUp}>
      {/* eslint-disable-next-line @next/next/no-img-element -- registry components stay framework agnostic. */}
      <img src={photoSrc("lisbon-rooftops")} alt="" draggable={false} decoding="async" loading="lazy" />
    </div>
    <div className={styles.likes} data-part="likes" data-liked="false">
      <span className={styles.likeIcon} data-part="like-icon" aria-hidden="true"><Heart size={18} strokeWidth={1.75} /></span>
      <span><span className={styles.count} data-part="like-count">1,284</span> likes</span>
      <span className={styles.likesTime}>2h</span>
    </div>
  </>;
}

function PullMarkup({ active, describedBy, onKeyDown, onKeyUp }: SceneProps) {
  return <>
    <span className={styles.sceneTitle} aria-hidden="true">Activity</span>
    <div className={styles.panel} data-target="" role="button" tabIndex={active ? 0 : -1} aria-label="Activity list" aria-describedby={describedBy} onKeyDown={onKeyDown} onKeyUp={onKeyUp}>
      <div className={styles.spinner} data-part="spinner" aria-hidden="true">
        <svg viewBox="0 0 24 24" data-part="spinner-svg"><circle cx="12" cy="12" r="9" pathLength={100} data-part="spinner-arc" /></svg>
      </div>
      <div className={styles.list} data-part="list">
        {ACTIVITY.map((item, i) => <ListRow key={item.id} item={item} part={`row-${i}`} y={(i - 1) * ROW} />)}
      </div>
    </div>
  </>;
}

const HAND_PATH = "M11 26V7a4 4 0 0 1 8 0v14a3.5 3.5 0 0 1 7 0v2.5a3.25 3.25 0 0 1 6.5 0V26a2.9 2.9 0 0 1 5.8 0v10c0 8-3 13-5 17H16.5c-1.5-4-4.5-7-8-10.5L3.4 36.7a3 3 0 0 1 4.4-4.1L11 35.5Z";
const HEART_PATH = "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z";

function Overlay({ uid, kind }: { uid: string; kind: GestureKind }) {
  return <svg className={styles.overlay} viewBox="0 0 100 90" aria-hidden="true">
    <defs>
      <filter id={`${uid}-lift`} x="-50%" y="-50%" width="200%" height="200%">
        <feDropShadow dx="0" dy="1.6" stdDeviation="1.8" className={styles.handShadow} />
      </filter>
    </defs>
    <path className={styles.trail} data-part="trail" d="M0 0" opacity="0" />
    <circle className={styles.ripple} data-part="ripple-0" cx="0" cy="0" r="0" opacity="0" />
    <circle className={styles.ripple} data-part="ripple-1" cx="0" cy="0" r="0" opacity="0" />
    {kind === "hold" && <g data-part="ring" opacity="0">
      <circle className={styles.ringTrack} r="8.5" />
      <circle className={styles.ringArc} data-part="ring-arc" r="8.5" pathLength={100} strokeDasharray="100" strokeDashoffset="100" transform="rotate(-90)" />
    </g>}
    {kind === "double-tap" && <g data-part="burst" opacity="0" filter={`url(#${uid}-lift)`}>
      <path className={styles.burst} d={HEART_PATH} />
    </g>}
    <circle className={styles.contact} data-part="contact" r="2.4" opacity="0" />
    <g data-part="hand" opacity="0" filter={`url(#${uid}-lift)`}>
      <path className={styles.hand} d={HAND_PATH} />
      <path className={styles.handCrease} d="M19 21v5M26 23.5v4.5M32.5 26v4M13.2 8.2a1.8 1.8 0 0 1 3.6 0" />
    </g>
  </svg>;
}

function SummaryMarkup({ steps, done, labelsDone }: { steps: GestureStep[]; done: Record<string, boolean>; labelsDone: string }) {
  return <div className={styles.summary}>
    <svg className={styles.summaryBadge} viewBox="0 0 48 48" aria-hidden="true">
      <circle className={styles.summaryTrack} cx="24" cy="24" r="21" />
      <circle className={styles.summaryCircle} data-part="summary-circle" cx="24" cy="24" r="21" pathLength={100} strokeDasharray="100" strokeDashoffset="100" transform="rotate(-90 24 24)" />
      <path className={styles.summaryCheck} data-part="summary-check" d="M15.5 24.5l5.5 5.5 11.5-12" pathLength={100} strokeDasharray="100" strokeDashoffset="100" />
    </svg>
    <ul className={styles.summaryList} aria-label={labelsDone}>
      {steps.map(step => <li key={step.id} data-done={done[step.id] ? "true" : "false"}>{done[step.id] ? <Check size={14} strokeWidth={2} aria-hidden="true" /> : <span className={styles.summarySkip} aria-hidden="true" />}{step.label}{done[step.id] ? "" : <span className={styles.srOnly}>, skipped</span>}</li>)}
    </ul>
  </div>;
}

/* ---------------------------------------------------------------------------------------------- */

export function GestureOnboarding({
  steps = defaultGestureSteps,
  defaultStep = 0,
  autoAdvance = true,
  speed = 1,
  paused = false,
  accent,
  labels,
  label = "Gesture onboarding",
  onStepComplete,
  onComplete,
  className,
  style,
}: GestureOnboardingProps) {
  const text = {
    skip: "Skip", next: "Next", finish: "Finish", restart: "Practice again",
    doneTitle: "You're all set", doneDescription: "These gestures work across the app. You can replay this guide any time from Settings.", steps: "Steps",
    ...labels,
  };
  const count = steps.length;
  const reduced = !!useReducedMotion();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const rootRef = useRef<HTMLElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const tabsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const timerRef = useRef<number | undefined>(undefined);
  const [index, setIndex] = useState(() => clamp(Math.round(defaultStep), 0, Math.max(0, count - 1)));
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState("");
  const indexRef = useRef(index);
  // Slides and copies take their resting styles from the first index only. After that the engine owns them, so a React render at a step change never snaps a slide to its destination for a frame.
  const [first] = useState(index);
  const kinds = steps.map(step => step.gesture).join(",");
  const summary = index >= count;

  const latest = useRef({ steps, autoAdvance, onStepComplete, onComplete, text });
  useEffect(() => { latest.current = { steps, autoAdvance, onStepComplete, onComplete, text }; });

  const navigate = useCallback((next: number, announce = true) => {
    const { steps: list, text: t } = latest.current;
    const target = clamp(next, 0, list.length);
    window.clearTimeout(timerRef.current);
    indexRef.current = target;
    setIndex(target);
    if (target === list.length) latest.current.onComplete?.();
    if (announce) setMessage(target === list.length ? `${t.doneTitle}. ${t.doneDescription}` : `Step ${target + 1} of ${list.length}: ${list[target].title}. ${list[target].prompt}.`);
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const engine = new Engine(root, kinds.split(",") as GestureKind[], indexRef.current);
    engine.onDone = i => {
      const { steps: list, autoAdvance: auto, onStepComplete: cb } = latest.current;
      const step = list[i];
      if (!step) return;
      setDone(prev => ({ ...prev, [step.id]: true }));
      setMessage(`${step.success}. ${i + 1 < list.length ? "Step done." : "All steps done."}`);
      cb?.(step, i);
      if (auto) {
        window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => {
          if (indexRef.current === i) navigate(i + 1);
        }, 1300);
      }
    };
    engineRef.current = engine;
    return () => {
      engine.destroy();
      engineRef.current = null;
      window.clearTimeout(timerRef.current);
    };
  }, [kinds, navigate]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.reduced = reduced;
    engine.paused = paused;
    engine.speed = speed;
    engine.wake();
  }, [reduced, paused, speed, kinds]);

  useEffect(() => {
    engineRef.current?.go(index);
  }, [index]);

  const restart = () => {
    engineRef.current?.reset();
    setDone({});
    navigate(0);
  };
  const isDone = (i: number) => !!done[steps[i]?.id];
  const primary = summary ? "restart" : isDone(index) ? (index === count - 1 ? "finish" : "next") : "skip";
  const onAction = () => (summary ? restart() : navigate(index + 1));

  const onTabKey = (e: ReactKeyboardEvent<HTMLButtonElement>, i: number) => {
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? (i + 1) % count : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (i - 1 + count) % count : e.key === "Home" ? 0 : e.key === "End" ? count - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    navigate(next);
    tabsRef.current[next]?.focus();
  };

  const completed = steps.filter(step => done[step.id]).length;
  const rootStyle = { ...style, ...(accent ? { "--go-accent": accent } : null) } as CSSProperties;

  return <section ref={rootRef} className={[styles.root, className].filter(Boolean).join(" ")} style={rootStyle} aria-roledescription="carousel" aria-label={label}>
    <div className={styles.shell}>
      <div className={styles.viewport}>
        {steps.map((step, i) => {
          const engine = () => engineRef.current;
          const sceneProps: SceneProps = {
            active: i === index,
            describedBy: `${uid}-hint-${i}`,
            onKeyDown: e => engine()?.key(i, e),
            onKeyUp: e => engine()?.keyUp(i, e),
          };
          return <div key={step.id} className={styles.slide} data-slide={i} id={`${uid}-slide-${i}`} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${count}: ${step.label}`} inert={i !== index}
            style={{ transform: `translate3d(calc(${(i - first) * 100}% + ${(i - first) * 16}px), 0, 0)`, visibility: i === first ? "visible" : "hidden" }}>
            <div className={styles.stage} data-stage={i} data-kind={step.gesture}
              onPointerDown={e => engine()?.down(i, e)}
              onPointerMove={e => engine()?.move(e)}
              onPointerUp={e => engine()?.up(e, false)}
              onPointerCancel={e => engine()?.up(e, true)}
              onContextMenu={e => e.preventDefault()}>
              {step.gesture === "swipe" ? <SwipeMarkup {...sceneProps} /> : step.gesture === "hold" ? <HoldMarkup {...sceneProps} /> : step.gesture === "double-tap" ? <TapMarkup {...sceneProps} /> : <PullMarkup {...sceneProps} />}
              <Overlay uid={`${uid}-${i}`} kind={step.gesture} />
              <span id={`${uid}-hint-${i}`} className={styles.srOnly}>{step.prompt}. {KEY_HINTS[step.gesture]}</span>
            </div>
          </div>;
        })}
        <div className={styles.slide} data-slide={count} id={`${uid}-slide-${count}`} role="group" aria-roledescription="slide" aria-label={text.doneTitle} inert={!summary}
          style={{ transform: `translate3d(calc(${(count - first) * 100}% + ${(count - first) * 16}px), 0, 0)`, visibility: first === count ? "visible" : "hidden" }}>
          <div className={styles.stage} data-kind="summary"><SummaryMarkup steps={steps} done={done} labelsDone={`${completed} of ${count} gestures practiced`} /></div>
        </div>
      </div>

      <div className={styles.side}>
        <div className={styles.copies}>
          {steps.map((step, i) => <div key={step.id} className={styles.copy} data-copy={i} aria-hidden={i !== index} style={{ opacity: i === first ? 1 : 0, visibility: i === first ? "visible" : "hidden" }}>
            <h3 className={styles.title}>{step.title}</h3>
            <p className={styles.description}>{step.description}</p>
            <p className={styles.status} data-done={isDone(i) ? "true" : "false"}>
              <span className={styles.prompt} aria-hidden={isDone(i)}>{step.prompt}</span>
              <span className={styles.success} aria-hidden={!isDone(i)}><Check size={16} strokeWidth={2} aria-hidden="true" />{step.success}</span>
            </p>
          </div>)}
          <div className={styles.copy} data-copy={count} aria-hidden={!summary} style={{ opacity: first === count ? 1 : 0, visibility: first === count ? "visible" : "hidden" }}>
            <h3 className={styles.title}>{text.doneTitle}</h3>
            <p className={styles.description}>{text.doneDescription}</p>
            <p className={styles.status} data-done="true">
              <span className={styles.success}><Check size={16} strokeWidth={2} aria-hidden="true" />{completed} of {count} practiced</span>
            </p>
          </div>
        </div>

        <div className={styles.footer}>
          <div className={styles.steps} role="tablist" aria-label={text.steps}>
            {steps.map((step, i) => <button key={step.id} ref={node => { tabsRef.current[i] = node; }} type="button" role="tab" className={styles.tab}
              aria-selected={i === index} aria-controls={`${uid}-slide-${i}`} tabIndex={i === (summary ? 0 : index) ? 0 : -1}
              aria-label={`${step.label}${isDone(i) ? ", done" : ""}`} data-done={isDone(i) ? "true" : "false"} data-current={i === index ? "true" : "false"}
              onClick={() => navigate(i)} onKeyDown={e => onTabKey(e, i)}>
              <span className={styles.indicator} aria-hidden="true">
                <span className={styles.indicatorNumber}>{i + 1}</span>
                <Check className={styles.indicatorCheck} size={12} strokeWidth={2.25} />
              </span>
              <span className={styles.tabLabel}>{step.label}</span>
            </button>)}
          </div>
          <button type="button" className={styles.action} data-variant={primary === "skip" ? "quiet" : "primary"} onClick={onAction}>
            {(["skip", "next", "finish", "restart"] as const).map(key => <span key={key} className={styles.actionLabel} data-on={primary === key ? "true" : "false"} aria-hidden={primary !== key}>{text[key]}</span>)}
          </button>
        </div>
      </div>
    </div>
    <p className={styles.srOnly} aria-live="polite">{message}</p>
  </section>;
}

export default GestureOnboarding;
