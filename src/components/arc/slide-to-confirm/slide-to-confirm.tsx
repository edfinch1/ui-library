"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { useReducedMotion } from "motion/react";
import styles from "./slide-to-confirm.module.css";

/**
 * A slide to confirm control for payments, transfers, and other deliberate actions. The thumb pulls a liquid fill behind it: the fill lags, necks
 * down, and catches up, while the track swells around the pressed thumb. Pulling past the end stretches the track; letting go early snaps the thumb
 * back against a spring. Releasing past the threshold confirms: the track draws into the thumb and the arrow morphs into a success check.
 * Return a promise from onConfirm to show a pending spinner, a check on success, or an error label and a reset on failure.
 */
export interface SlideToConfirmProps {
  /** The instruction and the action, for example “Slide to send $240”. It also names the slider. */
  label?: string;
  /** Shown beside the check once the action succeeds. */
  confirmedLabel?: string;
  /** Shown beside the spinner while a returned promise is pending. */
  pendingLabel?: string;
  /** Replaces the label after a returned promise rejects, until the next slide. */
  errorLabel?: string;
  /** Called once when the slide completes. Return a promise to show pending, success, and error states. */
  onConfirm?: () => void | Promise<unknown>;
  /** Fraction of the track, from 0.5 to 1, the thumb must pass before letting go confirms. */
  threshold?: number;
  /** Milliseconds after success before the control resets itself. Leave it out to stay confirmed. */
  resetAfter?: number;
  /** Gives the thumb a small nudge every few seconds while idle, so people see it moves. */
  hint?: boolean;
  disabled?: boolean;
  /** Color of the liquid fill. Defaults to the slider fill token. */
  accent?: string;
  className?: string;
  style?: CSSProperties;
}

type Phase = "idle" | "pending" | "done" | "error";
type Spring = { x: number; v: number };

const PAD = 5;
const MARGIN = 8;
const CHEVRON = [-2.5, -6.5, 3.5, 0, -2.5, 6.5];
const CHECK = [-7, .5, -2, 5.5, 7.5, -5.5];

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const smooth = (a: number, b: number, value: number) => { const t = clamp((value - a) / (b - a)); return t * t * (3 - 2 * t); };
const rubber = (distance: number, limit: number) => Math.sign(distance) * limit * (1 - 1 / (Math.abs(distance) * .55 / limit + 1));
const f = (value: number) => (Math.round(value * 100) / 100).toString();

/** Advances a damped spring with semi-implicit Euler in small substeps, so fast frames and slow frames settle the same way. */
function step(spring: Spring, target: number, stiffness: number, ratio: number, dt: number) {
  const damping = 2 * Math.sqrt(stiffness) * ratio;
  let left = dt;
  while (left > 0) {
    const h = Math.min(left, 1 / 240);
    spring.v += (-stiffness * (spring.x - target) - damping * spring.v) * h;
    spring.x += spring.v * h;
    left -= h;
  }
}

/** A capsule outline sampled around its perimeter, pushed out along its normal by a soft bump at bumpX, then smoothed with Catmull-Rom curves. */
function capsule(x0: number, x1: number, cy: number, r: number, amp: number, bumpX: number, sigma: number) {
  const points: number[] = [];
  const add = (x: number, y: number, nx: number, ny: number) => {
    const bump = amp === 0 ? 0 : amp * Math.exp(-(((x - bumpX) / sigma) ** 2));
    points.push(x + nx * bump, y + ny * bump);
  };
  const a = x0 + r;
  const b = Math.max(a, x1 - r);
  const straight = b - a;
  const inner = straight < 2 ? 0 : Math.max(1, Math.round(straight / 16));
  const arc = 10;
  for (let i = 1; i <= inner; i++) add(a + straight * i / (inner + 1), cy - r, 0, -1);
  for (let i = 0; i <= arc; i++) { const t = -Math.PI / 2 + Math.PI * i / arc; add(b + Math.cos(t) * r, cy + Math.sin(t) * r, Math.cos(t), Math.sin(t)); }
  for (let i = inner; i >= 1; i--) add(a + straight * i / (inner + 1), cy + r, 0, 1);
  for (let i = 0; i <= arc; i++) {
    if (straight < 2 && (i === 0 || i === arc)) continue;
    const t = Math.PI / 2 + Math.PI * i / arc;
    add(a + Math.cos(t) * r, cy + Math.sin(t) * r, Math.cos(t), Math.sin(t));
  }
  const n = points.length / 2;
  const px = (i: number) => points[((i + n) % n) * 2];
  const py = (i: number) => points[((i + n) % n) * 2 + 1];
  let d = `M${f(px(0))} ${f(py(0))}`;
  for (let i = 0; i < n; i++) {
    const c1x = px(i) + (px(i + 1) - px(i - 1)) / 6;
    const c1y = py(i) + (py(i + 1) - py(i - 1)) / 6;
    const c2x = px(i + 1) - (px(i + 2) - px(i)) / 6;
    const c2y = py(i + 1) - (py(i + 2) - py(i)) / 6;
    d += `C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(px(i + 1))} ${f(py(i + 1))}`;
  }
  return `${d}Z`;
}

