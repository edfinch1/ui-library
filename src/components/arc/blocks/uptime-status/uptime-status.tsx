"use client";

import { memo, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { AnimatePresence, LayoutGroup, animate, motion, useIsPresent, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue, type Transition } from "motion/react";
import { Activity, ChevronDown, TriangleAlert } from "lucide-react";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import { Avatar } from "../../avatar/avatar";
import { Badge } from "../../badge/badge";
import { Button } from "../../button/button";
import { motionTokens } from "../../lib/motion-tokens";
import {
  BAR_HEIGHT, CHART, DAYS, DIP, INCIDENTS, PLOT_H, POINTS, SERVICES, STATUS_LABEL, TODAY, X_TICKS,
  dayUptime, daysFor, geometry, longDate, mix, niceScale, plotX, seriesFor, shortDate, simulatedIncident, stampAt, timeAt, uptimeOf,
  type Day, type DayStatus, type Incident, type Phase, type Service, type ServiceId,
} from "./uptime-data";
import styles from "./uptime-status.module.css";

const { spring, duration, ease } = motionTokens;
const enterEase = [...ease.enter] as [number, number, number, number];
const standardEase = [...ease.standard] as [number, number, number, number];
/** The day tooltip trails the pointer by a short, critically damped beat and retargets on every move. */
const follow = { visualDuration: spring.snappy.visualDuration, bounce: spring.snappy.bounce };
const TIP_W = 256;
const count = new Intl.NumberFormat("en-US");
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");
const nameOf = (id: ServiceId) => SERVICES.find(service => service.id === id)?.name ?? id;
const minutes = (value: number) => `${value} minute${value === 1 ? "" : "s"}`;

function go(value: MotionValue<number>, to: number, transition: Transition, reduce: boolean) {
  if (reduce) value.jump(to);
  else if (value.get() !== to || value.isAnimating()) animate(value, to, transition);
}

/** Measured content width. ResizeObserver reports once on observe, so the first measure needs no effect-time state. */
function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => { const next = Math.round(entry.contentRect.width); if (next) setWidth(next); });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

/** Outgoing copies are hidden from assistive tech while they leave. The ref lets popLayout measure the leaving copy. */
function Phrase({ children, reduce, ref }: { children: ReactNode; reduce: boolean; ref?: Ref<HTMLSpanElement> }) {
  const present = useIsPresent();
  return <motion.span ref={ref} className={styles.swapText} aria-hidden={present ? undefined : true}
    initial={reduce ? { opacity: 0 } : { opacity: 0, y: "0.3em" }} animate={{ opacity: 1, y: "0em" }}
    exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: "-0.25em", transition: { duration: duration.fast, ease: standardEase } }}
    transition={reduce ? { duration: 0 } : { duration: duration.standard, ease: enterEase }}>{children}</motion.span>;
}

/** Changing copy rises in while the old line lifts away out of flow. */
function Swap({ text, className }: { text: string; className?: string }) {
  const reduce = !!useReducedMotion();
  return <span className={cx(styles.swap, className)}><AnimatePresence mode="popLayout" initial={false}><Phrase key={text} reduce={reduce}>{text}</Phrase></AnimatePresence></span>;
}

/** Severity as a small bar that dips like the day bars, so the legend, list and tooltip share one shape. */
function StatusMark({ status }: { status: DayStatus }) {
  const height = Math.round(14 * DIP[status]);
  return <svg className={styles.mark} data-status={status} width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><rect x="0" y={14 - height} width="8" height={height} rx="1.5" /></svg>;
}

/** A check whose two strokes travel into an exclamation mark: the short stroke shrinks to the dot, the long one stands up. */
const GLYPH = { ok: [[6.1, 10.3, 8.8, 13], [8.8, 13, 14, 7.4]], warn: [[10, 14.1, 10, 14.1], [10, 5.8, 10, 10.9]] };
function StatusGlyph({ degraded }: { degraded: boolean }) {
  const reduce = useReducedMotion();
  const lines = degraded ? GLYPH.warn : GLYPH.ok;
  return <svg className={styles.glyph} viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r="10" />
    {lines.map(([x1, y1, x2, y2], index) => <motion.line key={index} initial={false} animate={{ x1, y1, x2, y2 }} transition={reduce ? { duration: 0 } : { ...spring.morph, delay: index * .04 }} />)}
  </svg>;
}

