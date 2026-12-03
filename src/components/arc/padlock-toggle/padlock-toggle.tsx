"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, FocusEvent as ReactFocusEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, RefObject } from "react";
import styles from "./padlock-toggle.module.css";

/**
 * A privacy or encryption switch shaped as a polished steel padlock. Click it, press Space, or push the shackle down with a
 * finger: the shackle swings shut, slams into the body with a snap, the body bounces and the keyhole lights up in the accent
 * while the label rolls from Public to Private. Unlocking pops the shackle up against its collar and swivels it open.
 */
export interface PadlockToggleProps {
  /** Controlled locked state. Leave it out for uncontrolled use. */
  checked?: boolean;
  /** Initial locked state when uncontrolled. */
  defaultChecked?: boolean;
  /** Called when a click, a key press or a drag asks to lock (true) or unlock (false). */
  onCheckedChange?: (locked: boolean) => void;
  /** Called at the physical moment: when the shackle lands in the body (true) or hits its collar on the way out (false). Good for a sound. */
  onSnap?: (locked: boolean) => void;
  /** State word shown while locked. */
  onLabel?: string;
  /** State word shown while unlocked. */
  offLabel?: string;
  /** Line under the state word while locked. Pass an empty string to hide it. */
  onDescription?: string;
  /** Line under the state word while unlocked. Pass an empty string to hide it. */
  offDescription?: string;
  /** Accessible name of the switch. Defaults to the locked state word, so a screen reader says "Private, switch, on". */
  label?: string;
  /** Width of the padlock in pixels. It shrinks to fit narrow containers. */
  size?: number;
  /** Submits "on" with a form under this name while locked. */
  name?: string;
  /** A short vibration on the snap and the pop, on devices that support it. */
  haptics?: boolean;
  disabled?: boolean;
  /** Any CSS color for the keyhole light. Defaults to the accent. */
  accent?: string;
  className?: string;
  style?: CSSProperties;
}

/* Geometry in padlock units: the padlock box is 120 wide and 176 tall. Keep in step with padlock-toggle.module.css. */
const BOX_W = 120;
const BOX_H = 176;
const SHACKLE_H = 112;
const SHACKLE_W = 92;
/** Shackle path in its own box. The long leg on the left stays in the body; the short leg on the right is the one that latches. */
const SHACKLE_D = "M16 108V40a30 30 0 0 1 60 0v32";
const GROOVE_D = "M76 66v3";
const KEYHOLE_D = "M15 7.9a4.6 4.6 0 0 1 2.3 8.58l1.3 6.72a1 1 0 0 1-1 1.2h-5.2a1 1 0 0 1-1-1.2l1.3-6.72A4.6 4.6 0 0 1 15 7.9Z";

/* Travel, in padlock units and degrees */
/** How high the open shackle rests. */
const LIFT = 22;
/** Extra travel past open before the shackle hits its retaining collar. */
const COLLAR = 6;
/** Below this height a closing shackle is caught by the latch and pulled in. */
const LATCH = 7;
/** Height at which the short leg clears the top of the body, so it has to line up with its hole below it. */
const CLEAR = 18;
/** How far a locked shackle has to be pulled before the latch lets go, and how much it gives before that. */
const PULL = 12;
const PLAY = 3.2;
/** The open shackle swivels about its long leg toward you and leans back. */
const SWIVEL = -36;
const LEAN = -7;
const SHEEN_W = .44;
const SUB = 1 / 240;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (t: number) => { const c = clamp(t, 0, 1); return c * c * (3 - 2 * c); };
/** Rubber band: gives way freely at first, then ever more stiffly, never passing c. */
const rubber = (d: number, c: number) => c * (1 - Math.exp(-d / c));
const f = (n: number, digits = 3) => n.toFixed(digits);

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
  if (key === "transform" || key === "opacity" || key.startsWith("--")) (node as HTMLElement).style.setProperty(key, value);
  else node.setAttribute(key, value);
}

