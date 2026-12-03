"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Transition } from "motion/react";
import { AlertTriangle, ArrowUp, CalendarDays, Check, ChevronLeft, ChevronRight, Clock, Sparkles, Sun, Users } from "lucide-react";
import { Button } from "../../button/button";
import { CopyButton } from "../../copy-button/copy-button";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { GoogleCalendarMark, GoogleMeetMark, OutlookMark } from "./smart-scheduler-marks";
import {
  defaultQuery as sampleQuery, findScheduleSlots, formatRange, hourLabel, inviteTitle, parseScheduleRequest, sampleDirectory, sampleOrganizer,
} from "./smart-scheduler-data";
import type { BusyBlock, InviteDraft, ScheduleRequest, SchedulerPerson, SlotSuggestion, TimeWindow } from "./smart-scheduler-data";
import styles from "./smart-scheduler.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export type { BusyBlock, CalendarProvider, InviteDraft, ScheduleRequest, SchedulerDay, SchedulerPerson, SlotConflict, SlotSuggestion, TimeWindow } from "./smart-scheduler-data";
export { findScheduleSlots, parseScheduleRequest, sampleDirectory, sampleOrganizer } from "./smart-scheduler-data";

export interface SmartSchedulerProps {
  /** The request in the field on first render. Defaults to a sample request. */
  defaultQuery?: string;
  placeholder?: string;
  /** The person sending the invite. Shown as "You" in the availability strips. */
  organizer?: SchedulerPerson;
  /** People the parser can match by first name. Used by the built in parser only. */
  directory?: SchedulerPerson[];
  /** Turns plain language into a request (your LLM call). Throw an Error with a short message to show it. Defaults to a local parser. */
  parse?: (query: string, signal: AbortSignal) => Promise<ScheduleRequest>;
  /** Returns up to 3 ranked slots, each with every attendee's busy blocks for that day. Defaults to the sample calendars. */
  findSlots?: (request: ScheduleRequest, signal: AbortSignal) => Promise<SlotSuggestion[]>;
  /** Sends the invite. Reject to show a retry. Defaults to a simulated send that sends nothing. */
  onSend?: (invite: InviteDraft, signal: AbortSignal) => Promise<void>;
  /** Called when a slot is picked and the draft invite opens. */
  onPick?: (slot: SlotSuggestion) => void;
  /** The video link on the draft. Defaults to a sample Google Meet link. */
  meetLink?: string;
  /** Short time zone label shown beside times. Defaults to "ET". */
  timeZone?: string;
  /** Plays the request, picks the best slot and sends, on a loop, until someone interacts. Defaults to true when no data props are passed. */
  autoPlay?: boolean;
  className?: string;
}

type Phase = "idle" | "parsing" | "checking" | "slots" | "empty" | "error" | "invite" | "sending" | "sent";

const ROW = 24;
const ROW_GAP = 8;
const SLOT = 56;
const SLOT_GAP = 4;
const ease = [0.22, 1, 0.36, 1] as const;
const slide: Transition = { ...motionTokens.spring.snappy };
const fadeIn: Transition = { duration: motionTokens.duration.fast, ease };
const fadeOut: Transition = { duration: motionTokens.duration.instant, ease };
const firstName = (person: SchedulerPerson) => person.name.split(" ")[0];
const listNames = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const id = window.setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { window.clearTimeout(id); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
  });
}

/**
 * Natural language scheduling in one card. A request like "30 min with Maya and Leo next week, mornings" is read into chips,
 * the best three slots are ranked across everyone's calendars with an availability strip per person and conflicts called out,
 * and picking a slot opens a draft invite with a Google Meet link and a send button. With no props it plays a simulated run.
 */