export function UptimeStatus() {
  const titleId = useId();
  const [phase, setPhase] = useState<Phase>("operational");
  const [selected, setSelected] = useState<ServiceId>("api");
  const [open, setOpen] = useState<string[]>(["api-errors"]);
  const [announcement, setAnnouncement] = useState("");
  const incidents = useMemo(() => { const simulated = simulatedIncident(phase); return simulated ? [simulated, ...INCIDENTS] : INCIDENTS; }, [phase]);
  const service = SERVICES.find(item => item.id === selected) ?? SERVICES[0];
  const degraded = phase === "degraded";

  function advance() {
    if (phase === "operational") {
      setPhase("degraded"); setSelected("webhooks");
      setOpen(ids => ["sim-webhooks", ...ids.filter(id => id !== "sim-webhooks")]);
      setAnnouncement("Incident started. Webhooks is degraded.");
    } else if (phase === "degraded") {
      setPhase("recovered");
      setAnnouncement("Incident resolved. All systems operational.");
    } else {
      setPhase("operational");
      setOpen(ids => ids.filter(id => id !== "sim-webhooks"));
      setAnnouncement("Reset. The incident was removed.");
    }
  }
  const toggle = (id: string) => setOpen(ids => ids.includes(id) ? ids.filter(item => item !== id) : [...ids, id]);

  const detail = phase === "degraded" ? "Webhook deliveries slowed at 13:58 UTC" : phase === "recovered" ? "Webhooks recovered at 14:51 UTC" : "Updated Sep 22 at 14:32 UTC";
  return <section className={styles.root} aria-labelledby={titleId}>
    <header className={styles.status} data-state={degraded ? "degraded" : "operational"}>
      <StatusGlyph degraded={degraded} />
      <div className={styles.statusText}>
        <h2 id={titleId} className={styles.title}><Swap text={degraded ? "Degraded performance" : "All systems operational"} /></h2>
        <p className={styles.statusDetail}><span>Halden status</span><span aria-hidden="true">·</span><Swap text={detail} /></p>
      </div>
      <Button variant="secondary" size="sm" onClick={advance}>{phase === "operational" ? "Simulate incident" : phase === "degraded" ? "Simulate resolution" : "Reset demo"}</Button>
    </header>
    <UptimePanel incidents={incidents} selected={selected} onSelect={setSelected} />
    <div className={styles.lower}>
      <LatencyPanel service={service} phase={phase} />
      <IncidentPanel incidents={incidents} open={open} onToggle={toggle} />
    </div>
    <p className={styles.srOnly} role="status" aria-live="polite">{announcement}</p>
  </section>;
}

type Tip = { service: ServiceId; day: number; width: number };

