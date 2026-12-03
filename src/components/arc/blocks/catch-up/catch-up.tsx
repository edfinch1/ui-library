"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Transition } from "motion/react";
import { ArrowUpRight, Check, CircleAlert, Info, PackageCheck, Scale } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { Button } from "../../button/button";
import SegmentedControl from "../../segmented-control/segmented-control";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { Tooltip } from "../../tooltip/tooltip";
import { ClaudeMark, SourceMark } from "./catch-up-marks";
import { demoCounts, demoDigest, demoRanges, sectionNames, sectionOrder, sourceNames, sourceOrder, sourceUnits } from "./catch-up-data";
import type { CatchUpCounts, CatchUpItem, CatchUpPerson, CatchUpRange, CatchUpSectionId } from "./catch-up-data";
import styles from "./catch-up.module.css";

export type { CatchUpCounts, CatchUpItem, CatchUpPerson, CatchUpRange, CatchUpSectionId, CatchUpSource } from "./catch-up-data";
export { demoCounts, demoDigest, demoRanges } from "./catch-up-data";

export type CatchUpPhase = "idle" | "reading" | "streaming" | "ready" | "done" | "empty" | "error";

export interface CatchUpProps {
  /** Builds the digest for a range. Leave it out to play the built in sample digest (simulated, nothing is read). */
  generate?: (range: string, signal: AbortSignal) => Promise<CatchUpItem[]>;
  /** Time ranges in the selector. Defaults to 1 day, 3 days and 1 week. */
  ranges?: CatchUpRange[];
  /** Controlled range value. Pair with onRangeChange. */
  range?: string;
  /** Starting range when uncontrolled. Defaults to the second range (3 days). */
  defaultRange?: string;
  onRangeChange?: (range: string) => void;
  /** Unread updates per source, keyed by range value. Shown before the digest runs. */
  counts?: Record<string, CatchUpCounts>;
  /** Jump to an item. Without it, items with an href open in a new tab. */
  onOpen?: (item: CatchUpItem) => void;
  /** Called with the ids of items marked as read, one or all at once. */
  onMarkRead?: (ids: string[]) => void;
  /** The model that writes the digest, shown in the footer. Defaults to Claude Haiku 5.5. */
  model?: { name: string; mark?: ReactNode };
  /** Card title. Defaults to "Welcome back". */
  title?: string;
  /** Runs the digest once when the card first scrolls into view. Defaults to true for the sample, false with generate. */
  autoStart?: boolean;
  className?: string;
}

const CHUNK = 4;
const TICK = 34;
const PAUSE = 3;
const CHECK_STEP = 170;
const MIN_READ = 860;
const sectionIcons: Record<CatchUpSectionId, LucideIcon> = { "needs-you": CircleAlert, decisions: Scale, shipped: PackageCheck, fyi: Info };
const ease = [...motionTokens.ease.standard] as [number, number, number, number];
const glide: Transition = { ...motionTokens.spring.snappy };
const collapse: Transition = { duration: motionTokens.duration.standard, ease };
const fadeIn = { duration: motionTokens.duration.fast, ease };
const defaultModel = { name: "Claude Haiku 5.5", mark: <ClaudeMark className={styles.modelMark} aria-hidden /> };

const wait = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { window.clearTimeout(timer); resolve(); }, { once: true });
});
const plural = (count: number, [one, many]: [string, string]) => `${count} ${count === 1 ? one : many}`;
const sum = (counts: CatchUpCounts) => sourceOrder.reduce((total, source) => total + (counts[source] ?? 0), 0);

/**
 * A "catch me up" digest for when someone returns. One button reads Slack, Linear, GitHub and Gmail for the chosen range and
 * streams back a short prioritized summary: what needs you, decisions made, what shipped and FYI. Each item is one sentence
 * with its source, people and a jump link, and marking items as read clears them with a smooth collapse.
 */
