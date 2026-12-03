"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from "react";
import { animate, motion, useMotionValue, useReducedMotion, useTransform, type Transition } from "motion/react";
import { FilePen, FileText, Globe, Search, Wrench } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { PULSE_MS } from "./agent-orchestrator-sim";
import styles from "./agent-orchestrator.module.css";

const { duration, ease } = motionTokens;
const easeOut = [...ease.enter] as [number, number, number, number];
const standard = [...ease.standard] as [number, number, number, number];

/** Heights and inserts: critically damped and quick, so nothing that moves or resizes overshoots. */
export const glide: Transition = { ...motionTokens.spring.snappy };
export const fadeIn: Transition = { duration: duration.fast, ease: easeOut };
export const fadeOut: Transition = { duration: motionTokens.duration.instant, ease: standard };
export const instant: Transition = { duration: 0 };

/** One minimal crossfade for swapped labels and icons: the old one leaves fast, the new one rises 2px into place. */
export function swapMotion(reduced: boolean) {
  return {
    initial: reduced ? { opacity: 0 } : { opacity: 0, y: 2 },
    animate: { opacity: 1, y: 0, transition: reduced ? instant : fadeIn },
    exit: { opacity: 0, transition: reduced ? instant : fadeOut },
  };
}

const subscribeNothing = () => () => {};

/** Reduced motion, read only after hydration so the server and the first client render agree. */
export function useReducedFlag() {
  const prefers = useReducedMotion();
  const hydrated = useSyncExternalStore(subscribeNothing, () => true, () => false);
  return Boolean(hydrated && prefers);
}

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/* ---------------------------------------------------------------------------------------------------------------
 * Status glyphs: one 14px shape per state, so state never rests on color alone
 * ------------------------------------------------------------------------------------------------------------- */

export type GlyphKind = "idle" | "queued" | "active" | "done" | "error" | "stopped";

export function StatusGlyph({ kind, reduced }: { kind: GlyphKind; reduced: boolean }) {
  switch (kind) {
    case "active":
      return <svg viewBox="0 0 16 16" className={reduced ? undefined : styles.spin} aria-hidden="true"><circle cx="8" cy="8" r="6.25" className={styles.gTrack} /><path d="M8 1.75a6.25 6.25 0 0 1 6.25 6.25" className={styles.gArc} /></svg>;
    case "queued":
      return <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25" className={styles.gQueued} /><path d="M8 5v3.2l2 1.3" className={styles.gHands} /></svg>;
    case "done":
      return <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" className={styles.gDone} />
        <motion.path d="M5 8.25 7.1 10.3 11 6" className={styles.gInk} initial={{ pathLength: reduced ? 1 : 0 }} animate={{ pathLength: 1 }} transition={reduced ? instant : { duration: motionTokens.duration.standard, ease: easeOut, delay: .04 }} />
      </svg>;
    case "error":
      return <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" className={styles.gError} /><path d="M8 4.9v3.6" className={styles.gInk} /><circle cx="8" cy="11.1" r=".95" className={styles.gInkDot} /></svg>;
    case "stopped":
      return <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25" className={styles.gIdle} /><rect x="5.6" y="5.6" width="4.8" height="4.8" rx="1" className={styles.gStop} /></svg>;
    default:
      return <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25" className={styles.gIdle} /></svg>;
  }
}

/* ---------------------------------------------------------------------------------------------------------------
 * Tools
 * ------------------------------------------------------------------------------------------------------------- */

const toolNames: Record<string, string> = { search: "Web search", fetch: "Fetch page", read: "Read file", write: "Write findings" };
export const toolName = (kind: string) => toolNames[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1);