type Spring = { x: number; v: number };
const spring = (x: number): Spring => ({ x, v: 0 });
/** Semi implicit Euler step of a damped spring toward target. */
const stepSpring = (s: Spring, target: number, k: number, c: number, h: number) => {
  s.v += (-k * (s.x - target) - c * s.v) * h;
  s.x += s.v * h;
};

type NodeKey = "pad" | "rig" | "floor" | "lock" | "top" | "ao" | "shackle" | "spec" | "shade" | "front" | "sheen" | "sweep" | "spill" | "glow" | "bloom" | "ring";
type NodeMap = Partial<Record<NodeKey, Element | null>>;

interface Live {
  reduced: boolean;
  disabled: boolean;
  haptics: boolean;
  request: (locked: boolean) => void;
  onSnap?: (locked: boolean) => void;
}

interface Drag {
  id: number;
  x0: number;
  y0: number;
  /** Pixels per padlock unit, read once per press. */
  unit: number;
  lift0: number;
  moved: boolean;
  /** The latch caught or released: the pointer no longer drives the shackle. */
  done: boolean;
  /** Where the pointer puts the shackle before any stop, in units. Positive is up. */
  raw: number;
  samples: { t: number; x: number }[];
}

/** Resting pose written into the markup, so the first paint matches the state before the loop starts. */
function restPose(locked: boolean) {
  return {
    shackle: `translate3d(0, ${f(-(locked ? 0 : LIFT) / SHACKLE_H * 100)}%, 0) perspective(320px) rotateY(${locked ? 0 : SWIVEL}deg) rotate(${locked ? 0 : LEAN}deg)`,
    glow: locked ? ".9" : "0",
    bloom: locked ? ".5" : "0",
    spill: locked ? ".62" : "0",
    shade: locked ? "0" : ".3",
    ao: locked ? "1" : "0",
  };
}

/**
 * The physical model and the frame loop. Lift, swivel, lean, the body bounce and squash, the tilt toward the pointer, the sheen
 * and the keyhole light are springs stepped at 240 Hz inside one requestAnimationFrame loop and written straight to the DOM.
 * React renders only when the locked state changes.
 */
