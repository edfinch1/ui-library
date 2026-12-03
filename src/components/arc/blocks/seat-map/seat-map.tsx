"use client";

import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, animate, frame, motion, useMotionValue, useReducedMotion, type Transition } from "motion/react";
import Image from "next/image";
import { Accessibility, Maximize, Minus, Plus, X } from "lucide-react";
import { Button } from "../../button/button";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import { motionTokens } from "../../lib/motion-tokens";
import { seatDefaultSelection, seatEvent, seatTiers, seatVenue, type Seat, type SeatEvent, type SeatTier, type SeatVenue } from "./seat-map-data";
import styles from "./seat-map.module.css";

export type { Seat, SeatAccess, SeatEvent, SeatRowLabel, SeatSection, SeatStatus, SeatTier, SeatVenue } from "./seat-map-data";

export interface SeatMapProps {
  /** The performance: name, venue, preformatted date and an optional thumbnail. */
  event?: SeatEvent;
  /** The hall: stage path, sections, seats with positions, status and tier, and row labels. */
  venue?: SeatVenue;
  /** Price tiers, in the order of the filter. Each seat names one by id. */
  tiers?: SeatTier[];
  /** Most seats one buyer can pick. */
  maxSeats?: number;
  /** Booking fee added per ticket. */
  serviceFee?: number;
  /** ISO currency code for prices. */
  currency?: string;
  /** How long a hold lasts before the seats return to sale. */
  holdMinutes?: number;
  /** Seat ids selected on first render. */
  defaultSelected?: string[];
  /** Heading of the summary panel. */
  title?: string;
  /** Called whenever the selection changes, with the seats in the order they were picked. */
  onSelectionChange?: (seats: Seat[]) => void;
  /** Called by the hold button. Return a promise to show the pending state; a rejection keeps the selection and shows the error. */
  onHold?: (seats: Seat[]) => void | Promise<void>;
  className?: string;
}

type Camera = { x: number; y: number; s: number };
type Bounds = { x0: number; y0: number; x1: number; y1: number };
type Level = "fit" | "mid" | "max";
type Hold = { status: "idle" | "holding" | "held" | "error"; endsAt: number };

const { spring, duration, ease } = motionTokens;
/** The camera travels on one critically damped spring, so a move can be reversed at any point without overshoot. motion: a camera pan and zoom across the whole map is a larger spatial move than a panel, so it runs longer than smooth. */
const cameraSpring: Transition = { ...spring.smooth, visualDuration: .52 };
const PAD = 16;
/** On-screen seat pitch that makes a seat a comfortable touch target. */
const TOUCH_PITCH = 44;
/** Distance between seat centers in map units, matching the demo venue. */
const SEAT_PITCH = 20.5;
const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

function boundsOf(seats: Seat[], margin: number): Bounds {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const seat of seats) { x0 = Math.min(x0, seat.x); y0 = Math.min(y0, seat.y); x1 = Math.max(x1, seat.x); y1 = Math.max(y1, seat.y); }
  return { x0: x0 - margin, y0: y0 - margin, x1: x1 + margin, y1: y1 + margin };
}

function seatName(seat: Seat) {
  return `Row ${seat.row}, seat ${seat.number}`;
}

const pad2 = (value: number) => String(value).padStart(2, "0");

interface SeatMarkProps {
  seat: Seat;
  color: string;
  label: string;
  selected: boolean;
  dimmed: boolean;
  active: boolean;
  tabbable: boolean;
}

/** One seat. Memoized, so a selection repaints two seats instead of the hall. */
const SeatMark = memo(function SeatMark({ seat, color, label, selected, dimmed, active, tabbable }: SeatMarkProps) {
  const wheelchair = seat.access === "wheelchair";
  return (
    <g
      data-seat={seat.id}
      role="checkbox"
      aria-checked={selected}
      aria-disabled={seat.status !== "available" || undefined}
      aria-label={label}
      tabIndex={tabbable ? 0 : -1}
      className={styles.seat}
      data-status={seat.status}
      data-selected={selected || undefined}
      data-dimmed={dimmed || undefined}
      data-active={active || undefined}
      transform={`translate(${seat.x} ${seat.y}) rotate(${seat.rotate})`}
      style={{ "--seat": color } as CSSProperties}
    >
      <rect className={styles.hit} x={-10.25} y={-10.75} width={20.5} height={21.5} />
      <rect className={styles.halo} x={-10} y={-9.75} width={20} height={19.5} rx={6.5} />
      {wheelchair
        ? <rect className={styles.seatBody} x={-7.5} y={-7.5} width={15} height={15} rx={4} />
        : <rect className={styles.seatBody} x={-7} y={-6} width={14} height={12} rx={4} />}
      <g transform={`rotate(${-seat.rotate})`} className={styles.glyphs}>
        {seat.status === "held" && <circle className={styles.heldDot} r={1.9} />}
        {wheelchair && <Accessibility className={styles.wheel} x={-5} y={-5} width={10} height={10} strokeWidth={2.4} aria-hidden="true" />}
        <path className={styles.check} d="M-3.4 .2 L-1.1 2.5 L3.5 -2.3" />
      </g>
    </g>
  );
});

