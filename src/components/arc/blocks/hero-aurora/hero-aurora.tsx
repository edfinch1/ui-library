"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, ReactNode } from "react";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import { Boxes, Check, CircleDot, Inbox, RotateCw, Split } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import { Avatar } from "../../avatar/avatar";
import { Button } from "../../button/button";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import {
  heroAuroraCopy,
  heroAuroraIssues,
  heroAuroraReports,
  heroAuroraTeams,
  type HeroAuroraIssue,
  type HeroAuroraReport,
  type HeroAuroraTeam,
} from "./hero-aurora-data";
import styles from "./hero-aurora.module.css";

export type { HeroAuroraIssue, HeroAuroraPerson, HeroAuroraReport, HeroAuroraTeam } from "./hero-aurora-data";

const { spring, duration, ease, stagger } = motionTokens;
const enter = [...ease.enter] as [number, number, number, number];

const noSubscribe = () => () => {};
/** Reduced motion that matches the server on the first render, so hydration never disagrees. */
function useSafeReducedMotion() {
  const prefers = useReducedMotion();
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  return hydrated && Boolean(prefers);
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const MAX_ROWS = 9;

type Row = HeroAuroraIssue & { key: string; status: "routing" | "routed" };
type StartState = "idle" | "busy" | "done";

export interface HeroAuroraProps {
  /** Headline. A string rises in word by word on load. */
  title?: ReactNode;
  /** One supporting line under the headline. */
  description?: ReactNode;
  /** Primary action label, and the label it settles into once onStart resolves. */
  startLabel?: string;
  startDoneLabel?: string;
  /** Secondary action that files a sample report into the product window. */
  fileLabel?: string;
  /** Quiet line under the actions. The confirmation replaces it after the primary action. */
  footnote?: ReactNode;
  /** Product and workspace names shown in the product window. */
  product?: string;
  workspace?: string;
  /** Teams that own code. Issues and reports reference a team by id. */
  teams?: readonly HeroAuroraTeam[];
  /** Issues already routed, newest first. */
  issues?: readonly HeroAuroraIssue[];
  /** Reports that arrive one at a time: the first shortly after load, the next each time the visitor files a test issue. */
  reports?: readonly HeroAuroraReport[];
  /** Starting value of the routed today counter. */
  routedToday?: number;
  /** Seconds a new report spends being read before it is routed. */
  routeDelay?: number;
  /** A single key that files a test issue while the hero is on screen and focus is not in a field. Pass null to turn it off. */
  shortcut?: string | null;
  /** Runs when the visitor presses the primary action. Resolve to show the done state; reject to return to idle. Without it the preview simulates a short request. */
  onStart?: () => void | Promise<void>;
  /** Called when a report is routed, with the issue it became. */
  onRoute?: (issue: HeroAuroraIssue) => void;
  className?: string;
}

/**
 * A dark, cinematic landing hero for a product with a working app: slow aurora light rises behind the headline and falls
 * across a glass device frame whose rim catches it. The product window is live. A report arrives after load and is routed
 * to a team with its reasons, and visitors can file more from the secondary action or a single key. Light mode is a dawn palette.
 */
export function HeroAurora({
  title = heroAuroraCopy.title,
  description = heroAuroraCopy.description,
  startLabel = heroAuroraCopy.startLabel,
  startDoneLabel = heroAuroraCopy.startDoneLabel,
  fileLabel = heroAuroraCopy.fileLabel,
  footnote = heroAuroraCopy.footnote,
  product = heroAuroraCopy.product,
  workspace = heroAuroraCopy.workspace,
  teams = heroAuroraTeams,
  issues = heroAuroraIssues,
  reports = heroAuroraReports,
  routedToday = heroAuroraCopy.routedToday,
  routeDelay = 1.8,
  shortcut = "c",
  onStart,
  onRoute,
  className,
}: HeroAuroraProps) {
  const reduced = useSafeReducedMotion();
  const id = useId();
  const rootRef = useRef<HTMLElement>(null);
  const appRef = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<Row[]>(() => issues.map(issue => ({ ...issue, key: issue.id, status: "routed" })));
  const [selected, setSelected] = useState<string | null>(issues[0]?.id ?? null);
  const [routed, setRouted] = useState(routedToday);
  const [start, setStart] = useState<StartState>("idle");
  const [status, setStatus] = useState("");
  const [inView, setInView] = useState(false);
  const [pageHidden, setPageHidden] = useState(false);
  const [wide, setWide] = useState(true);
  const alive = useRef(true);
  const nextReport = useRef(0);
  const routing = useRef(false);
  const seq = useRef(0);
  const counters = useRef<Record<string, number>>({});
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    return () => { alive.current = false; pending.forEach(clearTimeout); pending.clear(); };
  }, []);

  // Identifier counters start after the highest number each team already uses.
  useEffect(() => {
    const next: Record<string, number> = {};
    for (const team of teams) next[team.id] = 0;
    for (const issue of issues) {
      const n = Number(issue.id.split("-").pop());
      if (Number.isFinite(n)) next[issue.team] = Math.max(next[issue.team] ?? 0, n);
    }
    counters.current = next;
  }, [issues, teams]);

  // Ambient light and the arrival script pause offscreen and in hidden tabs.
  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") { setInView(true); return; }
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting && entry.intersectionRatio > .25), { threshold: [0, .25, .5] });
    observer.observe(node);
    const onVisibility = () => setPageHidden(document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { observer.disconnect(); document.removeEventListener("visibilitychange", onVisibility); };
  }, []);

  // The detail pane and clickable rows only exist when the product window is wide enough to show them.
  useEffect(() => {
    const node = appRef.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 860));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const later = useCallback((fn: () => void, ms: number) => {
    const timer = setTimeout(() => { timers.current.delete(timer); if (alive.current) fn(); }, ms);
    timers.current.add(timer);
  }, []);

  const teamOf = useCallback((teamId: string) => teams.find(team => team.id === teamId) ?? teams[0], [teams]);

  const fileIssue = useCallback(() => {
    if (routing.current || !reports.length) return;
    routing.current = true;
    const report = reports[nextReport.current % reports.length];
    nextReport.current += 1;
    const key = `report-${++seq.current}`;
    setRows(current => [{ ...report, id: "", age: "now", key, status: "routing" as const }, ...current].slice(0, MAX_ROWS));
    setSelected(key);
    setStatus(`New report: ${report.title}`);
    later(() => {
      const team = teamOf(report.team);
      const number = (counters.current[team.id] ?? 0) + 1;
      counters.current[team.id] = number;
      const issue: HeroAuroraIssue = { ...report, id: `${team.key}-${number}`, age: "now" };
      setRows(current => current.map(row => row.key === key ? { ...row, ...issue, status: "routed" } : row));
      setRouted(value => value + 1);
      setStatus(`Routed to ${team.name} as ${issue.id}, assigned to ${issue.assignee.name}`);
      routing.current = false;
      onRoute?.(issue);
    }, (reduced ? .6 : routeDelay) * 1000);
  }, [later, onRoute, reduced, reports, routeDelay, teamOf]);

  // One orchestrated moment: the first report arrives shortly after the hero is first seen.
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || !inView || pageHidden) return;
    arrived.current = true;
    later(fileIssue, reduced ? 400 : 1700);
  }, [fileIssue, inView, later, pageHidden, reduced]);

  // A single key files a test issue while the hero is on screen.
  useEffect(() => {
    if (!shortcut || !inView) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.key.toLowerCase() !== shortcut.toLowerCase()) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName))) return;
      event.preventDefault();
      fileIssue();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fileIssue, inView, shortcut]);

  const begin = async () => {
    if (start !== "idle") return;
    setStart("busy");
    try {
      if (onStart) await onStart(); else await wait(1100);
      if (!alive.current) return;
      setStart("done");
      setStatus(onStart ? `${startDoneLabel}` : `${startDoneLabel}. This preview is simulated, no workspace was created.`);
    } catch {
      if (!alive.current) return;
      setStart("idle");
      setStatus("Something went wrong. Try again");
    }
  };

  const paused = !inView || pageHidden;
  const words = typeof title === "string" ? title.split(" ") : null;
  const rise = (delay: number) => ({
    initial: reduced ? false as const : { opacity: 0, y: 14, filter: `blur(${motionTokens.blur.soft}px)` },
    animate: { opacity: 1, y: 0, filter: "blur(0px)" },
    transition: reduced ? { duration: 0 } : { duration: .8, ease: enter, delay },
  });
  const active = rows.find(row => row.key === selected) ?? rows[0];
  const triageCount = rows.filter(row => row.status === "routing").length;

  return <MotionConfig reducedMotion="user">
    <section ref={rootRef} className={[styles.root, className].filter(Boolean).join(" ")} aria-labelledby={`${id}-title`} data-paused={paused || undefined}>
      <div className={styles.sky} aria-hidden="true" />
      <div className={styles.inner}>
        <h1 id={`${id}-title`} className={styles.title}>
          {words
            ? words.map((word, i) => <span key={i}>
                <motion.span
                  className={styles.word}
                  initial={reduced ? false : { opacity: 0, y: "0.35em", filter: `blur(${motionTokens.blur.text}px)` }}
                  animate={{ opacity: 1, y: "0em", filter: "blur(0px)" }}
                  // motion: a one-time hero headline reveal on load, paced as a slow entrance rather than interface motion.
                  transition={{ duration: .9, ease: enter, delay: .1 + i * stagger.word * 1.6 }}
                >{word}</motion.span>{i < words.length - 1 ? " " : null}
              </span>)
            : title}
        </h1>
        {description ? <motion.p className={styles.description} {...rise(.32)}>{description}</motion.p> : null}
        <motion.div className={styles.actions} {...rise(.44)}>
          <Button size="lg" className={styles.start} loading={start === "busy"} onClick={() => void begin()} data-done={start === "done" || undefined}>
            {start === "done" ? <><Check size={16} strokeWidth={1.75} aria-hidden="true" />{startDoneLabel}</> : startLabel}
          </Button>
          <Button size="lg" variant="secondary" className={styles.file} onClick={fileIssue} aria-keyshortcuts={shortcut ?? undefined}>
            {fileLabel}{shortcut ? <kbd className={styles.kbd} aria-hidden="true">{shortcut.toUpperCase()}</kbd> : null}
          </Button>
        </motion.div>
        <motion.p className={styles.footnote} {...rise(.52)}>
          {/* Both lines share one grid cell, so the swap crossfades in place without popping the outgoing line out of flow. */}
          <AnimatePresence initial={false}>
            <motion.span
              key={start === "done" ? "done" : "note"}
              className={styles.footnoteText}
              initial={{ opacity: 0, y: reduced ? 0 : 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: reduced ? 0 : -3, transition: { duration: duration.fast } }}
              transition={{ duration: duration.standard, ease: enter }}
            >{start === "done" ? (onStart ? "Check your inbox to finish setting up." : "Preview only, no workspace was created.") : footnote}</motion.span>
          </AnimatePresence>
        </motion.p>
      </div>

      <div className={styles.stage}>
        <motion.div
          className={styles.aurora}
          aria-hidden="true"
          initial={reduced ? false : { opacity: 0, scaleY: .7 }}
          animate={{ opacity: 1, scaleY: 1 }}
          transition={reduced ? { duration: 0 } : { duration: 2.2, ease: enter, delay: .1 }}
        >
          <span className={styles.horizon} />
          {[1, 2, 3, 4, 5, 6, 7].map(n => <span key={n} className={styles.beam} data-beam={n} />)}
        </motion.div>

        <motion.div
          className={styles.frame}
          initial={reduced ? false : { opacity: 0, y: 56, rotateX: 18, scale: .96 }}
          animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
          transition={reduced ? { duration: 0 } : { duration: 1.4, ease: enter, delay: .38 }}
          style={{ transformPerspective: 1800, transformOrigin: "50% 0%" }}
        >
          <span className={styles.bloom} aria-hidden="true" />
          <div ref={appRef} className={styles.app} role="group" aria-label={`${product} triage, live preview`}>
            <aside className={styles.side} aria-hidden="true">
              <div className={styles.workspace}>
                <HalyardMark className={styles.mark} />
                <span>{workspace}</span>
              </div>
              <ul className={styles.nav}>
                <li><Inbox size={15} strokeWidth={1.75} />Inbox<span className={styles.navCount}>4</span></li>
                <li><CircleDot size={15} strokeWidth={1.75} />My issues</li>
                <li data-active=""><Split size={15} strokeWidth={1.75} />Triage{triageCount ? <span className={styles.navCount}>{triageCount}</span> : null}</li>
                <li><RotateCw size={15} strokeWidth={1.75} />Cycles</li>
                <li><Boxes size={15} strokeWidth={1.75} />Projects</li>
              </ul>
              <p className={styles.navHeading}>Teams</p>
              <ul className={styles.nav}>
                {teams.map(team => <li key={team.id}><i className={styles.dot} style={{ "--hue": team.hue } as CSSProperties} />{team.name}</li>)}
              </ul>
            </aside>

            <div className={styles.main}>
              <div className={styles.bar}>
                <span className={styles.barTitle}>Triage</span>
                <span className={styles.auto}><i className={styles.live} aria-hidden="true" />Auto routing on</span>
                <span className={styles.today}><AnimatedCounter value={routed} /> routed today</span>
              </div>
              <ul className={styles.list}>
                <AnimatePresence initial={false} mode="popLayout">
                  {rows.map(row => {
                    const team = teamOf(row.team);
                    const isRouting = row.status === "routing";
                    const isSelected = wide && row.key === active?.key;
                    const body = <>
                      {isSelected ? <motion.span layoutId={`${id}-selected`} className={styles.selection} transition={reduced ? { duration: 0 } : spring.morph} /> : null}
                      <span className={styles.rowId}>
                        <AnimatePresence mode="popLayout" initial={false}>
                          <motion.span key={row.id || "new"} initial={{ opacity: 0, y: reduced ? 0 : 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduced ? 0 : -5 }} transition={{ duration: duration.standard, ease: enter }}>{row.id || "New"}</motion.span>
                        </AnimatePresence>
                      </span>
                      <span className={styles.rowTitle}>{row.title}</span>
                      <span className={styles.rowTeam}>
                        <AnimatePresence mode="popLayout" initial={false}>
                          {isRouting
                            ? <motion.span key="routing" className={styles.teamRouting} exit={{ opacity: 0, transition: { duration: duration.fast } }}><TextShimmer>Routing</TextShimmer></motion.span>
                            : <motion.span key="team" className={styles.team} initial={{ opacity: 0, x: reduced ? 0 : -4 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: duration.standard, ease: enter }}><i className={styles.dot} style={{ "--hue": team.hue } as CSSProperties} />{team.name}</motion.span>}
                        </AnimatePresence>
                      </span>
                      <span className={styles.rowWho}>
                        <AnimatePresence mode="popLayout" initial={false}>
                          {isRouting
                            ? <motion.span key="empty" className={styles.whoEmpty} exit={{ opacity: 0, scale: .6 }} transition={{ duration: duration.fast }} />
                            : <motion.span key="who" initial={{ opacity: 0, scale: reduced ? 1 : .5 }} animate={{ opacity: 1, scale: 1 }} transition={reduced ? { duration: 0 } : spring.snappy}><Avatar name={row.assignee.name} src={row.assignee.src} size="sm" className={styles.avatar} /></motion.span>}
                        </AnimatePresence>
                      </span>
                      <span className={styles.rowAge}>{row.age}</span>
                    </>;
                    return <motion.li
                      key={row.key}
                      layout="position"
                      className={styles.rowItem}
                      initial={reduced ? { opacity: 0 } : { opacity: 0, y: -10, filter: `blur(${motionTokens.blur.soft}px)` }}
                      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                      exit={{ opacity: 0, transition: { duration: duration.fast } }}
                      transition={reduced ? { duration: 0 } : { ...spring.smooth, opacity: { duration: duration.considered, ease: enter }, filter: { duration: duration.considered, ease: enter } }}
                    >
                      {wide
                        ? <button type="button" className={styles.row} data-selected={isSelected || undefined} aria-pressed={isSelected} onClick={() => setSelected(row.key)}>{body}</button>
                        : <div className={styles.row} data-routing={isRouting || undefined}>{body}</div>}
                    </motion.li>;
                  })}
                </AnimatePresence>
              </ul>
            </div>

            {wide && active ? <section className={styles.detail} aria-label="Selected issue">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={`${active.key}-${active.status}`}
                  className={styles.detailBody}
                  initial={{ opacity: 0, y: reduced ? 0 : 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, transition: { duration: duration.fast } }}
                  transition={{ duration: duration.standard, ease: enter }}
                >
                  <p className={styles.detailMeta}>
                    {active.status === "routing" ? "New report" : <><i className={styles.dot} style={{ "--hue": teamOf(active.team).hue } as CSSProperties} />{active.id}</>}
                  </p>
                  <h2 className={styles.detailTitle}>{active.title}</h2>
                  {active.status === "routing"
                    ? <div className={styles.reading}>
                        <TextShimmer className={styles.readingText}>Reading the report and stack trace</TextShimmer>
                        <span className={styles.skeleton} /><span className={styles.skeleton} data-short="" />
                      </div>
                    : <>
                        <div className={styles.assignee}>
                          <Avatar name={active.assignee.name} src={active.assignee.src} size="sm" />
                          <span><span className={styles.assigneeName}>{active.assignee.name}</span><span className={styles.assigneeRole}>{teamOf(active.team).name} team</span></span>
                        </div>
                        <p className={styles.whyHeading}>Why it went to {teamOf(active.team).name}</p>
                        <ul className={styles.reasons}>
                          {active.reasons.map((reason, i) => <motion.li
                            key={reason}
                            initial={{ opacity: 0, y: reduced ? 0 : 4 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: duration.standard, ease: enter, delay: reduced ? 0 : .08 + i * stagger.line }}
                          ><Check size={14} strokeWidth={1.75} aria-hidden="true" />{reason}</motion.li>)}
                        </ul>
                      </>}
                </motion.div>
              </AnimatePresence>
            </section> : null}
          </div>
        </motion.div>
      </div>
      <p className={styles.srOnly} role="status" aria-live="polite">{status}</p>
    </section>
  </MotionConfig>;
}

function HalyardMark({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 20 20" aria-hidden="true">
    <path d="M9 2.5v12.5H3.2z" fill="currentColor" />
    <path d="M10.6 5.2v9.8h5.6z" fill="currentColor" opacity=".55" />
    <path d="M3 16.6h14l-1.4 1.6H4.4z" fill="currentColor" />
  </svg>;
}

export default HeroAurora;
