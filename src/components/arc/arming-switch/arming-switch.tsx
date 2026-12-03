"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, FocusEvent as ReactFocusEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, RefObject } from "react";
import { CircleCheck, LoaderCircle, ShieldAlert, ShieldCheck, TriangleAlert, Zap } from "lucide-react";
import { motionTokens } from "../lib/motion-tokens";
import styles from "./arming-switch.module.css";

const STANDARD_EASING = `cubic-bezier(${motionTokens.ease.standard.join(",")})`;

export type ArmingSwitchStatus = "safe" | "open" | "armed" | "running" | "done" | "failed";

/**
 * An aircraft style guarded switch for a dangerous action, such as a production deploy or deleting a workspace. Lift the
 * translucent safety cover on its hinge, throw the chrome bat toggle up until it snaps over center, and the lamp arms.
 * Press and hold the lamp to run the action. Closing the cover pushes an armed switch back to safe, like the real thing.
 */
export interface ArmingSwitchProps {
  /** Heading of the card, naming the action. */
  title?: string;
  /** One line under the heading: what runs and where. Pass an empty string to hide it. */
  description?: string;
  /** Engraved beside the up position of the toggle. */
  armLabel?: string;
  /** Engraved beside the down position of the toggle. */
  safeLabel?: string;
  /** Engraved under the lamp, and the accessible name of the lamp button. */
  holdLabel?: string;
  /** Engraved beside the small ready light. */
  readyLabel?: string;
  /** Status chip text per state. Missing keys fall back to the defaults. */
  statusLabels?: Partial<Record<ArmingSwitchStatus, string>>;
  /** The next step shown under the panel per state. Missing keys fall back to the defaults. */
  hints?: Partial<Record<ArmingSwitchStatus, string>>;
  /** How long the lamp must be held, in milliseconds. */
  holdDuration?: number;
  /** Runs when the hold completes. Return or resolve false, or throw or reject, to show the failed state. A promise shows the running state until it settles. */
  onConfirm?: () => void | boolean | Promise<void | boolean>;
  /** After a success, close the cover on its own, which pushes the switch back to safe. */
  autoSafe?: boolean;
  /** Locks the cover, the switch and the lamp. */
  disabled?: boolean;
  /** A short vibration on the snap, the landing cover and the result, on devices that support it. */
  haptics?: boolean;
  /** Any CSS color for the hold ring. Defaults to the accent. */
  accent?: string;
  /** Any CSS color for the translucent cover. Defaults to a tint of the accent. */
  coverColor?: string;
  /** Called whenever the status changes. */
  onStatusChange?: (status: ArmingSwitchStatus) => void;
  /** Called when the cover is lifted or closed. */
  onCoverChange?: (open: boolean) => void;
  /** Called when the switch is armed or returns to safe. */
  onArmChange?: (armed: boolean) => void;
  /** Accessible name of the whole component. Defaults to the title. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/* Geometry, in stage container units: the plate is 100 wide and 62 tall. Keep in step with arming-switch.module.css. */
const PIVOT_X = 32;
const PIVOT_Y = 34;
const PIVOT_Z = 1.6;
const LEVER_L = 13.5;
const HINGE_Y = 11.4;
const HINGE_Z = 8;
/** Hinge axis to the lip of the cover, and from the axis out to the lid. */
const COVER_REACH = 40.6;
const LID_OFFSET = 8;
/** Light falls from the top left, in front of the plate: a part one unit tall casts its shadow this far right and down. */
const SHADOW_X = .18;
const SHADOW_Y = .3;

/* Motion, in degrees and seconds */
/** The toggle rests this far either side of upright. */
const THROW = 32;
/** Where the cam inside a closed cover stops the toggle. */
const BLOCK = -THROW + 8;
/** Degrees past center before the toggle snaps over. */
const SNAP = 3;
const OPEN_STOP = 96;
const PEEK = 5;
/** A closing cover catches an armed toggle here and pushes it to safe. */
const CATCH = 24;
/** Contact speeds below these are resting against a stop, not an impact. */
const LEVER_REST = 150;
const COVER_REST = 30;
/** The panel sits turned a little away and to the left, so the cover shows its depth. */
const BASE_X = 6;
const BASE_Y = -6;
const TILT = 3;
const SUB = 1 / 240;
const BURST = .8;
const SWEEP = 1;
const RAD = Math.PI / 180;

const DEFAULT_LABELS: Record<ArmingSwitchStatus, string> = {
  safe: "Safe",
  open: "Cover open",
  armed: "Armed",
  running: "Deploying",
  done: "Deployed",
  failed: "Failed",
};
const DEFAULT_HINTS: Record<ArmingSwitchStatus, string> = {
  safe: "Lift the safety cover to begin.",
  open: "Throw the switch up to arm it.",
  armed: "Press and hold the lamp to deploy.",
  running: "Rolling out to both regions.",
  done: "Live in production. Lift the cover to deploy again.",
  failed: "The rollout did not finish. Hold the lamp to retry.",
};
const NOTICE = {
  cover: "Lift the safety cover first.",
  arm: "Throw the switch up first.",
  wait: "Wait for it to finish.",
  locked: "This switch is locked.",
};
const STATUS_KEYS = Object.keys(DEFAULT_LABELS) as ArmingSwitchStatus[];
const ICONS: Record<ArmingSwitchStatus, typeof ShieldCheck> = { safe: ShieldCheck, open: ShieldAlert, armed: Zap, running: LoaderCircle, done: CircleCheck, failed: TriangleAlert };
const SCREWS = [{ x: 5, y: 5, r: 14 }, { x: 95, y: 5, r: 71 }, { x: 5, y: 57, r: 43 }, { x: 95, y: 57, r: 104 }] as const;

type Hue = "amber" | "green" | "red";
type BurstKey = "accent" | Hue;
const HUES: readonly Hue[] = ["amber", "green", "red"];
const BURSTS: readonly BurstKey[] = ["accent", "green", "red"];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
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

/** Writes an attribute, style or text only when it changed, so an idle frame touches nothing. Null removes an attribute. */
const written = new WeakMap<Element, Record<string, string | null>>();
function put(node: Element | null | undefined, key: string, value: string | null) {
  if (!node) return;
  let seen = written.get(node);
  if (!seen) { seen = {}; written.set(node, seen); }
  if (seen[key] === value) return;
  seen[key] = value;
  if (key === "transform" || key === "opacity" || key.startsWith("--")) (node as HTMLElement).style.setProperty(key, value);
  else if (value === null) node.removeAttribute(key);
  else node.setAttribute(key, value);
}

function buzz(pattern: number | number[]) {
  try { navigator.vibrate?.(pattern); } catch { /* not supported */ }
}

type Spring = { x: number; v: number };
type Sample = { t: number; x: number };
type Timer = ReturnType<typeof setTimeout>;
type Result = null | "running" | "done" | "failed";
type CoverGoal = "closed" | "peek" | "open";
type Drag =
  | { kind: "cover"; id: number; hy: number; reach: number; off: number; y0: number; t0: number; moved: boolean; wasOpen: boolean }
  | { kind: "lever"; id: number; py: number; len: number; off: number; y0: number; t0: number; moved: boolean; wasArmed: boolean };

/** Semi implicit Euler step of a damped spring toward target. */
const spring = (s: Spring, target: number, k: number, c: number, h: number) => {
  s.v += (-k * (s.x - target) - c * s.v) * h;
  s.x += s.v * h;
};
const still = (s: Spring, target: number, eps: number) => Math.abs(s.x - target) < eps && Math.abs(s.v) < eps * 20;

type NodeKey =
  | "root" | "stageBox" | "plate" | "rig" | "streaks" | "glow" | "sweep" | "hint"
  | "cover" | "lid" | "tab" | "glare" | "graze" | "wallT" | "wallB" | "wallL" | "wallR" | "coverShadow" | "coverContact"
  | "lever" | "shaft" | "band" | "ball" | "ballSpec" | "leverShadow"
  | "lens" | "blooms" | "ringFill" | "head" | "spin"
  | `lit-${Hue}` | `bloom-${Hue}` | `spill-${Hue}` | `burst-${BurstKey}`;
type NodeMap = Partial<Record<NodeKey, Element | null>>;

interface Live {
  reduced: boolean;
  disabled: boolean;
  haptics: boolean;
  autoSafe: boolean;
  holdMs: number;
  labels: Record<ArmingSwitchStatus, string>;
  hints: Record<ArmingSwitchStatus, string>;
  onConfirm?: ArmingSwitchProps["onConfirm"];
  onStatusChange?: ArmingSwitchProps["onStatusChange"];
  onCoverChange?: ArmingSwitchProps["onCoverChange"];
  onArmChange?: ArmingSwitchProps["onArmChange"];
}
interface Setters {
  status: (status: ArmingSwitchStatus) => void;
  coverOpen: (open: boolean) => void;
  armed: (armed: boolean) => void;
  announce: (text: string) => void;
  notice: (text: string | null) => void;
}

/**
 * The physical model and the frame loop. The cover, the toggle, the lamp, the hold ring and the tilt of the panel are springs
 * stepped at 240 Hz inside one requestAnimationFrame loop and written straight to the DOM. React renders only on discrete
 * events: the cover opening or closing, the switch arming, the status changing.
 */
function createEngine(live: RefObject<Live>, nodes: RefObject<NodeMap>, set: Setters) {
  const s = {
    /* Cover angle in degrees open. It is spring loaded into its stops: it snaps up against the open stop and falls shut. */
    cover: { x: 0, v: 0 } as Spring, coverGoal: "closed" as CoverGoal, coverOpen: false, twist: { x: 0, v: 0 } as Spring,
    /* Toggle angle in degrees from upright, positive toward the hinge. An over center spring drives it into a stop. */
    lever: { x: -THROW, v: 0 } as Spring, side: -1 as 1 | -1, held: false,
    /* Panel tilt toward the pointer, and short jolts when parts land. */
    tiltX: { x: 0, v: 0 } as Spring, tiltY: { x: 0, v: 0 } as Spring, tiltTX: 0, tiltTY: 0,
    jolt: { x: 0, v: 0 } as Spring, shake: { x: 0, v: 0 } as Spring,
    /* Lamp brightness and color, the hold ring and the press of the lamp button. */
    lamp: { x: 0, v: 0 } as Spring, hue: { amber: 1, green: 0, red: 0 } as Record<Hue, number>,
    hold: { x: 0, v: 0 } as Spring, holding: false, holdAt: 0, holdP: 0, pressing: false, press: { x: 0, v: 0 } as Spring,
    ignite: -1, blink: -1, run: 0, runW: 0, spin: 0, doneT: 0, sweep: -1,
    bursts: { accent: -1, green: -1, red: -1 } as Record<BurstKey, number>,
    result: null as Result, status: "safe" as ArmingSwitchStatus, token: 0,
    drag: null as Drag | null, samples: [] as Sample[],
    touched: false, intro: false, visible: false, running: false, frame: 0, last: 0, disposed: false,
  };
  const timers = new Set<Timer>();
  let autoTimer: Timer | null = null;
  let noticeTimer: Timer | null = null;
  const later = (fn: () => void, ms: number) => {
    const t = setTimeout(() => { timers.delete(t); if (!s.disposed) fn(); }, ms);
    timers.add(t);
    return t;
  };
  const clear = (t: Timer | null) => { if (t) { clearTimeout(t); timers.delete(t); } };
  const L = () => live.current;
  const N = () => nodes.current;
  const now = () => performance.now();
  /* Only after the person has touched it: the idle intro never vibrates. */
  const haptic = (pattern: number | number[]) => { if (L().haptics && s.touched) buzz(pattern); };
  const random = () => (Math.random() < .5 ? -1 : 1) * (.6 + Math.random() * .4);

  /* ---------- Status ---------- */

  function derive(): ArmingSwitchStatus {
    if (s.result === "running" || s.result === "done") return s.result;
    if (s.result === "failed" && s.side > 0) return "failed";
    if (s.side > 0) return "armed";
    return s.coverOpen ? "open" : "safe";
  }
  function refresh() {
    const next = derive();
    if (next === s.status) return;
    s.status = next;
    set.status(next);
    const l = L();
    l.onStatusChange?.(next);
    set.announce(`${l.labels[next]}. ${l.hints[next]}`);
  }
  function notify(text: string) {
    set.notice(text);
    set.announce(text);
    clear(noticeTimer);
    noticeTimer = later(() => { noticeTimer = null; set.notice(null); }, 1900);
    const hint = N().hint;
    if (hint && !L().reduced) {
      hint.animate?.([
        { transform: "translateX(0)" }, { transform: "translateX(-3px)" }, { transform: "translateX(3px)" },
        { transform: "translateX(-1.5px)" }, { transform: "translateX(0)" },
      ], { duration: motionTokens.duration.considered * 1000, easing: STANDARD_EASING });
    }
  }
  /** Reduced motion: parts jump to their new pose and fade in, instead of traveling. */
  function fade(keys: NodeKey[]) {
    const n = N();
    for (const key of keys) n[key]?.animate?.([{ opacity: .15 }, { opacity: 1 }], { duration: motionTokens.duration.standard * 1000, easing: STANDARD_EASING });
  }
  const cancelAuto = () => { clear(autoTimer); autoTimer = null; };
  function setHolding(on: boolean) {
    if (on === s.holding) return;
    s.holding = on;
    put(N().root, "data-holding", on ? "" : null);
  }

  function setCoverOpen(open: boolean) {
    if (open === s.coverOpen) return;
    s.coverOpen = open;
    /* Lifting the cover after a success clears the latched lamp for the next run. */
    if (open && s.result === "done") { s.result = null; s.hold.x = 0; s.hold.v = 0; }
    set.coverOpen(open);
    L().onCoverChange?.(open);
    refresh();
  }
  function setCoverGoal(goal: CoverGoal) {
    const was = s.coverGoal;
    s.coverGoal = goal;
    if (goal !== "peek") setCoverOpen(goal === "open");
    if (goal !== "open") cancelAuto();
    if (L().reduced && (goal === "open") !== (was === "open")) fade(["lid", "tab", "wallT", "wallB", "wallL", "wallR"]);
    kick();
  }
  function setSide(side: 1 | -1) {
    if (s.side === side) return;
    s.side = side;
    const armed = side > 0;
    if (armed) {
      s.ignite = 0;
      if (s.result === "done") { s.result = null; s.hold.x = 0; s.hold.v = 0; }
    } else {
      s.ignite = -1;
      setHolding(false);
      if (s.result === "failed") s.result = null;
    }
    /* The snap nudges the whole panel. */
    s.jolt.v += armed ? -8 : 6;
    haptic(armed ? 14 : 8);
    if (L().reduced) fade(["shaft", "ball"]);
    set.armed(armed);
    L().onArmChange?.(armed);
    refresh();
  }

  /* ---------- Impacts ---------- */

  function landed(speed: number) {
    const q = Math.min(1, speed / 700);
    s.jolt.v += q * 16;
    s.twist.v += random() * q * 15;
    /* The toggle rattles in its seat as the cover lands over it. */
    if (s.side < 0) s.lever.v += q * 380;
    if (speed > 120) haptic(9);
  }
  function stopped(speed: number) {
    const q = Math.min(1, speed / 900);
    s.jolt.v -= q * 9;
    s.twist.v += random() * q * 12;
    if (speed > 160) haptic(6);
  }
  function clack(speed: number, cam: boolean) {
    const q = Math.min(1, speed / 1600);
    s.jolt.v += (s.lever.x > 0 ? -1 : 1) * q * 8;
    /* A bat thrown under a closed cover knocks the lid up off its seat. */
    if (cam) { s.cover.v += 40 + q * 120; s.twist.v += random() * (4 + q * 14); haptic(10); }
  }
  function rattle() {
    if (L().reduced) return;
    if (s.coverGoal !== "open") s.cover.v += 70;
    s.twist.v += random() * 18;
    kick();
  }
  function checkCatch() {
    if (s.side < 0 || s.cover.x >= CATCH) return;
    /* Only a closing cover catches it: one still swinging open from a quick tap leaves the bat alone. */
    if (s.coverGoal === "open" && s.drag?.kind !== "cover") return;
    /* The closing cover meets the armed toggle and throws it back to safe. */
    if (s.drag?.kind === "lever") s.drag = null;
    s.held = false;
    setSide(-1);
    s.lever.v = Math.min(s.lever.v, -520);
    if (s.drag?.kind !== "cover") s.cover.v *= .72;
    s.twist.v += random() * 12;
  }

  /* ---------- Physics ---------- */

  function stepCover(h: number) {
    if (s.drag?.kind === "cover") return;
    if (L().reduced) { s.cover.x = s.coverGoal === "open" ? OPEN_STOP : 0; s.cover.v = 0; return; }
    if (s.cover.x > OPEN_STOP + .005) {
      /* Released while pulled past the stop: ease back onto it, keeping any downward flick. */
      spring(s.cover, OPEN_STOP, 500, 44, h);
      if (s.cover.x <= OPEN_STOP) { s.cover.x = OPEN_STOP; if (s.coverGoal === "open" || s.cover.v > 0) s.cover.v = 0; }
      return;
    }
    if (s.coverGoal === "peek") spring(s.cover, PEEK, 240, 22, h);
    /* Spring loaded against its stops, so it snaps up and falls shut instead of easing to a stop in the air. */
    else if (s.coverGoal === "open") spring(s.cover, OPEN_STOP + 90, 44, 7, h);
    else spring(s.cover, -120, 20, 4, h);
    if (s.cover.x < 0) {
      const speed = -s.cover.v;
      s.cover.x = 0;
      s.cover.v = speed > COVER_REST ? speed * .2 : 0;
      if (speed > COVER_REST) landed(speed);
    } else if (s.cover.x > OPEN_STOP) {
      const speed = s.cover.v;
      s.cover.x = OPEN_STOP;
      s.cover.v = speed > COVER_REST ? -speed * .22 : 0;
      if (speed > COVER_REST) stopped(speed);
    }
    checkCatch();
  }
  function stepLever(h: number) {
    if (s.drag?.kind === "lever" && s.held) return;
    if (L().reduced) { s.lever.x = s.side * THROW; s.lever.v = 0; return; }
    const x0 = s.lever.x;
    if (Math.abs(x0) > THROW + .005) {
      /* Released while pressed past a stop: ease back onto it. */
      const stop = Math.sign(x0) * THROW;
      spring(s.lever, stop, 900, 60, h);
      if (Math.sign(x0) * (s.lever.x - stop) <= 0) { s.lever.x = stop; if (Math.sign(stop) === s.side) s.lever.v = 0; }
      return;
    }
    /* Over center spring: once past upright it drives the bat hard into the stop on that side. */
    spring(s.lever, s.side * (THROW + 80), 300, 22, h);
    /* The cam inside a closed cover only stops a bat pushed up from safe, never one the cover is throwing down. */
    const top = s.side < 0 && !s.coverOpen && x0 <= BLOCK ? BLOCK : THROW;
    /* The spring pinning the bat adds about 100 deg/s per substep, so slower contacts are resting, not impacts. */
    if (s.lever.x > top) {
      const speed = s.lever.v;
      s.lever.x = top;
      s.lever.v = speed > LEVER_REST ? -speed * (top < THROW ? .4 : .22) : 0;
      if (speed > LEVER_REST) clack(speed, top < THROW);
    } else if (s.lever.x < -THROW) {
      const speed = -s.lever.v;
      s.lever.x = -THROW;
      s.lever.v = speed > LEVER_REST ? speed * .22 : 0;
      if (speed > LEVER_REST) clack(speed, false);
    }
  }
  function lampTarget() {
    if (s.result === "done") return 1;
    if (s.result === "running") return .55 + .45 * (.5 + .5 * Math.sin(s.run * Math.PI * 3));
    if (s.result === "failed") {
      if (L().reduced) return .8;
      return s.blink >= 0 ? (Math.floor(s.blink / .16) % 2 === 0 ? 1.05 : .06) : .72;
    }
    if (s.side > 0) {
      let v = .9 + s.hold.x * .5;
      /* A filament catching: two quick flickers, then full. */
      if (s.ignite >= 0 && !L().reduced) {
        const t = s.ignite;
        v *= t < .05 ? .8 : t < .09 ? .08 : t < .15 ? 1.08 : t < .2 ? .4 : 1;
      }
      return v;
    }
    return 0;
  }
  const holdTarget = () => (s.holding ? s.holdP : s.result === "running" || s.result === "done" ? 1 : 0);
  function physics(h: number) {
    stepCover(h);
    stepLever(h);
    if (L().reduced) {
      s.tiltX.x = s.tiltY.x = s.jolt.x = s.shake.x = s.twist.x = 0;
      s.tiltX.v = s.tiltY.v = s.jolt.v = s.shake.v = s.twist.v = 0;
      s.lamp.x = Math.min(1, lampTarget()); s.lamp.v = 0;
      s.hold.x = holdTarget(); s.hold.v = 0;
      s.press.x = s.pressing ? 1 : 0; s.press.v = 0;
      return;
    }
    spring(s.tiltX, s.tiltTX, 60, 12, h);
    spring(s.tiltY, s.tiltTY, 60, 12, h);
    spring(s.jolt, 0, 420, 20, h);
    spring(s.shake, 0, 900, 16, h);
    spring(s.twist, 0, 600, 12, h);
    /* The lamp flares quickly and cools slowly, like a filament, except while it flickers or blinks. */
    const lt = lampTarget();
    if (lt >= s.lamp.x || s.ignite >= 0 || s.blink >= 0) spring(s.lamp, lt, 800, 40, h);
    else spring(s.lamp, lt, 70, 17, h);
    if (s.lamp.x < 0) { s.lamp.x = 0; s.lamp.v = Math.max(0, s.lamp.v); }
    if (s.holding) spring(s.hold, holdTarget(), 520, 46, h);
    else spring(s.hold, holdTarget(), 110, 21, h);
    spring(s.press, s.pressing ? 1 : 0, 900, 28, h);
  }
  function timed(dt: number) {
    const l = L();
    if (s.ignite >= 0) { s.ignite += dt; if (s.ignite > .36) s.ignite = -1; }
    if (s.blink >= 0) { s.blink += dt; if (s.blink > 1) s.blink = -1; }
    if (s.sweep >= 0) { s.sweep += dt; if (s.sweep > SWEEP) s.sweep = -1; }
    for (const key of BURSTS) if (s.bursts[key] >= 0) { s.bursts[key] += dt; if (s.bursts[key] > BURST) s.bursts[key] = -1; }
    if (s.result === "running") s.run += dt;
    if (s.result === "done") s.doneT = Math.min(5, s.doneT + dt);
    const runTarget = s.result === "running" ? 1 : 0;
    s.runW = l.reduced ? runTarget : s.runW + (runTarget - s.runW) * (1 - Math.exp(-dt * 9));
    if (Math.abs(runTarget - s.runW) < .002) s.runW = runTarget;
    if (s.runW > 0) s.spin = (s.spin + dt * 420) % 360;
    s.holdP = s.holding ? clamp((now() - s.holdAt) / l.holdMs, 0, 1) : 0;
    /* Lamp color: crossfade while lit, switch instantly while dark so a new run never starts in the old color. */
    const hueTarget: Hue = s.result === "done" ? "green" : s.result === "failed" ? "red" : "amber";
    const instant = l.reduced || s.lamp.x < .04;
    if (instant || lampTarget() > 0) {
      for (const hue of HUES) {
        const t = hue === hueTarget ? 1 : 0;
        s.hue[hue] = instant ? t : s.hue[hue] + (t - s.hue[hue]) * (1 - Math.exp(-dt * 14));
        if (Math.abs(t - s.hue[hue]) < .002) s.hue[hue] = t;
      }
    }
  }
  function active() {
    if (s.drag || s.holding || s.result === "running") return true;
    if (s.ignite >= 0 || s.blink >= 0 || s.sweep >= 0 || BURSTS.some(key => s.bursts[key] >= 0)) return true;
    if (s.result === "done" && s.doneT < 1.2) return true;
    const coverRest = s.coverGoal === "open" ? OPEN_STOP : s.coverGoal === "peek" ? PEEK : 0;
    if (!still(s.cover, coverRest, .02) || !still(s.lever, s.side * THROW, .02)) return true;
    if (!still(s.tiltX, s.tiltTX, .005) || !still(s.tiltY, s.tiltTY, .005)) return true;
    if (!still(s.jolt, 0, .005) || !still(s.shake, 0, .005) || !still(s.twist, 0, .005)) return true;
    if (!still(s.lamp, lampTarget(), .002) || !still(s.hold, holdTarget(), .001) || !still(s.press, s.pressing ? 1 : 0, .002)) return true;
    const hueTarget: Hue = s.result === "done" ? "green" : s.result === "failed" ? "red" : "amber";
    if (lampTarget() > 0 && HUES.some(hue => s.hue[hue] !== (hue === hueTarget ? 1 : 0))) return true;
    return s.runW !== 0;
  }

  /* ---------- Paint ---------- */

  function paint() {
    const n = N();
    const lx = s.tiltY.x / TILT, ly = s.tiltX.x / TILT;
    put(n.rig, "transform", `translate3d(${f(s.shake.x)}cqw, ${f(s.jolt.x * .05)}cqw, 0) rotateX(${f(BASE_X + s.tiltX.x + s.jolt.x)}deg) rotateY(${f(BASE_Y + s.tiltY.x)}deg)`);
    /* Light is fixed to the room: as the panel tilts, highlights slide the other way across the grain. */
    put(n.plate, "--as-lx", f(lx));
    put(n.plate, "--as-ly", f(ly));
    put(n.streaks, "transform", `translate3d(${f(-lx * 11, 2)}cqw, 0, 0)`);
    put(n.glow, "transform", `translate3d(${f(-lx * 6, 2)}cqw, ${f(ly * 4, 2)}cqw, 0)`);

    /* Cover */
    const a = s.cover.x, ar = a * RAD, sin = Math.sin(ar), cos = Math.cos(ar);
    put(n.cover, "transform", `rotateX(${f(a)}deg) rotateZ(${f(s.twist.x)}deg)`);
    const lift = clamp(a / OPEN_STOP, 0, 1.08);
    put(n.glare, "transform", `translate3d(0, ${f(-56 + lift * 128 + ly * 12, 2)}%, 0)`);
    put(n.glare, "opacity", f(clamp(.42 + .58 * Math.sin(clamp(lift * 1.55, 0, 1) * Math.PI) + .14 * Math.sin(clamp(a / 12, 0, 1) * Math.PI), 0, 1)));
    put(n.graze, "opacity", f(clamp(sin * 1.1, 0, 1) * .85));
    /* Its shadow: the lid projected onto the base along the light. It slides up and thins as the cover rises, and softens with height. */
    const hingeZ = HINGE_Z + LID_OFFSET * cos;
    const lipY = HINGE_Y + COVER_REACH * cos - LID_OFFSET * sin, lipZ = HINGE_Z + COVER_REACH * sin + LID_OFFSET * cos;
    const topY = HINGE_Y - LID_OFFSET * sin + SHADOW_Y * hingeZ, botY = lipY + SHADOW_Y * lipZ;
    const y0 = Math.min(topY, botY), y1 = Math.max(topY, botY);
    const avgZ = (hingeZ + lipZ) / 2;
    put(n.coverShadow, "transform", `translate3d(${f(SHADOW_X * avgZ, 2)}cqw, ${f(y0, 2)}cqw, 0) scaleY(${f(Math.max(.04, (y1 - y0) / 40), 4)})`);
    put(n.coverShadow, "opacity", f(clamp(1.25 - avgZ / 36, .2, 1)));
    put(n.coverContact, "opacity", f(clamp(1 - a / 9, 0, 1)));

    /* Toggle */
    const phi = s.lever.x, pr = phi * RAD;
    put(n.lever, "transform", `translateZ(${PIVOT_Z}cqw) rotateX(${f(phi - 90)}deg)`);
    put(n.ball, "transform", `rotateX(${f(90 - phi)}deg)`);
    put(n.band, "transform", `translate3d(0, ${f(phi / THROW * 17 - ly * 7, 2)}%, 0)`);
    put(n.ballSpec, "transform", `translate3d(${f(-lx * .5)}cqw, ${f(-ly * .5 - phi / THROW * .3)}cqw, 0)`);
    const tipZ = PIVOT_Z + LEVER_L * Math.cos(pr);
    const sx = SHADOW_X * tipZ, sy = -LEVER_L * Math.sin(pr) + SHADOW_Y * tipZ;
    put(n.leverShadow, "transform", `translate3d(${PIVOT_X}cqw, ${PIVOT_Y}cqw, 0) rotate(${f(Math.atan2(sy, sx) / RAD, 2)}deg) scaleX(${f(Math.hypot(sx, sy) / 10, 4)})`);

    /* Lamp */
    const I = Math.max(0, s.lamp.x), lit = Math.min(1, I), glow = Math.min(1, I * .95);
    for (const hue of HUES) {
      const w = s.hue[hue];
      put(n[`lit-${hue}`], "opacity", f(lit * w));
      put(n[`bloom-${hue}`], "opacity", f(glow * w));
      put(n[`spill-${hue}`], "opacity", f(lit * w * .75));
    }
    put(n.blooms, "transform", `scale(${f(.84 + .24 * Math.min(I, 1.5))})`);
    put(n.lens, "transform", `scale(${f(1 - .055 * s.press.x, 4)})`);

    /* Hold ring: fills while held, turns into a spinner while the action runs, then fades once it is done */
    const p = clamp(s.hold.x, 0, 1);
    const ringVis = s.result === "done" ? 1 - clamp((s.doneT - .5) / .6, 0, 1) : 1;
    put(n.ringFill, "stroke-dashoffset", f(1 - p, 4));
    put(n.ringFill, "opacity", f(p > .003 ? ringVis * (1 - s.runW) : 0));
    put(n.head, "transform", `rotate(${f(p * 360, 2)}deg)`);
    put(n.head, "opacity", f(Math.min(1, p * 30) * Math.min(1, (1 - p) * 30) * (1 - s.runW)));
    put(n.spin, "transform", `rotate(${f(s.spin, 2)}deg)`);
    put(n.spin, "opacity", f(s.runW));

    for (const key of BURSTS) {
      const node = n[`burst-${key}`], t = s.bursts[key];
      if (t < 0) { put(node, "opacity", "0"); continue; }
      const q = clamp(t / BURST, 0, 1), e = 1 - Math.pow(1 - q, 3);
      put(node, "transform", `scale(${f(1 + e * (key === "green" ? 1.05 : .7))})`);
      put(node, "opacity", f(.9 * Math.pow(1 - q, 1.6)));
    }
    if (s.sweep < 0) put(n.sweep, "opacity", "0");
    else {
      const q = clamp(s.sweep / SWEEP, 0, 1), e = q < .5 ? 4 * q * q * q : 1 - Math.pow(-2 * q + 2, 3) / 2;
      put(n.sweep, "transform", `translate3d(${f(-40 + 150 * e, 2)}cqw, 0, 0)`);
      put(n.sweep, "opacity", f(Math.sin(q * Math.PI) * .95));
    }
  }

  /* ---------- Loop ---------- */

  function tick(t: number) {
    const dt = s.last ? Math.min(.05, (t - s.last) / 1000) : 1 / 60;
    s.last = t;
    timed(dt);
    const steps = Math.max(1, Math.ceil(dt / SUB)), h = dt / steps;
    for (let i = 0; i < steps; i++) physics(h);
    if (s.holding && s.holdP >= 1 && (L().reduced || s.hold.x > .985)) complete();
    paint();
    if (s.visible && !s.disposed && active()) s.frame = requestAnimationFrame(tick);
    else s.running = false;
  }
  function kick() {
    if (s.disposed || s.running) return;
    if (!s.visible) { paint(); return; }
    s.running = true;
    s.last = 0;
    s.frame = requestAnimationFrame(tick);
  }

  /* ---------- The action ---------- */

  function complete() {
    setHolding(false);
    /* The button springs back up under the finger as the action fires. */
    s.pressing = false;
    s.hold.x = 1; s.hold.v = 0;
    if (!L().reduced) s.bursts.accent = 0;
    s.lamp.v += 7;
    s.jolt.v -= 7;
    haptic([10, 40, 16]);
    const token = ++s.token;
    let out: unknown;
    try { out = L().onConfirm?.(); } catch { settle(token, false); return; }
    if (out && typeof (out as PromiseLike<unknown>).then === "function") {
      s.result = "running";
      s.run = 0;
      refresh();
      kick();
      (out as PromiseLike<void | boolean>).then(value => settle(token, value !== false), () => settle(token, false));
    } else settle(token, out !== false);
  }
  function settle(token: number, ok: boolean) {
    if (token !== s.token || s.disposed) return;
    const calm = L().reduced;
    if (ok) {
      s.result = "done";
      s.doneT = 0;
      /* The payoff: a wide green ring off the lamp and a glint across the whole plate. */
      if (!calm) { s.bursts.green = 0; s.sweep = 0; }
      s.lamp.v += 9;
      s.jolt.v -= 6;
      haptic([12, 50, 22]);
      if (L().autoSafe) {
        cancelAuto();
        autoTimer = later(() => {
          autoTimer = null;
          if (s.result === "done" && s.coverGoal === "open" && !s.drag) setCoverGoal("closed");
        }, L().reduced ? 1500 : 1150);
      }
    } else {
      s.result = "failed";
      if (!calm) { s.blink = 0; s.bursts.red = 0; }
      s.shake.v += random() * 30;
      haptic([20, 60, 20]);
    }
    refresh();
    kick();
  }

  /* ---------- Input ---------- */

  function track(x: number) {
    const t = now(), list = s.samples;
    list.push({ t, x });
    while (list.length > 2 && t - list[0].t > 90) list.shift();
  }
  function velocity() {
    const list = s.samples;
    if (list.length < 2) return 0;
    const first = list[0], last = list[list.length - 1];
    if (now() - last.t > 70) return 0;
    const dt = (last.t - first.t) / 1000;
    return dt > .008 ? (last.x - first.x) / dt : 0;
  }
  function blocked() {
    const l = L();
    if (l.disabled) { rattle(); notify(NOTICE.locked); return true; }
    if (s.result === "running") { rattle(); notify(NOTICE.wait); return true; }
    return false;
  }

  function toggleCover(want = s.coverGoal !== "open") {
    s.touched = true;
    if (blocked()) return;
    if (want === (s.coverGoal === "open")) return;
    if (want) s.cover.v = Math.max(s.cover.v, 90);
    setCoverGoal(want ? "open" : "closed");
  }
  function toggleLever(want = s.side < 0) {
    s.touched = true;
    if (blocked()) return;
    if (want === (s.side > 0)) return;
    if (want && !s.coverOpen) {
      /* Under a closed cover the bat only gets as far as the cam, and knocks the lid. */
      if (!L().reduced) s.lever.v = 900;
      notify(NOTICE.cover);
      kick();
      return;
    }
    setSide(want ? 1 : -1);
    s.lever.v = want ? 500 : -500;
    kick();
  }
  function coverHover(on: boolean) {
    if (s.drag || L().reduced || L().disabled || s.result === "running") return;
    if (on && s.coverGoal === "closed") setCoverGoal("peek");
    else if (!on && s.coverGoal === "peek") setCoverGoal("closed");
  }

  function coverDown(id: number, clientY: number) {
    s.touched = true;
    if (blocked()) return false;
    const plate = N().plate;
    if (!plate) return false;
    const r = plate.getBoundingClientRect(), unit = r.width / 100;
    const hy = r.top + HINGE_Y * unit, reach = COVER_REACH * unit;
    cancelAuto();
    s.drag = { kind: "cover", id, hy, reach, off: hy + reach * Math.cos(s.cover.x * RAD) - clientY, y0: clientY, t0: now(), moved: false, wasOpen: s.coverGoal === "open" };
    s.cover.v = 0;
    s.samples = [];
    track(s.cover.x);
    put(N().root, "data-dragging", "cover");
    kick();
    return true;
  }
  function coverMove(id: number, clientY: number) {
    const d = s.drag;
    if (!d || d.kind !== "cover" || d.id !== id) return;
    if (Math.abs(clientY - d.y0) > 4) d.moved = true;
    /* The lip stays under the finger: the angle whose projected lip sits at the pointer, rubber banded past the stop. */
    let a = Math.acos(clamp((clientY + d.off - d.hy) / d.reach, -1, 1)) / RAD;
    if (a > OPEN_STOP) a = OPEN_STOP + rubber(a - OPEN_STOP, 7);
    s.cover.x = a;
    track(a);
    if (a > 55) setCoverOpen(true);
    else if (a < 42) setCoverOpen(false);
    checkCatch();
    kick();
  }
  function coverUp(id: number, cancelled = false) {
    const d = s.drag;
    if (!d || d.kind !== "cover" || d.id !== id) return;
    s.drag = null;
    put(N().root, "data-dragging", null);
    if (!cancelled && !d.moved && now() - d.t0 < 450) {
      s.cover.v = 0;
      toggleCover(!d.wasOpen);
      return;
    }
    const v = clamp(velocity(), -1800, 1800);
    s.cover.v = v;
    setCoverGoal(s.cover.x + v * .12 > 50 ? "open" : "closed");
  }

  function leverDown(id: number, clientY: number) {
    s.touched = true;
    if (blocked()) return false;
    if (!s.coverOpen) { toggleLever(true); return false; }
    const plate = N().plate;
    if (!plate) return false;
    const r = plate.getBoundingClientRect(), unit = r.width / 100;
    const py = r.top + PIVOT_Y * unit, len = LEVER_L * unit;
    s.drag = { kind: "lever", id, py, len, off: py - clientY - len * Math.sin(s.lever.x * RAD), y0: clientY, t0: now(), moved: false, wasArmed: s.side > 0 };
    s.held = true;
    s.lever.v = 0;
    s.samples = [];
    track(s.lever.x);
    put(N().root, "data-dragging", "lever");
    kick();
    return true;
  }
  function leverMove(id: number, clientY: number) {
    const d = s.drag;
    if (!d || d.kind !== "lever" || d.id !== id) return;
    if (Math.abs(clientY - d.y0) > 4) d.moved = true;
    const a = Math.asin(clamp((d.py - clientY - d.off) / d.len, -1, 1)) / RAD;
    track(a);
    if (!s.held) {
      /* After a snap the bat has left the finger; it is picked up again once the finger reaches it. */
      if (s.side > 0 ? a >= s.lever.x - 1.5 : a <= s.lever.x + 1.5) s.held = true;
      else return;
    }
    let x = a;
    if (x > THROW) x = THROW + rubber(x - THROW, 2.5);
    if (x < -THROW) x = -THROW - rubber(-THROW - x, 2.5);
    if (s.side < 0 && x > SNAP && s.coverOpen) {
      /* Over center: the spring takes the bat out of your hand and slams it into the stop. */
      s.held = false;
      s.lever.x = Math.min(x, THROW);
      s.lever.v = Math.max(velocity(), 480);
      setSide(1);
      kick();
      return;
    }
    if (s.side > 0 && x < -SNAP) {
      s.held = false;
      s.lever.x = Math.max(x, -THROW);
      s.lever.v = Math.min(velocity(), -480);
      setSide(-1);
      kick();
      return;
    }
    if (s.side < 0 && !s.coverOpen && x > BLOCK) x = BLOCK + rubber(x - BLOCK, 1.5);
    s.lever.x = x;
    s.lever.v = 0;
    kick();
  }
  function leverUp(id: number, cancelled = false) {
    const d = s.drag;
    if (!d || d.kind !== "lever" || d.id !== id) return;
    s.drag = null;
    put(N().root, "data-dragging", null);
    if (!cancelled && !d.moved && now() - d.t0 < 450) {
      s.held = false;
      toggleLever(!d.wasArmed);
      return;
    }
    /* Let go short of center and the spring throws it back where it came from, keeping the speed of your hand. */
    if (s.held) s.lever.v = clamp(velocity(), -1500, 1500);
    s.held = false;
    kick();
  }

  function holdStart() {
    s.touched = true;
    const l = L();
    if (l.disabled) { notify(NOTICE.locked); return; }
    s.pressing = true;
    if (s.result === "running") { notify(NOTICE.wait); kick(); return; }
    if (s.side < 0) { notify(s.coverOpen ? NOTICE.arm : NOTICE.cover); kick(); return; }
    if (s.result === "done") { kick(); return; }
    if (s.result === "failed") { s.result = null; s.blink = -1; refresh(); }
    /* Pick up from wherever the ring has drained to. */
    s.holdAt = now() - clamp(s.hold.x, 0, 1) * l.holdMs;
    setHolding(true);
    kick();
  }
  function holdEnd() {
    s.pressing = false;
    setHolding(false);
    kick();
  }
  function escape() {
    if (s.holding || s.pressing) holdEnd();
    if (s.result === "running") { notify(NOTICE.wait); return; }
    if (s.coverGoal === "open" || s.side > 0) toggleCover(false);
  }

  function tilt(pointerType: string, clientX: number, clientY: number) {
    if (pointerType !== "mouse" || L().reduced || s.drag) return;
    const box = N().stageBox;
    if (!box) return;
    const r = box.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = clamp((clientX - r.left) / r.width - .5, -.5, .5), ny = clamp((clientY - r.top) / r.height - .5, -.5, .5);
    s.tiltTX = -ny * 2 * TILT;
    s.tiltTY = nx * 2 * TILT;
    kick();
  }
  function untilt() {
    s.tiltTX = 0;
    s.tiltTY = 0;
    kick();
  }

  function setVisible(visible: boolean) {
    if (visible === s.visible) return;
    s.visible = visible;
    put(N().root, "data-offscreen", visible ? null : "");
    if (!visible) { cancelAnimationFrame(s.frame); s.running = false; return; }
    kick();
    /* Once, on first sight: the cover hops on its hinge, as if someone had just tapped it. */
    if (!s.intro && !s.touched && !L().reduced) {
      s.intro = true;
      later(() => {
        if (s.touched || s.coverGoal !== "closed" || s.drag) return;
        s.cover.v += 150;
        s.twist.v += random() * 8;
        kick();
      }, 900);
    }
  }
  function sync() {
    if (L().reduced) { s.tiltTX = 0; s.tiltTY = 0; }
    if (L().disabled && s.holding) holdEnd();
    kick();
  }
  function dispose() {
    s.disposed = true;
    cancelAnimationFrame(s.frame);
    s.running = false;
    timers.forEach(t => clearTimeout(t));
    timers.clear();
  }

  return { kick, sync, dispose, setVisible, toggleCover, toggleLever, coverHover, coverDown, coverMove, coverUp, leverDown, leverMove, leverUp, holdStart, holdEnd, escape, tilt, untilt };
}
type Engine = ReturnType<typeof createEngine>;

export function ArmingSwitch({
  title = "Deploy to production",
  description = "api-gateway v2.14.0 to eu-west-1 and us-east-1",
  armLabel = "Arm",
  safeLabel = "Safe",
  holdLabel = "Hold to deploy",
  readyLabel = "Ready",
  statusLabels,
  hints,
  holdDuration = 1200,
  onConfirm,
  autoSafe = true,
  disabled = false,
  haptics = true,
  accent,
  coverColor,
  onStatusChange,
  onCoverChange,
  onArmChange,
  label,
  className,
  style,
}: ArmingSwitchProps) {
  const uid = useId().replace(/:/g, "");
  const reduced = useReducedFlag();
  const labels = { ...DEFAULT_LABELS, ...statusLabels };
  const tips = { ...DEFAULT_HINTS, ...hints };
  const holdMs = clamp(Math.round(holdDuration), 300, 6000);

  const [status, setStatus] = useState<ArmingSwitchStatus>("safe");
  const [coverOpen, setCoverOpen] = useState(false);
  const [armed, setArmed] = useState(false);
  const [notice, setNotice] = useState({ text: "", on: false });
  const [announcement, setAnnouncement] = useState("");

  /* Everything the engine reads, refreshed every render. */
  const live = useRef<Live>({ reduced, disabled, haptics, autoSafe, holdMs, labels, hints: tips, onConfirm, onStatusChange, onCoverChange, onArmChange });
  useEffect(() => {
    live.current = { reduced, disabled, haptics, autoSafe, holdMs, labels, hints: tips, onConfirm, onStatusChange, onCoverChange, onArmChange };
  });

  const root = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    /* The engine writes to the parts marked with data-n. Their markup never changes, so one lookup after mount holds. */
    const map: NodeMap = { root: node };
    node.querySelectorAll("[data-n]").forEach(el => { map[el.getAttribute("data-n") as NodeKey] = el; });
    const e = createEngine(live, { current: map }, {
      status: setStatus,
      coverOpen: setCoverOpen,
      armed: setArmed,
      announce: setAnnouncement,
      notice: text => setNotice(prev => (text === null ? { ...prev, on: false } : { text, on: true })),
    });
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

  useEffect(() => { engine.current?.sync(); }, [reduced, disabled]);

  /* Cover */
  const onCoverDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    if (engine.current?.coverDown(event.pointerId, event.clientY)) event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onCoverMove = (event: ReactPointerEvent<HTMLButtonElement>) => engine.current?.coverMove(event.pointerId, event.clientY);
  const onCoverUp = (event: ReactPointerEvent<HTMLButtonElement>) => engine.current?.coverUp(event.pointerId);
  const onCoverCancel = (event: ReactPointerEvent<HTMLButtonElement>) => engine.current?.coverUp(event.pointerId, true);
  const onCoverEnter = (event: ReactPointerEvent<HTMLButtonElement>) => { if (event.pointerType === "mouse") engine.current?.coverHover(true); };
  const onCoverLeave = (event: ReactPointerEvent<HTMLButtonElement>) => { if (event.pointerType === "mouse") engine.current?.coverHover(false); };
  /* Pointer taps are handled on release; a click with no detail comes from the keyboard. */
  const onCoverClick = (event: ReactMouseEvent<HTMLButtonElement>) => { if (event.detail === 0) engine.current?.toggleCover(); };
  const onCoverKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    engine.current?.toggleCover(event.key === "ArrowUp");
  };
  const onCoverFocus = (event: ReactFocusEvent<HTMLButtonElement>) => { if (event.currentTarget.matches(":focus-visible")) engine.current?.coverHover(true); };
  const onCoverBlur = () => engine.current?.coverHover(false);

