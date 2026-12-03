"use client";

import { Children, createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, FocusEvent as ReactFocusEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import { EyeOff } from "lucide-react";
import styles from "./spoiler-dust.module.css";

/**
 * Spoilers for chat, reviews, and comments. Hidden text or photos sit under a fine shimmering dust that drifts and
 * twinkles in place and parts around the pointer. A tap blows the dust away from the touch point: the grains fly outward
 * and fade while the words come back in a wave from where the finger landed, and a frosted veil over a photo opens as a
 * circle from the same point. Tapping a revealed spoiler settles the dust back over it. One canvas and one animation loop
 * serve every spoiler inside the component.
 */
export interface SpoilerDustProps {
  /** Your own content with `Spoiler` elements anywhere inside it. Leave it out to render the sample conversation. */
  children?: ReactNode;
  /** Multiplies how many dust grains cover each spoiler, from about 0.4 to 1.6. Defaults to 1. */
  density?: number;
  /** Multiplies how fast the dust drifts and twinkles. Defaults to 1. */
  speed?: number;
  /** Freezes the drift and twinkle. Reveals, hides, and the pointer still move the dust. */
  paused?: boolean;
  /** Color of your own messages in the sample conversation. Defaults to the accent. */
  accent?: string;
  className?: string;
  style?: CSSProperties;
}

export interface SpoilerProps {
  /** The hidden content: a few words inline, or a block such as an image when `media` is set. */
  children: ReactNode;
  /** Controlled revealed state. */
  revealed?: boolean;
  /** Initial state when uncontrolled. Defaults to false. */
  defaultRevealed?: boolean;
  /** Called with the new state when someone taps, clicks, or presses Enter or Space on the spoiler. */
  onRevealedChange?: (revealed: boolean) => void;
  /** Covers a block, such as an image, with a frosted veil under the dust instead of hiding words. */
  media?: boolean;
  /** What is hidden, used as "Reveal <label>" and in announcements. Defaults to "spoiler". */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Dust engine: one canvas, one loop, every spoiler in the scope.                                                       */
/* ------------------------------------------------------------------------------------------------------------------ */

// Per grain: home position, drift velocity, spring offset and its velocity, twinkle phase and rate, size, delay, rect, life, alpha.
const S = 15;
const X = 0, Y = 1, VX = 2, VY = 3, OX = 4, OY = 5, OVX = 6, OVY = 7, PH = 8, FQ = 9, SZ = 10, DL = 11, RC = 12, LF = 13, AL = 14;
const LEVELS = 8;

const HIDDEN = 0, REVEALING = 1, SHOWN = 2, HIDING = 3;
type Mode = typeof HIDDEN | typeof REVEALING | typeof SHOWN | typeof HIDING;

interface Rect { x: number; y: number; w: number; h: number }
interface Entry {
  el: HTMLElement;
  veil: HTMLElement | null;
  media: boolean;
  mode: Mode;
  rects: Rect[];
  data: Float32Array;
  n: number;
  color: string;
  t: number;
  ox: number;
  oy: number;
  wave: number;
  reach: number;
  end: number;
}

class DustEngine {
  private root: HTMLElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private entries = new Map<HTMLElement, Entry>();
  private w = 0;
  private h = 0;
  private dpr = 1;
  private density = 1;
  private speed = 1;
  private paused = false;
  private reduced = false;
  private inView = true;
  private docVisible = true;
  private clock = 0;
  private anim = 0;
  private last = 0;
  private raf = 0;
  private measureRaf = 0;
  private energy = 0;
  private pointer: { x: number; y: number; vx: number; vy: number; t: number } | null = null;
  private levels = new Uint8Array(0);

  attach(root: HTMLElement, canvas: HTMLCanvasElement) {
    this.root = root;
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.measure();
  }

  detach() {
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.measureRaf);
    this.raf = this.measureRaf = 0;
    this.root = this.canvas = this.ctx = null;
  }

  configure(options: { density: number; speed: number; paused: boolean; reduced: boolean }) {
    const regrow = options.density !== this.density || options.reduced !== this.reduced;
    this.density = options.density;
    this.speed = options.speed;
    this.paused = options.paused;
    this.reduced = options.reduced;
    if (regrow) this.invalidate();
    else this.kick();
  }

  setInView(value: boolean) { this.inView = value; this.kick(); }
  setDocVisible(value: boolean) { this.docVisible = value; this.kick(); }

  register(el: HTMLElement, veil: HTMLElement | null, media: boolean, revealed: boolean) {
    this.entries.set(el, { el, veil, media, mode: revealed ? SHOWN : HIDDEN, rects: [], data: new Float32Array(0), n: 0, color: "", t: 0, ox: 0, oy: 0, wave: 1, reach: 0, end: 0 });
    this.invalidate();
    return () => {
      this.entries.delete(el);
      this.kick();
    };
  }

  /** Measures on the next frame, so a burst of mounts or resizes costs one layout read. */
  invalidate() {
    if (this.measureRaf || typeof window === "undefined") return;
    this.measureRaf = requestAnimationFrame(() => { this.measureRaf = 0; this.measure(); });
  }

  measure() {
    const root = this.root, canvas = this.canvas;
    if (!root || !canvas) return;
    const box = root.getBoundingClientRect();
    this.w = box.width;
    this.h = box.height;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(this.w * this.dpr)), ch = Math.max(1, Math.round(this.h * this.dpr));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
    for (const e of this.entries.values()) {
      this.measureEntry(e, box);
      // A resize mid animation lands the spoiler in its final state.
      if (e.mode === REVEALING) this.settle(e, SHOWN);
      else if (e.mode === HIDING) this.settle(e, HIDDEN);
      if (e.mode === HIDDEN) this.grow(e);
    }
    this.kick(true);
  }

  private measureEntry(e: Entry, box: DOMRect) {
    const list = e.media ? [e.el.getBoundingClientRect()] : Array.from(e.el.getClientRects());
    e.rects = list.filter(r => r.width > 1 && r.height > 1).map(r => ({ x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height }));
    // Photo dust takes the on-photo color the veil carries; text dust takes the color of the words it hides.
    e.color = getComputedStyle(e.veil ?? e.el).color;
  }

  /** Lays fresh dust over every rect of a spoiler, spread by area. */
  private grow(e: Entry) {
    const area = e.rects.reduce((sum, r) => sum + r.w * r.h, 0);
    const n = Math.round(Math.min(e.media ? 2800 : 2200, area / (e.media ? 22 : 4.6) * this.density));
    if (e.data.length < n * S) e.data = new Float32Array(n * S);
    const d = e.data;
    let i = 0;
    e.rects.forEach((r, ri) => {
      const count = ri === e.rects.length - 1 ? n - i : Math.round(n * (r.w * r.h) / area);
      for (let k = 0; k < count && i < n; k++, i++) {
        const o = i * S;
        const angle = Math.random() * Math.PI * 2, drift = 3 + Math.random() * (e.media ? 12 : 8);
        d[o + X] = r.x + Math.random() * r.w;
        d[o + Y] = r.y + Math.random() * r.h;
        d[o + VX] = Math.cos(angle) * drift;
        d[o + VY] = Math.sin(angle) * drift;
        d[o + OX] = d[o + OY] = d[o + OVX] = d[o + OVY] = 0;
        d[o + PH] = Math.random() * Math.PI * 2;
        d[o + FQ] = 1.4 + Math.random() * 3.4;
        d[o + SZ] = e.media ? 1.1 + Math.random() * 1.3 : .8 + Math.random() * .9;
        d[o + DL] = 0;
        d[o + RC] = ri;
        d[o + LF] = 1;
        d[o + AL] = .4 + Math.random() * .6;
      }
    });
    e.n = i;
  }

  private settle(e: Entry, mode: Mode) {
    e.mode = mode;
    if (mode === SHOWN) e.n = 0;
    if (mode === HIDDEN) for (let i = 0; i < e.n; i++) { e.data[i * S + DL] = 0; e.data[i * S + LF] = 1; }
    if (e.veil) { e.veil.style.maskImage = e.veil.style.webkitMaskImage = ""; e.veil.style.opacity = ""; }
  }

  /**
   * Starts a reveal or a hide from a point in client coordinates. Returns the speed of the wave in px per second, so the
   * caller can time its words to it; Infinity means the change was instant.
   */
  change(el: HTMLElement, revealed: boolean, origin: { x: number; y: number }) {
    const e = this.entries.get(el), root = this.root;
    if (!e || !root) return Infinity;
    const box = root.getBoundingClientRect();
    this.measureEntry(e, box);
    const ox = origin.x - box.left, oy = origin.y - box.top;
    let reach = 1;
    for (const r of e.rects) for (const [cx, cy] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) reach = Math.max(reach, Math.hypot(cx - ox, cy - oy));

    if (this.reduced || !e.rects.length) {
      if (revealed) this.settle(e, SHOWN);
      else { this.settle(e, HIDDEN); this.grow(e); }
      this.kick(true);
      return Infinity;
    }

    const wave = e.media ? Math.max(560, reach / .55) : Math.max(380, reach / .36);
    Object.assign(e, { t: this.anim, ox, oy, wave, reach });
    const d = e.data;
    if (revealed) {
      if (e.mode === SHOWN) return Infinity;
      e.mode = REVEALING;
      for (let i = 0; i < e.n; i++) {
        const o = i * S;
        if (d[o + RC] < 0) continue;
        d[o + DL] = Math.hypot(d[o + X] + d[o + OX] - ox, d[o + Y] + d[o + OY] - oy) / wave * (.82 + Math.random() * .3);
        d[o + LF] = .42 + Math.random() * .5;
      }
      e.end = reach / wave * 1.15 + 1;
      if (e.veil) e.veil.style.opacity = "1";
    } else {
      this.grow(e);
      e.mode = HIDING;
      for (let i = 0; i < e.n; i++) {
        const o = i * S;
        const dx = d[o + X] - ox, dy = d[o + Y] - oy, dist = Math.hypot(dx, dy) || 1;
        const push = 8 + Math.random() * 20;
        d[o + OX] = dx / dist * push + (Math.random() - .5) * 8;
        d[o + OY] = dy / dist * push + (Math.random() - .5) * 8;
        d[o + DL] = dist / wave * (.88 + Math.random() * .2);
        d[o + LF] = .32 + Math.random() * .36;
      }
      e.end = reach / wave * 1.1 + .9;
    }
    this.writeVeil(e);
    this.kick();
    return wave;
  }

  pointerAt(clientX: number, clientY: number) {
    const root = this.root;
    if (!root || this.reduced) return;
    const box = root.getBoundingClientRect();
    const x = clientX - box.left, y = clientY - box.top, now = performance.now();
    const p = this.pointer;
    if (p) {
      const dt = Math.max(8, now - p.t) / 1000;
      p.vx = p.vx * .5 + (x - p.x) / dt * .5;
      p.vy = p.vy * .5 + (y - p.y) / dt * .5;
      Object.assign(p, { x, y, t: now });
    } else this.pointer = { x, y, vx: 0, vy: 0, t: now };
    this.kick();
  }

  pointerLeave() { this.pointer = null; }

  private wants() {
    if (!this.root || !this.inView || !this.docVisible) return false;
    for (const e of this.entries.values()) {
      if (e.mode === REVEALING || e.mode === HIDING) return true;
      if (e.mode === HIDDEN && e.n && !this.reduced && (!this.paused || this.pointer || this.energy > .5)) return true;
    }
    return false;
  }

  /** Starts the loop when something moves; otherwise paints one still frame when asked. */
  private kick(paint = false) {
    if (this.raf) return;
    if (this.wants()) { this.last = 0; this.raf = requestAnimationFrame(this.frame); }
    else if (paint) this.draw();
  }

  private frame = (now: number) => {
    this.raf = 0;
    const dt = this.last ? Math.min(1 / 30, (now - this.last) / 1000) : 1 / 60;
    this.last = now;
    this.anim += dt;
    this.step(dt);
    this.draw();
    if (this.wants()) this.raf = requestAnimationFrame(this.frame);
    else this.last = 0;
  };

  private step(dt: number) {
    const ambient = this.paused ? 0 : dt * this.speed;
    this.clock += ambient;
    const p = this.pointer;
    if (p) { const fade = Math.exp(-dt * 10); p.vx *= fade; p.vy *= fade; }
    const spring = 70, damping = 10;
    let energy = 0;
    for (const e of this.entries.values()) {
      if (!e.n) continue;
      const d = e.data, t = this.anim - e.t, reach = e.media ? 52 : 36;
      const flightDrag = Math.exp(-2.8 * dt);
      for (let i = 0; i < e.n; i++) {
        const o = i * S;
        if (e.mode === REVEALING && d[o + RC] >= 0 && t >= d[o + DL]) {
          // Released: the grain leaves from where it is, pushed straight away from the touch point.
          const px = d[o + X] + d[o + OX], py = d[o + Y] + d[o + OY];
          const dx = px - e.ox, dy = py - e.oy, dist = Math.hypot(dx, dy) || 1;
          const kick = (e.media ? 60 : 34) + Math.random() * (e.media ? 150 : 76);
          d[o + X] = px; d[o + Y] = py;
          d[o + VX] = dx / dist * kick + (Math.random() - .5) * 24;
          d[o + VY] = dy / dist * kick + (Math.random() - .5) * 24 - 10;
          d[o + RC] = -1;
        }
        if (d[o + RC] < 0) {
          d[o + VX] *= flightDrag; d[o + VY] *= flightDrag;
          d[o + X] += d[o + VX] * dt; d[o + Y] += d[o + VY] * dt;
          continue;
        }
        // Drift inside its line, bouncing off the edges.
        const r = e.rects[d[o + RC]];
        if (!r) continue;
        let x = d[o + X] + d[o + VX] * ambient, y = d[o + Y] + d[o + VY] * ambient;
        if (x < r.x) { x = r.x; d[o + VX] = Math.abs(d[o + VX]); } else if (x > r.x + r.w) { x = r.x + r.w; d[o + VX] = -Math.abs(d[o + VX]); }
        if (y < r.y) { y = r.y; d[o + VY] = Math.abs(d[o + VY]); } else if (y > r.y + r.h) { y = r.y + r.h; d[o + VY] = -Math.abs(d[o + VY]); }
        d[o + X] = x; d[o + Y] = y;
        if (e.mode === HIDING && t < d[o + DL]) continue;
        let ax = -spring * d[o + OX] - damping * d[o + OVX], ay = -spring * d[o + OY] - damping * d[o + OVY];
        if (p) {
          const dx = x + d[o + OX] - p.x, dy = y + d[o + OY] - p.y, dist = Math.hypot(dx, dy);
          if (dist < reach && dist > .01) {
            const f = (1 - dist / reach) ** 2;
            ax += dx / dist * 2600 * f + p.vx * 5 * f;
            ay += dy / dist * 2600 * f + p.vy * 5 * f;
          }
        }
        d[o + OVX] += ax * dt; d[o + OVY] += ay * dt;
        d[o + OX] += d[o + OVX] * dt; d[o + OY] += d[o + OVY] * dt;
        energy += Math.abs(d[o + OVX]) + Math.abs(d[o + OVY]);
      }
      if (e.veil) this.writeVeil(e);
      if (e.mode === REVEALING && t >= e.end) this.settle(e, SHOWN);
      else if (e.mode === HIDING && t >= e.end) this.settle(e, HIDDEN);
    }
    this.energy = energy;
  }

  /** The frosted veil over a photo opens (or closes) as a soft circle that travels with the wave. */
  private writeVeil(e: Entry) {
    const veil = e.veil, r0 = e.rects[0];
    if (!veil || !r0 || (e.mode !== REVEALING && e.mode !== HIDING)) return;
    const radius = Math.max(0, (this.anim - e.t) * e.wave);
    if (radius > e.reach + 40) {
      // The circle has passed every corner: drop the mask so the blurred veil stops repainting for the rest of the fade.
      if (veil.style.maskImage) { veil.style.maskImage = veil.style.webkitMaskImage = ""; veil.style.opacity = ""; }
      return;
    }
    const at = `circle at ${(e.ox - r0.x).toFixed(1)}px ${(e.oy - r0.y).toFixed(1)}px`;
    const mask = e.mode === REVEALING
      ? `radial-gradient(${at}, transparent ${radius.toFixed(1)}px, #000 ${(radius + 40).toFixed(1)}px)`
      : `radial-gradient(${at}, #000 ${radius.toFixed(1)}px, transparent ${(radius + 40).toFixed(1)}px)`;
    veil.style.maskImage = veil.style.webkitMaskImage = mask;
  }

  private draw() {
    const ctx = this.ctx, canvas = this.canvas;
    if (!ctx || !canvas) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const clock = this.clock;
    for (const e of this.entries.values()) {
      if (!e.n) continue;
      if (this.levels.length < e.n) this.levels = new Uint8Array(e.n * 2);
      const d = e.data, t = this.anim - e.t, levels = this.levels;
      for (let i = 0; i < e.n; i++) {
        const o = i * S;
        const twinkle = .5 + .5 * Math.sin(d[o + PH] + clock * d[o + FQ]);
        let a = d[o + AL] * (.22 + .78 * twinkle);
        if (d[o + RC] < 0) {
          const k = (t - d[o + DL]) / d[o + LF];
          a = k >= 1 ? 0 : a * (1 - k) * (1 - k);
        } else if (e.mode === HIDING) {
          const k = (t - d[o + DL]) / d[o + LF];
          a = k <= 0 ? 0 : k >= 1 ? a : a * (1 - (1 - k) ** 3);
        }
        levels[i] = Math.min(LEVELS, Math.round(a * LEVELS));
      }
      // Dust inside a photo stays inside its rounded corners until it is blown off.
      const clip = e.media && e.mode !== REVEALING && e.rects[0];
      if (clip) {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(clip.x, clip.y, clip.w, clip.h, parseFloat(getComputedStyle(e.el).borderTopLeftRadius) || 0);
        ctx.clip();
      }
      ctx.fillStyle = e.color;
      for (let level = 1; level <= LEVELS; level++) {
        ctx.globalAlpha = level / LEVELS * (e.media ? .95 : .9);
        ctx.beginPath();
        for (let i = 0; i < e.n; i++) {
          if (levels[i] !== level) continue;
          const o = i * S, size = d[o + SZ];
          ctx.rect(d[o + X] + d[o + OX] - size / 2, d[o + Y] + d[o + OY] - size / 2, size, size);
        }
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (clip) ctx.restore();
    }
  }
}

/* ------------------------------------------------------------------------------------------------------------------ */

interface Scope { engine: DustEngine; announce: (text: string) => void }
const ScopeContext = createContext<Scope | null>(null);

const subscribe = () => () => {};
function useReducedFlag() {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}

/** Splits text into word spans so the words can come back in a wave; elements stay whole. */
function toWords(children: ReactNode) {
  return Children.map(children, child => {
    if (typeof child === "string" || typeof child === "number") {
      return String(child).split(/(\s+)/).map((part, i) => !part || /^\s+$/.test(part) ? part : <span key={i} className={styles.word} data-w="">{part}</span>);
    }
    return <span className={styles.word} data-w="">{child}</span>;
  });
}

/** A hidden run of text, or with `media` a hidden block such as a photo. Place it inside `SpoilerDust`. */
export function Spoiler({ children, revealed: revealedProp, defaultRevealed = false, onRevealedChange, media = false, label = "spoiler", className, style }: SpoilerProps) {
  const scope = useContext(ScopeContext);
  const [inner, setInner] = useState(defaultRevealed);
  const controlled = revealedProp !== undefined;
  const revealed = controlled ? revealedProp : inner;
  // The lit attribute is written by hand after the word delays are set, so React only renders its first value.
  const [initialLit] = useState(revealed);
  const ref = useRef<HTMLSpanElement>(null);
  const veilRef = useRef<HTMLSpanElement>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const shown = useRef(revealed);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !scope) return;
    return scope.engine.register(el, veilRef.current, media, shown.current);
  }, [scope, media]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || shown.current === revealed) return;
    shown.current = revealed;
    let at = origin.current;
    origin.current = null;
    if (!at) {
      const first = media ? el.getBoundingClientRect() : el.getClientRects()[0] ?? el.getBoundingClientRect();
      at = { x: first.left + first.width / 2, y: first.top + first.height / 2 };
    }
    const wave = scope ? scope.engine.change(el, revealed, at) : Infinity;
    el.querySelectorAll<HTMLElement>("[data-w]").forEach(word => {
      const r = word.getBoundingClientRect();
      const delay = Number.isFinite(wave) ? Math.hypot(r.left + r.width / 2 - at.x, r.top + r.height / 2 - at.y) / wave * 1000 + (revealed ? 60 : 0) : 0;
      word.style.setProperty("--d", `${Math.round(delay)}ms`);
    });
    if (revealed) el.setAttribute("data-lit", "");
    else el.removeAttribute("data-lit");
    scope?.announce(`${label.charAt(0).toUpperCase()}${label.slice(1)} ${revealed ? "revealed" : "hidden"}`);
  }, [revealed, scope, label, media]);

  const toggle = () => {
    const next = !revealed;
    if (!controlled) setInner(next);
    onRevealedChange?.(next);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLSpanElement>) => {
    origin.current = { x: event.clientX, y: event.clientY };
  };
  const onClick = (event: ReactMouseEvent<HTMLSpanElement>) => {
    if (event.detail === 0) origin.current = null;
    toggle();
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLSpanElement>) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    if (event.repeat) return;
    origin.current = null;
    toggle();
  };
  const onFocus = (event: ReactFocusEvent<HTMLSpanElement>) => {
    if (event.currentTarget.matches(":focus-visible")) event.currentTarget.setAttribute("data-kbd", "");
  };
  const onBlur = (event: ReactFocusEvent<HTMLSpanElement>) => event.currentTarget.removeAttribute("data-kbd");

  const common = {
    ref,
    role: "button",
    tabIndex: 0,
    "aria-pressed": revealed,
    "aria-label": revealed ? undefined : `Reveal ${label}`,
    "data-lit": initialLit ? "" : undefined,
    onPointerDown, onClick, onKeyDown, onFocus, onBlur,
    style,
  } as const;

  if (media) {
    return <span {...common} className={[styles.media, className].filter(Boolean).join(" ")}>
      <span className={styles.mediaContent} aria-hidden={!revealed || undefined}>{children}</span>
      <span ref={veilRef} className={styles.veil} aria-hidden="true" />
    </span>;
  }
  return <span {...common} className={[styles.spoiler, className].filter(Boolean).join(" ")}>
    <span aria-hidden={!revealed || undefined}>{toWords(children)}</span>
  </span>;
}