function createEngine(live: RefObject<Live>, n: NodeMap, initial: boolean) {
  const s = {
    locked: initial,
    /** The keyhole is lit once the shackle has landed, not when the lock is asked for. */
    lit: initial,
    /** The next landing is the payoff: it gets the bounce, the flash and the ring. */
    armed: false,
    /** The pop is waiting to hit the collar. */
    popping: false,
    lift: spring(initial ? 0 : LIFT),
    swivel: spring(initial ? 0 : SWIVEL),
    lean: spring(initial ? 0 : LEAN),
    bodyY: spring(0),
    squash: spring(0),
    press: spring(0),
    tiltX: spring(0),
    tiltY: spring(0),
    sheen: spring(.5),
    sheenO: .42,
    glow: spring(initial ? 1 : 0),
    flash: 0,
    ring: -1,
    sweep: -1,
    sway: initial ? 0 : 1,
    hover: false,
    focus: false,
    px: .5,
    py: .5,
    pressing: false,
    keyPress: false,
    rect: null as DOMRect | null,
    drag: null as Drag | null,
    time: 0,
    acc: 0,
    last: 0,
    frame: 0,
    running: false,
    visible: false,
    fade: false,
  };

  const buzz = (ms: number) => {
    if (!live.current.haptics) return;
    try { navigator.vibrate?.(ms); } catch { /* not supported */ }
  };
  const snap = (locked: boolean) => {
    const cb = live.current.onSnap;
    if (cb) queueMicrotask(() => cb(locked));
  };

  /** The landing: the body dips and squashes, the lock nods, the keyhole ignites past full and a ring and a glint run out. */
  const impact = (speed: number) => {
    const k = clamp(speed / 450, .4, 1);
    s.armed = false;
    s.lit = true;
    s.bodyY.v += 70 * k;
    s.squash.v += 1 * k;
    s.tiltX.v -= 26 * k;
    s.lean.v += 34 * k;
    s.flash = Math.max(s.flash, .6 + .4 * k);
    s.glow.v += 4 * k;
    s.ring = 0;
    s.sweep = 0;
    buzz(12);
    snap(true);
  };

  /** Drops every spring onto its target: the reduced motion pose. */
  const settle = () => {
    const open = !s.locked;
    s.lit = s.locked;
    s.armed = false;
    s.popping = false;
    s.lift = spring(open ? LIFT : 0);
    s.swivel = spring(open ? SWIVEL : 0);
    s.lean = spring(open ? LEAN : 0);
    s.bodyY = spring(0);
    s.squash = spring(0);
    s.press = spring(0);
    s.tiltX = spring(0);
    s.tiltY = spring(0);
    s.sheen = spring(.5);
    s.sheenO = .42;
    s.glow = spring(s.lit ? 1 : 0);
    s.flash = 0;
    s.ring = -1;
    s.sweep = -1;
    s.sway = 0;
    s.time = 0;
  };

  const physics = (h: number) => {
    const d = s.drag;
    s.time += h;

    /* Shackle height */
    if (d && d.moved && !d.done) {
      if (s.locked) {
        /* Latched: the shackle gives a little against the latch, then lets go and pops. */
        if (d.raw > PULL) {
          d.done = true;
          commit(false, true);
        } else {
          s.lift.x = rubber(Math.max(0, d.raw), PLAY);
        }
      } else {
        /* Open: follows the finger one to one, rubber bands into the collar, and rests on the body until the leg lines up. */
        const floor = CLEAR * smooth(Math.abs(s.swivel.x) / 14);
        let x = d.raw > LIFT ? LIFT + rubber(d.raw - LIFT, COLLAR) : d.raw;
        if (x < floor) x = floor;
        s.lift.x = Math.max(0, x);
        if (d.raw < LATCH && Math.abs(s.swivel.x) < 5) {
          d.done = true;
          s.lift.v = Math.min(velocity(d), -300);
          commit(true, true);
        }
      }
    } else {
      const aligned = CLEAR * smooth(Math.abs(s.swivel.x) / 14);
      /* A press on the open lock dips the shackle a little: the anticipation before it closes. */
      const target = s.locked ? aligned : LIFT - (s.pressing || s.keyPress ? 3 : 0);
      const k = s.locked ? 1150 : 420;
      const c = s.locked ? 30 : 16;
      let a = -k * (s.lift.x - target) - c * s.lift.v;
      /* The latch catches the short leg and pulls it home: the snap. */
      if (s.locked && s.lift.x < LATCH && Math.abs(s.swivel.x) < 5) a -= 6000 * (1 - Math.max(0, s.lift.x) / LATCH);
      s.lift.v += a * h;
      s.lift.x += s.lift.v * h;
      if (s.lift.x < 0) {
        const speed = -s.lift.v;
        s.lift.x = 0;
        s.lift.v = speed > 60 ? speed * .12 : 0;
        if (s.armed) impact(Math.max(speed, 160));
        else if (speed > 120) s.bodyY.v += speed * .02;
      } else if (s.armed && s.lift.x < .3 && Math.abs(s.lift.v) < 30) {
        impact(160);
      }
      const top = LIFT + COLLAR;
      if (s.lift.x > top) {
        const speed = s.lift.v;
        s.lift.x = top;
        s.lift.v = -Math.abs(speed) * .32;
        s.lean.v -= Math.min(60, speed * .08);
        if (s.popping) { s.popping = false; buzz(5); snap(false); }
      } else if (s.popping && s.lift.v < 0 && s.lift.x > LIFT * .8) {
        s.popping = false;
        snap(false);
      }
    }

    /* Swivel follows the height, a little behind it: up, then around. Down, the leg swings back into line before it drops. */
    const ref = d && !d.done && d.moved && !s.locked ? d.raw : s.lift.x;
    const swivelT = s.locked ? 0 : SWIVEL * smooth((ref - 10) / (LIFT - 10));
    if (s.locked) stepSpring(s.swivel, swivelT, 620, 34, h);
    else stepSpring(s.swivel, swivelT, 190, 12.5, h);
    stepSpring(s.lean, LEAN * (s.swivel.x / SWIVEL), 210, 10, h);
    const swayT = !s.locked && !d && s.lift.x > LIFT * .7 ? 1 : 0;
    s.sway += (swayT - s.sway) * (1 - Math.exp(-h * 1.8));

    /* Body */
    stepSpring(s.bodyY, 0, 560, 17, h);
    stepSpring(s.squash, 0, 900, 22, h);
    stepSpring(s.press, s.pressing || s.keyPress ? 1 : 0, 800, 46, h);

    /* Tilt toward the pointer; a slow drift while nobody is near. */
    const reach = d ? .4 : 1;
    const tyT = s.hover ? (s.px - .5) * 16 * reach : Math.sin(s.time * .45) * 1.4;
    const txT = s.hover ? -(s.py - .5) * 11 * reach : Math.sin(s.time * .31 + 1) * .8;
    stepSpring(s.tiltY, tyT, 140, 18, h);
    stepSpring(s.tiltX, txT, 140, 18, h);

    /* Sheen: a vertical streak, the way brushed metal stretches a highlight across its grain. */
    stepSpring(s.sheen, s.hover ? s.px : .5 + .34 * Math.sin(s.time * .38), 80, 15, h);
    s.sheenO += ((s.hover || s.focus ? 1 : .42) - s.sheenO) * (1 - Math.exp(-h * 6));

    /* Keyhole light */
    if (s.lit) stepSpring(s.glow, 1, 200, 17, h);
    else stepSpring(s.glow, 0, 110, 21, h);
    s.flash *= Math.exp(-h * 3.6);
    if (s.flash < .002) s.flash = 0;
    if (s.ring >= 0) { s.ring += h / .85; if (s.ring > 1) s.ring = -1; }
    if (s.sweep >= 0) { s.sweep += h / .8; if (s.sweep > 1) s.sweep = -1; }
  };

  const velocity = (d: Drag) => {
    const list = d.samples;
    if (list.length < 2) return 0;
    const a = list[0], b = list[list.length - 1];
    const dt = (b.t - a.t) / 1000;
    return dt > .004 ? clamp((b.x - a.x) / dt, -1600, 1600) : 0;
  };

  const paint = () => {
    const breath = .5 + .5 * Math.sin(s.time * 1.4);
    const open = clamp(s.swivel.x / SWIVEL, -.3, 1.3);
    const sway = s.sway * (Math.sin(s.time * 1.9) * .8 + Math.sin(s.time * .77 + 1.3) * .45);

    put(n.rig, "transform", `perspective(720px) rotateX(${f(s.tiltX.x)}deg) rotateY(${f(s.tiltY.x)}deg) scale(${f(1 - .03 * s.press.x, 4)})`);
    put(n.lock, "transform", `translate3d(0, ${f(s.bodyY.x / BOX_H * 100)}%, 0)`);
    const squash = `scale(${f(1 + s.squash.x * .5, 4)}, ${f(1 - s.squash.x, 4)})`;
    put(n.top, "transform", squash);
    put(n.front, "transform", squash);
    put(n.floor, "transform", `translate3d(${f(-s.tiltY.x * .6)}%, 0, 0) scale(${f(1 - .03 * s.bodyY.x + .5 * s.squash.x + .03 * s.press.x, 4)}, ${f(1 - .04 * s.bodyY.x + .3 * s.squash.x, 4)})`);
    put(n.floor, "opacity", f(clamp(.8 + .06 * s.bodyY.x + .2 * s.press.x, .35, 1)));

    put(n.shackle, "transform", `translate3d(0, ${f(-s.lift.x / SHACKLE_H * 100)}%, 0) perspective(320px) rotateY(${f(s.swivel.x)}deg) rotate(${f(s.lean.x + sway)}deg)`);
    /* The highlight rides the bar: it slides as the shackle turns away from the light and as the whole lock tilts. */
    put(n.spec, "transform", `translate3d(${f((-open * 1.8 - s.tiltY.x * .12) / SHACKLE_W * 100)}%, ${f((s.tiltX.x * .12) / SHACKLE_H * 100)}%, 0)`);
    put(n.spec, "opacity", f(clamp(1 - open * .35, .4, 1)));
    put(n.shade, "opacity", f(clamp(open * .3, 0, .4)));
    /* Contact shadow where the legs enter the body: dark when seated, gone as the shackle lifts. */
    put(n.ao, "opacity", f(clamp(1 - s.lift.x / 9, 0, 1)));

    const pos = s.sheen.x + s.tiltY.x * .015;
    put(n.sheen, "transform", `translate3d(${f((pos / SHEEN_W - .5) * 100)}%, 0, 0)`);
    put(n.sheen, "opacity", f(clamp(s.sheenO + .25 * s.press.x, 0, 1)));
    if (s.sweep >= 0) {
      const p = 1 - Math.pow(1 - s.sweep, 3);
      put(n.sweep, "transform", `translate3d(${f(-130 + 560 * p)}%, 0, 0) skewX(-18deg)`);
      put(n.sweep, "opacity", f(Math.sin(Math.PI * Math.min(1, s.sweep * 1.08))));
    } else put(n.sweep, "opacity", "0");

    const g = clamp(s.glow.x, 0, 1.5);
    put(n.glow, "opacity", f(clamp(g * (.8 + .2 * breath) + s.flash * .3, 0, 1)));
    put(n.bloom, "opacity", f(clamp(g * (.38 + .2 * breath) + s.flash * .6, 0, 1)));
    put(n.bloom, "transform", `scale(${f(1 + s.flash * .8 + Math.max(0, s.glow.x - 1) * .8, 4)})`);
    put(n.spill, "opacity", f(clamp(g * (.52 + .16 * breath) + s.flash * .35, 0, 1)));
    if (s.ring >= 0) {
      const e = 1 - Math.pow(1 - s.ring, 3);
      put(n.ring, "transform", `scale(${f(.5 + 2 * e, 4)})`);
      put(n.ring, "opacity", f(Math.pow(1 - s.ring, 1.6) * .8));
    } else put(n.ring, "opacity", "0");
  };

  const loop = (now: number) => {
    const dt = s.last ? Math.min(.05, (now - s.last) / 1000) : 1 / 60;
    s.last = now;
    s.acc += dt;
    while (s.acc >= SUB) { physics(SUB); s.acc -= SUB; }
    paint();
    if (s.visible && !live.current.reduced) s.frame = requestAnimationFrame(loop);
    else { s.running = false; s.last = 0; }
  };

  const kick = () => {
    if (live.current.reduced) {
      cancelAnimationFrame(s.frame);
      s.running = false;
      settle();
      paint();
      return;
    }
    if (s.running || !s.visible) return;
    s.running = true;
    s.last = 0;
    s.frame = requestAnimationFrame(loop);
  };

  /** Locks or unlocks. User requests go out through request; prop syncs only move the metal. */
  function commit(next: boolean, user: boolean) {
    if (s.locked === next) return;
    s.locked = next;
    const L = live.current;
    if (next) {
      s.armed = true;
      s.popping = false;
    } else {
      s.armed = false;
      s.lit = false;
      s.flash = 0;
      s.popping = true;
      /* The spring behind the shackle lets go: it jumps, and the body kicks back against the release. */
      if (s.lift.x < LIFT * .5) s.lift.v = Math.max(s.lift.v, 340);
      s.bodyY.v += 22;
      s.squash.v -= .6;
      s.lean.v -= 30;
      if (!L.reduced) buzz(6);
    }
    if (user) L.request(next);
    if (L.reduced) {
      /* A short fade instead of travel: the shackle dips out and back in its new place. */
      s.fade = !s.fade;
      put(n.pad, "data-fade", s.fade ? "a" : "b");
      snap(next);
      kick();
    } else kick();
  }

  return {
    kick,
    setVisible(visible: boolean) {
      if (visible === s.visible) return;
      s.visible = visible;
      if (visible) kick();
      else { cancelAnimationFrame(s.frame); s.running = false; }
    },
    /** Follows a controlled prop, or reverts a request the parent turned down. */
    sync(locked: boolean) { commit(locked, false); },
    toggle() {
      if (live.current.disabled) return;
      commit(!s.locked, true);
    },
    down(id: number, x: number, y: number, rect: DOMRect) {
      if (live.current.disabled || s.drag) return false;
      s.rect = rect;
      s.drag = { id, x0: x, y0: y, unit: rect.width / BOX_W, lift0: s.lift.x, moved: false, done: false, raw: s.lift.x, samples: [{ t: performance.now(), x: s.lift.x }] };
      s.pressing = true;
      kick();
      return true;
    },
    move(id: number, x: number, y: number) {
      const d = s.drag;
      if (s.hover && s.rect) { s.px = clamp((x - s.rect.left) / s.rect.width, 0, 1); s.py = clamp((y - s.rect.top) / s.rect.height, 0, 1); }
      if (!d || d.id !== id) return;
      if (!d.moved && Math.hypot(x - d.x0, y - d.y0) > 5) {
        d.moved = true;
        /* Start from where the shackle is now, so a grab mid flight carries on from there. */
        d.lift0 = s.locked ? 0 : s.lift.x;
        d.y0 = y;
      }
      if (!d.moved) return;
      d.raw = d.lift0 + (d.y0 - y) / d.unit;
      const t = performance.now();
      d.samples.push({ t, x: d.raw });
      while (d.samples.length > 2 && t - d.samples[0].t > 90) d.samples.shift();
    },
    up(id: number, cancel = false) {
      const d = s.drag;
      if (!d || d.id !== id) return;
      s.drag = null;
      s.pressing = false;
      if (cancel || live.current.disabled) { kick(); return; }
      if (!d.moved) { commit(!s.locked, true); return; }
      if (d.done) return;
      const v = velocity(d);
      if (s.locked) {
        s.lift.v = Math.min(0, v * .5);
      } else {
        /* Released with momentum: a flick toward the body locks it, anything else springs back open. */
        s.lift.v = v;
        if (s.lift.x + v * .14 < LATCH + 4) commit(true, true);
      }
      kick();
    },
    hover(on: boolean, x = 0, y = 0, rect?: DOMRect) {
      if (on && rect) {
        const entering = !s.hover;
        s.rect = rect;
        s.px = clamp((x - rect.left) / rect.width, 0, 1);
        s.py = clamp((y - rect.top) / rect.height, 0, 1);
        /* The streak glides in from the side the pointer came from. */
        if (entering && !live.current.reduced) { s.sheen.x = s.px < .5 ? -.4 : 1.4; s.sheen.v = 0; }
      }
      s.hover = on;
    },
    focus(on: boolean) { s.focus = on; },
    pressKey(on: boolean) { s.keyPress = on && !live.current.disabled; },
    dispose() {
      cancelAnimationFrame(s.frame);
      s.running = false;
    },
  };
}