  /* Toggle */
  const onLeverDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    if (engine.current?.leverDown(event.pointerId, event.clientY)) event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onLeverMove = (event: ReactPointerEvent<HTMLButtonElement>) => engine.current?.leverMove(event.pointerId, event.clientY);
  const onLeverUp = (event: ReactPointerEvent<HTMLButtonElement>) => engine.current?.leverUp(event.pointerId);
  const onLeverCancel = (event: ReactPointerEvent<HTMLButtonElement>) => engine.current?.leverUp(event.pointerId, true);
  const onLeverClick = (event: ReactMouseEvent<HTMLButtonElement>) => { if (event.detail === 0) engine.current?.toggleLever(); };
  const onLeverKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    engine.current?.toggleLever(event.key === "ArrowUp");
  };

  /* Lamp: press and hold with a pointer, Space or Enter */
  const onLampDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    engine.current?.holdStart();
  };
  const onLampUp = () => engine.current?.holdEnd();
  const isHoldKey = (key: string) => key === " " || key === "Enter";
  const onLampKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!isHoldKey(event.key)) return;
    event.preventDefault();
    if (!event.repeat) engine.current?.holdStart();
  };
  const onLampKeyUp = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!isHoldKey(event.key)) return;
    event.preventDefault();
    engine.current?.holdEnd();
  };

  const onRootKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") engine.current?.escape();
  };
  const onTilt = (event: ReactPointerEvent<HTMLDivElement>) => engine.current?.tilt(event.pointerType, event.clientX, event.clientY);
  const onUntilt = () => engine.current?.untilt();

  const hintId = `${uid}-hint`;
  const hintKey = notice.on ? "notice" : status;
  const lampReady = status === "armed" || status === "failed";
  const rootStyle = { ...(accent ? { "--as-accent": accent } : null), ...(coverColor ? { "--as-cover": coverColor } : null), ...style } as CSSProperties;

  return (
    <div
      ref={root}
      role="group"
      aria-label={label ?? title}
      className={[styles.root, className].filter(Boolean).join(" ")}
      style={rootStyle}
      data-status={status}
      data-open={coverOpen ? "" : undefined}
      data-disabled={disabled ? "" : undefined}
      onKeyDown={onRootKey}
    >
      <div className={styles.card}>
        <header className={styles.header}>
          <div className={styles.titles}>
            <h3 className={styles.title}>{title}</h3>
            {description ? <p className={styles.description}>{description}</p> : null}
          </div>
          <span className={styles.status} data-status={status}>
            <span className={styles.statusIcons} aria-hidden="true">
              {STATUS_KEYS.map(key => {
                const Icon = ICONS[key];
                return <span key={key} className={styles.statusIcon} data-key={key} data-active={key === status ? "" : undefined}><Icon size={16} strokeWidth={1.75} /></span>;
              })}
            </span>
            <span className={styles.statusLabels}>
              {STATUS_KEYS.map(key => (
                <span key={key} className={styles.statusLabel} data-active={key === status ? "" : undefined} aria-hidden={key === status ? undefined : true}>{labels[key]}</span>
              ))}
            </span>
          </span>
        </header>

        <div className={styles.stageWrap}>
          <div data-n="stageBox" className={styles.stageBox} onPointerMove={onTilt} onPointerLeave={onUntilt}>
            <div className={styles.stage}>
              <div data-n="rig" className={styles.rig}>
                <div data-n="plate" className={styles.plate} aria-hidden="true">
                  <span className={styles.brush} />
                  <span className={styles.drift}>
                    <span data-n="streaks" className={styles.streaks}>
                      <span className={styles.streak} />
                      <span className={styles.streakFaint} />
                    </span>
                  </span>
                  <span data-n="glow" className={styles.glow} />
                  {HUES.map(hue => <span key={hue} data-n={`spill-${hue}`} className={styles.spill} data-hue={hue} />)}

                  <span className={styles.base} />
                  <span className={styles.barrelShadow} />
                  <span className={styles.ear} data-side="left" />
                  <span className={styles.ear} data-side="right" />
                  <span className={styles.caustic}><span data-n="coverShadow" className={styles.coverShadow} /></span>
                  <span data-n="coverContact" className={styles.coverContact} />
                  <span data-n="leverShadow" className={styles.leverShadow} />

                  <span className={styles.engrave} data-at="arm">{armLabel}</span>
                  <span className={styles.tick} data-at="arm" />
                  <span className={styles.engrave} data-at="safe">{safeLabel}</span>
                  <span className={styles.tick} data-at="safe" />
                  <span className={styles.led} />
                  <span className={styles.engrave} data-at="ready">{readyLabel}</span>
                  <span className={styles.engrave} data-at="hold">{holdLabel}</span>
                  {SCREWS.map(screw => (
                    <span key={`${screw.x}-${screw.y}`} className={styles.screw} style={{ left: `${screw.x}cqw`, top: `${screw.y}cqw`, "--r": `${screw.r}deg` } as CSSProperties}><i /></span>
                  ))}

                  <span className={styles.lamp}>
                    <svg className={styles.ring} viewBox="0 0 100 100" focusable="false">
                      <circle cx={50} cy={50} r={46} className={styles.ringTrack} />
                      <circle cx={50} cy={50} r={46} className={styles.ringTrackHi} />
                      <circle data-n="ringFill" cx={50} cy={50} r={46} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1} transform="rotate(-90 50 50)" className={styles.ringFill} />
                      <g data-n="head" className={styles.head}><circle cx={50} cy={4} r={2.4} className={styles.headDot} /></g>
                      <g data-n="spin" className={styles.spin}><circle cx={50} cy={50} r={46} pathLength={1} strokeDasharray=".22 .78" className={styles.spinArc} /></g>
                    </svg>
                    <span className={styles.bezel} />
                    <span data-n="lens" className={styles.lens}>
                      <span className={styles.litWrap}>
                        {HUES.map(hue => <span key={hue} data-n={`lit-${hue}`} className={styles.lit} data-hue={hue} />)}
                      </span>
                      <span className={styles.facets} />
                      <span className={styles.gloss} />
                    </span>
                    <span data-n="blooms" className={styles.blooms}>
                      {HUES.map(hue => <span key={hue} data-n={`bloom-${hue}`} className={styles.bloom} data-hue={hue} />)}
                    </span>
                    {BURSTS.map(key => <span key={key} data-n={`burst-${key}`} className={styles.burst} data-hue={key} />)}
                  </span>
                  <span data-n="sweep" className={styles.sweep} />
                </div>

                <div className={styles.assembly} aria-hidden="true">
                  <span className={styles.washer} />
                  <span className={styles.nut} />
                  <span className={styles.bushing} />
                  <span data-n="lever" className={styles.lever}>
                    <span data-n="shaft" className={styles.shaft}><span data-n="band" className={styles.band} /></span>
                    <span data-n="ball" className={styles.ball}><span data-n="ballSpec" className={styles.ballSpec} /></span>
                  </span>
                  <span className={styles.barrel} />
                  <span data-n="cover" className={styles.cover}>
                    <span data-n="wallT" className={styles.wall} data-side="top" />
                    <span data-n="wallL" className={styles.wall} data-side="left" />
                    <span data-n="wallR" className={styles.wall} data-side="right" />
                    <span data-n="wallB" className={styles.wall} data-side="bottom" />
                    <span data-n="lid" className={styles.lid}>
                      <span data-n="graze" className={styles.graze} />
                      <span data-n="glare" className={styles.glare} />
                    </span>
                    <span data-n="tab" className={styles.tab} />
                  </span>
                </div>

                <div className={styles.hits}>
                  <button
                    type="button"
                    className={[styles.hit, styles.coverHit].join(" ")}
                    data-open={coverOpen ? "" : undefined}
                    aria-label={coverOpen ? "Close safety cover" : "Lift safety cover"}
                    aria-describedby={hintId}
                    aria-disabled={disabled || status === "running" || undefined}
                    onPointerDown={onCoverDown}
                    onPointerMove={onCoverMove}
                    onPointerUp={onCoverUp}
                    onPointerCancel={onCoverCancel}
                    onLostPointerCapture={onCoverCancel}
                    onPointerEnter={onCoverEnter}
                    onPointerLeave={onCoverLeave}
                    onClick={onCoverClick}
                    onKeyDown={onCoverKey}
                    onFocus={onCoverFocus}
                    onBlur={onCoverBlur}
                  />
                  <button
                    type="button"
                    role="switch"
                    aria-checked={armed}
                    className={[styles.hit, styles.leverHit].join(" ")}
                    aria-label={`${armLabel} switch`}
                    aria-describedby={hintId}
                    aria-disabled={disabled || !coverOpen || status === "running" || undefined}
                    onPointerDown={onLeverDown}
                    onPointerMove={onLeverMove}
                    onPointerUp={onLeverUp}
                    onPointerCancel={onLeverCancel}
                    onLostPointerCapture={onLeverCancel}
                    onClick={onLeverClick}
                    onKeyDown={onLeverKey}
                  />
                  <button
                    type="button"
                    className={[styles.hit, styles.lampHit].join(" ")}
                    aria-label={holdLabel}
                    aria-describedby={hintId}
                    aria-disabled={disabled || !lampReady || undefined}
                    onPointerDown={onLampDown}
                    onPointerUp={onLampUp}
                    onPointerCancel={onLampUp}
                    onLostPointerCapture={onLampUp}
                    onKeyDown={onLampKeyDown}
                    onKeyUp={onLampKeyUp}
                    onBlur={onLampUp}
                    onContextMenu={event => event.preventDefault()}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        <footer className={styles.footer}>
          <p data-n="hint" id={hintId} className={styles.hint}>
            {STATUS_KEYS.map(key => (
              <span key={key} className={styles.hintLine} data-active={hintKey === key ? "" : undefined} aria-hidden={hintKey === key ? undefined : true}>{tips[key]}</span>
            ))}
            <span className={styles.hintLine} data-notice="" data-active={notice.on ? "" : undefined} aria-hidden={notice.on ? undefined : true}>{notice.text}</span>
          </p>
        </footer>
      </div>
      <p className={styles.sr} role="status" aria-live="polite">{announcement}</p>
    </div>
  );
}

export default ArmingSwitch;