/* ------------------------------------------------------------------------------------------------------------------ */

const SAMPLE_COUNT = 4;

/** The sample conversation: two friends planning a surprise, with a photo, a door code, a gift, and a time hidden. */
function SampleChat() {
  const [open, setOpen] = useState<boolean[]>(() => Array(SAMPLE_COUNT).fill(false));
  const set = (i: number) => (value: boolean) => setOpen(list => list.map((v, k) => k === i ? value : v));
  const count = open.filter(Boolean).length;

  return <section className={styles.chat} aria-label="Conversation with Chloe Nguyen">
    <header className={styles.head}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={styles.avatar} src="/media/people/portrait/chloe-nguyen.svg" alt="" width={36} height={36} />
      <div className={styles.who}>
        <p className={styles.name}>Chloe Nguyen</p>
        <p className={styles.sub}>Planning Sam&apos;s birthday</p>
      </div>
    </header>

    <div className={styles.thread}>
      <p className={styles.msg}>Found the place for Sam&apos;s surprise. Don&apos;t open this anywhere near him.</p>
      <figure className={`${styles.msg} ${styles.photo}`}>
        <Spoiler media label="venue photo" revealed={open[0]} onRevealedChange={set(0)} className={styles.frame}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/media/photos/wine-bar.jpg" alt="A candlelit wine bar with a long counter and shelves of bottles" width={600} height={450} />
        </Spoiler>
        <figcaption className={styles.caption}>The back room holds twenty, and he has never been.</figcaption>
      </figure>
      <p className={styles.msg} data-mine="" data-group="">Perfect. How do we get him there without him guessing?</p>
      <p className={styles.msg} data-group="">Tell him it&apos;s a work dinner. The side door code is <Spoiler label="door code" revealed={open[1]} onRevealedChange={set(1)}>4815</Spoiler>, it opens straight into the back room.</p>
      <p className={styles.msg} data-mine="" data-group="">And the gift is <Spoiler label="gift" revealed={open[2]} onRevealedChange={set(2)}>the black Leica M6 from the shop on Rua Garrett, they are holding it until Friday</Spoiler>.</p>
      <p className={styles.msg} data-group="">It all starts <Spoiler label="time" revealed={open[3]} onRevealedChange={set(3)}>Saturday at 8</Spoiler>. I&apos;ll keep him busy until then.</p>
    </div>

    <footer className={styles.foot}>
      <p className={styles.count}><span className={styles.num}>{count}</span> of {SAMPLE_COUNT} revealed</p>
      <button type="button" className={styles.hideAll} disabled={!count} onClick={() => setOpen(Array(SAMPLE_COUNT).fill(false))}>
        <EyeOff size={16} strokeWidth={1.75} aria-hidden="true" />
        Hide all
      </button>
    </footer>
  </section>;
}