type Engine = ReturnType<typeof createEngine>;

export function PadlockToggle({
  checked,
  defaultChecked = false,
  onCheckedChange,
  onSnap,
  onLabel = "Private",
  offLabel = "Public",
  onDescription = "Only you and invited members can open it",
  offDescription = "Anyone with the link can view",
  label,
  size = 132,
  name,
  haptics = true,
  disabled = false,
  accent,
  className,
  style,
}: PadlockToggleProps) {
  const uid = useId().replace(/:/g, "");
  const reduced = useReducedFlag();
  const [inner, setInner] = useState(defaultChecked);
  const locked = checked ?? inner;
  /* Bumped on every request, so a controlled parent that turns one down still gets the metal moved back. */
  const [asks, setAsks] = useState(0);
  const [pose] = useState(() => restPose(locked));

  const controlled = checked !== undefined;
  const request = (next: boolean) => {
    if (!controlled) setInner(next);
    setAsks(count => count + 1);
    onCheckedChange?.(next);
  };

  /* Everything the engine reads, refreshed every render. */
  const live = useRef<Live>({ reduced, disabled, haptics, request, onSnap });
  useEffect(() => {
    live.current = { reduced, disabled, haptics, request, onSnap };
  });

  const root = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const initialLocked = useRef(locked);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    /* The engine writes to the parts marked with data-n. Their markup never changes, so one lookup after mount holds. */
    const map: NodeMap = {};
    node.querySelectorAll("[data-n]").forEach(el => { map[el.getAttribute("data-n") as NodeKey] = el; });
    const e = createEngine(live, map, initialLocked.current);
    engine.current = e;
    e.kick();

    /* Pause offscreen and in background tabs. */
    let inView = false;
    const update = () => e.setVisible(inView && document.visibilityState === "visible");
    const observer = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; update(); });
    observer.observe(node);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
      e.dispose();
      engine.current = null;
    };
  }, []);

  useEffect(() => { engine.current?.sync(locked); }, [locked, asks]);
  useEffect(() => { engine.current?.kick(); }, [reduced]);

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    if (engine.current?.down(event.pointerId, event.clientX, event.clientY, event.currentTarget.getBoundingClientRect())) {
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => engine.current?.move(event.pointerId, event.clientX, event.clientY);
  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => engine.current?.up(event.pointerId);
  const onPointerCancel = (event: ReactPointerEvent<HTMLButtonElement>) => engine.current?.up(event.pointerId, true);
  const onPointerEnter = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "touch") return;
    engine.current?.hover(true, event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
  };
  const onPointerLeave = (event: ReactPointerEvent<HTMLButtonElement>) => { if (event.pointerType !== "touch") engine.current?.hover(false); };
  /* Pointer taps are handled on release; a click with no detail comes from the keyboard. */
  const onClick = (event: ReactMouseEvent<HTMLButtonElement>) => { if (event.detail === 0) engine.current?.toggle(); };
  const isPressKey = (key: string) => key === " " || key === "Enter";
  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => { if (isPressKey(event.key) && !event.repeat) engine.current?.pressKey(true); };
  const onKeyUp = (event: ReactKeyboardEvent<HTMLButtonElement>) => { if (isPressKey(event.key)) engine.current?.pressKey(false); };
  const onFocus = (event: ReactFocusEvent<HTMLButtonElement>) => { if (event.currentTarget.matches(":focus-visible")) engine.current?.focus(true); };
  const onBlur = () => { engine.current?.focus(false); engine.current?.pressKey(false); };

  const descId = `${uid}-desc`;
  const description = locked ? onDescription : offDescription;
  const hasDescription = Boolean(onDescription || offDescription);
  const rootStyle = { "--pl-size": `${Math.max(64, size)}px`, ...(accent ? { "--pl-accent": accent } : null), ...style } as CSSProperties;

  return (
    <div
      ref={root}
      className={[styles.root, className].filter(Boolean).join(" ")}
      style={rootStyle}
      data-locked={locked ? "" : undefined}
      data-reduced={reduced ? "" : undefined}
      data-disabled={disabled ? "" : undefined}
    >
      <button
        type="button"
        role="switch"
        aria-checked={locked}
        aria-label={label ?? onLabel}
        aria-describedby={description ? descId : undefined}
        disabled={disabled}
        className={styles.pad}
        data-n="pad"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onClick={onClick}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        <span className={styles.rig} data-n="rig" aria-hidden="true">
          <span className={styles.floor} data-n="floor" />
          <span className={styles.lock} data-n="lock">
            {/* Top face of the body, behind the shackle, with the two holes the legs run through. */}
            <span className={styles.topLayer} data-n="top">
              <span className={styles.top}>
                <span className={styles.hole} data-leg="long" />
                <span className={styles.hole} data-leg="short" />
                <span className={styles.ao} data-n="ao" style={{ opacity: pose.ao }} />
              </span>
            </span>

            <span className={styles.shackle} data-n="shackle" style={{ transform: pose.shackle }}>
              <svg className={styles.art} viewBox={`0 0 ${SHACKLE_W} ${SHACKLE_H}`} focusable="false">
                <defs>
                  <linearGradient id={`${uid}-bar`} x1="0" y1="0" x2="0" y2={SHACKLE_H} gradientUnits="userSpaceOnUse">
                    <stop offset="0" className={styles.barHi} />
                    <stop offset=".45" className={styles.barMid} />
                    <stop offset="1" className={styles.barLo} />
                  </linearGradient>
                </defs>
                <path d={SHACKLE_D} className={styles.barEdge} />
                <path d={SHACKLE_D} className={styles.barBody} stroke={`url(#${uid}-bar)`} />
                <path d={SHACKLE_D} className={styles.barCore} transform="translate(-1.3 -.9)" />
                <path d={GROOVE_D} className={styles.groove} />
              </svg>
              <span className={styles.shade} data-n="shade" style={{ opacity: pose.shade }}>
                <svg className={styles.art} viewBox={`0 0 ${SHACKLE_W} ${SHACKLE_H}`} focusable="false">
                  <path d={SHACKLE_D} className={styles.shadeBar} />
                </svg>
              </span>
              <span className={styles.spec} data-n="spec">
                <svg className={styles.art} viewBox={`0 0 ${SHACKLE_W} ${SHACKLE_H}`} focusable="false">
                  <path d={SHACKLE_D} className={styles.specBar} transform="translate(-2.7 -1.8)" />
                </svg>
              </span>
            </span>

            <span className={styles.frontLayer} data-n="front">
              <span className={styles.body}>
                <span className={styles.chamfer} />
                <span className={styles.escutcheon}>
                  <span className={styles.spill} data-n="spill" style={{ opacity: pose.spill }} />
                  <svg className={styles.keyhole} viewBox="0 0 30 30" focusable="false">
                    <defs>
                      <linearGradient id={`${uid}-well`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" className={styles.wellTop} />
                        <stop offset="1" className={styles.wellBottom} />
                      </linearGradient>
                    </defs>
                    <path d={KEYHOLE_D} fill={`url(#${uid}-well)`} />
                  </svg>
                  <svg className={styles.glow} viewBox="0 0 30 30" focusable="false" data-n="glow" style={{ opacity: pose.glow }}>
                    <defs>
                      <radialGradient id={`${uid}-lit`} cx="15" cy="13" r="11" gradientUnits="userSpaceOnUse">
                        <stop offset="0" className={styles.litCore} />
                        <stop offset=".55" className={styles.litMid} />
                        <stop offset="1" className={styles.litEdge} />
                      </radialGradient>
                    </defs>
                    <path d={KEYHOLE_D} fill={`url(#${uid}-lit)`} />
                  </svg>
                  <span className={styles.bloom} data-n="bloom" style={{ opacity: pose.bloom }} />
                  <span className={styles.ring} data-n="ring" />
                </span>
                <span className={styles.sheen} data-n="sheen" />
                <span className={styles.sweep} data-n="sweep" />
              </span>
            </span>
          </span>
        </span>
      </button>

      <div className={styles.caption} aria-hidden="true">
        <span className={styles.words}>
          <span className={styles.word} data-w="on" data-active={locked ? "" : undefined}>{onLabel}</span>
          <span className={styles.word} data-w="off" data-active={locked ? undefined : ""}>{offLabel}</span>
        </span>
        {hasDescription ? (
          <span className={styles.descs}>
            <span className={styles.desc} data-w="on" data-active={locked ? "" : undefined}>{onDescription}</span>
            <span className={styles.desc} data-w="off" data-active={locked ? undefined : ""}>{offDescription}</span>
          </span>
        ) : null}
      </div>
      {description ? <span id={descId} className={styles.sr}>{description}</span> : null}
      {name && locked ? <input type="hidden" name={name} value="on" /> : null}
    </div>
  );
}

export default PadlockToggle;