/** The liquid bridge between the end of the fill and the thumb. It thins as the two pull apart, like a drop stretching before it lets go. */
function neck(fromX: number, fromR: number, toX: number, toR: number, cy: number) {
  const d = toX - fromX;
  if (Math.abs(d) < .5) return "";
  const n = fromR * Math.max(.26, 1 - Math.abs(d) / (fromR * 5));
  const k = d * .5;
  return `M${f(fromX)} ${f(cy - fromR)}C${f(fromX + k)} ${f(cy - n)} ${f(toX - k)} ${f(cy - n)} ${f(toX)} ${f(cy - toR)}`
    + `L${f(toX)} ${f(cy + toR)}C${f(toX - k)} ${f(cy + n)} ${f(fromX + k)} ${f(cy + n)} ${f(fromX)} ${f(cy + fromR)}Z`;
}

function glyph(t: number) {
  const p = CHEVRON.map((value, i) => value + (CHECK[i] - value) * t);
  return `M${f(p[0])} ${f(p[1])}L${f(p[2])} ${f(p[3])}L${f(p[4])} ${f(p[5])}`;
}

type Frame = { w: number; h: number; thumb: number; trail: number; bulge: number; speed: number; morph: number; check: number };

/** Everything drawn for one frame, as a pure function of the simulation, so the first render and the loop agree. */
function geometry({ w, h, thumb, trail, bulge, speed, morph, check }: Frame) {
  const r = h / 2;
  const cy = MARGIN + r;
  const travel = Math.max(1, w - h);
  const radius = r - PAD;
  const thumbPx = thumb * travel;
  const over = Math.max(0, thumbPx - travel);
  const shown = thumbPx < 0 ? thumbPx * .3 : thumbPx;
  const thumbX = r + shown;
  const trailX = r + clamp(trail * travel, 0, travel + over);
  const left = morph * travel;
  const right = w + over * .7;
  const amp = bulge * 2.4;
  const sigma = radius * 1.35;
  const squash = thumbPx < 0 ? clamp(-thumbPx / 60, 0, .2) : 0;
  const stretch = clamp(Math.abs(speed) * travel / 5200, 0, .2) - squash;
  const swell = radius + bulge * .9;
  const fillStart = left + PAD;
  const fillEnd = Math.max(fillStart + radius * 2, trailX + radius);
  return {
    cy,
    track: capsule(left, right, cy, r, amp, thumbX, sigma),
    fill: capsule(fillStart, fillEnd, cy, radius, amp * .8, thumbX, sigma),
    neck: neck(Math.min(trailX, fillEnd - radius), radius, thumbX, swell * (1 - Math.abs(stretch) * .6), cy),
    thumbX,
    rx: swell * (1 + stretch),
    ry: swell * (1 - stretch * .6),
    progress: clamp(thumb),
    glyph: glyph(smooth(.15, 1, check)),
    labelX: r + w / 2 + clamp(thumb) * 12,
    statusX: left - 14,
  };
}