export function SpoilerDust({ children, density = 1, speed = 1, paused = false, accent, className, style }: SpoilerDustProps) {
  const reduced = useReducedFlag();
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [engine] = useState(() => new DustEngine());
  const [status, setStatus] = useState("");
  // Changes in the same tick (such as hiding everything at once) are announced as one sentence.
  const queue = useRef<string[]>([]);
  const announce = useCallback((text: string) => {
    queue.current.push(text);
    if (queue.current.length > 1) return;
    queueMicrotask(() => {
      const list = queue.current;
      queue.current = [];
      const hidden = list.every(item => item.endsWith("hidden")), revealed = list.every(item => item.endsWith("revealed"));
      setStatus(list.length === 1 ? list[0] : hidden ? `${list.length} spoilers hidden` : revealed ? `${list.length} spoilers revealed` : list.join(". "));
    });
  }, []);
  const [scope] = useState<Scope>(() => ({ engine, announce }));

  useLayoutEffect(() => {
    const root = rootRef.current, canvas = canvasRef.current;
    if (!root || !canvas) return;
    engine.attach(root, canvas);
    const resize = new ResizeObserver(() => engine.invalidate());
    resize.observe(root);
    const theme = new MutationObserver(() => engine.invalidate());
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-accent", "class", "style"] });
    const view = new IntersectionObserver(([entry]) => engine.setInView(entry.isIntersecting), { rootMargin: "80px" });
    view.observe(root);
    const onVisibility = () => engine.setDocVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVisibility);
    onVisibility();
    let live = true;
    document.fonts?.ready.then(() => { if (live) engine.invalidate(); });
    return () => {
      live = false;
      resize.disconnect();
      theme.disconnect();
      view.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      engine.detach();
    };
  }, [engine]);

  useEffect(() => {
    engine.configure({ density: Math.max(.2, Math.min(2, density)), speed: Math.max(0, speed), paused, reduced });
  }, [engine, density, speed, paused, reduced]);

  const rootStyle = accent ? { ...style, "--sd-accent": accent } as CSSProperties : style;

  return <div
    ref={rootRef}
    className={[styles.root, className].filter(Boolean).join(" ")}
    style={rootStyle}
    onPointerMove={event => { if (event.pointerType === "mouse" || event.pointerType === "pen") engine.pointerAt(event.clientX, event.clientY); }}
    onPointerLeave={() => engine.pointerLeave()}
  >
    <ScopeContext.Provider value={scope}>{children ?? <SampleChat />}</ScopeContext.Provider>
    <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
    <p className={styles.status} role="status" aria-live="polite">{status}</p>
  </div>;
}

export default SpoilerDust;