export function ToolIcon({ kind, size = 14 }: { kind: string; size?: number }) {
  const Icon = kind === "search" ? Search : kind === "fetch" ? Globe : kind === "read" ? FileText : kind === "write" ? FilePen : Wrench;
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Formatting and clocks
 * ------------------------------------------------------------------------------------------------------------- */

export const formatTokens = (value: number) => value < 1000 ? String(Math.round(value)) : `${(value / 1000).toFixed(1)}k`;
export const formatCost = (value: number) => `$${value.toFixed(value < .1 ? 3 : 2)}`;
export const formatSeconds = (ms: number) => `${(Math.max(0, ms) / 1000).toFixed(1)}s`;

/** A clock that ticks while `active`, for live elapsed readouts. */
export function useNow(active: boolean, every = 100) {
  const [now, setNow] = useState(() => (typeof performance === "undefined" ? 0 : performance.now()));
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(performance.now()), every);
    return () => window.clearInterval(id);
  }, [active, every]);
  return now;
}

/** Elapsed seconds with one decimal, ticking until `to` is set. */
export function Elapsed({ from, to, className }: { from?: number; to?: number; className?: string }) {
  const now = useNow(from !== undefined && to === undefined);
  const ms = from === undefined ? 0 : (to ?? Math.max(now, from)) - from;
  return <span className={cx(styles.tabular, className)}>{formatSeconds(ms)}</span>;
}

/** Whole seconds left until `at`, for a retry countdown. */
export function Countdown({ at }: { at: number }) {
  const now = useNow(true, 200);
  return <span className={styles.tabular}>{Math.max(1, Math.ceil((at - now) / 1000))}s</span>;
}