function UptimePanel({ incidents, selected, onSelect }: { incidents: Incident[]; selected: ServiceId; onSelect: (id: ServiceId) => void }) {
  const reduce = !!useReducedMotion();
  const groupId = useId(), headId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [live, setLive] = useState("");
  const tipX = useMotionValue(0), tipY = useMotionValue(0);
  const springX = useSpring(tipX, follow), springY = useSpring(tipY, follow);
  const rows = useMemo(() => SERVICES.map(service => {
    const days = daysFor(service.id, incidents);
    return { service, days, uptime: uptimeOf(days), ongoing: incidents.some(incident => incident.ongoing && incident.services.includes(service.id)) };
  }), [incidents]);

  function inspect(row: (typeof rows)[number], day: number, strip: HTMLElement, center: number, keyboard: boolean) {
    const panel = panelRef.current;
    if (!panel) return;
    const outer = panel.getBoundingClientRect(), rect = strip.getBoundingClientRect();
    const width = Math.min(TIP_W, outer.width - 16);
    const x = Math.round(clamp(rect.left - outer.left + center - width / 2, 8, outer.width - width - 8)), y = Math.round(rect.top - outer.top - 8);
    tipX.set(x); tipY.set(y);
    // A tooltip that appears starts over its bar; only later moves glide.
    if (!tip) { springX.jump(x); springY.jump(y); }
    setTip({ service: row.service.id, day, width });
    if (keyboard) setLive(describe(row.days[day], day));
  }

  const active = tip ? rows.find(row => row.service.id === tip.service) : undefined;
  const day = active && tip ? active.days[tip.day] : undefined;
  return <section ref={panelRef} className={styles.panel} aria-labelledby={headId}>
    <div className={styles.panelHead}>
      <div>
        <h3 id={headId}>Uptime</h3>
        <p>Last 90 days · select a service to chart it</p>
      </div>
      <ul className={styles.legend} aria-label="Legend">
        {(["operational", "degraded", "outage"] as const).map(status => <li key={status}><StatusMark status={status} />{STATUS_LABEL[status]}</li>)}
      </ul>
    </div>
    <LayoutGroup id={groupId}>
      <div className={styles.rows}>
        {rows.map(row => <ServiceRow key={row.service.id} {...row} selected={row.service.id === selected} hover={tip?.service === row.service.id ? tip.day : null} reduce={reduce}
          onSelect={() => onSelect(row.service.id)} onInspect={(index, strip, center, keyboard) => inspect(row, index, strip, center, keyboard)} onLeave={() => setTip(null)} />)}
      </div>
    </LayoutGroup>
    <div className={styles.axis} aria-hidden="true"><span>{shortDate(0)}</span><span>Today</span></div>
    <AnimatePresence>
      {tip && active && day && <motion.div key="tip" className={styles.tip} aria-hidden="true" style={{ x: reduce ? tipX : springX, y: reduce ? tipY : springY, width: tip.width }}
        initial={{ opacity: 0, scale: .97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: .98, transition: { duration: duration.instant, ease: standardEase } }}
        transition={reduce ? { duration: 0 } : { duration: duration.fast, ease: enterEase }}>
        <div className={styles.tipHead}><span>{active.service.name} · {longDate(tip.day)}</span><span className={styles.num}>{dayUptime(day).toFixed(2)}%</span></div>
        <div className={styles.tipStatus}><StatusMark status={day.status} />{STATUS_LABEL[day.status]}</div>
        {day.incidents.length ? <ul className={styles.tipList}>{day.incidents.map(incident => <li key={incident.id}><span>{incident.title}</span><span className={styles.num}>{incident.minutes} min</span></li>)}</ul>
          : <p className={styles.tipEmpty}>No incidents recorded</p>}
      </motion.div>}
    </AnimatePresence>
    <p className={styles.srOnly} aria-live="polite">{live}</p>
  </section>;
}

function describe(day: Day, index: number) {
  const incidents = day.incidents.map(incident => `${incident.title}, ${minutes(incident.minutes)}`).join(". ");
  return `${longDate(index)}: ${STATUS_LABEL[day.status]}, ${dayUptime(day).toFixed(2)}% uptime. ${incidents || "No incidents recorded."}`;
}

function barLayout(width: number) {
  const gap = width < 420 ? 1 : 2, pitch = (width + gap) / DAYS;
  return Array.from({ length: DAYS }, (_, index) => { const x = Math.round(index * pitch); return { x, w: Math.max(1, Math.round((index + 1) * pitch - gap) - x) }; });
}

type Bar = { x: number; w: number };
/** Bars sit in a flipped group, so a bad day dips from the top by animating height alone. Memoized so hovering never re-renders all 90. */
const Bars = memo(function Bars({ days, bars, radius, reduce }: { days: Day[]; bars: Bar[]; radius: number; reduce: boolean }) {
  return <g className={styles.bars}>
    {days.map((day, index) => <motion.rect key={index} className={styles.bar} data-status={day.status} x={bars[index].x} y={0} width={bars[index].w} rx={radius}
      initial={false} animate={{ height: Math.round(BAR_HEIGHT * DIP[day.status]) }} transition={reduce ? { duration: 0 } : spring.morph} />)}
  </g>;
});

