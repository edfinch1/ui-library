"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import styles from "./infinite-moodboard.module.css";
import { motionTokens } from "../lib/motion-tokens";

export interface MoodboardPhoto {
  src: string;
  alt: string;
  /** Intrinsic width, used for the aspect ratio. */
  width: number;
  /** Intrinsic height, used for the aspect ratio. */
  height: number;
}

/**
 * An endless, pannable board of photos. Drag with momentum, or pan with a trackpad or mouse wheel; every photo trails the
 * motion by its own depth, so the board breathes as it moves and settles when it stops. Click a photo and it grows out of
 * its spot to fill the frame while the board recedes behind it; click again or press Escape and it flies back home.
 * Only the photos near the viewport are mounted, so the board is infinite at a constant cost.
 */
export interface InfiniteMoodboardProps {
  /** Photos to scatter. They repeat across the board in a pattern that never places a photo next to itself. */
  photos: MoodboardPhoto[];
  /** Grid cell size in px. Each cell holds one photo. Defaults to about a quarter of the frame width, between 130 and 240. */
  cellSize?: number;
  /** Called when a photo opens or closes. */
  onFocusChange?: (photo: MoodboardPhoto | null) => void;
  /** Accessible name for the board. Defaults to "Moodboard". */
  label?: string;
  /** CSS aspect ratio of the frame. Defaults to "16 / 11". Pass "none" to size the board with a height instead. */
  aspectRatio?: string;
  /** Shows a button that takes the board full screen (the browser Fullscreen API). Defaults to true. */
  fullscreenButton?: boolean;
  className?: string;
  style?: CSSProperties;
}

const subscribe = () => () => {};
function useReducedFlag() {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}

interface Cell { key: string; gx: number; gy: number; photo: number; x: number; y: number; w: number; h: number; depth: number }
interface Focus { cell: Cell; from: { x: number; y: number; w: number; h: number }; to: { x: number; y: number; w: number; h: number } }

const DRAG_SLOP = 6;
const DECELERATION = .9965;
const TILE_RADIUS = 10;

