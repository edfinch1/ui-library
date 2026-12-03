"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import type { MotionValue } from "motion/react";
import { ArrowUp, BarChart3, FlaskConical, Home, Search, Settings, Sparkles, Users } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { accounts, composerText, kpis, nav, peakIndex, people, revenueDays, sampleLevels, thread, type ZoomLevel, type ZoomTarget } from "./zoom-into-ui-data";
import styles from "./zoom-into-ui.module.css";

export type { ZoomLevel, ZoomTarget } from "./zoom-into-ui-data";

export interface ZoomIntoUiProps {
  /** One caption per zoom level, in scroll order. Each frames a part of the built in product screen. */
  levels?: ZoomLevel[];
  /** Accessible name of the section. */
  label?: string;
  /** Called when the level under the reading line changes. */
  onLevelChange?: (index: number) => void;
  className?: string;
}

const { duration, ease, blur } = motionTokens;
const enterEase = [...ease.enter] as [number, number, number, number];

/** Design size of the product screen in px. The camera scales and pans this canvas. */
const DW = 1200, DH = 760;
const MAX_ZOOM = 3.4;

type Camera = { cx: number; cy: number; s: number };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Ease in and out with a hold at both ends, so each level rests for a moment before the camera moves on. */
const travel = (f: number) => {
  const t = clamp((f - .16) / .68, 0, 1);
  return t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
};
/**
 * Blends two cameras. Scale moves geometrically and the focus moves with the inverse of scale, which is what zooming about a fixed
 * point does, so the thing you are flying into stays put on screen instead of sliding sideways.
 */
function mix(a: Camera, b: Camera, t: number): Camera {
  const s = Math.exp(lerp(Math.log(a.s), Math.log(b.s), t));
  const span = 1 / b.s - 1 / a.s;
  const w = Math.abs(span) > 1e-6 ? (1 / s - 1 / a.s) / span : t;
  return { cx: lerp(a.cx, b.cx, w), cy: lerp(a.cy, b.cy, w), s };
}

/**
 * Keeps the camera over the screen. Once the frame is narrower or shorter than the screen, the focus slides back just enough that no
 * empty stage shows past the screen's edge, so a target near the edge sits against the screen's own padding instead.
 */
function keepInside(cam: Camera, sw: number, sh: number) {
  const hw = sw / 2 / cam.s, hh = sh / 2 / cam.s;
  return {
    cx: hw * 2 >= DW ? DW / 2 : clamp(cam.cx, hw, DW - hw),
    cy: hh * 2 >= DH ? DH / 2 : clamp(cam.cy, hh, DH - hh),
  };
}

const subscribe = () => () => {};
function useReducedFlag() {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}

/**
 * A scroll driven section that flies into a real product screen. The screen is live UI rather than an image: as you scroll, the camera
 * scales and pans from the whole dashboard into its chart, then the day revenue jumped, then the thread where the team talks about it,
 * and the caption swaps at each level. Everything outside the framed part dims so the eye lands in the right place.
 */