export function SlideToConfirm({
  label = "Slide to pay",
  confirmedLabel = "Paid",
  pendingLabel = "Processing",
  errorLabel = "Payment failed, slide to retry",
  onConfirm,
  threshold = .9,
  resetAfter,
  hint = true,
  disabled = false,
  accent,
  className,
  style,
}: SlideToConfirmProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const reduced = useReducedMotion() ?? false;
  const [width, setWidth] = useState(360);
  const [phase, setPhaseState] = useState<Phase>("idle");
  const height = width < 360 ? 56 : 64;

  const rootRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const phaseRef = useRef<Phase>("idle");
  const kickRef = useRef<() => void>(() => {});
  const confirmRef = useRef<() => void>(() => {});
  const sim = useRef({
    thumb: { x: 0, v: 0 }, trail: { x: 0, v: 0 }, bulge: { x: 0, v: 0 }, morph: { x: 0, v: 0 }, check: { x: 0, v: 0 }, pend: { x: 0, v: 0 },
    spin: 0, rest: 0, target: 0, grab: 0, dragging: false, keyHold: false, hovering: false, focused: false, hintClock: 0, armed: false,
  });

  function setPhase(next: Phase) {
    phaseRef.current = next;
    setPhaseState(next);
    kickRef.current();
  }

  // Keep the latest callback and labels for the loop and event handlers without restarting the loop.
  useEffect(() => {
    confirmRef.current = () => {
      const s = sim.current;
      s.dragging = false;
      s.keyHold = false;
      s.rest = 0;
      if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(14);
      let result: void | Promise<unknown> = undefined;
      try { result = onConfirm?.(); } catch { setPhase("error"); return; }
      if (result && typeof (result as Promise<unknown>).then === "function") {
        setPhase("pending");
        (result as Promise<unknown>).then(() => { if (phaseRef.current === "pending") setPhase("done"); }, () => { if (phaseRef.current === "pending") setPhase("error"); });
      } else setPhase("done");
    };
  });

  useEffect(() => {
    if (phase !== "done" || resetAfter === undefined) return;
    const timer = window.setTimeout(() => setPhase("idle"), resetAfter);
    return () => window.clearTimeout(timer);
  }, [phase, resetAfter]);

  useLayoutEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const measure = () => setWidth(Math.max(200, Math.round(node.getBoundingClientRect().width)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // One rAF loop integrates every spring and writes attributes straight to the SVG. It sleeps when everything has settled, off screen, and in hidden tabs.
  useLayoutEffect(() => {
    const svg = svgRef.current;
    const root = rootRef.current;
    if (!svg || !root) return;
    const q = <T extends Element>(part: string) => svg.querySelector<T>(`[data-part="${part}"]`);
    const els = {
      track: q<SVGPathElement>("track"), inset: q<SVGPathElement>("inset"), clipTrack: q<SVGPathElement>("clip-track"),
      fill: q<SVGPathElement>("fill"), neck: q<SVGPathElement>("neck"), clipFill: q<SVGPathElement>("clip-fill"), clipNeck: q<SVGPathElement>("clip-neck"),
      success: q<SVGPathElement>("success"), thumb: q<SVGGElement>("thumb"), disc: q<SVGEllipseElement>("disc"),
      ink: q<SVGPathElement>("ink"), inkDone: q<SVGPathElement>("ink-done"), spinner: q<SVGCircleElement>("spinner"),
      label: q<SVGGElement>("label"), labelCopy: q<SVGGElement>("label-copy"), status: q<SVGTextElement>("status"),
    };
    const cache = new Map<Element, Map<string, string>>();
    const set = (el: Element | null, name: string, value: string) => {
      if (!el) return;
      let attrs = cache.get(el);
      if (!attrs) { attrs = new Map(); cache.set(el, attrs); }
      if (attrs.get(name) === value) return;
      attrs.set(name, value);
      el.setAttribute(name, value);
    };
    const s = sim.current;
    const travel = Math.max(1, width - height);
    let raf = 0;
    let last = 0;
    let visible = true;
    let lastValue = "";

    const draw = () => {
      const g = geometry({ w: width, h: height, thumb: s.thumb.x, trail: s.trail.x, bulge: s.bulge.x, speed: s.thumb.v, morph: s.morph.x, check: s.check.x });
      set(els.track, "d", g.track); set(els.inset, "d", g.track); set(els.clipTrack, "d", g.track);
      set(els.fill, "d", g.fill); set(els.clipFill, "d", g.fill);
      set(els.neck, "d", g.neck); set(els.clipNeck, "d", g.neck);
      set(els.success, "d", g.track);
      const done = s.check.x;
      set(els.success, "opacity", f(smooth(0, .6, done)));
      set(els.thumb, "transform", `translate(${f(g.thumbX)} ${f(g.cy)})`);
      set(els.disc, "rx", f(g.rx)); set(els.disc, "ry", f(g.ry));
      const disc = 1 - smooth(.1, .7, done);
      set(els.disc, "opacity", f(disc));
      set(els.ink, "d", g.glyph); set(els.inkDone, "d", g.glyph);
      set(els.ink, "opacity", f(disc * (1 - s.pend.x)));
      set(els.inkDone, "opacity", f(smooth(.3, .85, done)));
      set(els.spinner, "opacity", f(clamp(s.pend.x) * disc));
      set(els.spinner, "transform", `rotate(${f(s.spin % 360)})`);
      const fade = (1 - .7 * g.progress) * (1 - smooth(0, .35, s.morph.x));
      for (const el of [els.label, els.labelCopy]) {
        set(el, "opacity", f(fade));
        set(el, "transform", `translate(${f(g.labelX)} ${f(g.cy)})`);
      }
      const shown = smooth(.5, 1, s.morph.x);
      set(els.status, "opacity", f(shown));
      set(els.status, "transform", `translate(${f(g.statusX)} ${f(g.cy)})`);
      const phaseNow = phaseRef.current;
      const pct = Math.round(g.progress * 100);
      const value = phaseNow === "done" ? confirmedLabel : phaseNow === "pending" ? pendingLabel : `${pct} percent`;
      if (value !== lastValue) {
        lastValue = value;
        root.setAttribute("aria-valuenow", String(phaseNow === "done" || phaseNow === "pending" ? 100 : pct));
        root.setAttribute("aria-valuetext", value);
      }
    };

    const frame = (now: number) => {
      raf = 0;
      const dt = Math.min(.05, Math.max(0, (now - last) / 1000));
      last = now;
      const phaseNow = phaseRef.current;
      const committed = phaseNow === "pending" || phaseNow === "done";

      // Idle hint: a single nudge every few seconds, fed to the spring so the liquid reacts to it like to a finger.
      let hintOffset = 0;
      const hinting = hint && !reduced && !disabled && phaseNow === "idle" && !s.dragging && !s.keyHold && !s.hovering && !s.focused && s.rest === 0 && s.morph.x < .01;
      if (hinting) {
        s.hintClock += dt;
        const u = (s.hintClock % 4.4 - 2.2) / .75;
        if (u > 0 && u < 1) hintOffset = 18 / travel * Math.sin(Math.PI * u) ** 2;
      } else s.hintClock = 0;

      if (s.keyHold) {
        s.target = Math.min(1, s.target + dt * 1.15);
        if (s.target >= 1 && s.thumb.x > .985) confirmRef.current();
      }
      const held = s.dragging || s.keyHold;
      const thumbTarget = held ? s.target : committed || s.morph.x > .12 ? 1 : s.rest + hintOffset;

      if (reduced) {
        s.thumb.x = thumbTarget; s.thumb.v = 0;
        s.trail.x = s.thumb.x; s.trail.v = 0;
        s.bulge.x = 0;
        s.morph.x = committed ? 1 : 0;
        s.check.x = phaseNow === "done" ? 1 : 0;
        s.pend.x = phaseNow === "pending" ? 1 : 0;
      } else {
        if (held) step(s.thumb, thumbTarget, 1500, .92, dt);
        else if (committed || s.morph.x > .12) step(s.thumb, thumbTarget, 320, 1, dt);
        else step(s.thumb, thumbTarget, 300, .6, dt);
        step(s.trail, s.thumb.x, 280, .8, dt);
        const pull = held ? 1 + Math.min(1.3, Math.abs(s.thumb.v) * travel / 900) : 0;
        step(s.bulge, pull, 520, .32, dt);
        step(s.morph, committed && s.thumb.x > .96 ? 1 : 0, 170, 1, dt);
        step(s.check, phaseNow === "done" && s.morph.x > .45 ? 1 : 0, 190, .95, dt);
        step(s.pend, phaseNow === "pending" && s.morph.x > .6 ? 1 : 0, 300, 1, dt);
        if (s.pend.x > .005) s.spin += dt * 380;
      }

      if (s.dragging) {
        const armed = s.thumb.x >= threshold;
        if (armed && !s.armed && typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(6);
        s.armed = armed;
      }

      draw();
      const moving = [s.thumb, s.trail, s.bulge, s.morph, s.check, s.pend].some(sp => Math.abs(sp.v) > 1e-3)
        || Math.abs(s.thumb.x - thumbTarget) > 1e-4 || Math.abs(s.trail.x - s.thumb.x) > 1e-4 || Math.abs(s.bulge.x) > 1e-3;
      if ((moving || held || hinting || s.pend.x > .005) && visible) raf = requestAnimationFrame(frame);
    };

    const kick = () => {
      if (raf || !visible) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    kickRef.current = kick;

    const io = new IntersectionObserver(entries => {
      const entry = entries[entries.length - 1];
      visible = entry.isIntersecting && !document.hidden;
      if (visible) kick(); else if (raf) { cancelAnimationFrame(raf); raf = 0; }
    });
    io.observe(root);
    const onVisibility = () => {
      if (document.hidden) { visible = false; if (raf) { cancelAnimationFrame(raf); raf = 0; } }
      else { visible = true; kick(); }
    };
    document.addEventListener("visibilitychange", onVisibility);
    draw();
    kick();
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      if (raf) cancelAnimationFrame(raf);
      kickRef.current = () => {};
    };
  }, [width, height, reduced, hint, disabled, threshold, confirmedLabel, pendingLabel]);

  const interactive = !disabled && (phase === "idle" || phase === "error");

  function localX(event: ReactPointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return (event.clientX - box.left) * (width / Math.max(1, box.width));
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!interactive || event.button !== 0) return;
    const s = sim.current;
    const r = height / 2;
    const travel = Math.max(1, width - height);
    const x = localX(event);
    const thumbX = r + clamp(s.thumb.x, 0, 1) * travel;
    if (phaseRef.current === "error") setPhase("idle");
    if (Math.abs(x - thumbX) <= r + 8) {
      event.currentTarget.setPointerCapture(event.pointerId);
      s.dragging = true;
      s.armed = false;
      s.grab = x - thumbX;
      s.target = s.thumb.x;
      s.rest = 0;
    } else {
      // A tap on the track makes the thumb hop toward it and spring back, teaching the gesture.
      s.thumb.v += (x > thumbX ? 1 : -1) * Math.min(1.6, 260 / travel);
    }
    kickRef.current();
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const s = sim.current;
    if (!s.dragging) return;
    const r = height / 2;
    const travel = Math.max(1, width - height);
    const px = localX(event) - s.grab - r;
    s.target = px > travel ? 1 + rubber(px - travel, 26) / travel : px < 0 ? rubber(px, 18) / travel : px / travel;
  }

  function onPointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    const s = sim.current;
    if (!s.dragging) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    s.dragging = false;
    if (event.type === "pointerup" && s.thumb.x >= threshold) confirmRef.current();
    kickRef.current();
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!interactive) return;
    const s = sim.current;
    const move = (to: number) => {
      event.preventDefault();
      if (phaseRef.current === "error") setPhase("idle");
      s.rest = clamp(Math.round(to * 10) / 10);
      if (s.rest >= 1) confirmRef.current();
      kickRef.current();
    };
    if (event.key === "ArrowRight" || event.key === "ArrowUp") move(s.rest + .1);
    else if (event.key === "ArrowLeft" || event.key === "ArrowDown") move(s.rest - .1);
    else if (event.key === "PageUp") move(s.rest + .25);
    else if (event.key === "PageDown") move(s.rest - .25);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(1);
    else if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      if (event.repeat || s.keyHold) return;
      if (phaseRef.current === "error") setPhase("idle");
      s.keyHold = true;
      s.target = s.thumb.x;
      kickRef.current();
    }
  }

  function onKeyUp(event: ReactKeyboardEvent<HTMLDivElement>) {
    const s = sim.current;
    if ((event.key === " " || event.key === "Enter") && s.keyHold) {
      s.keyHold = false;
      s.rest = 0;
      kickRef.current();
    }
  }

  const initial = geometry({ w: width, h: height, thumb: 0, trail: 0, bulge: 0, speed: 0, morph: 0, check: 0 });
  const live = phase === "pending" ? pendingLabel : phase === "done" ? confirmedLabel : phase === "error" ? errorLabel : "";
  const shownLabel = phase === "error" ? errorLabel : label;
  const clipTrack = `${uid}-track`;
  const clipFill = `${uid}-fill`;
  const shadow = `${uid}-shadow`;

  return (
    <div
      ref={rootRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={0}
      aria-valuetext="0 percent"
      aria-describedby={`${uid}-help`}
      aria-disabled={!interactive || undefined}
      data-phase={phase}
      data-disabled={disabled || undefined}
      className={[styles.root, className].filter(Boolean).join(" ")}
      style={{ ...style, ...(accent ? { "--slide-fill": accent } as CSSProperties : null) }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
      onPointerEnter={() => { sim.current.hovering = true; }}
      onPointerLeave={() => { sim.current.hovering = false; kickRef.current(); }}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onFocus={() => { sim.current.focused = true; }}
      onBlur={() => { const s = sim.current; s.focused = false; s.keyHold = false; if (phaseRef.current === "idle") s.rest = 0; kickRef.current(); }}
    >
      <span className={styles.sizer} aria-hidden="true" />
      <svg ref={svgRef} className={styles.svg} width={width} height={height + MARGIN * 2} viewBox={`0 0 ${width} ${height + MARGIN * 2}`} aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={clipTrack}><path data-part="clip-track" d={initial.track} /></clipPath>
          <clipPath id={clipFill}><path data-part="clip-fill" d={initial.fill} /><path data-part="clip-neck" d={initial.neck} /></clipPath>
          <filter id={shadow} x="-50%" y="-50%" width="200%" height="200%" colorInterpolationFilters="sRGB">
            <feDropShadow className={styles.shadowNear} dx="0" dy="1" stdDeviation="1" />
            <feDropShadow className={styles.shadowFar} dx="0" dy="3" stdDeviation="3.5" />
          </filter>
        </defs>
        <path data-part="track" className={styles.track} d={initial.track} />
        <g clipPath={`url(#${clipTrack})`}><path data-part="inset" className={styles.inset} d={initial.track} transform="translate(0 1.5)" /></g>
        <g data-part="label" transform={`translate(${f(initial.labelX)} ${f(initial.cy)})`}>
          <text className={styles.label} data-tone={phase === "error" ? "danger" : undefined} textAnchor="middle" dominantBaseline="central">{shownLabel}</text>
        </g>
        <path data-part="fill" className={styles.fill} d={initial.fill} />
        <path data-part="neck" className={styles.fill} d={initial.neck} />
        <g clipPath={`url(#${clipFill})`}>
          <g data-part="label-copy" transform={`translate(${f(initial.labelX)} ${f(initial.cy)})`}>
            <text className={styles.labelOnFill} textAnchor="middle" dominantBaseline="central">{shownLabel}</text>
          </g>
        </g>
        <path data-part="success" className={styles.success} d={initial.track} opacity="0" />
        <text data-part="status" className={styles.status} textAnchor="end" dominantBaseline="central" opacity="0" transform={`translate(${f(initial.statusX)} ${f(initial.cy)})`}>
          {phase === "pending" ? pendingLabel : confirmedLabel}
        </text>
        <g data-part="thumb" transform={`translate(${f(initial.thumbX)} ${f(initial.cy)})`}>
          <ellipse data-part="disc" className={styles.disc} rx={f(initial.rx)} ry={f(initial.ry)} filter={`url(#${shadow})`} />
          <circle data-part="spinner" className={styles.spinner} r="9" opacity="0" pathLength={100} strokeDasharray="28 72" />
          <path data-part="ink" className={styles.ink} d={initial.glyph} />
          <path data-part="ink-done" className={styles.inkDone} d={initial.glyph} opacity="0" />
        </g>
      </svg>
      <span id={`${uid}-help`} className={styles.srOnly}>Drag the handle to the end, or hold Space or Enter.</span>
      <span className={styles.srOnly} role="status" aria-live="polite">{live}</span>
    </div>
  );
}

export default SlideToConfirm;
