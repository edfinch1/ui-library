"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useTransform, type Transition } from "motion/react";
import { TriangleAlert } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import styles from "./agent-memory.module.css";

const { spring, duration } = motionTokens;
export const easeOut = [0.22, 1, 0.36, 1] as const;
/** Critically damped: heights, slides and the flight settle without overshoot. */
export const glide = spring.smooth;
/** The same, quicker, for small moves such as the filter highlight. */
export const quickGlide: Transition = { ...motionTokens.spring.snappy };
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/**
 * Follows its content's height on the smooth spring, so a row that swaps to an editor or an undo bar never resizes in
 * one frame. It clips only while it moves, so focus rings inside are not cut off at rest.
 */
export function AutoHeight({ children, reduced, className, id }: { children: ReactNode; reduced: boolean; className?: string; id?: string }) {
  const inner = useRef<HTMLDivElement>(null);
  const outer = useRef<HTMLDivElement>(null);
  const height = useMotionValue<number | "auto">("auto");
  const measured = useRef(false);
  useLayoutEffect(() => {
    const node = inner.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    let controls: ReturnType<typeof animate> | undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const next = Math.round(entry.borderBoxSize?.[0]?.blockSize ?? node.offsetHeight);
      const current = height.get();
      if (!measured.current || reduced || current === "auto") { controls?.stop(); measured.current = true; height.jump(next); return; }
      if (current === next) return;
      controls?.stop();
      outer.current?.setAttribute("data-moving", "");
      controls = animate(height, next, { ...glide, onComplete: () => outer.current?.removeAttribute("data-moving") });
    });
    observer.observe(node);
    return () => { observer.disconnect(); controls?.stop(); };
  }, [height, reduced]);
  return <motion.div ref={outer} id={id} className={cx(styles.autoHeight, className)} style={{ height }}>
    <div ref={inner} className={styles.autoHeightInner}>{children}</div>
  </motion.div>;
}

/**
 * One minimal crossfade for text or an icon that changes: the old one fades out in 100ms while the new one fades in
 * over 160ms from 2px below. Both sit in the same grid cell, so nothing around them moves.
 */
export function Fade({ id, children, reduced, className, align = "start" }: { id: string; children: ReactNode; reduced: boolean; className?: string; align?: "start" | "end" }) {
  return <span className={cx(styles.fade, className)} data-align={align}>
    <AnimatePresence initial={false}>
      <motion.span key={id} className={styles.fadeItem}
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }}
        animate={{ opacity: 1, y: 0, transition: { duration: reduced ? duration.instant : duration.fast, ease: easeOut } }}
        exit={{ opacity: 0, y: 0, transition: { duration: reduced ? 0 : duration.instant, ease: easeOut } }}>
        {children}
      </motion.span>
    </AnimatePresence>
  </span>;
}

/** A small ring that drains over the undo window. It picks up where the window stands if it remounts. */
export function CountdownRing({ total, deadline, reduced }: { total: number; deadline: number; reduced: boolean }) {
  const fill = useRef<SVGCircleElement>(null);
  useLayoutEffect(() => {
    const node = fill.current;
    if (node) node.style.animationDelay = `${Math.min(0, deadline - total - Date.now())}ms`;
  }, [deadline, total]);
  return <svg className={styles.ring} viewBox="0 0 16 16" aria-hidden="true">
    <circle cx="8" cy="8" r="6" className={styles.ringTrack} />
    <circle ref={fill} cx="8" cy="8" r="6" pathLength={1} className={styles.ringFill} data-static={reduced || undefined} style={{ animationDuration: `${total}ms` }} />
  </svg>;
}

/** Wraps matches of the search in a mark, so you can see why a memory is listed. */
export function Highlighted({ text, query }: { text: string; query: string }) {
  const needle = query.trim().toLowerCase();
  if (!needle) return <>{text}</>;
  const parts: ReactNode[] = [];
  const lower = text.toLowerCase();
  let from = 0;
  let at = lower.indexOf(needle);
  while (at !== -1) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(<mark key={at} className={styles.match}>{text.slice(at, at + needle.length)}</mark>);
    from = at + needle.length;
    at = lower.indexOf(needle, from);
  }
  if (from < text.length) parts.push(text.slice(from));
  return <>{parts}</>;
}

/** "62% full" over a thin bar. The number counts in tabular numerals inside a reserved width; the bar scales on the smooth spring. */
export function StorageMeter({ share, reduced }: { share: number; reduced: boolean }) {
  const percent = Math.min(100, Math.round(share * 100));
  const level = percent >= 100 ? "full" : percent >= 90 ? "high" : "ok";
  const shown = useMotionValue(percent);
  const rounded = useTransform(shown, value => Math.round(value));
  const fill = useMotionValue(Math.min(1, share));
  useEffect(() => {
    if (reduced) { shown.jump(percent); return; }
    // motion: a number counting to its new value, paced a little slower than interface motion so it can be read.
    const controls = animate(shown, percent, { duration: duration.standard * 1.5, ease: easeOut });
    return () => controls.stop();
  }, [percent, reduced, shown]);
  useEffect(() => {
    if (reduced) { fill.jump(Math.min(1, share)); return; }
    const controls = animate(fill, Math.min(1, share), glide);
    return () => controls.stop();
  }, [share, reduced, fill]);
  return <div className={styles.meter} data-level={level} role="meter" aria-label="Memory used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${percent}% full`}>
    <span className={styles.meterLabel} aria-hidden="true">
      {level === "ok" ? null : <TriangleAlert className={styles.meterIcon} />}
      <span className={styles.meterNumber}><motion.span>{rounded}</motion.span>%</span> full
    </span>
    <span className={styles.meterTrack} aria-hidden="true"><motion.span className={styles.meterFill} style={{ scaleX: fill }} /></span>
  </div>;
}
