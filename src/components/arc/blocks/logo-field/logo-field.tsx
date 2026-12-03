"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, RefObject } from "react";
import Image from "next/image";
import { AnimatePresence, LayoutGroup, animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { ArrowRight, X } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { sampleBrands, type LogoFieldBrand } from "./logo-field-data";
import styles from "./logo-field.module.css";

export type { LogoFieldBrand, LogoFieldCaseStudy } from "./logo-field-data";

export interface LogoFieldProps {
  brands?: LogoFieldBrand[];
  /** Total number of customers, rolled up in the heading when the section comes into view. */
  count?: number;
  /** Heading copy around the count. `{count}` is replaced by the rolling number. */
  title?: string;
  description?: string;
  /** Called when a case study opens. The block also opens its own panel unless you return false. */
  onOpenCaseStudy?: (brand: LogoFieldBrand) => boolean | void;
  className?: string;
}

const { spring, duration, ease, blur } = motionTokens;
const enterEase = [...ease.enter] as [number, number, number, number];

/** Field physics. Radius and push in px; the spring settles with a small overshoot, like something nudged back into place. */
const RADIUS = 230, PUSH = 46, STIFFNESS = 210, DAMPING = 17;

type Body = { cx: number; cy: number; w: number; h: number; x: number; y: number; vx: number; vy: number; s: number; vs: number };

const subscribe = () => () => {};
function useReducedFlag() {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}

/** The outer span carries the shared layout flight; the press scale lives on the face inside, so a CSS transition never chases the projection. */
function Mark({ brand, size, layoutId }: { brand: LogoFieldBrand; size: number; layoutId?: string }) {
  const url = brand.src ? undefined : `url("${brand.mask}")`;
  return <motion.span layoutId={layoutId} className={styles.mark} style={{ width: size, height: size }}>
    {brand.src
      ? <span className={styles.markFace}><Image src={brand.src} alt="" width={size} height={size} draggable={false} unoptimized /></span>
      : <span className={`${styles.markFace} ${styles.maskMark}`} style={{ maskImage: url, WebkitMaskImage: url }} />}
  </motion.span>;
}

function RollingCount({ value, run, reduced }: { value: number; run: boolean; reduced: boolean }) {
  const count = useMotionValue(0);
  const text = useTransform(count, v => Math.round(v).toLocaleString("en-US"));
  useEffect(() => {
    if (!run) return;
    if (reduced) { count.set(value); return; }
    // motion: a number counting in keeps its own pace.
    const controls = animate(count, value, { duration: 1.6, ease: enterEase });
    return () => controls.stop();
  }, [run, reduced, value, count]);
  return <span className={styles.count}>
    <span className={styles.countGhost} aria-hidden="true">{value.toLocaleString("en-US")}</span>
    <motion.span className={styles.countLive} aria-hidden="true">{text}</motion.span>
    <span className={styles.srOnly}>{value.toLocaleString("en-US")}</span>
  </span>;
}

/**
 * A customer logo wall that feels like a field. Logos part around the pointer and spring back when it leaves, faster swipes scatter
 * them further, and the logo you point at holds still, grows a little and offers its case study. Opening one flies the mark into
 * a panel with the result and a quote. Keyboard focus parts the field the same way, and arrow keys move through the grid.
 */
export function LogoField({
  brands = sampleBrands,
  count = 24000,
  title = "Loved by {count} teams",
  description = "From two person startups to companies you use every day.",
  onOpenCaseStudy,
  className,
}: LogoFieldProps) {
  const reduced = useReducedFlag();
  const headingId = useId(), panelTitleId = useId();
  const rootRef = useRef<HTMLElement>(null);
  const fieldRef = useRef<HTMLUListElement>(null);
  const innerRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const tileRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const bodies = useRef<Body[]>([]);
  const pointer = useRef<{ x: number; y: number; speed: number; t: number } | null>(null);
  const hotRef = useRef(-1);
  const frame = useRef(0);
  const last = useRef(0);
  const stepRef = useRef<FrameRequestCallback | null>(null);
  const [hot, setHot] = useState(-1);
  const [focusIndex, setFocusIndex] = useState(0);
  const [open, setOpen] = useState<LogoFieldBrand | null>(null);
  const [inView, setInView] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<number>(-1);

  const setHotIndex = useCallback((index: number) => {
    if (hotRef.current === index) return;
    hotRef.current = index;
    setHot(index);
  }, []);

  /** Reads each tile's resting box relative to the field. Only the inner layer moves, so the tiles themselves stay put. */
  const measure = useCallback(() => {
    const field = fieldRef.current;
    if (!field) return;
    const origin = field.getBoundingClientRect();
    bodies.current = tileRefs.current.map((tile, i) => {
      const prev = bodies.current[i];
      const r = tile?.getBoundingClientRect();
      const box = r ? { cx: r.left - origin.left + r.width / 2, cy: r.top - origin.top + r.height / 2, w: r.width, h: r.height } : { cx: 0, cy: 0, w: 0, h: 0 };
      return prev ? { ...prev, ...box } : { ...box, x: 0, y: 0, vx: 0, vy: 0, s: 1, vs: 0 };
    });
  }, []);

  const step = useCallback((now: number) => {
    const dt = Math.min(1 / 30, Math.max(1 / 240, (now - (last.current || now - 16)) / 1000));
    last.current = now;
    const p = pointer.current;
    const hotIndex = hotRef.current;
    // Faster pointers push harder, up to about double.
    const boost = p ? 1 + Math.min(1, p.speed / 1600) : 1;
    let moving = false;
    bodies.current.forEach((b, i) => {
      let tx = 0, ty = 0, ts = 1;
      if (p) {
        const dx = b.cx - p.x, dy = b.cy - p.y;
        const dist = Math.hypot(dx, dy) || 1;
        if (i === hotIndex) {
          // The pointed logo leans a little toward the pointer instead of away.
          tx = -dx * .12; ty = -dy * .12; ts = 1.08;
        } else if (dist < RADIUS) {
          const f = (1 - dist / RADIUS) ** 2 * PUSH * boost;
          tx = dx / dist * f; ty = dy / dist * f; ts = 1 - (1 - dist / RADIUS) * .1;
        }
      }
      const ax = -STIFFNESS * (b.x - tx) - DAMPING * b.vx;
      const ay = -STIFFNESS * (b.y - ty) - DAMPING * b.vy;
      const as = -STIFFNESS * 1.4 * (b.s - ts) - DAMPING * 1.1 * b.vs;
      b.vx += ax * dt; b.vy += ay * dt; b.vs += as * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.s += b.vs * dt;
      if (Math.abs(b.x - tx) > .05 || Math.abs(b.y - ty) > .05 || Math.abs(b.vx) > .05 || Math.abs(b.vy) > .05 || Math.abs(b.s - ts) > .001 || Math.abs(b.vs) > .001) moving = true;
      const el = innerRefs.current[i];
      if (el) el.style.transform = `translate3d(${b.x.toFixed(2)}px, ${b.y.toFixed(2)}px, 0) scale(${b.s.toFixed(4)})`;
    });
    if (p) p.speed *= .9;
    frame.current = moving ? requestAnimationFrame(time => stepRef.current?.(time)) : 0;
    if (!frame.current) last.current = 0;
  }, []);

  useEffect(() => { stepRef.current = step; }, [step]);

  const kick = useCallback(() => {
    if (reduced || frame.current) return;
    frame.current = requestAnimationFrame(step);
  }, [reduced, step]);

  useLayoutEffect(() => {
    measure();
    const field = fieldRef.current;
    if (!field || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(field);
    return () => observer.disconnect();
  }, [measure, brands.length]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") { setInView(true); return; }
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setInView(true); observer.disconnect(); } }, { threshold: .3 });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const onEnter = () => measure();
  const onMove = (event: ReactPointerEvent) => {
    const field = fieldRef.current;
    if (!field || open) return;
    const rect = field.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    const prev = pointer.current, now = event.timeStamp;
    const speed = prev ? Math.hypot(x - prev.x, y - prev.y) / Math.max(1, now - prev.t) * 1000 : 0;
    pointer.current = { x, y, t: now, speed: prev ? Math.max(prev.speed, speed) : 0 };
    if (event.pointerType === "mouse") {
      const index = bodies.current.findIndex(b => Math.abs(x - b.cx) <= b.w / 2 && Math.abs(y - b.cy) <= b.h / 2);
      setHotIndex(index);
    }
    kick();
  };
  const onLeave = () => {
    pointer.current = null;
    setHotIndex(-1);
    kick();
  };

  /** Keyboard focus parts the field around the focused tile, as if the pointer rested on it. */
  const focusTile = (index: number) => {
    setFocusIndex(index);
    measure();
    const b = bodies.current[index];
    if (!b) return;
    pointer.current = { x: b.cx, y: b.cy, speed: 0, t: performance.now() };
    setHotIndex(index);
    kick();
  };

  const columns = () => {
    measure();
    const list = bodies.current;
    if (!list.length) return 1;
    const n = list.findIndex(b => Math.abs(b.cy - list[0].cy) > 1);
    return n === -1 ? list.length : n;
  };
  const onGridKey = (event: ReactKeyboardEvent, index: number) => {
    const cols = columns();
    const next = event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : event.key === "ArrowDown" ? index + cols
      : event.key === "ArrowUp" ? index - cols : event.key === "Home" ? 0 : event.key === "End" ? brands.length - 1 : null;
    if (next === null || next < 0 || next >= brands.length) return;
    event.preventDefault();
    tileRefs.current[next]?.focus();
  };

  const openStudy = (brand: LogoFieldBrand, index: number) => {
    if (!brand.caseStudy) return;
    if (onOpenCaseStudy?.(brand) === false) return;
    returnFocus.current = index;
    pointer.current = null;
    setHotIndex(-1);
    kick();
    setOpen(brand);
  };
  const close = useCallback(() => {
    setOpen(null);
    const index = returnFocus.current;
    requestAnimationFrame(() => tileRefs.current[index]?.focus({ preventScroll: true }));
  }, []);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    const onDown = (event: PointerEvent) => {
      const panel = document.getElementById(panelTitleId)?.closest("[role=dialog]");
      if (panel && !panel.contains(event.target as Node)) close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, [open, close, panelTitleId]);

  const [before, after] = title.split("{count}");

  return <section ref={rootRef} className={`${styles.root} ${className ?? ""}`} aria-labelledby={headingId}>
    <header className={styles.header}>
      <h2 id={headingId} className={styles.title}>
        {before}{after !== undefined && <RollingCount value={count} run={inView} reduced={reduced} />}{after}
      </h2>
      <p className={styles.description}>{description}</p>
    </header>
    <LayoutGroup id={headingId}>
      <div className={styles.stage} data-open={open ? true : undefined}>
        <ul ref={fieldRef} className={styles.field} aria-label="Sample customer logos" onPointerEnter={onEnter} onPointerMove={onMove} onPointerLeave={onLeave} onPointerCancel={onLeave}>
          {brands.map((brand, i) => {
            const study = !!brand.caseStudy;
            const isHot = hot === i && study;
            const content = <span ref={node => { innerRefs.current[i] = node; }} className={styles.inner}>
              {open?.id === brand.id ? <span className={styles.markSpace} /> : <Mark brand={brand} size={30} layoutId={`${headingId}-${brand.id}`} />}
              <span className={styles.caption}>
                <span className={styles.name} data-hide={isHot || undefined}>{brand.name}</span>
                {study && <span className={styles.cta} data-show={isHot || undefined} aria-hidden="true">Read case study<ArrowRight size={13} strokeWidth={1.75} /></span>}
              </span>
            </span>;
            return <li key={brand.id} className={styles.cell} style={{ transitionDelay: inView ? `${(i % 6) * 40 + Math.floor(i / 6) * 60}ms` : undefined }} data-in={inView || undefined}>
              {study ? <button
                ref={node => { tileRefs.current[i] = node; }}
                type="button"
                className={styles.tile}
                tabIndex={i === focusIndex ? 0 : -1}
                aria-label={`${brand.name}: read case study`}
                aria-haspopup="dialog"
                onFocus={() => focusTile(i)}
                onBlur={() => { if (hotRef.current === i && !open) onLeave(); }}
                onClick={() => openStudy(brand, i)}
                onKeyDown={event => onGridKey(event, i)}
              >{content}</button>
                : <span ref={node => { tileRefs.current[i] = node as unknown as HTMLButtonElement; }} className={styles.tile}>{content}</span>}
            </li>;
          })}
        </ul>
        <AnimatePresence>
          {open?.caseStudy && <CaseStudyPanel key={open.id} brand={open} layoutId={`${headingId}-${open.id}`} titleId={panelTitleId} reduced={reduced} closeRef={closeRef} onClose={close} />}
        </AnimatePresence>
      </div>
    </LayoutGroup>
  </section>;
}