export function CatchUp({ generate, ranges = demoRanges, range: rangeProp, defaultRange, onRangeChange, counts = demoCounts, onOpen, onMarkRead, model = defaultModel, title = "Welcome back", autoStart, className }: CatchUpProps) {
  const uid = useId();
  const reduced = useReducedMotion() ?? false;
  const simulated = !generate;
  const [innerRange, setInnerRange] = useState(defaultRange ?? ranges[1]?.value ?? ranges[0]?.value ?? "");
  const range = rangeProp ?? innerRange;
  const current = ranges.find(option => option.value === range) ?? ranges[0];
  const total = sum(counts[range] ?? {});

  const [phase, setPhase] = useState<CatchUpPhase>("idle");
  const [items, setItems] = useState<CatchUpItem[]>([]);
  const [read, setRead] = useState<ReadonlySet<string>>(() => new Set());
  const [streamed, setStreamed] = useState(0);
  const [checked, setChecked] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [flash, setFlash] = useState("");
  const [instant, setInstant] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const timers = useRef({ instant: 0, flash: 0 });

  const layout = useMemo(() => {
    let cursor = 0;
    const sections = sectionOrder.map(id => ({ id, items: items.filter(item => item.section === id) })).filter(section => section.items.length);
    const entries = new Map<string, { start: number; words: string[] }>();
    const starts = new Map<CatchUpSectionId, number>();
    for (const section of sections) {
      starts.set(section.id, cursor);
      for (const item of section.items) {
        const words = item.text.split(/\s+/).filter(Boolean);
        entries.set(item.id, { start: cursor, words });
        cursor += words.length + PAUSE;
      }
    }
    return { sections, entries, starts, order: sections.flatMap(section => section.items), end: cursor };
  }, [items]);
  const remaining = layout.order.filter(item => !read.has(item.id));
  const needsYou = items.filter(item => item.section === "needs-you").length;

  const start = useCallback(async (value: string) => {
    controller.current?.abort();
    const ctrl = new AbortController();
    controller.current = ctrl;
    const { signal } = ctrl;
    const label = ranges.find(option => option.value === value)?.label ?? value;
    const updates = sum(counts[value] ?? {});
    setPhase("reading"); setItems([]); setRead(new Set()); setStreamed(0); setError(""); setFlash("");
    setChecked(reduced ? sourceOrder.length : 0);
    setNotice(`Reading ${updates} updates from the last ${label}.`);
    const ticker = reduced ? 0 : window.setInterval(() => setChecked(count => Math.min(sourceOrder.length, count + 1)), CHECK_STEP);
    const began = performance.now();
    try {
      const result = generate ? await generate(value, signal) : demoDigest(value);
      const rest = MIN_READ - (performance.now() - began);
      if (rest > 0 && !reduced) await wait(rest, signal);
      if (signal.aborted) return;
      setChecked(sourceOrder.length);
      setItems(result);
      if (!result.length) { setPhase("empty"); setNotice(`Nothing needs you from the last ${label}.`); return; }
      setPhase("streaming");
    } catch (reason) {
      if (signal.aborted) return;
      setPhase("error");
      setError(reason instanceof Error && reason.message ? reason.message : "One of your sources did not respond.");
      setNotice("Couldn't build your digest.");
    } finally {
      window.clearInterval(ticker);
    }
  }, [counts, generate, ranges, reduced]);

  // Stream the digest a few words at a time, then settle into ready.
  useEffect(() => {
    if (phase !== "streaming") return;
    let value = 0;
    let timer = 0;
    const step = () => {
      value = reduced ? layout.end : Math.min(layout.end, value + CHUNK);
      setStreamed(value);
      if (value < layout.end) { timer = window.setTimeout(step, TICK); return; }
      setPhase("ready");
      setNotice(`Digest ready: ${plural(layout.order.length, ["item", "items"])}, ${needsYou} ${needsYou === 1 ? "needs" : "need"} you.${simulated ? " Simulated, nothing was read from your accounts." : ""}`);
    };
    timer = window.setTimeout(step, reduced ? 0 : TICK);
    return () => window.clearTimeout(timer);
  }, [phase, reduced, layout, needsYou, simulated]);

  // The sample plays once when it first scrolls into view.
  const shouldAutoStart = autoStart ?? simulated;
  const autoStarted = useRef(false);
  useEffect(() => {
    const node = root.current;
    if (!shouldAutoStart || !node || typeof IntersectionObserver === "undefined") return;
    let timer = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting || autoStarted.current) return;
      autoStarted.current = true;
      observer.disconnect();
      timer = window.setTimeout(() => { void start(range); }, 700);
    }, { threshold: .5 });
    observer.observe(node);
    return () => { observer.disconnect(); window.clearTimeout(timer); };
  }, [shouldAutoStart, start, range]);

  useEffect(() => {
    const pending = timers.current;
    return () => { controller.current?.abort(); window.clearTimeout(pending.instant); window.clearTimeout(pending.flash); };
  }, []);

  const showFlash = (text: string) => {
    setFlash(text);
    window.clearTimeout(timers.current.flash);
    timers.current.flash = window.setTimeout(() => setFlash(""), 2400);
  };

  const changeRange = (value: string) => {
    if (value === range) return;
    if (rangeProp === undefined) setInnerRange(value);
    onRangeChange?.(value);
    autoStarted.current = true;
    if (phase !== "idle") void start(value);
  };

  const stop = () => {
    controller.current?.abort();
    setPhase("idle"); setItems([]); setStreamed(0); setChecked(0);
    setNotice("Stopped.");
  };

  const reset = () => {
    setPhase("idle"); setItems([]); setRead(new Set()); setStreamed(0); setChecked(0);
    setNotice("");
  };

  const markRead = (ids: string[], focusFrom?: string) => {
    const next = new Set(read);
    ids.forEach(id => next.add(id));
    const left = layout.order.filter(item => !next.has(item.id));
    onMarkRead?.(ids);
    if (!left.length) {
      setRead(next); setPhase("done");
      setNotice(`You're all caught up.${simulated ? " Simulated, nothing was changed in your apps." : ""}`);
      requestAnimationFrame(() => action.current?.focus());
      return;
    }
    // The outer height follows the row's own collapse frame by frame instead of chasing it with a second spring.
    setInstant(true);
    window.clearTimeout(timers.current.instant);
    timers.current.instant = window.setTimeout(() => setInstant(false), 320);
    setRead(next);
    setNotice(`Marked as read. ${left.length} left.`);
    if (focusFrom) {
      const index = remaining.findIndex(item => item.id === focusFrom);
      const target = remaining.slice(index + 1).find(item => !next.has(item.id)) ?? remaining.slice(0, index).reverse().find(item => !next.has(item.id));
      if (target) requestAnimationFrame(() => document.getElementById(`${uid}-read-${target.id}`)?.focus());
    }
  };

  const open = (item: CatchUpItem) => {
    if (onOpen) { onOpen(item); return; }
    const where = `${item.context ? `${item.context} in ` : ""}${sourceNames[item.source]}`;
    if (item.href) return;
    showFlash(`Would open ${where}`);
    setNotice(`Simulated, would open ${where}.`);
  };

  const onAction = () => {
    if (phase === "reading" || phase === "streaming") stop();
    else if (phase === "ready") markRead(remaining.map(item => item.id));
    else if (phase === "done" || phase === "empty") reset();
    else void start(range);
  };
  const button: { label: string; variant: "primary" | "secondary" } =
    phase === "reading" || phase === "streaming" ? { label: "Stop", variant: "secondary" }
      : phase === "ready" ? { label: "Mark all as read", variant: "primary" }
        : phase === "error" ? { label: "Try again", variant: "primary" }
          : phase === "done" || phase === "empty" ? { label: "Start over", variant: "secondary" }
            : { label: `Catch up on ${current?.label ?? ""}`.trim(), variant: "primary" };

  const since = current?.since ?? "";
  const summary = phase === "reading" ? `Reading ${total} updates`
    : phase === "streaming" || phase === "ready" ? `${layout.order.length} worth your time, from ${total} updates`
      : phase === "done" ? `All ${layout.order.length} cleared, from ${total} updates`
        : phase === "empty" ? `Nothing new since ${since}`
          : `${total} updates since ${since}`;

  const body = phase === "streaming" || phase === "ready" ? "digest" : phase === "done" || phase === "empty" || phase === "error" ? phase : "sources";

  return (
    <div ref={root} className={[styles.root, className].filter(Boolean).join(" ")} data-phase={phase}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 className={styles.title}>{title}</h2>
          <Swap id={summary} reduced={reduced} className={styles.summary}>
            {phase === "reading" ? <TextShimmer className={styles.shimmer}>{summary}</TextShimmer> : summary}
          </Swap>
        </div>
        <SegmentedControl className={styles.ranges} label="Time range" value={range} onValueChange={changeRange} options={ranges.map(option => ({ value: option.value, label: option.label }))} />
      </header>

      <AutoHeight reduced={reduced} instant={instant}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={body} className={styles.body} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fadeIn }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant, ease } }}>
            {body === "sources" ? (
              <ul className={styles.sources} aria-label="Sources">
                {sourceOrder.map((source, index) => {
                  const count = counts[range]?.[source] ?? 0;
                  const state = phase === "reading" ? (index < checked ? "read" : "reading") : "idle";
                  return <li key={source} className={styles.source}>
                    <SourceMark source={source} className={styles.mark} />
                    <span className={styles.sourceText}>
                      <span className={styles.sourceName}>{sourceNames[source]}</span>
                      <Swap id={`${range}-${count}`} reduced={reduced} className={styles.sourceCount}>{plural(count, sourceUnits[source])}</Swap>
                    </span>
                    <span className={styles.sourceState} aria-hidden="true">
                      <AnimatePresence initial={false}>
                        {state === "reading" ? <motion.span key="reading" className={styles.spinner} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fadeIn} />
                          : state === "read" ? <motion.span key="read" className={styles.checkIcon} initial={reduced ? { opacity: 0 } : { opacity: 0, scale: .8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={fadeIn}><Check size={14} strokeWidth={2.25} /></motion.span>
                            : null}
                      </AnimatePresence>
                    </span>
                  </li>;
                })}
              </ul>
            ) : body === "digest" ? (
              <div className={styles.digest}>
                <AnimatePresence initial={false}>
                  {layout.sections.map(section => {
                    const rows = section.items.filter(item => !read.has(item.id));
                    if (!rows.length) return null;
                    const Icon = sectionIcons[section.id];
                    const headId = `${uid}-${section.id}`;
                    return <motion.section key={section.id} className={styles.section} aria-labelledby={headId} initial={false} exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }} transition={collapse}>
                      <div className={styles.sectionInner}>
                        <h3 id={headId} className={styles.sectionHead} data-section={section.id} data-on={streamed >= (layout.starts.get(section.id) ?? 0) || undefined}>
                          <Icon size={14} strokeWidth={2} aria-hidden="true" className={styles.sectionIcon} />
                          <span>{sectionNames[section.id]}</span>
                          <Swap id={String(rows.length)} reduced={reduced} className={styles.sectionCount}>{rows.length}</Swap>
                        </h3>
                        <ul className={styles.items}>
                          <AnimatePresence initial={false}>
                            {rows.map(item => {
                              const entry = layout.entries.get(item.id) ?? { start: 0, words: [] };
                              return <motion.li key={item.id} className={styles.item} initial={false} exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }} transition={collapse}>
                                <DigestRow item={item} words={entry.words} shown={Math.max(0, Math.min(entry.words.length, streamed - entry.start))} started={streamed > entry.start} uid={uid}
                                  hrefMode={Boolean(item.href && !onOpen)} onOpen={() => open(item)} onRead={() => markRead([item.id], item.id)} />
                              </motion.li>;
                            })}
                          </AnimatePresence>
                        </ul>
                      </div>
                    </motion.section>;
                  })}
                </AnimatePresence>
              </div>
            ) : (
              <div className={styles.outcome} data-tone={phase === "error" ? "danger" : "success"}>
                {phase === "error" ? <CircleAlert size={16} strokeWidth={2} aria-hidden="true" className={styles.outcomeIcon} /> : <Check size={16} strokeWidth={2.25} aria-hidden="true" className={styles.outcomeIcon} />}
                <p className={styles.outcomeTitle}>{phase === "error" ? "Couldn't build your digest" : phase === "empty" ? "Nothing needs you" : "You're all caught up"}</p>
                <p className={styles.outcomeText}>{phase === "error" ? error : phase === "empty" ? `${total} updates, none worth your time.` : "Your next digest is ready tomorrow at 09:00."}</p>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </AutoHeight>

      <footer className={styles.footer}>
        <Swap id={flash || "model"} reduced={reduced} className={styles.status}>
          {flash ? <><ArrowUpRight size={14} strokeWidth={2} aria-hidden="true" className={styles.statusIcon} /><span className={styles.statusText}>{flash}<span className={styles.simTag}> · simulated</span></span></>
            : <>{model.mark ?? null}<span className={styles.statusText}>{model.name}</span></>}
        </Swap>
        <Button ref={action} className={styles.action} variant={button.variant} onClick={onAction}>{button.label}</Button>
      </footer>

      <p className={styles.srOnly} aria-live="polite" aria-atomic="true">{notice}</p>
    </div>
  );
}