export function ZoomIntoUi({ levels = sampleLevels, label = "Tidal product tour", onLevelChange, className }: ZoomIntoUiProps) {
  const reduced = useReducedFlag();
  const headingId = useId();
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const camerasRef = useRef<Camera[]>([]);
  const levelRef = useRef(0);
  const [level, setLevel] = useState(0);
  const [direction, setDirection] = useState(1);
  const last = Math.max(1, levels.length - 1);
  const progress = useMotionValue(0);
  // motion: smooths scroll-linked camera progress; a scroll follower, not interface timing.
  const smooth = useSpring(progress, { stiffness: 150, damping: 28, mass: .7, restDelta: .0005 });

  const apply = useCallback((p: number) => {
    const screen = screenRef.current, cams = camerasRef.current;
    if (!screen || !cams.length) return;
    const stage = stageRef.current!;
    const i = clamp(Math.floor(p), 0, cams.length - 1);
    const next = cams[Math.min(i + 1, cams.length - 1)];
    const cam = reduced ? cams[clamp(Math.round(p), 0, cams.length - 1)] : mix(cams[i], next, travel(p - i));
    const { cx, cy } = keepInside(cam, stage.clientWidth, stage.clientHeight);
    const x = stage.clientWidth / 2 - cx * cam.s, y = stage.clientHeight / 2 - cy * cam.s;
    screen.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${cam.s.toFixed(4)})`;
  }, [reduced]);

  /** Frames each level's target from the screen's own layout, in design px. */
  const measure = useCallback(() => {
    const stage = stageRef.current, screen = screenRef.current;
    if (!stage || !screen) return;
    const sw = stage.clientWidth, sh = stage.clientHeight;
    if (!sw || !sh) return;
    const box = screen.getBoundingClientRect();
    const unit = box.width / DW;
    /* A narrow frame gives each target more of its width, so zoomed text stays readable on a phone. */
    const fitW = sw < 640 ? .92 : .8;
    camerasRef.current = levels.map(item => {
      if (item.target === "screen") return { cx: DW / 2, cy: DH / 2, s: Math.min(sw * .94 / DW, sh * .92 / DH) };
      const node = screen.querySelector<HTMLElement>(`[data-zone="${item.target}"]`);
      if (!node) return { cx: DW / 2, cy: DH / 2, s: Math.min(sw / DW, sh / DH) };
      const r = node.getBoundingClientRect();
      const w = r.width / unit, h = r.height / unit, left = (r.left - box.left) / unit, top = (r.top - box.top) / unit;
      return { cx: left + w / 2, cy: top + h / 2, s: Math.min(MAX_ZOOM, sw * fitW / w, sh * .74 / h) };
    });
    apply(smooth.get());
  }, [levels, apply, smooth]);

  const read = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const max = viewport.scrollHeight - viewport.clientHeight;
    const p = max > 0 ? viewport.scrollTop / max * last : 0;
    progress.set(p);
    if (reduced) smooth.jump(p);
    const nextLevel = clamp(Math.round(p), 0, last);
    if (nextLevel !== levelRef.current) {
      setDirection(nextLevel > levelRef.current ? 1 : -1);
      levelRef.current = nextLevel;
      setLevel(nextLevel);
      onLevelChange?.(nextLevel);
    }
  }, [last, progress, reduced, smooth, onLevelChange]);

  useEffect(() => smooth.on("change", apply), [smooth, apply]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current, stage = stageRef.current;
    if (!viewport || !stage) return;
    let frame = 0;
    const onScroll = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(read); };
    viewport.addEventListener("scroll", onScroll, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => measure());
    observer?.observe(stage);
    measure();
    read();
    return () => { cancelAnimationFrame(frame); viewport.removeEventListener("scroll", onScroll); observer?.disconnect(); };
  }, [measure, read]);

  const goTo = (index: number) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const max = viewport.scrollHeight - viewport.clientHeight;
    viewport.scrollTo({ top: max * index / last, behavior: reduced ? "auto" : "smooth" });
  };

  const current = levels[level] ?? levels[0];

  return <section className={`${styles.root} ${className ?? ""}`} aria-labelledby={headingId}>
    <h2 id={headingId} className={styles.srOnly}>{label}</h2>
    <div ref={viewportRef} className={styles.viewport} tabIndex={0} role="region" aria-label={`${label}, scroll to zoom`}>
      <div className={styles.track} style={{ height: `${levels.length * 100}%` }}>
        <div className={styles.sticky}>
          <div ref={stageRef} className={styles.stage}>
            <div ref={screenRef} className={styles.screenWrap} data-reduced={reduced || undefined}>
              <ProductScreen level={current.target} reduced={reduced} />
            </div>
          </div>
          <div className={styles.captionRow}>
            <div className={styles.caption} aria-live="polite">
              {/* Invisible copies of every caption share the cell, so it holds the tallest one and the stage never resizes on a swap. */}
              {levels.map(item => <div key={item.id} className={`${styles.captionItem} ${styles.captionSizer}`} aria-hidden="true">
                <div className={styles.captionTitle}>{item.title}</div>
                <p className={styles.captionBody}>{item.body}</p>
              </div>)}
              <AnimatePresence initial={false} custom={direction}>
                <motion.div key={current.id} className={styles.captionItem} custom={direction}
                  variants={{
                    enter: (d: number) => (reduced ? { opacity: 0 } : { opacity: 0, y: 14 * d, filter: `blur(${blur.soft}px)` }),
                    center: { opacity: 1, y: 0, filter: "blur(0px)", transitionEnd: { filter: "none" } },
                    exit: (d: number) => (reduced ? { opacity: 0 } : { opacity: 0, y: -10 * d, filter: `blur(${blur.soft}px)`, transition: { duration: duration.fast } }),
                  }}
                  initial="enter" animate="center" exit="exit" transition={{ duration: duration.considered, ease: enterEase }}>
                  <h3 className={styles.captionTitle}>{current.title}</h3>
                  <p className={styles.captionBody}>{current.body}</p>
                </motion.div>
              </AnimatePresence>
            </div>
            <div className={styles.steps} aria-label="Zoom levels">
              {levels.map((item, i) => <Step key={item.id} index={i} title={item.title} active={i === level} progress={smooth} onSelect={() => goTo(i)} />)}
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>;
}

function Step({ index, title, active, progress, onSelect }: { index: number; title: string; active: boolean; progress: MotionValue<number>; onSelect: () => void }) {
  const fill = useTransform(progress, [index - 1, index], [0, 1]);
  return <button type="button" className={styles.step} aria-label={title} aria-current={active ? "step" : undefined} onClick={onSelect}>
    <span className={styles.stepTrack}>
      <motion.span className={styles.stepFill} style={{ scaleX: index === 0 ? 1 : fill }} />
    </span>
  </button>;
}

/* The product screen: a real, themed dashboard at a fixed design size. */

/** Plot height and top inset in design px. The width follows the card, measured, so the line always spans it edge to edge. */
const PLOT = { h: 200, top: 12, axis: 20, end: 4 };
/** Content width of the chart card at the design size, used until the plot measures itself. */
const PLOT_W = 562;
const lo = 12, hi = 26;
const py = (v: number) => PLOT.top + PLOT.h - (v - lo) / (hi - lo) * PLOT.h;

/** Builds the chart for a given width. The line stops short by the end dot's radius so the dot sits inside the card. */
function plotGeometry(width: number) {
  const span = width - PLOT.end;
  const px = (i: number) => i / (revenueDays.length - 1) * span;
  const base = PLOT.top + PLOT.h;
  const line = revenueDays.map((v, i) => `${i ? "L" : "M"}${px(i).toFixed(1)} ${py(v).toFixed(1)}`).join(" ");
  const lastX = px(revenueDays.length - 1), lastY = py(revenueDays[revenueDays.length - 1]);
  return {
    line,
    area: `${line} L${lastX.toFixed(1)} ${base} L0 ${base} Z`,
    peak: { x: px(peakIndex), y: py(revenueDays[peakIndex]) },
    end: { x: lastX, y: lastY },
  };
}
const icons = [Home, BarChart3, Users, FlaskConical, Settings];

function ProductScreen({ level, reduced }: { level: ZoomTarget; reduced: boolean }) {
  const deep = level === "peak" || level === "insight";
  const [typed, setTyped] = useState(0);
  const typing = level === "insight" && !reduced;
  useEffect(() => {
    if (!typing) return;
    let count = 0;
    const timer = window.setInterval(() => {
      count += 1;
      setTyped(count);
      if (count >= composerText.length) window.clearInterval(timer);
    }, 42);
    return () => { window.clearInterval(timer); setTyped(0); };
  }, [typing]);
  const shown = reduced && level === "insight" ? composerText : composerText.slice(0, typed);
  const mention = shown.match(/^@\S*/)?.[0] ?? "";
  const plotRef = useRef<HTMLDivElement>(null);
  const [plotW, setPlotW] = useState(PLOT_W);
  useLayoutEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    /* clientWidth is the layout width, unaffected by the camera's scale. */
    const update = () => { if (plot.clientWidth) setPlotW(plot.clientWidth); };
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(plot);
    return () => observer?.disconnect();
  }, []);
  const geo = plotGeometry(plotW);
  const plotH = PLOT.h + PLOT.top + PLOT.axis;

  return <div className={styles.screen} data-level={level} aria-hidden="true">
    <aside className={styles.side}>
      <div className={styles.brand}><span className={styles.brandMark} />Tidal</div>
      <ul className={styles.nav}>
        {nav.map((item, i) => { const Icon = icons[i]; return <li key={item} className={styles.navItem} data-active={i === 0 || undefined}><Icon size={16} strokeWidth={1.75} />{item}</li>; })}
      </ul>
      <div className={styles.me}>
        <Image src={people.you.photo} alt="" width={28} height={28} className={`${styles.avatar} ${styles.avatarLg}`} />
        <span>{people.you.name}</span>
      </div>
    </aside>
    <div className={styles.main}>
      <header className={styles.top}>
        <div>
          <div className={styles.pageTitle}>Overview</div>
          <div className={styles.pageSub}>Sep 1 to Sep 30</div>
        </div>
        <div className={styles.topRight}>
          <span className={styles.search}><Search size={14} strokeWidth={1.75} />Search</span>
          <span className={styles.segment}><span>7d</span><span data-on>30d</span><span>90d</span></span>
          <span className={styles.faces}>{people.team.map(person => <Image key={person.name} src={person.photo} alt="" width={26} height={26} className={styles.face} />)}</span>
        </div>
      </header>
      <div className={styles.kpis} data-dim={level !== "screen" || undefined}>
        {kpis.map(kpi => <div key={kpi.label} className={styles.kpi}>
          <span className={styles.kpiLabel}>{kpi.label}</span>
          <span className={styles.kpiValue}>{kpi.value}</span>
          <span className={styles.kpiDelta} data-up={kpi.up || undefined}>{kpi.delta}</span>
        </div>)}
      </div>
      <div className={styles.grid}>
        <section className={styles.chartCard} data-zone="chart" data-dim={level === "insight" || undefined}>
          <div className={styles.cardHead}>
            <div><div className={styles.cardTitle}>Revenue</div><div className={styles.cardSub}>Daily, last 30 days</div></div>
            <div className={styles.cardFigure}>$482,190<span data-up>+12.4%</span></div>
          </div>
          <div ref={plotRef} className={styles.plot}>
            <svg width={plotW} height={plotH} viewBox={`0 0 ${plotW} ${plotH}`}>
              {[14, 18, 22, 26].map(v => <line key={v} x1={0} x2={plotW} y1={py(v)} y2={py(v)} className={styles.gridLine} />)}
              <path d={geo.area} className={styles.area} />
              <path d={geo.line} className={styles.line} />
              <line x1={geo.peak.x} x2={geo.peak.x} y1={PLOT.top} y2={PLOT.top + PLOT.h} className={styles.peakRule} data-on={deep || undefined} />
              <circle cx={geo.end.x} cy={geo.end.y} r={3.5} className={styles.endDot} />
              {["Sep 1", "Sep 8", "Sep 15", "Sep 22", "Sep 30"].map((d, i) => <text key={d} x={i / 4 * plotW} y={PLOT.h + PLOT.top + 16} textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"} className={styles.axis}>{d}</text>)}
            </svg>
            <div className={styles.peakZone} data-zone="peak" style={{ left: geo.peak.x - 40, top: geo.peak.y - 34 }}>
              <span className={styles.peakDot} data-on={deep || undefined} style={{ left: 40, top: 34 }} />
              <div className={styles.tooltip} data-on={deep || undefined}>
                <div className={styles.tipDate}>Sep 20</div>
                <div className={styles.tipValue}>$22.4k <span data-up>+38%</span></div>
                <div className={styles.tipTag}><Sparkles size={11} strokeWidth={1.75} />Pricing page launched</div>
              </div>
            </div>
          </div>
        </section>
        <section className={styles.insight} data-zone="insight" data-dim={level === "chart" || level === "peak" || undefined}>
          <div className={styles.insightHead}><Sparkles size={14} strokeWidth={1.75} />Why revenue jumped</div>
          <p className={styles.insightBody}>Revenue rose 38% on Sep 20, the day the new pricing page went live. Most of it came from annual upgrades.</p>
          <ol className={styles.thread}>
            {thread.map(item => { const person = people.team[item.who]; return <li key={item.text} className={styles.comment}>
              <Image src={person.photo} alt="" width={24} height={24} className={styles.avatar} />
              <div className={styles.commentBody}><div className={styles.commentMeta}>{person.name}<span>{item.time}</span></div><div>{item.text}</div></div>
            </li>; })}
          </ol>
          <div className={styles.composer} data-active={level === "insight" || undefined}>
            <Image src={people.you.photo} alt="" width={24} height={24} className={styles.avatar} />
            <div className={styles.composerText}>
              {shown ? <><span className={styles.mention}>{mention}</span>{shown.slice(mention.length)}</> : <span className={styles.placeholder}>Reply or mention someone</span>}
              <span className={styles.caret} data-on={level === "insight" || undefined} />
            </div>
            <span className={styles.send} data-ready={shown.length === composerText.length || undefined}><ArrowUp size={14} strokeWidth={2} /></span>
          </div>
        </section>
      </div>
      <section className={styles.table} data-dim={level !== "screen" || undefined}>
        <div className={styles.tableHead}><span>Top accounts</span><span>Plan</span><span>MRR</span><span>Change</span></div>
        {accounts.map(account => <div key={account.name} className={styles.row}><span>{account.name}</span><span>{account.plan}</span><span>{account.mrr}</span><span data-up>{account.change}</span></div>)}
      </section>
    </div>
  </div>;
}

export default ZoomIntoUi;