export function SmartScheduler({
  defaultQuery = sampleQuery,
  placeholder = "Find 30 min with Maya next week",
  organizer = sampleOrganizer,
  directory = sampleDirectory,
  parse,
  findSlots,
  onSend,
  onPick,
  meetLink = "meet.google.com/kfq-rvwp-zte",
  timeZone = "ET",
  autoPlay,
  className,
}: SmartSchedulerProps) {
  const reduced = useReducedMotion() ?? false;
  const simulated = !parse && !findSlots && !onSend;
  const [auto, setAuto] = useState(autoPlay ?? simulated);
  const [query, setQuery] = useState(defaultQuery);
  const [phase, setPhase] = useState<Phase>("idle");
  const [request, setRequest] = useState<ScheduleRequest | null>(null);
  const [slots, setSlots] = useState<SlotSuggestion[]>([]);
  const [preview, setPreview] = useState<number | null>(null);
  /** Arrow keys land the highlight instantly; only the pointer glides it. */
  const [keyNav, setKeyNav] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [sendError, setSendError] = useState("");
  const [notice, setNotice] = useState("");
  const [demoStep, setDemoStep] = useState(0);
  const [visible, setVisible] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const slotRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const run = useCallback(async (text: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    setPhase("parsing"); setRequest(null); setSlots([]); setPreview(null); setPicked(null); setError(""); setSendError(""); setDemoStep(0);
    setNotice("Reading your request");
    try {
      const parsed = parse ? await parse(text, signal) : (await wait(650, signal), parseScheduleRequest(text, directory));
      if (signal.aborted) return;
      setRequest(parsed);
      setPhase("checking");
      setNotice(`Read ${parsed.duration} min with ${listNames(parsed.people.map(firstName))}, ${parsed.range.label.toLowerCase()}, ${parsed.window.label.toLowerCase()}. Checking calendars.`);
      const found = findSlots ? await findSlots(parsed, signal) : (await wait(850, signal), findScheduleSlots(parsed, organizer));
      if (signal.aborted) return;
      const top = found.slice(0, 3);
      setSlots(top);
      setPhase(top.length ? "slots" : "empty");
      setNotice(top.length ? `${top.length} times found. Best: ${top[0].day.label}, ${formatRange(top[0].start, top[0].end)}.` : "No time works for everyone in that range.");
    } catch (caught) {
      if (signal.aborted) return;
      const message = caught instanceof Error && caught.message ? caught.message : "Couldn’t read that request.";
      setError(message); setPhase("error"); setNotice(message);
    }
  }, [parse, findSlots, directory, organizer]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const pick = useCallback((index: number) => {
    const slot = slots[index];
    if (!slot || !request) return;
    setPicked(index); setPreview(null); setSendError("");
    setTitle(inviteTitle(request.people));
    setPhase("invite");
    setNotice(`Draft invite for ${slot.day.label}, ${formatRange(slot.start, slot.end)}.`);
    onPick?.(slot);
  }, [slots, request, onPick]);

  const back = useCallback(() => {
    abortRef.current?.abort();
    setPhase("slots"); setSendError(""); setNotice("Back to suggested times.");
  }, []);

  const send = useCallback(async () => {
    const slot = picked === null ? undefined : slots[picked];
    if (!slot || !request) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const draft: InviteDraft = { title: title.trim() || inviteTitle(request.people), slot, organizer, people: request.people, meetLink, timeZone };
    setPhase("sending"); setSendError(""); setNotice("Sending invite");
    try {
      if (onSend) await onSend(draft, controller.signal);
      else await wait(800, controller.signal);
      if (controller.signal.aborted) return;
      setPhase("sent");
      const names = listNames(request.people.map((p) => p.name));
      setNotice(onSend ? `Invite sent to ${names}.` : `Invite sent to ${names}. Simulated, nothing was sent.`);
    } catch {
      if (controller.signal.aborted) return;
      setPhase("invite"); setSendError("Couldn’t send. Try again."); setNotice("The invite couldn’t be sent. Try again.");
    }
  }, [picked, slots, request, title, organizer, meetLink, timeZone, onSend]);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setQuery(defaultQuery); setPhase("idle"); setRequest(null); setSlots([]); setPreview(null); setPicked(null); setTitle(""); setError(""); setSendError(""); setDemoStep(0); setNotice("");
  }, [defaultQuery]);

  // Pause the demo loop while the card is off screen.
  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { threshold: 0.2 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Reduced motion: no loop, open straight on the ranked times.
  const ranOnce = useRef(false);
  useEffect(() => {
    if (!reduced || !auto || ranOnce.current) return;
    ranOnce.current = true;
    setAuto(false);
    void run(defaultQuery);
  }, [reduced, auto, run, defaultQuery]);

  // The demo script: read, preview each slot, pick the best, send, start over.
  useEffect(() => {
    if (!auto || !visible || reduced) return;
    let delay = 0;
    let step: (() => void) | null = null;
    if (phase === "idle") { delay = 1100; step = () => void run(query); }
    else if (phase === "slots") {
      const script: [number, () => void][] = [
        [900, () => setPreview(1)], [700, () => setPreview(2)], [700, () => setPreview(0)], [520, () => pick(0)],
      ];
      const entry = script[demoStep];
      if (entry) { delay = entry[0]; step = () => { entry[1](); setDemoStep((value) => value + 1); }; }
    }
    else if (phase === "invite") { delay = 1300; step = () => void send(); }
    else if (phase === "sent" || phase === "empty" || phase === "error") { delay = 2600; step = reset; }
    if (!step) return;
    const id = window.setTimeout(step, delay);
    return () => window.clearTimeout(id);
  }, [auto, visible, reduced, phase, demoStep, query, run, pick, send, reset]);

  const stopDemo = () => { if (auto) setAuto(false); };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!query.trim()) return;
    void run(query);
  };

  const widen = () => {
    const next = query.replace(/,?\s*\b(in the )?(mornings?|afternoons?)\b/gi, "").trim();
    setQuery(next);
    void run(next);
  };

  const onSlotKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    setKeyNav(true);
    const next = (index + (event.key === "ArrowDown" ? 1 : -1) + slots.length) % slots.length;
    slotRefs.current[next]?.focus();
  };

  const working = phase === "parsing" || phase === "checking";
  const inInvite = phase === "invite" || phase === "sending" || phase === "sent";
  const active = inInvite ? picked ?? 0 : phase === "slots" ? preview ?? 0 : null;
  const activeSlot = active === null ? null : slots[active] ?? null;
  const attendees = request ? [organizer, ...request.people] : null;
  const view = phase === "parsing" || phase === "checking" ? "loading" : inInvite ? "invite" : phase;
  const pickedSlot = picked === null ? null : slots[picked] ?? null;

  return (
    <div
      ref={rootRef}
      className={[styles.root, className].filter(Boolean).join(" ")}
      onPointerDown={stopDemo}
      onKeyDown={(event) => {
        stopDemo();
        if (event.key === "Escape" && phase === "invite") { event.preventDefault(); back(); }
      }}
    >
      <form className={styles.form} onSubmit={submit} role="search" aria-label="Schedule a meeting">
        <div className={styles.field} onPointerDown={(event) => { if (event.target === event.currentTarget) { event.preventDefault(); inputRef.current?.focus(); } }}>
          <Sparkles className={styles.fieldIcon} size={16} aria-hidden="true" />
          <input
            ref={inputRef}
            aria-label="Describe the meeting"
            className={styles.input}
            value={query}
            placeholder={placeholder}
            onChange={(event) => { stopDemo(); setQuery(event.target.value); }}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
          />
          <Button type="submit" size="sm" className={styles.submit} loading={working} disabled={!query.trim()} aria-label="Find times">
            <ArrowUp size={16} aria-hidden="true" /><span className={styles.submitLabel}>Find times</span>
          </Button>
        </div>
      </form>

      <Chips phase={phase} request={request} />

      <Availability
        attendees={attendees}
        organizerId={organizer.id}
        slot={activeSlot}
        window={request?.window ?? null}
        checking={phase === "checking"}
        calendars={attendees?.length ?? 0}
        timeZone={timeZone}
      />

      <div className={styles.body}>
        <AnimatePresence initial={false}>
          <motion.div
            key={view}
            className={styles.view}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: fadeIn }}
            exit={{ opacity: 0, transition: fadeOut }}
          >
            {view === "idle" && <p className={styles.hint}>Ranked times across everyone{"’"}s calendars appear here</p>}
            {view === "loading" && <SlotSkeleton />}
            {view === "slots" && (
              <div className={styles.slotList} onPointerLeave={() => setPreview(null)}>
                <motion.div
                  className={styles.highlight}
                  aria-hidden="true"
                  initial={false}
                  animate={{ y: (active ?? 0) * (SLOT + SLOT_GAP) }}
                  transition={reduced || keyNav ? { duration: 0 } : slide}
                />
                <ul className={styles.slots} aria-label="Suggested times">
                  {slots.map((slot, index) => (
                    <li key={slot.id}>
                      <button
                        ref={(node) => { slotRefs.current[index] = node; }}
                        type="button"
                        className={styles.slot}
                        data-active={active === index || undefined}
                        onPointerEnter={() => { setKeyNav(false); setPreview(index); }}
                        onFocus={() => setPreview(index)}
                        onClick={() => pick(index)}
                        onKeyDown={(event) => onSlotKey(event, index)}
                      >
                        <span className={styles.slotMain}>
                          <span className={styles.slotTop}>
                            <span className={styles.slotDay}>{slot.day.label}</span>
                            <span className={styles.slotTime}>{formatRange(slot.start, slot.end)}</span>
                          </span>
                          <span className={styles.slotReason} data-tone={slot.conflicts.length ? "warn" : "ok"}>
                            {slot.conflicts.length ? <AlertTriangle size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                            <span className={styles.truncate}>{slot.reason}</span>
                          </span>
                        </span>
                        <span className={styles.slotEnd}>
                          {index === 0 && <span className={styles.best}>Best</span>}
                          <ChevronRight className={styles.chevron} size={16} aria-hidden="true" />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {view === "empty" && (
              <div className={styles.state}>
                <p className={styles.stateTitle}>No time works for everyone</p>
                <p className={styles.stateText}>{request ? `${request.duration} min, ${request.range.label.toLowerCase()}, ${request.window.label.toLowerCase()}` : "Try a wider range"}</p>
                {request && request.window.id !== "any" && <Button size="sm" variant="secondary" onClick={widen}>Try any time of day</Button>}
              </div>
            )}
            {view === "error" && (
              <div className={styles.state}>
                <p className={styles.stateTitle}><AlertTriangle className={styles.warnIcon} size={14} aria-hidden="true" />{error}</p>
                <p className={styles.stateText}>Try {"“"}{sampleQuery}{"”"}</p>
              </div>
            )}
            {view === "invite" && pickedSlot && request && (
              <Invite
                title={title}
                onTitle={setTitle}
                slot={pickedSlot}
                people={request.people}
                organizer={organizer}
                meetLink={meetLink}
                timeZone={timeZone}
                phase={phase}
                sendError={sendError}
                simulated={!onSend}
                onBack={back}
                onSend={() => void send()}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      <span className={styles.srOnly} role="status" aria-live="polite">{notice}</span>
    </div>
  );
}

function Avatar({ person, size = 20 }: { person: SchedulerPerson; size?: number }) {
  const initials = person.name.split(" ").map((part) => part[0]).join("").slice(0, 2);
  return person.avatar
    // eslint-disable-next-line @next/next/no-img-element
    ? <img className={styles.avatar} src={person.avatar} alt="" width={size} height={size} style={{ width: size, height: size }} />
    : <span className={styles.avatar} style={{ width: size, height: size }} aria-hidden="true">{initials}</span>;
}

function CalendarMark({ person }: { person: SchedulerPerson }) {
  if (person.calendar === "outlook") return <OutlookMark className={styles.mark} title="Outlook calendar" />;
  if (person.calendar === "google") return <GoogleCalendarMark className={styles.mark} title="Google Calendar" />;
  return null;
}

function Chips({ phase, request }: { phase: Phase; request: ScheduleRequest | null }) {
  const items: { key: string; node: ReactNode }[] = request ? [
    { key: "duration", node: <><Clock size={14} aria-hidden="true" />{request.duration} min</> },
    {
      key: "people",
      node: <>
        <span className={styles.stack} aria-hidden="true">{request.people.slice(0, 3).map((person) => <Avatar key={person.id} person={person} size={16} />)}</span>
        <span className={styles.truncate}>{request.people.map(firstName).join(", ")}</span>
      </>,
    },
    { key: "range", node: <><CalendarDays size={14} aria-hidden="true" />{request.range.label}<span className={styles.chipDetail}>{request.range.detail}</span></> },
    { key: "window", node: <><Sun size={14} aria-hidden="true" />{request.window.label}<span className={styles.chipDetail}>{hourLabel(request.window.start)}{"–"}{hourLabel(request.window.end)}</span></> },
  ] : [];
  return (
    <div className={styles.chips}>
      <AnimatePresence initial={false} mode="popLayout">
        {request ? (
          <motion.ul key="chips" className={styles.chipList} aria-label="What was understood" exit={{ opacity: 0, transition: fadeOut }}>
            {items.map((item, index) => (
              <motion.li
                key={item.key}
                className={styles.chip}
                initial={{ opacity: 0, y: 2 }}
                animate={{ opacity: 1, y: 0, transition: { ...fadeIn, delay: index * 0.04 } }}
              >
                {item.node}
              </motion.li>
            ))}
          </motion.ul>
        ) : (
          <motion.p key={phase === "parsing" ? "reading" : "hint"} className={styles.chipHint} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fadeIn }} exit={{ opacity: 0, transition: fadeOut }}>
            {phase === "parsing" ? <TextShimmer duration={1.2}>Reading your request</TextShimmer> : <><Users size={14} aria-hidden="true" />Duration, people, range and time of day</>}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

function Availability({ attendees, organizerId, slot, window, checking, calendars, timeZone }: {
  attendees: SchedulerPerson[] | null;
  organizerId: string;
  slot: SlotSuggestion | null;
  window: TimeWindow | null;
  checking: boolean;
  calendars: number;
  timeZone: string;
}) {
  const reduced = useReducedMotion() ?? false;
  const rows = attendees?.length ?? 3;
  const span = window ? window.end - window.start : 180;
  const pct = (minutes: number) => window ? Math.min(Math.max((minutes - window.start) / span, 0), 1) * 100 : 0;
  const ticks: number[] = [];
  if (window) {
    const step = span > 240 ? 120 : 60;
    for (let m = window.start; m <= window.end; m += step) ticks.push(m);
  }
  const headKey = checking ? "checking" : slot ? slot.day.id : "idle";
  // The column appears in place, then slides between slots.
  const [shown, setShown] = useState(false);
  const appearing = !!slot && !shown;
  if (!!slot !== shown) setShown(!!slot);

  return (
    <section className={styles.availability} aria-label="Availability">
      <div className={styles.availHead}>
        <span className={styles.availTitle}>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span key={headKey} className={styles.availTitleText} initial={{ opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0, transition: fadeIn }} exit={{ opacity: 0, transition: fadeOut }}>
              {checking ? <TextShimmer duration={1.2}>{`Checking ${calendars} calendars`}</TextShimmer> : slot ? slot.day.label : "Availability"}
            </motion.span>
          </AnimatePresence>
        </span>
        <span className={styles.availMeta}>{window ? `${hourLabel(window.start)}–${hourLabel(window.end)} ${timeZone}` : timeZone}</span>
      </div>

      <motion.div className={styles.rows} initial={false} animate={{ height: rows * ROW + (rows - 1) * ROW_GAP }} transition={reduced ? { duration: 0 } : slide}>
        {Array.from({ length: rows }, (_, index) => {
          const person = attendees?.[index];
          const blocks: BusyBlock[] = person && slot ? slot.busy[person.id] ?? [] : [];
          return (
            <div key={index} className={styles.row}>
              <div className={styles.person}>
                <AnimatePresence initial={false} mode="popLayout">
                  <motion.span key={person?.id ?? "placeholder"} className={styles.personInner} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fadeIn }} exit={{ opacity: 0, transition: fadeOut }}>
                    {person ? <>
                      <Avatar person={person} />
                      <span className={styles.personName}>{person.id === organizerId ? "You" : firstName(person)}</span>
                      <CalendarMark person={person} />
                    </> : <>
                      <span className={styles.avatarGhost} />
                      <span className={styles.nameGhost} />
                    </>}
                  </motion.span>
                </AnimatePresence>
              </div>
              <div className={styles.track} role="img" aria-label={person && slot ? `${person.id === organizerId ? "You" : person.name}: ${blocks.filter((block) => window && block.end > window.start && block.start < window.end).map((block) => `${block.title}${block.tentative ? " (tentative)" : ""}`).join(", ") || "free"}` : "No calendar loaded"}>
                <AnimatePresence initial={false}>
                  {window && blocks.filter((block) => block.end > window.start && block.start < window.end).map((block) => {
                    const conflict = !!slot && block.start < slot.end && block.end > slot.start;
                    return (
                      <motion.span
                        key={`${slot?.day.id}-${block.start}-${block.title}`}
                        className={styles.busy}
                        data-tentative={block.tentative || undefined}
                        data-conflict={conflict || undefined}
                        title={`${block.title}${block.tentative ? ", tentative" : ""}`}
                        style={{ left: `calc(${pct(block.start)}% + 1px)`, width: `calc(${pct(block.end) - pct(block.start)}% - 2px)` }}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1, transition: fadeIn }}
                        exit={{ opacity: 0, transition: fadeOut }}
                      />
                    );
                  })}
                </AnimatePresence>
              </div>
            </div>
          );
        })}
        <div className={styles.columnLayer} aria-hidden="true">
          <motion.span
            className={styles.column}
            initial={false}
            animate={slot && window ? { left: `${pct(slot.start)}%`, width: `${pct(slot.end) - pct(slot.start)}%`, opacity: 1 } : { opacity: 0 }}
            transition={reduced || appearing ? { duration: 0, opacity: fadeIn } : { left: slide, width: slide, opacity: fadeIn }}
          />
        </div>
      </motion.div>

      <div className={styles.axis} aria-hidden="true">
        {ticks.map((minutes, index) => (
          <span key={minutes} className={styles.tick} data-edge={index === 0 ? "start" : index === ticks.length - 1 ? "end" : undefined} style={{ left: `${pct(minutes)}%` }}>
            {hourLabel(minutes)}
          </span>
        ))}
      </div>
    </section>
  );
}

function SlotSkeleton() {
  return (
    <div className={styles.slotList} aria-hidden="true">
      <ul className={styles.slots}>
        {[0, 1, 2].map((index) => (
          <li key={index} className={styles.skeletonRow}>
            <span className={styles.skeletonBar} style={{ width: `${46 - index * 6}%` }} />
            <span className={styles.skeletonBar} data-short style={{ width: `${62 - index * 8}%` }} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Invite({ title, onTitle, slot, people, organizer, meetLink, timeZone, phase, sendError, simulated, onBack, onSend }: {
  title: string;
  onTitle: (value: string) => void;
  slot: SlotSuggestion;
  people: SchedulerPerson[];
  organizer: SchedulerPerson;
  meetLink: string;
  timeZone: string;
  phase: Phase;
  sendError: string;
  simulated: boolean;
  onBack: () => void;
  onSend: () => void;
}) {
  const sending = phase === "sending";
  const sent = phase === "sent";
  return (
    <div className={styles.invite}>
      <input className={styles.titleInput} value={title} onChange={(event) => onTitle(event.target.value)} aria-label="Invite title" disabled={sent} />
      <ul className={styles.details}>
        <li className={styles.detail}>
          <CalendarDays size={14} aria-hidden="true" />
          <span className={styles.truncate}>{slot.day.label} <span className={styles.dot}>{"·"}</span> {formatRange(slot.start, slot.end)} {timeZone}</span>
        </li>
        <li className={styles.detail}>
          <GoogleMeetMark className={styles.mark} />
          <span className={styles.truncate}>{meetLink}</span>
          <CopyButton value={`https://${meetLink.replace(/^https?:\/\//, "")}`} iconOnly variant="plain" label="Copy Meet link" className={styles.copy} />
        </li>
        <li className={styles.detail}>
          <span className={styles.stack} aria-hidden="true">{[organizer, ...people].slice(0, 4).map((person) => <Avatar key={person.id} person={person} size={16} />)}</span>
          <span className={styles.truncate}>{people.map((person) => person.name).join(", ")}<span className={styles.muted}> and you</span></span>
        </li>
      </ul>
      <div className={styles.actions}>
        <Button variant="ghost" size="sm" onClick={onBack} disabled={sending || sent}>
          <ChevronLeft size={16} aria-hidden="true" />Back
        </Button>
        <span className={styles.sendStatus}>
          <AnimatePresence initial={false} mode="popLayout">
            {sendError ? (
              <motion.span key="error" className={styles.sendStatusInner} data-tone="warn" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fadeIn }} exit={{ opacity: 0, transition: fadeOut }}>
                <AlertTriangle size={14} aria-hidden="true" /><span className={styles.truncate}>{sendError}</span>
              </motion.span>
            ) : sent ? (
              <motion.span key="sent" className={styles.sendStatusInner} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fadeIn }} exit={{ opacity: 0, transition: fadeOut }}>
                <span className={styles.truncate}>{simulated ? "Simulated, nothing was sent" : `Sent to ${people.length} ${people.length === 1 ? "guest" : "guests"}`}</span>
              </motion.span>
            ) : null}
          </AnimatePresence>
        </span>
        <Button size="sm" className={styles.sendButton} loading={sending} aria-disabled={sent || undefined} onClick={sent ? undefined : onSend}>
          {sent ? <><Check size={16} aria-hidden="true" />Sent</> : "Send invite"}
        </Button>
      </div>
    </div>
  );
}

export default SmartScheduler;