interface DigestRowProps {
  item: CatchUpItem;
  words: string[];
  shown: number;
  started: boolean;
  uid: string;
  hrefMode: boolean;
  onOpen: () => void;
  onRead: () => void;
}

function DigestRow({ item, words, shown, started, uid, hrefMode, onOpen, onRead }: DigestRowProps) {
  const complete = shown >= words.length;
  const people = item.people ?? [];
  const lead = people[0]?.name;
  const meta = [lead ? `${lead}${people.length > 1 ? ` +${people.length - 1}` : ""}` : "", item.context ?? "", item.when ?? ""].filter(Boolean);
  const source = sourceNames[item.source];
  const openLabel = `Open in ${source}`;
  const actionProps = { tabIndex: complete ? 0 : -1, "aria-hidden": complete ? undefined : true } as const;
  return (
    <div className={styles.row} data-started={started || undefined} data-complete={complete || undefined}>
      <SourceMark source={item.source} className={[styles.mark, styles.rowMark].join(" ")} />
      <div className={styles.rowBody}>
        <p className={styles.text} aria-hidden={started ? undefined : true}>
          <span className={styles.srOnly}>{source}: </span>
          {words.map((word, index) => <span key={index} className={styles.word} data-on={index < shown || undefined}>{word}{index < words.length - 1 ? " " : ""}</span>)}
          <span className={styles.skeletonText} aria-hidden="true" />
        </p>
        <p className={styles.meta} aria-hidden={complete ? undefined : true}>
          {people.length ? <span className={styles.faces}>{people.slice(0, 3).map(person => <Face key={person.name} person={person} />)}</span> : null}
          <span className={styles.metaText}>{meta.join(" · ")}</span>
          <span className={styles.skeletonMeta} aria-hidden="true" />
        </p>
      </div>
      <div className={styles.actions}>
        <Tooltip content={openLabel}>
          {hrefMode
            ? <a className={styles.iconButton} href={item.href} target="_blank" rel="noreferrer" aria-label={openLabel} {...actionProps}><ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" /></a>
            : <button type="button" className={styles.iconButton} aria-label={openLabel} onClick={onOpen} {...actionProps}><ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" /></button>}
        </Tooltip>
        <Tooltip content="Mark as read">
          <button type="button" id={`${uid}-read-${item.id}`} className={styles.iconButton} aria-label="Mark as read" onClick={onRead} {...actionProps}><Check size={16} strokeWidth={2} aria-hidden="true" /></button>
        </Tooltip>
      </div>
    </div>
  );
}

function Face({ person }: { person: CatchUpPerson }) {
  const initials = person.name.split(/\s+/).map(part => part[0] ?? "").join("").slice(0, 2).toUpperCase();
  return person.avatar
    // eslint-disable-next-line @next/next/no-img-element
    ? <img className={styles.face} src={person.avatar} alt="" title={person.name} width={18} height={18} loading="lazy" decoding="async" />
    : <span className={styles.face} title={person.name} aria-hidden="true">{initials}</span>;
}

/** A single crossfade between text states: the old one fades out fast, the new one fades in with a 2px rise. */
function Swap({ id, reduced, className, children }: { id: string; reduced: boolean; className?: string; children: ReactNode }) {
  return <span className={[styles.swap, className].filter(Boolean).join(" ")}>
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span key={id} className={styles.swapItem} initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0, transition: fadeIn }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant, ease } }}>{children}</motion.span>
    </AnimatePresence>
  </span>;
}

/** Animates to the measured height of its content, without bounce. With instant on, it follows the content frame by frame. */
function AutoHeight({ children, reduced, instant }: { children: ReactNode; reduced: boolean; instant: boolean }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");
  useLayoutEffect(() => {
    const node = inner.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => { if (entry) setHeight(entry.borderBoxSize?.[0]?.blockSize ?? node.offsetHeight); });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return <motion.div className={styles.autoHeight} initial={false} animate={{ height }} transition={reduced || instant ? { duration: 0 } : glide}>
    <div ref={inner}>{children}</div>
  </motion.div>;
}

export default CatchUp;