type RowProps = { service: Service; days: Day[]; uptime: number; ongoing: boolean; selected: boolean; hover: number | null; reduce: boolean; onSelect: () => void; onInspect: (day: number, strip: HTMLElement, center: number, keyboard: boolean) => void; onLeave: () => void };

function ServiceRow({ service, days, uptime, ongoing, selected, hover, reduce, onSelect, onInspect, onLeave }: RowProps) {
  const summaryId = useId();
  const [stripRef, width] = useWidth<HTMLDivElement>(640);
  const bars = useMemo(() => barLayout(width), [width]);
  const radius = width / DAYS > 4 ? 1.5 : .75;
  const bad = days.flatMap((day, index) => day.incidents.length ? [`${shortDate(index)} ${STATUS_LABEL[day.status].toLowerCase()}, ${minutes(day.minutes)}`] : []);
  const summary = `${uptime.toFixed(2)}% uptime. ${bad.length ? `Incidents: ${bad.join("; ")}.` : "No incidents."} Use the arrow keys to inspect each day.`;

  function inspect(day: number, keyboard: boolean) {
    const strip = stripRef.current;
    if (!strip) return;
    const scale = strip.getBoundingClientRect().width / width;
    onInspect(day, strip, (bars[day].x + bars[day].w / 2) * scale, keyboard);
  }
  const dayAt = (clientX: number, strip: HTMLElement) => { const rect = strip.getBoundingClientRect(); return clamp(Math.floor((clientX - rect.left) / rect.width * DAYS), 0, TODAY); };
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = hover ?? TODAY;
    const moves: Record<string, number> = { ArrowLeft: current - 1, ArrowRight: current + 1, PageUp: current - 7, PageDown: current + 7, Home: 0, End: TODAY };
    if (event.key === "Escape") return onLeave();
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); return onSelect(); }
    if (!(event.key in moves)) return;
    event.preventDefault();
    inspect(clamp(moves[event.key], 0, TODAY), true);
  }

  const lit = hover === null ? null : days[hover];
  return <div className={styles.row} data-selected={selected || undefined}>
    {selected && <motion.span layoutId="service-highlight" className={styles.rowHighlight} transition={reduce ? { duration: 0 } : spring.morph} aria-hidden="true" />}
    <button type="button" className={styles.rowHead} aria-pressed={selected} onClick={onSelect}>
      <span className={styles.rowName}>{service.name}<span className={styles.rowDetail}>{service.detail}</span></span>
      {ongoing ? <Badge size="sm" tone="warning" icon={<TriangleAlert size={12} strokeWidth={2} />}>Degraded</Badge> : <span className={styles.srOnly}>Operational</span>}
      <span className={styles.rowUptime}><span className={styles.num}><AnimatedCounter value={uptime} decimals={2} suffix="%" /></span><span className={styles.rowUptimeLabel}>uptime</span></span>
    </button>
    <div ref={stripRef} className={styles.strip} tabIndex={0} role="group" aria-label={`${service.name}, daily status for the last 90 days`} aria-describedby={summaryId} data-active={lit ? "" : undefined}
      onPointerMove={event => inspect(dayAt(event.clientX, event.currentTarget), false)} onPointerDown={event => inspect(dayAt(event.clientX, event.currentTarget), false)}
      onPointerLeave={onLeave} onBlur={onLeave} onClick={onSelect} onKeyDown={onKeyDown}
      onFocus={event => { if (event.currentTarget.matches(":focus-visible")) inspect(hover ?? TODAY, true); }}>
      <svg width="100%" height={BAR_HEIGHT} viewBox={`0 0 ${width} ${BAR_HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
        <g transform={`matrix(1 0 0 -1 0 ${BAR_HEIGHT})`}>
          <Bars days={days} bars={bars} radius={radius} reduce={reduce} />
          {lit && hover !== null && <rect className={styles.bar} data-status={lit.status} data-lit="" x={bars[hover].x} y={0} width={bars[hover].w} height={Math.round(BAR_HEIGHT * DIP[lit.status])} rx={radius} />}
        </g>
      </svg>
      <span id={summaryId} className={styles.srOnly}>{summary}</span>
    </div>
  </div>;
}

/** A gridline and its label ride the animated domain top; ticks entering or leaving the set crossfade while they slide. */
function YTick({ value, top, width, reduce }: { value: number; top: MotionValue<number>; width: number; reduce: boolean }) {
  const y = useTransform(top, t => Math.round(CHART.top + (1 - value / Math.max(1, t)) * PLOT_H) + .5);
  const inside = useTransform(y, v => clamp(1 - Math.max(CHART.top - 6 - v, v - (CHART.top + PLOT_H) - 1, 0) / 12, 0, 1));
  return <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: duration.fast } }} transition={{ duration: reduce ? 0 : duration.standard, ease: enterEase }}>
    <motion.g style={{ y, opacity: inside }}>
      <line className={value === 0 ? styles.baseline : styles.gridline} x1={CHART.left} x2={width - CHART.right} y1={0} y2={0} />
      <text className={styles.axisLabel} x={CHART.left - 10} y={0} dy=".32em" textAnchor="end">{count.format(value)}</text>
    </motion.g>
  </motion.g>;
}

/** Numbers roll when the series changes and follow the scrub instantly. */
function Reading({ value, rolling }: { value: number; rolling: boolean }) {
  return <dd><span className={styles.num}>{rolling ? <AnimatedCounter value={value} /> : count.format(value)}</span><span className={styles.unit}>ms</span></dd>;
}

function LatencyPanel({ service, phase }: { service: Service; phase: Phase }) {
  const reduce = !!useReducedMotion();
  const headId = useId();
  const data = seriesFor(service.id, phase);
  const values = useMemo(() => [...data.p50, ...data.p95], [data]);
  const scale = useMemo(() => niceScale(Math.max(...data.p95, service.target) * 1.08), [data, service.target]);
  const [chartRef, width] = useWidth<HTMLDivElement>(560);
  const [hover, setHover] = useState<number | null>(null);
  const [live, setLive] = useState("");

  // Everything that moves per frame lives in motion values. A new series morphs from wherever the lines are, so a quick switch retargets mid-flight.
  const progress = useMotionValue(1), from = useMotionValue(values), to = useMotionValue(values);
  const top = useMotionValue(scale.top), target = useMotionValue(service.target), widthMv = useMotionValue(560), hoverMv = useMotionValue(-1);
  useEffect(() => { widthMv.set(width); }, [width, widthMv]);
  useEffect(() => {
    go(top, scale.top, spring.smooth, reduce);
    go(target, service.target, spring.smooth, reduce);
    if (to.get() === values) return;
    from.set(reduce ? values : mix(from.get(), to.get(), progress.get()));
    to.set(values);
    progress.jump(0);
    if (reduce) progress.jump(1); else animate(progress, 1, spring.smooth);
  }, [values, scale.top, service.target, reduce, from, to, progress, top, target]);

  const geo = useTransform(() => geometry(mix(from.get(), to.get(), progress.get()), top.get(), widthMv.get(), hoverMv.get(), target.get()));
  const p50 = useTransform(() => geo.get().p50), p95 = useTransform(() => geo.get().p95), band = useTransform(() => geo.get().band);
  const hoverX = useTransform(() => geo.get().hoverX), dot50 = useTransform(() => geo.get().dot50), dot95 = useTransform(() => geo.get().dot95);
  const label50 = useTransform(() => geo.get().label50), label95 = useTransform(() => geo.get().label95), targetY = useTransform(() => geo.get().targetY);

  function scrub(index: number | null, keyboard = false) {
    hoverMv.set(index ?? -1);
    setHover(index);
    if (keyboard && index !== null) setLive(`${stampAt(index)}: p50 ${data.p50[index]} ms, p95 ${data.p95[index]} ms.`);
  }
  const indexAt = (clientX: number, node: HTMLElement) => {
    const rect = node.getBoundingClientRect(), x = (clientX - rect.left) * width / Math.max(1, rect.width);
    return clamp(Math.round((x - CHART.left) / (Math.max(40, width - CHART.left - CHART.right) / (POINTS - 1))), 0, POINTS - 1);
  };
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = hover ?? POINTS - 1;
    const moves: Record<string, number> = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: POINTS - 1 };
    if (event.key === "Escape") return scrub(null);
    if (!(event.key in moves)) return;
    event.preventDefault();
    scrub(clamp(moves[event.key], 0, POINTS - 1), true);
  }

  const shown = hover ?? POINTS - 1;
  const peak = data.p95.indexOf(Math.max(...data.p95));
  const summary = `${service.name} response time over the last 24 hours. Latest p50 ${data.p50[POINTS - 1]} ms and p95 ${data.p95[POINTS - 1]} ms. Highest p95 ${count.format(data.p95[peak])} ms at ${timeAt(peak)} UTC. Target p95 ${count.format(service.target)} ms.`;
  return <section className={styles.panel} aria-labelledby={headId}>
    <div className={styles.chartHead}>
      <div>
        <h3 id={headId}>Response time</h3>
        <Swap className={styles.chartSub} text={`${service.name} · last 24 hours`} />
      </div>
      <span className={styles.stamp}>{hover === null ? "Latest, 14:30 UTC" : stampAt(hover)}</span>
    </div>
    <dl className={styles.readout}>
      <div><dt><i className={styles.swatch} data-series="p95" />p95</dt><Reading value={data.p95[shown]} rolling={hover === null} /></div>
      <div><dt><i className={styles.swatch} data-series="p50" />p50</dt><Reading value={data.p50[shown]} rolling={hover === null} /></div>
      <div><dt><i className={styles.swatch} data-series="target" />p95 target</dt><Reading value={service.target} rolling /></div>
    </dl>
    <div ref={chartRef} className={styles.chart} tabIndex={0} role="group" aria-label={`${service.name} response time chart. Use the arrow keys to inspect each half hour.`}
      onPointerMove={event => scrub(indexAt(event.clientX, event.currentTarget))} onPointerDown={event => scrub(indexAt(event.clientX, event.currentTarget))}
      onPointerLeave={() => scrub(null)} onBlur={() => scrub(null)} onKeyDown={onKeyDown}>
      <svg width="100%" height={CHART.height} viewBox={`0 0 ${width} ${CHART.height}`} role="img" aria-label={summary}>
        <AnimatePresence initial={false}>{scale.ticks.map(value => <YTick key={value} value={value} top={top} width={width} reduce={reduce} />)}</AnimatePresence>
        {X_TICKS.map(index => <text key={index} className={styles.axisLabel} x={plotX(index, width)} y={CHART.height - 8} textAnchor="middle">{timeAt(index)}</text>)}
        <motion.path className={styles.band} d={band} />
        <motion.line className={styles.target} x1={CHART.left} x2={width - CHART.right} y1={targetY} y2={targetY} />
        <motion.path className={styles.p50} d={p50} />
        <motion.path className={styles.p95} d={p95} />
        <motion.text className={styles.endLabel} x={width - CHART.right + 8} y={label95} dy=".32em">p95</motion.text>
        <motion.text className={styles.endLabel} x={width - CHART.right + 8} y={label50} dy=".32em">p50</motion.text>
        {hover !== null && <g>
          <motion.line className={styles.cross} x1={hoverX} x2={hoverX} y1={CHART.top} y2={CHART.top + PLOT_H} />
          <motion.circle className={styles.dot} data-series="p50" cx={hoverX} cy={dot50} r={3.5} />
          <motion.circle className={styles.dot} data-series="p95" cx={hoverX} cy={dot95} r={4} />
        </g>}
      </svg>
    </div>
    <div className={styles.srOnly}><table>
      <caption>{service.name} response time in milliseconds, last 24 hours</caption>
      <thead><tr><th scope="col">Time</th><th scope="col">p50</th><th scope="col">p95</th></tr></thead>
      <tbody>{data.p50.map((value, index) => <tr key={index}><th scope="row">{stampAt(index)}</th><td>{value}</td><td>{data.p95[index]}</td></tr>)}</tbody>
    </table></div>
    <p className={styles.srOnly} aria-live="polite">{live}</p>
  </section>;
}

function IncidentPanel({ incidents, open, onToggle }: { incidents: Incident[]; open: string[]; onToggle: (id: string) => void }) {
  const reduce = !!useReducedMotion();
  const headId = useId();
  const collapse: Transition = reduce ? { duration: 0 } : { ...spring.smooth, opacity: { duration: duration.standard, ease: enterEase } };
  return <section className={styles.panel} aria-labelledby={headId}>
    <div className={styles.panelHead}>
      <div>
        <h3 id={headId}>Incidents</h3>
        <p className={styles.countLine}><span className={styles.num}><AnimatedCounter value={incidents.length} /></span> in the last 90 days</p>
      </div>
    </div>
    <ol className={styles.incidents}>
      <AnimatePresence initial={false}>
        {incidents.map(incident => <motion.li key={incident.id} className={styles.incidentItem} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={collapse}>
          <IncidentCard incident={incident} open={open.includes(incident.id)} onToggle={() => onToggle(incident.id)} collapse={collapse} reduce={reduce} />
        </motion.li>)}
      </AnimatePresence>
    </ol>
  </section>;
}

function IncidentCard({ incident, open, onToggle, collapse, reduce }: { incident: Incident; open: boolean; onToggle: () => void; collapse: Transition; reduce: boolean }) {
  const bodyId = useId();
  const when = incident.day === TODAY ? "Today" : shortDate(incident.day);
  const length = incident.ongoing ? `${incident.minutes} min so far` : `${incident.minutes} min`;
  return <div className={styles.incident}>
    <button type="button" className={styles.incidentHead} aria-expanded={open} aria-controls={open ? bodyId : undefined} onClick={onToggle}>
      <StatusMark status={incident.severity} />
      <span className={styles.incidentText}>
        <span className={styles.incidentTitle}>{incident.title}</span>
        <Swap className={styles.incidentMeta} text={`${STATUS_LABEL[incident.severity]} · ${when} at ${incident.start} UTC · ${length} · ${incident.services.map(nameOf).join(", ")}`} />
      </span>
      {incident.ongoing ? <Badge size="sm" tone="warning" icon={<Activity size={12} strokeWidth={2} />}>Investigating</Badge> : <span className={styles.resolved}>Resolved</span>}
      <motion.span className={styles.chevron} initial={false} animate={{ rotate: open ? 180 : 0 }} transition={reduce ? { duration: 0 } : spring.snappy}><ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" /></motion.span>
    </button>
    <AnimatePresence initial={false}>
      {open && <motion.div key="body" id={bodyId} className={styles.incidentBody} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={collapse}>
        <ol className={styles.updates} aria-label="Updates, newest first">
          <AnimatePresence initial={false}>
            {incident.updates.map((update, index) => <motion.li key={update.id} className={styles.updateItem} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={collapse}>
              <div className={styles.update} data-tone={update.status === "Resolved" ? "success" : incident.ongoing && index === 0 ? "warning" : undefined}>
                <p className={styles.updateHead}><span>{update.status}</span><time className={styles.num}>{update.time} UTC</time></p>
                <p className={styles.updateBody}>{update.body}</p>
              </div>
            </motion.li>)}
          </AnimatePresence>
        </ol>
        <p className={styles.lead}><Avatar name={incident.lead.name} src={incident.lead.src} size="sm" /><span>{incident.lead.name} {incident.ongoing ? "is leading" : "led"} the response</span></p>
      </motion.div>}
    </AnimatePresence>
  </div>;
}

export default UptimeStatus;
