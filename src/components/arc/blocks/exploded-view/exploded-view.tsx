"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll, useSpring } from "motion/react";
import { ArrowDownRight, BarChart3, Check, CreditCard, Home, User, Wifi } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { sampleEnds, sampleIntro, sampleLayers, screen, type ExplodedLayer } from "./exploded-view-data";
import styles from "./exploded-view.module.css";

export type { ExplodedLayer, LayerId } from "./exploded-view-data";

export interface ExplodedViewProps {
  /** Heading of the section. */
  title?: string;
  /** One or two sentences under the heading. */
  description?: string;
  /**
   * Name, note and caption for each of the five layers, bottom to top. The layers themselves are the built in Tally screen:
   * surface, layout grid, content, controls and the floating layer, in that order.
   */
  layers?: ExplodedLayer[];
  /** Captions shown before the stack separates and after it comes back together. */
  ends?: { start: { title: string; body: string }; end: { title: string; body: string } };
  /** "container" scrolls inside its own frame (previews and embeds); "page" pins to the viewport and reads the page scroll. */
  scroll?: "container" | "page";
  /** Scroll distance as a multiple of the frame height. */
  length?: number;
  /** Called with the stop under the reading position: 0 is assembled, 1 to 5 are the layers, 6 is reassembled. */
  onStopChange?: (stop: number) => void;
  className?: string;
}

const { duration, ease } = motionTokens;
const enterEase = [...ease.enter] as [number, number, number, number];

/** Design size of the phone screen in px. */
const W = 280, H = 620;
/**
 * Full tilt and the depth between neighbouring layers when fully apart, in design px. The stack lies back and turns so depth reads as
 * height on screen. A tall, narrow stage turns it less and spreads it further, so the stack uses the height instead of shrinking.
 */
type Geometry = { tiltX: number; tiltZ: number; gap: number };
const WIDE: Geometry = { tiltX: 60, tiltZ: -40, gap: 136 };
const TALL: Geometry = { tiltX: 62, tiltZ: -20, gap: 150 };
const PERSPECTIVE = 2400;
/** Where each label's leader line meets its layer: the right edge just above the bottom corner, the rightmost point once turned. */
const ANCHOR = { x: W / 2, y: H / 2 - 44 };
/** Leader line plus the gap before the label text, in screen px. */
const LEAD = 36;
const COUNT = 5;
const STOPS = COUNT + 2;

/** Timeline, as fractions of the scroll. Layers come into focus one at a time between FOCUS_FROM and FOCUS_TO. */
const FOCUS_FROM = .28, FOCUS_TO = .8;
const FOCUS_STEP = (FOCUS_TO - FOCUS_FROM) / COUNT;

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smoothstep = (from: number, to: number, value: number) => {
  const x = clamp((value - from) / (to - from));
  return x * x * (3 - 2 * x);
};
const tiltAt = (p: number) => smoothstep(.04, .22, p) * (1 - smoothstep(.84, .98, p));
const spreadAt = (p: number) => smoothstep(.08, .28, p) * (1 - smoothstep(.8, .95, p));
const stopAt = (p: number) => (p < FOCUS_FROM ? 0 : p >= FOCUS_TO ? STOPS - 1 : 1 + Math.min(COUNT - 1, Math.floor((p - FOCUS_FROM) / FOCUS_STEP)));
const progressFor = (stop: number) => (stop <= 0 ? 0 : stop >= STOPS - 1 ? 1 : FOCUS_FROM + (stop - .5) * FOCUS_STEP);
/** A hair of depth even when closed keeps coplanar layers from fighting over paint order. */
const depth = (index: number, spread: number, gap: number) => (index - (COUNT - 1) / 2) * gap * spread + index * .5;

/** Projects a point on a layer's plane to flat stage coordinates, matching the CSS transform exactly. */
function project(x: number, y: number, z: number, tiltX: number, tiltZ: number) {
  const a = tiltX * Math.PI / 180, c = tiltZ * Math.PI / 180;
  const x1 = x * Math.cos(c) - y * Math.sin(c);
  const y1 = x * Math.sin(c) + y * Math.cos(c);
  const y2 = y1 * Math.cos(a) - z * Math.sin(a);
  const z2 = y1 * Math.sin(a) + z * Math.cos(a);
  const k = PERSPECTIVE / (PERSPECTIVE - z2);
  return { x: x1 * k, y: y2 * k };
}