/** Small integer hash, stable across renders and sessions. */
function hash(a: number, b: number, salt: number) {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function layoutCell(gx: number, gy: number, size: number, photos: MoodboardPhoto[]): Cell {
  const n = photos.length;
  // Neighbours differ by 7 across and 12 down, so no photo sits beside or above a copy of itself when n > 19.
  const photo = (((gx * 7 + gy * 12) % n) + n) % n;
  const { width, height } = photos[photo];
  const fill = .66 + hash(gx, gy, 1) * .26;
  const scale = Math.min(size * fill / width, size * fill / height);
  const w = width * scale, h = height * scale;
  const margin = size * .06;
  const x = gx * size + margin + (size - w - margin * 2) * hash(gx, gy, 2);
  const y = gy * size + margin + (size - h - margin * 2) * hash(gx, gy, 3);
  return { key: `${gx}:${gy}`, gx, gy, photo, x, y, w, h, depth: .35 + hash(gx, gy, 4) * .65 };
}

export function InfiniteMoodboard({ photos, cellSize, onFocusChange, label = "Moodboard", aspectRatio = "16 / 11", fullscreenButton = true, className, style }: InfiniteMoodboardProps) {
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const canFullscreen = useSyncExternalStore(subscribe, () => typeof document.documentElement.requestFullscreen === "function", () => false);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void rootRef.current?.requestFullscreen().catch(() => undefined);
  };
  const reduced = useReducedFlag();
  const rootRef = useRef<HTMLDivElement>(null);
  const tileRefs = useRef(new Map<string, HTMLButtonElement>());
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [cells, setCells] = useState<Cell[]>([]);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [hidden, setHidden] = useState<string | null>(null);
  const camera = useRef({ x: 0, y: 0, vx: 0, vy: 0, lagX: 0, lagY: 0, glideX: 0, glideY: 0, gliding: false });
  const range = useRef("");
  const frame = useRef(0);
  const narrow = size.width > 0 && size.width < 560;
  const cell = cellSize ?? Math.round(narrow ? Math.max(150, size.width / 2.3) : Math.min(240, Math.max(130, size.width / 3.6)));
  const live = useRef({ cell, photos, reduced, focused: false });
  useEffect(() => { live.current = { cell, photos, reduced, focused: !!focus }; });
  const lastFocus = useRef<HTMLElement | null>(null);
  const dragging = useRef(false);
  const gesture = useRef({ id: -1, startX: 0, startY: 0, lastX: 0, lastY: 0, lastT: 0, moved: false, samples: [] as { x: number; y: number; t: number }[] });

  /** Mounts the cells around the viewport. Runs only when the visible cell range changes. */
  const sync = useCallback(() => {
    const { cell: c, photos: list } = live.current;
    const { x, y } = camera.current;
    const w = rootRef.current?.clientWidth ?? 0, h = rootRef.current?.clientHeight ?? 0;
    if (!w || !list.length) return;
    const x0 = Math.floor((x - c * .5) / c), x1 = Math.floor((x + w + c * .5) / c);
    const y0 = Math.floor((y - c * .5) / c), y1 = Math.floor((y + h + c * .5) / c);
    const key = `${x0},${x1},${y0},${y1},${c},${list.length}`;
    if (key === range.current) return;
    range.current = key;
    const next: Cell[] = [];
    for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) next.push(layoutCell(gx, gy, c, list));
    setCells(next);
  }, []);

  /** Writes every tile transform from the camera, with a per-photo trail proportional to its depth. */
  const paint = useCallback(() => {
    const cam = camera.current;
    for (const node of tileRefs.current.values()) {
      const x = Number(node.dataset.x), y = Number(node.dataset.y), depth = Number(node.dataset.depth);
      const trail = live.current.reduced ? 0 : 1;
      const ox = Math.max(-26, Math.min(26, -cam.lagX * depth * 2.4)) * trail;
      const oy = Math.max(-26, Math.min(26, -cam.lagY * depth * 2.4)) * trail;
      node.style.transform = `translate3d(${(x - cam.x + ox).toFixed(2)}px, ${(y - cam.y + oy).toFixed(2)}px, 0)`;
    }
  }, []);

  const loop = useCallback(() => {
    let last = 0;
    const step = (now: number) => {
      frame.current = 0;
      const dt = last ? Math.min(48, now - last) : 16;
      last = now;
      const cam = camera.current;
      let busy = false;
      if (cam.gliding) {
        const k = 1 - Math.exp(-dt / 90);
        const nx = cam.x + (cam.glideX - cam.x) * k, ny = cam.y + (cam.glideY - cam.y) * k;
        cam.vx = (nx - cam.x) / dt; cam.vy = (ny - cam.y) / dt;
        cam.x = nx; cam.y = ny;
        if (Math.hypot(cam.glideX - cam.x, cam.glideY - cam.y) < .3) { cam.x = cam.glideX; cam.y = cam.glideY; cam.gliding = false; cam.vx = cam.vy = 0; }
        else busy = true;
      } else if (!dragging.current && (Math.abs(cam.vx) > .005 || Math.abs(cam.vy) > .005)) {
        cam.x += cam.vx * dt; cam.y += cam.vy * dt;
        const decay = Math.pow(DECELERATION, dt);
        cam.vx *= decay; cam.vy *= decay;
        busy = true;
      } else if (!dragging.current) { cam.vx = 0; cam.vy = 0; }
      // Smoothed velocity in px per frame drives the depth trail.
      const blend = 1 - Math.exp(-dt / 70);
      cam.lagX += (cam.vx * 16 - cam.lagX) * blend;
      cam.lagY += (cam.vy * 16 - cam.lagY) * blend;
      if (Math.abs(cam.lagX) > .02 || Math.abs(cam.lagY) > .02) busy = true;
      else { cam.lagX = 0; cam.lagY = 0; }
      sync();
      paint();
      if (busy || dragging.current) frame.current = requestAnimationFrame(step);
      else last = 0;
    };
    if (!frame.current) frame.current = requestAnimationFrame(step);
  }, [paint, sync]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const observer = new ResizeObserver(() => setSize({ width: root.clientWidth, height: root.clientHeight }));
    observer.observe(root);
    setSize({ width: root.clientWidth, height: root.clientHeight });
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => { range.current = ""; sync(); }, [size.width, size.height, cell, photos, sync]);
  useLayoutEffect(() => { paint(); }, [cells, paint]);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onWheel = (event: WheelEvent) => {
      if (live.current.focused) return;
      event.preventDefault();
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? root.clientHeight : 1;
      const cam = camera.current;
      cam.gliding = false;
      const dx = (event.shiftKey && !event.deltaX ? event.deltaY : event.deltaX) * scale;
      const dy = (event.shiftKey && !event.deltaX ? 0 : event.deltaY) * scale;
      cam.x += dx; cam.y += dy;
      cam.vx = dx / 16 * .4; cam.vy = dy / 16 * .4;
      if (live.current.reduced) { cam.vx = 0; cam.vy = 0; }
      loop();
    };
    root.addEventListener("wheel", onWheel, { passive: false });
    return () => root.removeEventListener("wheel", onWheel);
  }, [loop]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (focus || gesture.current.id !== -1 || (event.pointerType === "mouse" && event.button !== 0)) return;
    const cam = camera.current;
    cam.vx = 0; cam.vy = 0; cam.gliding = false;
    gesture.current = { id: event.pointerId, startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY, lastT: event.timeStamp, moved: false, samples: [] };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (event.pointerId !== g.id) return;
    if (!g.moved && Math.hypot(event.clientX - g.startX, event.clientY - g.startY) < DRAG_SLOP) return;
    if (!g.moved) {
      g.moved = true;
      dragging.current = true;
      rootRef.current?.setPointerCapture(event.pointerId);
      rootRef.current?.setAttribute("data-dragging", "");
      g.lastX = event.clientX; g.lastY = event.clientY;
    }
    const cam = camera.current;
    cam.x -= event.clientX - g.lastX; cam.y -= event.clientY - g.lastY;
    g.lastX = event.clientX; g.lastY = event.clientY;
    g.samples.push({ x: event.clientX, y: event.clientY, t: event.timeStamp });
    while (g.samples.length > 2 && event.timeStamp - g.samples[0].t > 90) g.samples.shift();
    const first = g.samples[0], span = Math.max(1, event.timeStamp - first.t);
    cam.vx = -(event.clientX - first.x) / span; cam.vy = -(event.clientY - first.y) / span;
    loop();
  };
  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (event.pointerId !== g.id) return;
    g.id = -1;
    if (!g.moved) return;
    dragging.current = false;
    rootRef.current?.removeAttribute("data-dragging");
    const cam = camera.current;
    const idle = event.timeStamp - (g.samples.at(-1)?.t ?? 0);
    if (idle > 80 || live.current.reduced) { cam.vx = 0; cam.vy = 0; }
    const speed = Math.hypot(cam.vx, cam.vy), cap = 4.5;
    if (speed > cap) { cam.vx *= cap / speed; cam.vy *= cap / speed; }
    loop();
    // Swallow the click that follows a drag.
    window.setTimeout(() => { g.moved = false; }, 0);
  };

  const glideTo = (x: number, y: number) => {
    const cam = camera.current;
    if (live.current.reduced) { cam.x = x; cam.y = y; cam.vx = cam.vy = 0; sync(); paint(); return; }
    cam.glideX = x; cam.glideY = y; cam.gliding = true; cam.vx = cam.vy = 0;
    loop();
  };

  const open = (target: Cell, node: HTMLElement) => {
    if (gesture.current.moved || !rootRef.current) return;
    // Measure against the padding box the focused photo is positioned in, so a bordered frame does not shift it by a pixel.
    const el = rootRef.current, root = el.getBoundingClientRect(), rect = node.getBoundingClientRect();
    const left = root.left + el.clientLeft, top = root.top + el.clientTop, width = el.clientWidth, height = el.clientHeight;
    const cam = camera.current;
    cam.vx = cam.vy = 0; cam.gliding = false;
    const pad = Math.max(16, Math.min(40, width * .05));
    const photo = photos[target.photo];
    const fit = Math.min((width - pad * 2) / photo.width, (height - pad * 2) / photo.height);
    const w = photo.width * fit, h = photo.height * fit;
    lastFocus.current = node;
    setHidden(target.key);
    setFocus({ cell: target, from: { x: rect.left - left, y: rect.top - top, w: rect.width, h: rect.height }, to: { x: (width - w) / 2, y: (height - h) / 2, w, h } });
    onFocusChange?.(photos[target.photo]);
  };
  const close = () => {
    if (!focus) return;
    // Fly back to where the tile comes to rest: its board position with the depth trail settled and the board no longer
    // dimmed. Measuring the live rect would land on the receded, still trailing tile and jump once the board settles.
    const cam = camera.current;
    const { x, y, w, h } = focus.cell;
    setFocus({ ...focus, from: { x: x - cam.x, y: y - cam.y, w, h } });
    requestAnimationFrame(() => setFocus(null));
    lastFocus.current?.focus({ preventScroll: true });
    onFocusChange?.(null);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (focus) {
      if (event.key === "Escape") { event.preventDefault(); close(); }
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const cam = camera.current;
    const base = cam.gliding ? { x: cam.glideX, y: cam.glideY } : cam;
    glideTo(base.x + step[0] * cell, base.y + step[1] * cell);
  };

  /** A tile that takes keyboard focus while off screen glides into view first. */
  const reveal = (target: Cell) => {
    // Returning focus to the tile on close must not glide the board away from the photo flying home.
    if (dragging.current || live.current.focused) return;
    const w = rootRef.current?.clientWidth ?? 0, h = rootRef.current?.clientHeight ?? 0;
    const cam = camera.current;
    const left = target.x - cam.x, top = target.y - cam.y;
    if (left >= 0 && top >= 0 && left + target.w <= w && top + target.h <= h) return;
    glideTo(target.x + target.w / 2 - w / 2, target.y + target.h / 2 - h / 2);
  };

  const spring = reduced ? { duration: motionTokens.duration.standard } : motionTokens.spring.morph;
  const back = reduced ? { duration: motionTokens.duration.fast } : motionTokens.spring.snappy;
  const current = focus ? photos[focus.cell.photo] : null;

  return <div ref={rootRef} className={[styles.root, className].filter(Boolean).join(" ")} style={{ aspectRatio: fullscreen || aspectRatio === "none" ? undefined : narrow ? "4 / 5" : aspectRatio, ...style }} data-fullscreen={fullscreen ? "" : undefined}
    role="region" aria-label={label} aria-roledescription="pannable board" tabIndex={0}
    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag} onKeyDown={onKeyDown}>
    <div className={styles.board} data-dimmed={focus ? "" : undefined}>
      {cells.map(item => {
        const photo = photos[item.photo];
        return <button key={item.key} type="button" className={styles.tile} data-x={item.x} data-y={item.y} data-depth={item.depth}
          data-hidden={hidden === item.key ? "" : undefined} tabIndex={focus ? -1 : 0}
          style={{ width: item.w, height: item.h }} aria-label={photo.alt}
          ref={node => { if (node) tileRefs.current.set(item.key, node); else tileRefs.current.delete(item.key); }}
          onClick={event => open(item, event.currentTarget)} onFocus={() => reveal(item)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- registry components stay framework agnostic */}
          <img className={styles.image} src={photo.src} alt="" draggable={false} decoding="async"
            onLoad={event => event.currentTarget.setAttribute("data-loaded", "")} />
        </button>;
      })}
    </div>
    {fullscreenButton && canFullscreen ? <button type="button" className={styles.fullscreen} aria-label={fullscreen ? "Exit full screen" : "Full screen"} aria-pressed={fullscreen}
      onPointerDown={event => event.stopPropagation()} onClick={toggleFullscreen}>
      {fullscreen
        ? <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" /></svg>
        : <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" /></svg>}
    </button> : null}
    <AnimatePresence onExitComplete={() => setHidden(null)}>
      {focus && current && <motion.div key="scrim" className={styles.scrim} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        transition={reduced ? { duration: motionTokens.duration.standard } : { duration: motionTokens.duration.standard, ease: [.22, 1, .36, 1] }} />}
      {focus && current && <motion.button key="focus" type="button" className={styles.focus} aria-label={`Close ${current.alt}`} autoFocus
        onClick={close} onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}
        style={{ left: focus.to.x, top: focus.to.y, width: focus.to.w, height: focus.to.h, transformOrigin: "0 0" }}
        initial={reduced ? { opacity: 0 } : { x: focus.from.x - focus.to.x, y: focus.from.y - focus.to.y, scale: focus.from.w / focus.to.w, borderRadius: TILE_RADIUS * focus.to.w / focus.from.w }}
        animate={reduced ? { opacity: 1 } : { x: 0, y: 0, scale: 1, borderRadius: 18 }}
        exit={reduced ? { opacity: 0 } : { x: focus.from.x - focus.to.x, y: focus.from.y - focus.to.y, scale: focus.from.w / focus.to.w, borderRadius: TILE_RADIUS * focus.to.w / focus.from.w, transition: back }}
        transition={spring}>
        {/* eslint-disable-next-line @next/next/no-img-element -- registry components stay framework agnostic */}
        <img className={styles.focusImage} src={current.src} alt={current.alt} draggable={false} />
      </motion.button>}
    </AnimatePresence>
  </div>;
}