/** A number that counts to each new value with tabular digits, updated straight on the DOM so a busy run never re-renders for it. */
export function CountUp({ value, format, reduced, className }: { value: number; format: (value: number) => string; reduced: boolean; className?: string }) {
  const motionValue = useMotionValue(value);
  const text = useTransform(motionValue, format);
  useEffect(() => {
    if (reduced || value < motionValue.get()) { motionValue.jump(value); return; }
    // motion: numbers counting up read better over a slightly longer run than interface motion.
    const controls = animate(motionValue, value, { duration: .42, ease: easeOut });
    return () => controls.stop();
  }, [value, reduced, motionValue]);
  return <motion.span className={cx(styles.tabular, className)}>{text}</motion.span>;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Streaming: text arrives in bursts and is revealed in chunks of a few words on a steady requestAnimationFrame clock
 * ------------------------------------------------------------------------------------------------------------- */

const TICK = 36;

/** Splits text into chunks of three to six words (about 15 to 40 characters), the way fast model output reads. */
export function chunkText(text: string) {
  const words = text.match(/\S+\s*/g) ?? [];
  const sizes = [4, 3, 5, 4, 6];
  const chunks: string[] = [];
  let current = "", count = 0;
  for (const word of words) {
    current += word;
    count += 1;
    if (count >= sizes[chunks.length % sizes.length]! || current.length >= 36) { chunks.push(current); current = ""; count = 0; }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** How many of `total` chunks are showing. Steady rate, with catch-up: late frames append every chunk they owe, and a long backlog drains faster. */
export function useChunkClock(total: number, immediate: boolean) {
  const [count, setCount] = useState(immediate ? total : 0);
  const shown = useRef(immediate ? total : 0);
  useEffect(() => {
    if (immediate) { shown.current = total; return; }
    if (shown.current > total) shown.current = total;
    if (shown.current >= total) return;
    let frame = 0, last = performance.now() - TICK;
    const tick = (now: number) => {
      const due = Math.floor((now - last) / TICK);
      if (due > 0) {
        const backlog = total - shown.current;
        shown.current = Math.min(total, shown.current + due + Math.floor(backlog / 12));
        last += due * TICK;
        setCount(shown.current);
      }
      if (shown.current < total) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [total, immediate]);
  return immediate ? total : Math.min(count, total);
}

/**
 * One line of streaming output. While it streams, the newest words stay in view: when the line outgrows its box it glides left
 * under a soft edge. Settled lines rest at the start with an ellipsis.
 */
export function StreamLine({ text, reduced, settled }: { text: string; reduced: boolean; settled?: boolean }) {
  const chunks = useMemo(() => chunkText(text), [text]);
  const count = useChunkClock(chunks.length, reduced || Boolean(settled));
  const box = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const outer = box.current, line = inner.current;
    if (!outer || !line || settled) return;
    const shift = Math.max(0, Math.ceil(line.scrollWidth - outer.clientWidth));
    line.style.transform = shift ? `translateX(${-shift}px)` : "";
    outer.toggleAttribute("data-shifted", shift > 0);
  });
  return <span ref={box} className={styles.ticker} data-settled={settled || undefined}>
    <span ref={inner} className={styles.tickerText} data-still={reduced || undefined}>
      {chunks.slice(0, count).map((chunk, index) => <span key={index} className={settled || reduced ? undefined : styles.chunk}>{chunk}</span>)}
    </span>
  </span>;
}

/** Streamed text for short lines that wrap, such as plan items. */
export function StreamedText({ text, reduced }: { text: string; reduced: boolean }) {
  const chunks = useMemo(() => chunkText(text), [text]);
  const count = useChunkClock(chunks.length, reduced);
  return <>{chunks.slice(0, count).map((chunk, index) => <span key={index} className={reduced ? undefined : styles.chunk}>{chunk}</span>)}</>;
}

/** The lead agent's summary: paragraphs and "- " list items append as their text arrives, without containers popping in. */
export function SummaryText({ text, reduced, complete, onSettled }: { text: string; reduced: boolean; complete: boolean; onSettled?: () => void }) {
  const pieces = useMemo(() => text.split("\n").flatMap((line, row) => {
    const item = line.startsWith("- ");
    return chunkText(item ? line.slice(2) : line).map((chunk, index) => ({ row, item, chunk, key: `${row}-${index}` }));
  }), [text]);
  const count = useChunkClock(pieces.length, reduced);
  const settledRef = useRef(onSettled);
  useEffect(() => { settledRef.current = onSettled; });
  useEffect(() => { if (complete && count >= pieces.length) settledRef.current?.(); }, [complete, count, pieces.length]);

  const shown = pieces.slice(0, count);
  const rows: { row: number; item: boolean; chunks: typeof shown }[] = [];
  for (const piece of shown) {
    const last = rows[rows.length - 1];
    if (last && last.row === piece.row) last.chunks.push(piece);
    else rows.push({ row: piece.row, item: piece.item, chunks: [piece] });
  }
  const paragraphs = rows.filter(row => !row.item);
  const items = rows.filter(row => row.item);
  const render = (row: (typeof rows)[number]) => row.chunks.map(piece => <span key={piece.key} className={reduced ? undefined : styles.chunk}>{piece.chunk}</span>);
  return <div className={styles.summaryText}>
    {paragraphs.map(row => <p key={row.row}>{render(row)}</p>)}
    {items.length > 0 && <ul>{items.map(row => <li key={row.row}>{render(row)}</li>)}</ul>}
  </div>;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Connectors: measured from the real layout, so they follow lanes that stack, wrap or expand
 * ------------------------------------------------------------------------------------------------------------- */

export interface WireLane {
  /** Series color for the lane. */
  color: string;
  /** Lit once the lane is working (the dispatch pulse has landed). */
  out: boolean;
  /** Lit once the lane has returned its result. */
  back: boolean;
  /** Changes when the lane is dispatched, firing an outgoing pulse. */
  dispatchKey?: number;
  /** Changes when the lane returns, firing a pulse back to the lead. */
  returnKey?: number;
}

interface LaneWires { out: string; back?: string; port: [number, number]; backPort?: [number, number]; pulseOut: string; pulseBack: string }
interface Geometry { width: number; height: number; trunk: string; lanes: LaneWires[] }

const R = 8;
const crisp = (value: number) => Math.round(value) + .5;

function measure(flow: HTMLElement, lead: HTMLElement, summary: HTMLElement, nodes: HTMLElement[]): Geometry | null {
  if (!nodes.length) return null;
  const frame = flow.getBoundingClientRect();
  const from = lead.getBoundingClientRect(), to = summary.getBoundingClientRect();
  const ox = crisp(from.left + from.width / 2 - frame.left), oy = Math.round(from.bottom - frame.top) + 6;
  const sx = crisp(to.left + to.width / 2 - frame.left), sy = Math.round(to.top - frame.top) - 6;
  const boxes = nodes.map(node => {
    const rect = node.getBoundingClientRect();
    return { left: Math.round(rect.left - frame.left), right: Math.round(rect.right - frame.left), top: Math.round(rect.top - frame.top), bottom: Math.round(rect.bottom - frame.top) };
  });
  const fan = boxes.length > 1 && Math.abs(boxes[1]!.top - boxes[0]!.top) < 2;
  const size = { width: Math.round(frame.width), height: Math.round(frame.height) };

  if (fan) {
    // Lanes side by side: a trunk drops from the lead to a bus, which drops into the top of each lane. Results leave from
    // the bottom of each lane and merge on a second bus that runs into the summary.
    const top = Math.min(...boxes.map(box => box.top)), bottom = Math.max(...boxes.map(box => box.bottom));
    const busY = crisp(top - 20), backY = crisp(bottom + 20);
    const centers = boxes.map(box => crisp((box.left + box.right) / 2));
    const last = centers[centers.length - 1]!;
    const trunk = `M${ox} ${oy}V${busY - R}Q${ox} ${busY} ${ox + R} ${busY}H${last - R}M${last - R} ${backY}H${sx + R}Q${sx} ${backY} ${sx} ${backY + R}V${sy}`;
    return {
      ...size, trunk,
      lanes: boxes.map((box, index) => {
        // Inner lanes meet the bus in a clean T; the outermost lane turns the corner with the same radius as the trunk.
        const x = centers[index]!, end = index === boxes.length - 1;
        return {
          out: end ? `M${x - R} ${busY}Q${x} ${busY} ${x} ${busY + R}V${box.top}` : `M${x} ${busY}V${box.top}`,
          back: end ? `M${x} ${box.bottom}V${backY - R}Q${x} ${backY} ${x - R} ${backY}` : `M${x} ${box.bottom}V${backY}`,
          port: [x, box.top + .5],
          backPort: [x, box.bottom - .5],
          pulseOut: `M${ox} ${oy}V${busY - R}Q${ox} ${busY} ${ox + R} ${busY}${end ? `H${x - R}Q${x} ${busY} ${x} ${busY + R}` : `H${x}`}V${box.top}`,
          pulseBack: `M${x} ${box.bottom}${end ? `V${backY - R}Q${x} ${backY} ${x - R} ${backY}` : `V${backY}`}H${sx + R}Q${sx} ${backY} ${sx} ${backY + R}V${sy}`,
        };
      }),
    };
  }

  // Lanes stacked: one trunk runs from the lead to the summary, with a short branch into each lane at its first line.
  return {
    ...size,
    trunk: `M${ox} ${oy}V${sy}`,
    lanes: boxes.map(box => {
      const y = crisp(box.top + 21), x = box.left;
      return {
        out: `M${ox} ${y}H${x}`,
        port: [x + .5, y],
        pulseOut: `M${ox} ${oy}V${y}H${x}`,
        pulseBack: `M${x} ${y}H${ox}V${sy}`,
      };
    }),
  };
}

interface Pulse { id: number; d: string; color: string }

/** A short colored packet that runs the length of a connector once, then leaves. */
function PulsePath({ pulse, onDone }: { pulse: Pulse; onDone: (id: number) => void }) {
  const ref = useRef<SVGPathElement>(null);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useLayoutEffect(() => {
    const path = ref.current;
    if (!path || typeof path.animate !== "function") { done.current(pulse.id); return; }
    const length = path.getTotalLength(), dash = 18;
    path.style.strokeDasharray = `${dash} ${length + dash}`;
    path.style.strokeDashoffset = `${dash}`;
    const run = path.animate([{ strokeDashoffset: dash }, { strokeDashoffset: -length }], { duration: PULSE_MS, easing: "cubic-bezier(.65,0,.35,1)" /* motion: a data pulse along the wire, timed by the run sim */, fill: "forwards" });
    run.onfinish = () => done.current(pulse.id);
    return () => run.cancel();
  }, [pulse.id]);
  return <path ref={ref} d={pulse.d} className={styles.pulse} style={{ stroke: pulse.color }} />;
}

export function Connectors({ lead, summary, nodes, lanes, reduced }: {
  lead: RefObject<HTMLElement | null>;
  summary: RefObject<HTMLElement | null>;
  nodes: RefObject<(HTMLElement | null)[]>;
  lanes: WireLane[];
  reduced: boolean;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const geometryRef = useRef<Geometry | null>(null);
  const [pulses, setPulses] = useState<Pulse[]>([]);
  const seen = useRef<{ out?: number; back?: number }[]>([]);
  const count = lanes.length;

  useLayoutEffect(() => {
    // The SVG's own parent is the flow it draws over. A parent's ref attaches after its children's layout effects, so it is read from the DOM.
    const container = svgRef.current?.parentElement, from = lead.current, to = summary.current;
    if (!container || !from || !to) return;
    const update = () => {
      const elements = (nodes.current ?? []).slice(0, count).filter((node): node is HTMLElement => Boolean(node));
      const next = measure(container, from, to, elements);
      geometryRef.current = next;
      setGeometry(previous => previous && next && JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(container);
    for (const node of nodes.current ?? []) if (node) observer.observe(node);
    return () => observer.disconnect();
  }, [lead, summary, nodes, count]);

  // Fire a pulse when a lane is dispatched and when it returns. Keys only ever move forward within a run.
  const signature = lanes.map(lane => `${lane.dispatchKey ?? ""}:${lane.returnKey ?? ""}`).join("|");
  useEffect(() => {
    const fresh: Pulse[] = [];
    lanes.forEach((lane, index) => {
      const last = seen.current[index] ?? {};
      const wires = geometryRef.current?.lanes[index];
      if (lane.dispatchKey !== undefined && lane.dispatchKey !== last.out && wires && !reduced) fresh.push({ id: lane.dispatchKey + index * .001, d: wires.pulseOut, color: lane.color });
      if (lane.returnKey !== undefined && lane.returnKey !== last.back && wires && !reduced) fresh.push({ id: lane.returnKey + index * .001 + .0005, d: wires.pulseBack, color: lane.color });
      seen.current[index] = { out: lane.dispatchKey, back: lane.returnKey };
    });
    if (fresh.length) setPulses(current => [...current, ...fresh]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the signature captures every key that matters
  }, [signature, reduced]);

  const remove = (id: number) => setPulses(current => current.filter(pulse => pulse.id !== id));

  if (!geometry) return <svg ref={svgRef} className={styles.wires} width={0} height={0} aria-hidden="true" />;
  return <svg ref={svgRef} className={styles.wires} width={geometry.width} height={geometry.height} viewBox={`0 0 ${geometry.width} ${geometry.height}`} aria-hidden="true">
    <path d={geometry.trunk} className={styles.trunk} />
    {geometry.lanes.map((wires, index) => {
      const lane = lanes[index];
      if (!lane) return null;
      const style = { "--wire": lane.color } as CSSProperties;
      return <g key={index} style={style}>
        <path d={wires.out} className={styles.branch} data-on={(wires.back ? lane.out : lane.out || lane.back) || undefined} />
        {wires.back && <path d={wires.back} className={styles.branch} data-on={lane.back || undefined} />}
      </g>;
    })}
    {pulses.map(pulse => <PulsePath key={pulse.id} pulse={pulse} onDone={remove} />)}
    {geometry.lanes.map((wires, index) => {
      const lane = lanes[index];
      if (!lane) return null;
      const style = { "--wire": lane.color } as CSSProperties;
      return <g key={index} style={style}>
        <circle cx={wires.port[0]} cy={wires.port[1]} r={3.5} className={styles.port} data-on={(wires.back ? lane.out : lane.out || lane.back) || undefined} />
        {wires.backPort && <circle cx={wires.backPort[0]} cy={wires.backPort[1]} r={3.5} className={styles.port} data-on={lane.back || undefined} />}
      </g>;
    })}
  </svg>;
}