type Fit = { sw: number; sh: number; s0: number; s1: number; ox1: number; oy1: number; geo: Geometry };

const noop = () => () => {};
function useReducedFlag() {
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}

/**
 * A scroll driven exploded view. A real, themed phone screen is built from five layers stacked in CSS 3D. As you scroll it lies back,
 * the layers separate in depth, a label with a leader line follows each one, the layers take focus one at a time, and then the stack
 * closes and stands back up as one screen. Per frame work writes transforms straight to the DOM; React renders only when the stop changes.
 */
export function ExplodedView({
  title = sampleIntro.title,
  description = sampleIntro.body,
  layers = sampleLayers,
  ends = sampleEnds,
  scroll = "container",
  length = 4,
  onStopChange,
  className,
}: ExplodedViewProps) {
  const reduced = useReducedFlag();
  const headingId = useId();
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const scalerRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const layerRefs = useRef<(HTMLDivElement | null)[]>([]);
  const labelRefs = useRef<(HTMLDivElement | null)[]>([]);
  const fitRef = useRef<Fit | null>(null);
  const stopRef = useRef(0);
  const [stop, setStop] = useState(0);
  const changed = useRef(onStopChange);
  useEffect(() => { changed.current = onStopChange; }, [onStopChange]);

  const { scrollYProgress } = useScroll({ container: scroll === "container" ? viewportRef : undefined, target: trackRef, offset: ["start start", "end end"] });
  // motion: scroll-linked smoothing, tuned to the scroll input rather than interface timing
  const smooth = useSpring(scrollYProgress, { stiffness: 200, damping: 36, mass: .6, restDelta: .0005 });

  const draw = useCallback((p: number) => {
    const fit = fitRef.current, group = groupRef.current, scaler = scalerRef.current;
    if (!fit || !group || !scaler) return;
    const current = stopAt(p);
    const focus = current > 0 && current < STOPS - 1;
    const tilt = reduced ? (focus ? 1 : 0) : tiltAt(p);
    const spread = reduced ? (focus ? 1 : 0) : spreadAt(p);
    const tx = fit.geo.tiltX * tilt, tz = fit.geo.tiltZ * tilt;
    const s = lerp(fit.s0, fit.s1, tilt), ox = fit.ox1 * tilt, oy = fit.oy1 * tilt;
    scaler.style.transform = `translate3d(${ox.toFixed(2)}px, ${oy.toFixed(2)}px, 0) scale(${s.toFixed(4)})`;
    group.style.transform = `rotateX(${tx.toFixed(3)}deg) rotateZ(${tz.toFixed(3)}deg)`;
    group.style.setProperty("--spread", spread.toFixed(3));
    for (let i = 0; i < COUNT; i++) {
      const z = depth(i, spread, fit.geo.gap);
      const layer = layerRefs.current[i];
      if (layer) layer.style.transform = `translate3d(0, 0, ${z.toFixed(2)}px)`;
      const label = labelRefs.current[i];
      if (!label) continue;
      const point = project(ANCHOR.x, ANCHOR.y, z, tx, tz);
      const x = fit.sw / 2 + ox + point.x * s, y = fit.sh / 2 + oy + point.y * s;
      const shown = reduced ? spread : clamp((spread - .45 - i * .07) / .22);
      label.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
      label.style.opacity = shown.toFixed(3);
      label.style.setProperty("--draw", shown.toFixed(3));
      label.style.visibility = shown > .001 ? "visible" : "hidden";
    }
    if (current !== stopRef.current) {
      stopRef.current = current;
      setStop(current);
      changed.current?.(current);
    }
  }, [reduced]);

  /** Fits the flat screen and the fully separated stack, labels included, inside the stage. */
  const measure = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const sw = stage.clientWidth, sh = stage.clientHeight;
    if (!sw || !sh) return;
    const labelW = Math.max(0, ...labelRefs.current.map(label => label?.firstElementChild instanceof HTMLElement ? label.firstElementChild.offsetWidth : 0)) + LEAD;
    const geo = sw < 560 && sh > sw ? TALL : WIDE;
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity, anchorMax = -Infinity;
    for (let i = 0; i < COUNT; i++) {
      const z = depth(i, 1, geo.gap);
      for (const [cx, cy] of [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]]) {
        const point = project(cx, cy, z, geo.tiltX, geo.tiltZ);
        xmin = Math.min(xmin, point.x); xmax = Math.max(xmax, point.x);
        ymin = Math.min(ymin, point.y); ymax = Math.max(ymax, point.y);
      }
      anchorMax = Math.max(anchorMax, project(ANCHOR.x, ANCHOR.y, z, geo.tiltX, geo.tiltZ).x);
    }
    const room = sw * .94;
    const s1 = Math.min((room - labelW) / (anchorMax - xmin), room / (xmax - xmin), sh * .88 / (ymax - ymin), 1.15);
    const s0 = Math.min(sw * .9 / W, sh * .9 / H, 1.1);
    const left = xmin * s1, right = Math.max(xmax * s1, anchorMax * s1 + labelW);
    fitRef.current = { sw, sh, s0, s1: Math.max(.2, s1), ox1: -(left + right) / 2, oy1: -(ymin + ymax) / 2 * s1, geo };
    draw((reduced ? scrollYProgress : smooth).get());
  }, [draw, reduced, scrollYProgress, smooth]);

  useMotionValueEvent(smooth, "change", value => { if (!reduced) draw(value); });
  useMotionValueEvent(scrollYProgress, "change", value => {
    if (reduced) { smooth.jump(value); draw(value); }
  });

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => measure());
    observer?.observe(stage);
    return () => observer?.disconnect();
  }, [measure]);

  const goTo = (target: number) => {
    const p = progressFor(target);
    const behavior: ScrollBehavior = reduced ? "auto" : "smooth";
    if (scroll === "container") {
      const viewport = viewportRef.current;
      if (!viewport) return;
      viewport.scrollTo({ top: (viewport.scrollHeight - viewport.clientHeight) * p, behavior });
      return;
    }
    const track = trackRef.current;
    if (!track) return;
    const top = track.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + (track.offsetHeight - window.innerHeight) * p, behavior });
  };

  const activeLayer = stop > 0 && stop < STOPS - 1 ? stop - 1 : -1;
  const caption = stop === 0 ? ends.start : stop === STOPS - 1 ? ends.end : { title: layers[activeLayer]?.name ?? "", body: layers[activeLayer]?.body ?? "" };
  const stopNames = ["Assembled", ...layers.map(layer => layer.name), "Reassembled"];
  const initial = { scaler: "translate3d(0px, 0px, 0) scale(1)", group: "rotateX(0deg) rotateZ(0deg)" };

  return <section className={`${styles.root} ${className ?? ""}`} data-scroll={scroll} aria-labelledby={headingId}>
    <div ref={viewportRef} className={styles.viewport} tabIndex={scroll === "container" ? 0 : undefined}
      role={scroll === "container" ? "region" : undefined} aria-label={scroll === "container" ? `${title}, scroll to separate the layers` : undefined}>
      <div ref={trackRef} className={styles.track} style={{ height: scroll === "page" ? `${length * 100}svh` : `${length * 100}%` }}>
        <div className={styles.sticky}>
          <header className={styles.intro}>
            <h2 id={headingId} className={styles.title}>{title}</h2>
            <p className={styles.description}>{description}</p>
          </header>

          <div ref={stageRef} className={styles.stage} data-focus={activeLayer >= 0 || undefined} aria-hidden="true">
            <div ref={scalerRef} className={styles.scaler} style={{ transform: initial.scaler }}>
              <div className={styles.perspective}>
                <div ref={groupRef} className={styles.group} style={{ transform: initial.group }}>
                  {layers.slice(0, COUNT).map((layer, i) => (
                    <div key={layer.id} ref={node => { layerRefs.current[i] = node; }} className={styles.layer}
                      data-layer={i} data-active={activeLayer === i || undefined} style={{ transform: "translate3d(0px, 0px, 0px)" }}>
                      <LayerArt index={i} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {layers.slice(0, COUNT).map((layer, i) => (
              <div key={layer.id} ref={node => { labelRefs.current[i] = node; }} className={styles.label}
                data-active={activeLayer === i || undefined} style={{ opacity: 0, visibility: "hidden" }}>
                <span className={styles.labelBody}>
                  <span className={styles.labelName}>{layer.name}</span>
                  <span className={styles.labelNote}>{layer.note}</span>
                </span>
              </div>
            ))}
          </div>

          <div className={styles.footer}>
            <div className={styles.caption} aria-live="polite">
              {/* Every caption sits invisibly in the same cell, so the footer keeps the tallest one's height and the stage never resizes. */}
              {[ends.start, ...layers.slice(0, COUNT).map(layer => ({ title: layer.name, body: layer.body })), ends.end].map((item, i) => (
                <div key={`ghost-${i}`} className={`${styles.captionItem} ${styles.captionGhost}`} aria-hidden="true">
                  <h3 className={styles.captionTitle}>{item.title}</h3>
                  <p className={styles.captionBody}>{item.body}</p>
                </div>
              ))}
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div key={stop} className={styles.captionItem}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -8, transition: { duration: duration.exit, ease: [...ease.exit] as [number, number, number, number] } }}
                  transition={reduced ? { duration: 0 } : { duration: duration.considered, ease: enterEase }}>
                  <h3 className={styles.captionTitle}>{caption.title}</h3>
                  <p className={styles.captionBody}>{caption.body}</p>
                </motion.div>
              </AnimatePresence>
            </div>
            <div className={styles.stops} role="group" aria-label="Jump to a layer">
              {stopNames.map((name, i) => (
                <button key={name + i} type="button" className={styles.stopButton} aria-label={name} aria-current={stop === i ? "step" : undefined} onClick={() => goTo(i)}>
                  <span className={styles.tick} data-kind={i === 0 || i === STOPS - 1 ? "end" : "layer"} />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
    <ol className={styles.srOnly} aria-label="Layers of the screen, bottom to top">
      {layers.map(layer => <li key={layer.id}>{layer.name}: {layer.body}</li>)}
    </ol>
  </section>;
}

/* The five layers of the Tally screen, drawn at 280 by 620 design px. Everything here is a picture, hidden from assistive tech. */

const chartMax = Math.max(...screen.week.map(day => day.value));
const tabs = [Home, BarChart3, CreditCard, User];

function LayerArt({ index }: { index: number }) {
  if (index === 0) return <div className={styles.plate}>
    <div className={styles.statusBar}>
      <span className={styles.time}>{screen.time}</span>
      <span className={styles.island} />
      <span className={styles.statusIcons}><Wifi size={13} strokeWidth={2} /><span className={styles.battery}><span /></span></span>
    </div>
  </div>;

  if (index === 1) return <div className={styles.sheet}>
    <div className={styles.grid}>
      {[0, 1, 2, 3].map(column => <span key={column} className={styles.column} />)}
      {[52, 148, 208, 352, 548].map(row => <span key={row} className={styles.keyline} style={{ top: row }} />)}
    </div>
  </div>;

  if (index === 2) return <div className={styles.sheet}>
    <div className={styles.head}>
      <span>{screen.title}</span>
      <span className={styles.muted}>{screen.month}</span>
    </div>
    <div className={styles.total}>{screen.total}</div>
    <div className={styles.delta}><ArrowDownRight size={13} strokeWidth={1.75} />{screen.delta}</div>
    <div className={styles.chart}>
      {screen.week.map((day, i) => <span key={i} className={styles.barCol}>
        <span className={styles.bar} data-peak={i === screen.peakDay || undefined} style={{ height: `${Math.round(day.value / chartMax * 92)}px` }} />
        <span className={styles.barDay}>{day.day}</span>
      </span>)}
    </div>
    <div className={styles.recentHead}><span>Recent</span><span className={styles.muted}>See all</span></div>
    <ul className={styles.rows}>
      {screen.transactions.map(item => <li key={item.id} className={styles.row}>
        <Image src={item.photo} alt="" width={32} height={32} className={styles.thumb} />
        <span className={styles.rowText}><span>{item.name}</span><span className={styles.muted}>{item.detail}</span></span>
        <span className={styles.amount} data-in={item.incoming || undefined}>{item.amount}</span>
      </li>)}
    </ul>
  </div>;

  if (index === 3) return <div className={styles.sheet}>
    <div className={styles.segment}>
      {screen.ranges.map((range, i) => <span key={range} data-on={i === screen.activeRange || undefined}>{range}</span>)}
    </div>
    <div className={styles.tabBar}>
      {tabs.map((Icon, i) => <span key={i} className={styles.tab} data-on={i === 1 || undefined}><Icon size={20} strokeWidth={1.75} /></span>)}
    </div>
  </div>;

  return <div className={styles.sheet}>
    <div className={styles.toast}>
      <span className={styles.toastMark}><Check size={14} strokeWidth={2} /></span>
      <span className={styles.toastText}>
        <span className={styles.toastTitle}>{screen.toast.title}<span className={styles.muted}>{screen.toast.time}</span></span>
        <span className={styles.toastBody}>{screen.toast.body}</span>
      </span>
    </div>
  </div>;
}

export default ExplodedView;