function Swatch({ color, kind = "seat" }: { color?: string; kind?: "seat" | "selected" | "held" | "sold" | "wheelchair" }) {
  return (
    <svg className={styles.swatch} viewBox="-8 -8 16 16" width={16} height={16} aria-hidden="true" data-kind={kind} style={color ? { "--seat": color } as CSSProperties : undefined}>
      {kind === "wheelchair"
        ? <rect x={-7} y={-7} width={14} height={14} rx={4} />
        : <rect x={-7} y={-6} width={14} height={12} rx={4} />}
      {kind === "selected" && <path d="M-3.4 .2 L-1.1 2.5 L3.5 -2.3" />}
      {kind === "held" && <circle r={1.9} />}
      {kind === "wheelchair" && <Accessibility x={-5} y={-5} width={10} height={10} strokeWidth={2.4} />}
    </svg>
  );
}

export function SeatMap({
  event = seatEvent,
  venue = seatVenue,
  tiers = seatTiers,
  maxSeats = 6,
  serviceFee = 4.5,
  currency = "USD",
  holdMinutes = 10,
  defaultSelected = seatDefaultSelection,
  title = "Your seats",
  onSelectionChange,
  onHold,
  className,
}: SeatMapProps) {
  const uid = useId();
  const reduce = !!useReducedMotion();

  const money = useMemo(() => new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }), [currency]);
  const fee = useMemo(() => new Intl.NumberFormat("en-US", { style: "currency", currency }), [currency]);
  const symbol = useMemo(() => new Intl.NumberFormat("en-US", { style: "currency", currency }).formatToParts(0).find(part => part.type === "currency")?.value ?? "", [currency]);
  const tierById = useMemo(() => new Map(tiers.map(tier => [tier.id, tier])), [tiers]);
  const seatById = useMemo(() => new Map(venue.seats.map(seat => [seat.id, seat])), [venue.seats]);
  const sectionName = useMemo(() => new Map(venue.sections.map(section => [section.id, section.name])), [venue.sections]);
  /* The seats plus the stage, which sits above the first row. */
  const content = useMemo(() => {
    const bounds = boundsOf(venue.seats, 30);
    return { ...bounds, y0: Math.min(bounds.y0, venue.stageLabel.y - 44) };
  }, [venue.seats, venue.stageLabel.y]);

  /* Rows by section, in map order, so arrow keys can walk the hall. */
  const layout = useMemo(() => {
    const rows = new Map<string, Seat[]>();
    const order = new Map<string, string[]>();
    for (const seat of venue.seats) {
      const key = `${seat.section}|${seat.row}`;
      if (!rows.has(key)) { rows.set(key, []); order.set(seat.section, [...(order.get(seat.section) ?? []), seat.row]); }
      rows.get(key)!.push(seat);
    }
    rows.forEach(list => list.sort((a, b) => a.number - b.number));
    return { rows, order };
  }, [venue.seats]);

  const [selected, setSelected] = useState<string[]>(() => defaultSelected.filter(id => seatById.get(id)?.status === "available").slice(0, maxSeats));
  const [activeId, setActiveId] = useState<string | null>(() => selected[0] ?? venue.seats.find(seat => seat.status === "available")?.id ?? null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const [focusInside, setFocusInside] = useState(false);
  const [tierFilter, setTierFilter] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [level, setLevel] = useState<Level>("fit");
  const [hold, setHold] = useState<Hold>({ status: "idle", endsAt: 0 });
  const [now, setNow] = useState(0);

  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const selectedSeats = useMemo(() => selected.map(id => seatById.get(id)).filter((seat): seat is Seat => !!seat), [selected, seatById]);
  const locked = hold.status === "holding" || hold.status === "held";

  const onChangeRef = useRef(onSelectionChange);
  useEffect(() => { onChangeRef.current = onSelectionChange; });
  const firstSelection = useRef(true);
  useEffect(() => {
    if (firstSelection.current) { firstSelection.current = false; return; }
    onChangeRef.current?.(selectedSeats);
  }, [selectedSeats]);

  /* ---------- Camera ---------- */
  const viewportRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const cameraRef = useRef<SVGGElement>(null);
  const labelsRef = useRef<SVGGElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const size = useRef({ w: 0, h: 0 });
  const fitRef = useRef<Camera>({ x: 0, y: 0, s: 1 });
  const maxScale = useRef(4);
  const tx = useMotionValue(0);
  const ty = useMotionValue(0);
  const sc = useMotionValue(1);
  const tipSeat = useRef<Seat | null>(null);

  const cameraFor = useCallback((bounds: Bounds, limit = maxScale.current): Camera => {
    const { w, h } = size.current;
    const s = clamp(Math.min((w - PAD * 2) / (bounds.x1 - bounds.x0), (h - PAD * 2) / (bounds.y1 - bounds.y0)), fitRef.current.s, limit);
    return { s, x: w / 2 - ((bounds.x0 + bounds.x1) / 2) * s, y: h / 2 - ((bounds.y0 + bounds.y1) / 2) * s };
  }, []);

  /** Keeps the hall on screen: centered while it fits, edge to edge once it is larger than the view. */
  const constrain = useCallback((camera: Camera): Camera => {
    const { w, h } = size.current;
    const s = clamp(camera.s, fitRef.current.s, maxScale.current);
    const axis = (t: number, view: number, lo: number, hi: number) => {
      const span = (hi - lo) * s;
      if (span <= view - PAD * 2) return (view - span) / 2 - lo * s;
      return clamp(t, view - PAD - hi * s, PAD - lo * s);
    };
    return { s, x: axis(camera.x, w, content.x0, content.x1), y: axis(camera.y, h, content.y0, content.y1) };
  }, [content]);

  const placeTip = useCallback(() => {
    const tip = tipRef.current, seat = tipSeat.current;
    if (!tip || !seat) return;
    const s = sc.get(), x = tx.get() + seat.x * s, y = ty.get() + seat.y * s;
    const below = y < 96;
    const half = tip.offsetWidth / 2;
    const left = clamp(x, half + 8, size.current.w - half - 8);
    const gap = 9 * Math.max(.7, s) + 6;
    tip.style.transform = `translate(${left.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, ${below ? "0%" : "-100%"}) translateY(${below ? gap : -gap}px)`;
    tip.toggleAttribute("data-below", below);
  }, [sc, tx, ty]);

  const levelRef = useRef<Level>("fit");
  const writeCamera = useCallback(() => {
    const group = cameraRef.current;
    if (!group || !size.current.w) return;
    group.setAttribute("transform", `translate(${tx.get().toFixed(2)} ${ty.get().toFixed(2)}) scale(${sc.get().toFixed(4)})`);
    // Labels keep a readable size on screen instead of growing with the hall.
    const labels = labelsRef.current, s = sc.get();
    if (labels) {
      labels.style.setProperty("--label-size", `${(clamp(12 * s, 9, 13) / s).toFixed(2)}px`);
      labels.style.setProperty("--row-size", `${(clamp(9 * s, 7.5, 11) / s).toFixed(2)}px`);
      labels.style.setProperty("--row-opacity", 9 * s < 5.5 ? "0" : "1");
      labels.style.setProperty("--label-opacity", 12 * s < 7 ? "0" : "1");
    }
    placeTip();
    const fit = fitRef.current.s;
    const next: Level = s <= fit * 1.01 ? "fit" : s >= maxScale.current * .99 ? "max" : "mid";
    if (next !== levelRef.current) { levelRef.current = next; setLevel(next); }
  }, [placeTip, sc, tx, ty]);

  useEffect(() => {
    const schedule = () => frame.render(writeCamera);
    const stops = [tx.on("change", schedule), ty.on("change", schedule), sc.on("change", schedule)];
    return () => stops.forEach(stop => stop());
  }, [sc, tx, ty, writeCamera]);

  const jump = useCallback((camera: Camera) => {
    tx.jump(camera.x); ty.jump(camera.y); sc.jump(camera.s);
    writeCamera();
  }, [sc, tx, ty, writeCamera]);

  const fly = useCallback((target: Camera) => {
    const next = constrain(target);
    if (reduce) { jump(next); return; }
    animate(tx, next.x, cameraSpring);
    animate(ty, next.y, cameraSpring);
    animate(sc, next.s, cameraSpring);
  }, [constrain, jump, reduce, sc, tx, ty]);

  const stopCamera = useCallback(() => { tx.stop(); ty.stop(); sc.stop(); }, [sc, tx, ty]);

  const zoomAt = useCallback((factor: number, px: number, py: number, animated: boolean) => {
    const s = sc.get(), x = tx.get(), y = ty.get();
    const nextScale = clamp(s * factor, fitRef.current.s, maxScale.current);
    const wx = (px - x) / s, wy = (py - y) / s;
    const target = { s: nextScale, x: px - wx * nextScale, y: py - wy * nextScale };
    if (animated) fly(target); else jump(constrain(target));
  }, [constrain, fly, jump, sc, tx, ty]);

  /* Measure the viewport: the SVG draws in pixels, and the camera maps map units onto them. */
  useLayoutEffect(() => {
    const node = viewportRef.current, svg = svgRef.current;
    if (!node || !svg) return;
    const measure = () => {
      const w = node.clientWidth, h = node.clientHeight;
      if (!w || !h || (w === size.current.w && h === size.current.h)) return;
      const wasFit = !size.current.w || levelRef.current === "fit";
      size.current = { w, h };
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      fitRef.current = { x: 0, y: 0, s: 0 };
      const fit = cameraFor(content, Infinity);
      fitRef.current = fit;
      maxScale.current = Math.max(fit.s * 4, TOUCH_PITCH / SEAT_PITCH);
      stopCamera();
      jump(wasFit ? fit : constrain({ x: tx.get(), y: ty.get(), s: sc.get() }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [cameraFor, constrain, content, jump, sc, stopCamera, tx, ty]);

  /* ---------- Feedback ---------- */
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const say = useCallback((text: string, visible = true) => {
    setAnnouncement(text);
    if (!visible) return;
    setNotice(current => ({ id: (current?.id ?? 0) + 1, text }));
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 2800);
  }, []);
  useEffect(() => () => clearTimeout(noticeTimer.current), []);

  const describe = useCallback((seat: Seat) => `${seatName(seat)}, ${sectionName.get(seat.section) ?? ""}`, [sectionName]);

  /* ---------- Selection ---------- */
  const toggle = useCallback((id: string) => {
    const seat = seatById.get(id);
    if (!seat) return;
    setActiveId(id);
    if (locked) { say("Release your hold to change seats."); return; }
    if (seat.status === "sold") { say(`${seatName(seat)} is sold.`); return; }
    if (seat.status === "held") { say(`${seatName(seat)} is on hold for another buyer.`); return; }
    if (selectedSet.has(id)) {
      setSelected(list => list.filter(item => item !== id));
      say(`Removed ${describe(seat)}.`, false);
      return;
    }
    if (selected.length >= maxSeats) { say(`You can choose up to ${maxSeats} seats. Remove one to pick another.`); return; }
    setSelected(list => [...list, id]);
    if (hold.status === "error") setHold({ status: "idle", endsAt: 0 });
    const tier = tierById.get(seat.tier);
    say(`Added ${describe(seat)}, ${tier ? money.format(tier.price) : ""}. ${selected.length + 1} of ${maxSeats} seats.`, false);
  }, [describe, hold.status, locked, maxSeats, money, say, seatById, selected.length, selectedSet, tierById]);

  const remove = useCallback((id: string) => {
    const seat = seatById.get(id);
    if (!seat || locked) return;
    setSelected(list => list.filter(item => item !== id));
    say(`Removed ${describe(seat)}.`, false);
  }, [describe, locked, say, seatById]);

  /* ---------- Seat focus and following ---------- */
  const ensureVisible = useCallback((seat: Seat, center = false) => {
    const { w, h } = size.current;
    const s = sc.get(), x = tx.get() + seat.x * s, y = ty.get() + seat.y * s;
    const margin = 48;
    if (!center && x > margin && x < w - margin && y > margin && y < h - margin) return;
    fly({ s, x: w / 2 - seat.x * s, y: h / 2 - seat.y * s });
  }, [fly, sc, tx, ty]);

  const focusSeat = useCallback((id: string) => {
    setActiveId(id);
    const node = svgRef.current?.querySelector<SVGGElement>(`[data-seat="${CSS.escape(id)}"]`);
    node?.focus({ preventScroll: true });
    const seat = seatById.get(id);
    if (seat) ensureVisible(seat);
  }, [ensureVisible, seatById]);

  const neighbour = useCallback((seat: Seat, key: string): Seat | null => {
    const row = layout.rows.get(`${seat.section}|${seat.row}`) ?? [];
    const index = row.findIndex(item => item.id === seat.id);
    const nearest = (list: Seat[]) => list.reduce<Seat | null>((best, item) => {
      const d = Math.hypot(item.x - seat.x, item.y - seat.y);
      return !best || d < Math.hypot(best.x - seat.x, best.y - seat.y) ? item : best;
    }, null);
    if (key === "Home") return row[0] ?? null;
    if (key === "End") return row[row.length - 1] ?? null;
    if (key === "ArrowLeft" || key === "ArrowRight") {
      const step = key === "ArrowLeft" ? -1 : 1;
      if (row[index + step]) return row[index + step];
      const across = venue.seats.filter(item => item.section !== seat.section && item.row === seat.row && (item.x - seat.x) * step > 0 && Math.hypot(item.x - seat.x, item.y - seat.y) < 140);
      return nearest(across);
    }
    const rows = layout.order.get(seat.section) ?? [];
    const rowIndex = rows.indexOf(seat.row);
    const step = key === "ArrowUp" ? -1 : 1;
    const nextRow = rows[rowIndex + step];
    if (nextRow) return nearest(layout.rows.get(`${seat.section}|${nextRow}`) ?? []);
    const beyond = venue.seats.filter(item => item.section !== seat.section && (item.y - seat.y) * step > 12 && Math.abs(item.x - seat.x) < 160);
    return nearest(beyond);
  }, [layout, venue.seats]);

  const zoomCenter = useCallback((factor: number) => {
    zoomAt(factor, size.current.w / 2, size.current.h / 2, true);
  }, [zoomAt]);

  const fitAll = useCallback(() => fly(fitRef.current), [fly]);

  const onMapKeyDown = (keyEvent: KeyboardEvent<SVGSVGElement>) => {
    setKeyboard(true);
    const current = activeId ? seatById.get(activeId) : null;
    const key = keyEvent.key;
    if (key === "+" || key === "=") { keyEvent.preventDefault(); zoomCenter(1.5); return; }
    if (key === "-" || key === "_") { keyEvent.preventDefault(); zoomCenter(1 / 1.5); return; }
    if (key === "0") { keyEvent.preventDefault(); fitAll(); return; }
    if (!current) return;
    if (key === "Enter" || key === " ") { keyEvent.preventDefault(); toggle(current.id); return; }
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(key)) {
      keyEvent.preventDefault();
      const next = neighbour(current, key);
      if (next) focusSeat(next.id);
    }
  };

  /* ---------- Pointer: tap, drag to pan, pinch to zoom ---------- */
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; start: Camera; origin: { x: number; y: number }; distance: number; mid: { x: number; y: number }; type: string }>({ moved: false, start: { x: 0, y: 0, s: 1 }, origin: { x: 0, y: 0 }, distance: 0, mid: { x: 0, y: 0 }, type: "mouse" });
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);

  const local = (clientX: number, clientY: number) => {
    const rect = viewportRef.current!.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  const beginGesture = () => {
    const list = [...pointers.current.values()];
    const g = gesture.current;
    g.start = { x: tx.get(), y: ty.get(), s: sc.get() };
    if (list.length >= 2) {
      g.distance = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
      g.mid = { x: (list[0].x + list[1].x) / 2, y: (list[0].y + list[1].y) / 2 };
    } else if (list.length === 1) g.origin = list[0];
  };

  const onPointerDown = (pointerEvent: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerEvent.button !== 0 || (pointerEvent.target as Element).closest("button")) return;
    setKeyboard(false);
    stopCamera();
    pointers.current.set(pointerEvent.pointerId, local(pointerEvent.clientX, pointerEvent.clientY));
    gesture.current.type = pointerEvent.pointerType;
    if (pointers.current.size === 1) gesture.current.moved = false;
    beginGesture();
  };

  const onPointerMove = (pointerEvent: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(pointerEvent.pointerId)) return;
    pointers.current.set(pointerEvent.pointerId, local(pointerEvent.clientX, pointerEvent.clientY));
    const list = [...pointers.current.values()];
    const g = gesture.current;
    if (list.length >= 2) {
      const distance = Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y);
      const mid = { x: (list[0].x + list[1].x) / 2, y: (list[0].y + list[1].y) / 2 };
      const s = clamp(g.start.s * (distance / Math.max(1, g.distance)), fitRef.current.s, maxScale.current);
      const wx = (g.mid.x - g.start.x) / g.start.s, wy = (g.mid.y - g.start.y) / g.start.s;
      g.moved = true;
      jump(constrain({ s, x: mid.x - wx * s, y: mid.y - wy * s }));
      return;
    }
    const dx = list[0].x - g.origin.x, dy = list[0].y - g.origin.y;
    if (!g.moved && Math.hypot(dx, dy) < 5) return;
    if (!g.moved) {
      g.moved = true;
      viewportRef.current?.setPointerCapture(pointerEvent.pointerId);
      setDragging(true);
      setHoverId(null);
    }
    jump(constrain({ s: g.start.s, x: g.start.x + dx, y: g.start.y + dy }));
  };

  const onPointerUp = (pointerEvent: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(pointerEvent.pointerId)) return;
    if (gesture.current.moved) suppressClick.current = true;
    if (pointers.current.size > 0) beginGesture();
    else setDragging(false);
  };

  const onMapClick = (clickEvent: ReactMouseEvent<SVGSVGElement>) => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    const target = (clickEvent.target as Element).closest<SVGGElement>("[data-seat]");
    const id = target?.dataset.seat;
    if (!id) return;
    const seat = seatById.get(id)!;
    // On touch, a tap on a hall too small to hit accurately zooms to that spot first.
    const s = sc.get();
    if (gesture.current.type === "touch" && clickEvent.detail > 0 && s * SEAT_PITCH < TOUCH_PITCH - 8) {
      const target = Math.min(maxScale.current, TOUCH_PITCH / SEAT_PITCH);
      const { w, h } = size.current;
      fly({ s: target, x: w / 2 - seat.x * target, y: h / 2 - seat.y * target });
      setActiveId(id);
      setAnnouncement("Zoomed in. Tap a seat to choose it.");
      return;
    }
    toggle(id);
  };

  /* Plain scrolling keeps moving the page; pinch or a modifier zooms the map. */
  const hintAt = useRef(0);
  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const onWheel = (wheel: WheelEvent) => {
      if (!(wheel.ctrlKey || wheel.metaKey)) {
        const stamp = performance.now();
        if (stamp - hintAt.current > 3200) { hintAt.current = stamp; say("Pinch, or hold Ctrl or ⌘ while scrolling, to zoom.", true); }
        return;
      }
      wheel.preventDefault();
      stopCamera();
      const rect = node.getBoundingClientRect();
      zoomAt(Math.exp(-wheel.deltaY * .012), wheel.clientX - rect.left, wheel.clientY - rect.top, false);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [say, stopCamera, zoomAt]);

  /* ---------- Tier filter flies to where those seats are ---------- */
  const chooseTier = (id: string) => {
    const next = tierFilter === id ? null : id;
    setTierFilter(next);
    if (!next) { fitAll(); return; }
    const seats = venue.seats.filter(seat => seat.tier === next);
    if (seats.length) fly(cameraFor(boundsOf(seats, 26), fitRef.current.s * 2));
    const tier = tierById.get(next);
    const left = seats.filter(seat => seat.status === "available" && !selectedSet.has(seat.id)).length;
    setAnnouncement(`${tier?.name ?? ""} highlighted, ${left} seats available.`);
  };

  const seatsBySection = useMemo(() => {
    const map = new Map<string, Seat[]>();
    for (const seat of venue.seats) map.set(seat.section, [...(map.get(seat.section) ?? []), seat]);
    return map;
  }, [venue.seats]);

  const availableByTier = useMemo(() => {
    const counts = new Map<string, number>();
    for (const seat of venue.seats) if (seat.status === "available" && !selectedSet.has(seat.id)) counts.set(seat.tier, (counts.get(seat.tier) ?? 0) + 1);
    return counts;
  }, [selectedSet, venue.seats]);

  /* ---------- Tooltip ---------- */
  const tipId = hoverId ?? (keyboard && focusInside ? activeId : null);
  const tip = tipId ? seatById.get(tipId) ?? null : null;
  const [shownTip, setShownTip] = useState<Seat | null>(null);
  if (tip && tip !== shownTip) setShownTip(tip);
  useLayoutEffect(() => {
    if (!shownTip) return;
    tipSeat.current = shownTip;
    placeTip();
  }, [placeTip, shownTip]);

  /* ---------- Totals and hold ---------- */
  const subtotal = selectedSeats.reduce((sum, seat) => sum + (tierById.get(seat.tier)?.price ?? 0), 0);
  const fees = selectedSeats.length * serviceFee;
  const total = subtotal + fees;
  const together = selectedSeats.length < 2 || (() => {
    const first = selectedSeats[0];
    if (!selectedSeats.every(seat => seat.section === first.section && seat.row === first.row)) return false;
    const numbers = selectedSeats.map(seat => seat.number).sort((a, b) => a - b);
    return numbers[numbers.length - 1] - numbers[0] === numbers.length - 1;
  })();

  useEffect(() => {
    if (hold.status !== "held") return;
    const tick = () => {
      const stamp = Date.now();
      setNow(stamp);
      if (stamp >= hold.endsAt) {
        setHold({ status: "idle", endsAt: 0 });
        setAnnouncement("Your hold expired. The seats are back on sale.");
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [hold]);

  const remaining = Math.max(0, Math.ceil((hold.endsAt - now) / 1000));
  const countdown = `${Math.floor(remaining / 60)}:${pad2(remaining % 60)}`;

  const onHoldClick = async () => {
    if (!selectedSeats.length || locked) return;
    setHold({ status: "holding", endsAt: 0 });
    try {
      await (onHold ? onHold(selectedSeats) : wait(900));
      const endsAt = Date.now() + holdMinutes * 60_000;
      setNow(Date.now());
      setHold({ status: "held", endsAt });
      setAnnouncement(`${selectedSeats.length} ${selectedSeats.length === 1 ? "seat" : "seats"} held for ${holdMinutes} minutes.`);
    } catch {
      setHold({ status: "error", endsAt: 0 });
      setAnnouncement("Those seats could not be held. Try again.");
    }
  };

  const release = () => {
    setHold({ status: "idle", endsAt: 0 });
    setAnnouncement("Hold released. You can change your seats.");
  };

  const buttonLabel = hold.status === "held" ? "Seats held"
    : hold.status === "error" ? "Try again"
      : selectedSeats.length === 0 ? "Choose seats"
        : `Hold ${selectedSeats.length} ${selectedSeats.length === 1 ? "seat" : "seats"}`;

  const labelFor = useCallback((seat: Seat) => {
    const tier = tierById.get(seat.tier);
    const status = seat.status === "sold" ? "Sold" : seat.status === "held" ? "On hold for another buyer" : `${tier?.name ?? ""}, ${tier ? money.format(tier.price) : ""}`;
    return `${seatName(seat)}, ${sectionName.get(seat.section) ?? ""}. ${status}${seat.note ? `. ${seat.note}` : ""}`;
  }, [money, sectionName, tierById]);
  const labels = useMemo(() => new Map(venue.seats.map(seat => [seat.id, labelFor(seat)])), [labelFor, venue.seats]);

  const itemTransition: Transition = reduce ? { duration: 0 } : spring.smooth;
  const exitTransition: Transition = reduce ? { duration: 0 } : { duration: duration.exit, ease: [...ease.exit] as [number, number, number, number] };
  const titleId = `${uid}-title`;
  const hintId = `${uid}-hint`;

  return (
    <section className={cx(styles.root, className)} aria-labelledby={`${uid}-event`}>
      <header className={styles.header}>
        {event.image && <Image className={styles.thumb} src={event.image.src} alt={event.image.alt} width={88} height={88} sizes="44px" />}
        <div className={styles.headText}>
          <h2 id={`${uid}-event`} className={styles.eventName}>{event.name}</h2>
          <p className={styles.eventMeta}><span>{event.date}</span><span aria-hidden="true" className={styles.dot} /><span>{event.venue}</span></p>
        </div>
      </header>

      <div className={styles.body}>
        <div className={styles.mapColumn}>
          <div className={styles.tiers} role="group" aria-label="Highlight a price">
            {tiers.map(tier => (
              <button key={tier.id} type="button" className={styles.tier} aria-pressed={tierFilter === tier.id} onClick={() => chooseTier(tier.id)} style={{ "--seat": tier.color } as CSSProperties}>
                <Swatch color={tier.color} />
                <span className={styles.tierName}>{tier.name}</span>
                <span className={styles.tierPrice}>{money.format(tier.price)}</span>
                <span className={styles.tierLeft}>{availableByTier.get(tier.id) ?? 0} left</span>
              </button>
            ))}
          </div>

          <div
            ref={viewportRef}
            className={styles.viewport}
            data-level={level}
            data-dragging={dragging || undefined}
            data-filtered={tierFilter ? "" : undefined}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => { if (!dragging) setHoverId(null); }}
          >
            <svg
              ref={svgRef}
              className={styles.svg}
              viewBox={`0 0 ${venue.width} ${venue.height}`}
              role="group"
              aria-label={`Seat map, ${event.venue}`}
              aria-describedby={hintId}
              data-keyboard={keyboard || undefined}
              onKeyDown={onMapKeyDown}
              onClick={onMapClick}
              onFocus={() => setFocusInside(true)}
              onBlur={blurEvent => { if (!blurEvent.currentTarget.contains(blurEvent.relatedTarget as Node | null)) setFocusInside(false); }}
              onPointerOver={overEvent => {
                if (overEvent.pointerType !== "mouse" || dragging) return;
                const id = (overEvent.target as Element).closest<SVGGElement>("[data-seat]")?.dataset.seat ?? null;
                setHoverId(id);
              }}
            >
              <g ref={cameraRef}>
                <path className={styles.stage} d={venue.stage} />
                <g ref={labelsRef} aria-hidden="true">
                  <text className={styles.stageLabel} x={venue.stageLabel.x} y={venue.stageLabel.y} textAnchor="middle" dominantBaseline="middle">Stage</text>
                  {venue.sections.map(section => (
                    <text key={`label-${section.id}`} className={styles.sectionLabel} x={section.labelX} y={section.labelY} textAnchor="middle" dominantBaseline="middle">{section.name}</text>
                  ))}
                  {venue.rows.map(row => (
                    <text key={row.id} className={styles.rowLabel} x={row.x} y={row.y} textAnchor="middle" dominantBaseline="middle">{row.row}</text>
                  ))}
                </g>
                {venue.sections.map(section => (
                  <g key={section.id} role="group" aria-label={section.name}>
                    {(seatsBySection.get(section.id) ?? []).map(seat => (
                      <SeatMark
                        key={seat.id}
                        seat={seat}
                        color={tierById.get(seat.tier)?.color ?? "var(--text-muted)"}
                        label={labels.get(seat.id) ?? ""}
                        selected={selectedSet.has(seat.id)}
                        dimmed={!!tierFilter && seat.tier !== tierFilter}
                        active={activeId === seat.id}
                        tabbable={activeId === seat.id}
                      />
                    ))}
                  </g>
                ))}
              </g>
            </svg>

            <div ref={tipRef} className={styles.tip} data-open={tip ? "" : undefined} aria-hidden="true">
              {shownTip && (() => {
                const tier = tierById.get(shownTip.tier);
                const picked = selectedSet.has(shownTip.id);
                return <>
                  <span className={styles.tipTitle}>{seatName(shownTip)}</span>
                  <span className={styles.tipMeta}>{sectionName.get(shownTip.section)}{tier && !sectionName.get(shownTip.section)?.includes(tier.name) ? `, ${tier.name}` : ""}</span>
                  <span className={styles.tipPrice} data-status={shownTip.status}>
                    {shownTip.status === "sold" ? "Sold" : shownTip.status === "held" ? "On hold" : picked ? `Selected, ${tier ? money.format(tier.price) : ""}` : tier ? money.format(tier.price) : ""}
                  </span>
                  {shownTip.note && <span className={styles.tipNote}>{shownTip.note}</span>}
                </>;
              })()}
            </div>

            <AnimatePresence>
              {notice && (
                <motion.p
                  key={notice.id}
                  className={styles.notice}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6, transition: exitTransition }}
                  transition={reduce ? { duration: 0 } : spring.smooth}
                >
                  {notice.text}
                </motion.p>
              )}
            </AnimatePresence>

            <div className={styles.zoom} role="group" aria-label="Zoom">
              <button type="button" className={styles.zoomButton} aria-label="Zoom in" disabled={level === "max"} onClick={() => zoomCenter(1.6)}><Plus size={16} strokeWidth={1.75} aria-hidden="true" /></button>
              <button type="button" className={styles.zoomButton} aria-label="Zoom out" disabled={level === "fit"} onClick={() => zoomCenter(1 / 1.6)}><Minus size={16} strokeWidth={1.75} aria-hidden="true" /></button>
              <button type="button" className={styles.zoomButton} aria-label="Show the whole hall" disabled={level === "fit"} onClick={() => { setTierFilter(null); fitAll(); }}><Maximize size={15} strokeWidth={1.75} aria-hidden="true" /></button>
            </div>
          </div>

          <ul className={styles.legend} aria-label="Seat key">
            <li><Swatch kind="selected" />Selected</li>
            <li><Swatch kind="held" />On hold</li>
            <li><Swatch kind="sold" />Sold</li>
            <li><Swatch kind="wheelchair" color="var(--text-secondary)" />Wheelchair space</li>
          </ul>
          <p id={hintId} className={styles.srOnly}>Use the arrow keys to move between seats, Home and End for the ends of a row, Enter or Space to choose a seat, plus and minus to zoom, and 0 to show the whole hall.</p>
        </div>

        <aside className={styles.summary} aria-labelledby={titleId}>
          <div className={styles.summaryHead}>
            <h3 id={titleId} className={styles.summaryTitle}>{title}</h3>
            <span className={styles.count} data-full={selectedSeats.length >= maxSeats || undefined}>{selectedSeats.length} of {maxSeats}</span>
          </div>

          <div className={styles.listArea}>
            <AnimatePresence initial={false}>
              {selectedSeats.length === 0 && (
                <motion.p key="empty" className={styles.empty} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : duration.instant } }} transition={reduce ? { duration: 0 } : { duration: duration.standard, ease: [...ease.enter] as [number, number, number, number] }}>
                  Pick seats on the map. Tap a price above to see where it sits.
                </motion.p>
              )}
            </AnimatePresence>
            <ul className={styles.list}>
              <AnimatePresence initial={false}>
                {selectedSeats.map(seat => {
                  const tier = tierById.get(seat.tier);
                  return (
                    <motion.li
                      key={seat.id}
                      className={styles.itemWrap}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0, transition: exitTransition }}
                      transition={itemTransition}
                    >
                      <div className={styles.item}>
                        <button type="button" className={styles.itemMain} onClick={() => { const found = seatById.get(seat.id); if (found) { setActiveId(found.id); ensureVisible(found, true); } }} aria-label={`Show ${seatName(seat)}, ${sectionName.get(seat.section)} on the map`}>
                          <Swatch color={tier?.color} />
                          <span className={styles.itemText}>
                            <span className={styles.itemName}>{seatName(seat)}</span>
                            <span className={styles.itemMeta}>{sectionName.get(seat.section)}{seat.access === "wheelchair" ? ", wheelchair space" : ""}</span>
                          </span>
                          <span className={styles.itemPrice}>{tier ? money.format(tier.price) : ""}</span>
                        </button>
                        <button type="button" className={styles.remove} aria-label={`Remove ${seatName(seat)}, ${sectionName.get(seat.section)}`} disabled={locked} onClick={() => remove(seat.id)}>
                          <X size={16} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      </div>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
            <AnimatePresence initial={false}>
              {!together && (
                <motion.p key="apart" className={styles.apart} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0, transition: exitTransition }} transition={itemTransition}>
                  <span className={styles.apartInner}>These seats are not all together.</span>
                </motion.p>
              )}
            </AnimatePresence>
          </div>

          <dl className={styles.totals}>
            <div className={styles.totalRow}>
              <dt>Tickets</dt>
              <dd><AnimatedCounter value={subtotal} prefix={symbol} decimals={2} /></dd>
            </div>
            <div className={styles.totalRow}>
              <dt>Service fee</dt>
              <dd><AnimatedCounter value={fees} prefix={symbol} decimals={2} /></dd>
            </div>
            <div className={cx(styles.totalRow, styles.grand)}>
              <dt>Total</dt>
              <dd><AnimatedCounter value={total} prefix={symbol} decimals={2} /></dd>
            </div>
          </dl>

          <div className={styles.actions}>
            <Button className={styles.holdButton} variant="primary" loading={hold.status === "holding"} disabled={selectedSeats.length === 0 || hold.status === "held"} onClick={onHoldClick}>
              {buttonLabel}
            </Button>
            <div className={styles.status}>
              {/* The note under the button cross-fades in place when the hold changes, instead of swapping in one frame. */}
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div
                  key={hold.status === "held" ? "held" : hold.status === "error" ? "error" : "idle"}
                  className={styles.statusInner}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, transition: reduce ? { duration: 0 } : { duration: duration.instant, ease: [...ease.standard] as [number, number, number, number] } }}
                  transition={reduce ? { duration: 0 } : { duration: duration.standard, ease: [...ease.enter] as [number, number, number, number] }}
                >
                  {hold.status === "held" ? (
                    <>
                      <span>Held for <span className={styles.timer}>{countdown}</span>. Checkout is simulated.</span>
                      <button type="button" className={styles.link} onClick={release}>Release</button>
                    </>
                  ) : hold.status === "error" ? (
                    <span className={styles.error}>Those seats could not be held. Try again.</span>
                  ) : (
                    <span className={styles.statusQuiet}>{fee.format(serviceFee)} service fee per ticket</span>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </aside>
      </div>

      <p className={styles.srOnly} role="status" aria-live="polite">{announcement}</p>
    </section>
  );
}

export default SeatMap;