function CaseStudyPanel({ brand, layoutId, titleId, reduced, closeRef, onClose }: {
  brand: LogoFieldBrand; layoutId: string; titleId: string; reduced: boolean;
  closeRef: RefObject<HTMLButtonElement | null>; onClose: () => void;
}) {
  const study = brand.caseStudy!;
  return <motion.div role="dialog" aria-modal="false" aria-labelledby={titleId} className={styles.panel}
    initial={reduced ? { opacity: 0 } : { opacity: 0, scale: .96, filter: `blur(${blur.soft}px)` }}
    animate={{ opacity: 1, scale: 1, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
    exit={reduced ? { opacity: 0, transition: { duration: duration.fast } } : { opacity: 0, scale: .97, filter: `blur(${blur.subtle}px)`, transition: { duration: duration.exit, ease: enterEase } }}
    transition={reduced ? { duration: duration.fast } : { ...spring.smooth, opacity: { duration: duration.standard, ease: enterEase } }}>
    <div className={styles.panelHead}>
      <div className={styles.panelBrand}>
        <Mark brand={brand} size={36} layoutId={reduced ? undefined : layoutId} />
        <span id={titleId} className={styles.panelName}>{brand.name}</span>
      </div>
      <button ref={closeRef} type="button" className={styles.close} aria-label="Close case study" onClick={onClose}><X size={16} strokeWidth={1.75} /></button>
    </div>
    <motion.div className={styles.panelBody}
      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: duration.considered, ease: enterEase, delay: reduced ? 0 : .08 }}>
      <p className={styles.stat}><span className={styles.statValue}>{study.stat}</span><span className={styles.statLabel}>{study.statLabel}</span></p>
      <blockquote className={styles.quote}>{study.quote}</blockquote>
      <div className={styles.person}>
        <Image src={study.person.photo} alt="" width={32} height={32} className={styles.avatar} />
        <span><span className={styles.personName}>{study.person.name}</span><span className={styles.personRole}>{study.person.role}, {brand.name}</span></span>
      </div>
      {study.href && <a className={styles.readMore} href={study.href}>Read the full story<ArrowRight size={14} strokeWidth={1.75} /></a>}
    </motion.div>
  </motion.div>;
}

export default LogoField;
