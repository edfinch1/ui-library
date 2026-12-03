"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { useReducedMotion } from "motion/react";
import { CircleAlert, CircleCheck, DollarSign, MessageSquareWarning, Pause, Play, RotateCcw, Swords, TriangleAlert } from "lucide-react";
import { Avatar } from "../../avatar/avatar";
import { Checkbox } from "../../checkbox/checkbox";
import { CopyButton } from "../../copy-button/copy-button";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { callInsightsMoments, callInsightsNextSteps, callInsightsSpeakers, callInsightsSummary } from "./call-insights-data";
import type { CallDetails, CallMoment, CallMomentType, CallNextStep, CallRisk, CallSpeaker } from "./call-insights-data";
import { ClaudeMark, RampMark, ZoomMark } from "./call-insights-marks";
import styles from "./call-insights.module.css";

export type { CallDetails, CallMoment, CallMomentType, CallNextStep, CallRisk, CallSpeaker } from "./call-insights-data";
export { callInsightsMoments, callInsightsNextSteps, callInsightsSpeakers, callInsightsSummary } from "./call-insights-data";

export const callInsightsCall: CallDetails = {
  title: "Data platform evaluation",
  company: "Ramp",
  logo: <RampMark width={20} height={20} />,
  platform: "Zoom",
  platformMark: <ZoomMark width={14} height={14} />,
  date: "Oct 22, 2026",
  duration: 2052,
};

export interface CallInsightsProps {
  /** Title, company, logo, platform, date and length. Defaults to a 34 minute Ramp evaluation on Zoom. */
  call?: CallDetails;
  /** Everyone on the call with their talk time. */
  speakers?: CallSpeaker[];
  /** Flagged moments on the timeline. Selecting one shows its quote and clip. */
  moments?: CallMoment[];
  /** AI summary. Streams in once when the card first scrolls into view. */
  summary?: string;
  /** Model credited on the summary. */
  summaryModel?: string;
  /** Next steps with owners. Each starts unchecked unless `done` is set. */
  nextSteps?: CallNextStep[];
  /** Fixed deal risk. When omitted it follows the open risk steps: all open is high, none open is low. */
  risk?: CallRisk;
  /** Cycles through the moments and plays each clip until someone interacts. Off with reduced motion. */
  autoPlay?: boolean;
  defaultMomentId?: string;
  /** Resolves when a clip is ready to play. Abort the work when the signal fires. Without it, loading is simulated. */
  loadClip?: (moment: CallMoment, signal: AbortSignal) => Promise<void>;
  onMomentChange?: (moment: CallMoment) => void;
  onNextStepChange?: (step: CallNextStep, done: boolean) => void;
  className?: string;
}

type PlayState = "idle" | "loading" | "playing" | "paused" | "error";

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const pad = (n: number) => String(n).padStart(2, "0");
/** 06:41 on the call clock. */
const clock = (seconds: number) => `${pad(Math.floor(seconds / 60))}:${pad(Math.floor(seconds % 60))}`;
/** 0:04 inside a clip. */
const clipClock = (seconds: number) => `${Math.floor(seconds / 60)}:${pad(Math.floor(seconds % 60))}`;

const momentMeta: Record<CallMomentType, { label: string; icon: ReactNode }> = {
  pricing: { label: "Pricing", icon: <DollarSign size={14} strokeWidth={1.75} aria-hidden="true" /> },
  competitor: { label: "Competitor", icon: <Swords size={14} strokeWidth={1.75} aria-hidden="true" /> },
  objection: { label: "Objection", icon: <MessageSquareWarning size={14} strokeWidth={1.75} aria-hidden="true" /> },
};

const riskMeta: Record<CallRisk, { label: string; icon: ReactNode }> = {
  high: { label: "High risk", icon: <TriangleAlert size={14} strokeWidth={1.75} aria-hidden="true" /> },
  medium: { label: "Medium risk", icon: <CircleAlert size={14} strokeWidth={1.75} aria-hidden="true" /> },
  low: { label: "Low risk", icon: <CircleCheck size={14} strokeWidth={1.75} aria-hidden="true" /> },
};

export function deriveRisk(steps: CallNextStep[], done: Record<string, boolean>): CallRisk {
  const tracked = steps.filter(step => step.risk !== false);
  const open = tracked.filter(step => !done[step.id]).length;
  if (open === 0) return "low";
  return open >= Math.max(2, tracked.length) ? "high" : "medium";
}

/** Waveform heights for a clip: a speech envelope with a seeded texture, so every quote has its own shape. */
const BARS = 52;
function waveform(seed: number) {
  return Array.from({ length: BARS }, (_, i) => {
    const t = i / (BARS - 1);
    const envelope = Math.sin(Math.PI * Math.min(1, t * 1.15 + .02)) * .55 + .35;
    const texture = Math.abs(Math.sin(i * .9 + seed * 1.7) * Math.cos(i * .37 + seed * .6));
    return Math.max(.22, Math.min(1, envelope * (.45 + texture * .75)));
  });
}

/** Summary streaming: 3 to 8 words per tick every 35ms, each chunk only fades in. */
const CHUNKS = [4, 6, 3, 7, 5, 8, 4, 6];
function chunkWords(text: string) {
  const words = text.split(/(\s+)/).filter(Boolean);
  const out: string[] = [];
  let index = 0, step = 0;
  while (index < words.length) {
    const size = CHUNKS[step++ % CHUNKS.length] * 2;
    out.push(words.slice(index, index + size).join(""));
    index += size;
  }
  return out;
}

function Spinner() {
  return <svg className={styles.spinner} width={14} height={14} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity=".3" strokeWidth="2" />
    <path d="M8 2a6 6 0 0 1 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>;
}

function SectionHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return <div className={styles.sectionHead}>
    <h3 className={styles.sectionTitle}>{title}</h3>
    {children ? <div className={styles.sectionMeta}>{children}</div> : null}
  </div>;
}

/**
 * A sales call distilled into one card: who talked how much, the moments that matter on a timeline, the AI summary,
 * next steps with owners and a deal risk chip that follows them. Clips are simulated unless `loadClip` is wired.
 */
export function CallInsights({
  call = callInsightsCall,
  speakers = callInsightsSpeakers,
  moments = callInsightsMoments,
  summary = callInsightsSummary,
  summaryModel = "Claude Sonnet 5.5",
  nextSteps = callInsightsNextSteps,
  risk: riskProp,
  autoPlay = true,
  defaultMomentId,
  loadClip,
  onMomentChange,
  onNextStepChange,
  className,
}: CallInsightsProps) {
  const reduced = !!useReducedMotion();
  const root = useRef<HTMLElement>(null);
  const [inView, setInView] = useState(false);
  const [seen, setSeen] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    const node = root.current;
    if (!node || typeof IntersectionObserver === "undefined") { setInView(true); setSeen(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      setInView(entry.isIntersecting);
      if (entry.isIntersecting) setSeen(true);
    }, { threshold: .2 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const speakerById = useMemo(() => new Map(speakers.map(speaker => [speaker.id, speaker])), [speakers]);
  const speakerFor = useCallback((id: string) => speakerById.get(id) ?? { id, name: "Unknown speaker", side: "external" as const, talk: 0 }, [speakerById]);

  /* Talk time, grouped by side so the split between your team and the prospect reads at a glance. */
  const talk = useMemo(() => {
    const total = speakers.reduce((sum, speaker) => sum + Math.max(0, speaker.talk), 0) || 1;
    const ordered = [...speakers.filter(s => s.side === "internal"), ...speakers.filter(s => s.side === "external")];
    const tone = { internal: 0, external: 0 };
    const rows = ordered.map(speaker => {
      const share = Math.max(0, speaker.talk) / total * 100;
      const color = speaker.side === "internal" ? (tone.internal++ === 0 ? "var(--series-1)" : "color-mix(in oklab, var(--series-1) 50%, var(--surface))")
        : (tone.external++ === 0 ? "var(--series-2)" : "color-mix(in oklab, var(--series-2) 50%, var(--surface))");
      return { speaker, share, color };
    });
    const internal = Math.round(rows.filter(r => r.speaker.side === "internal").reduce((sum, r) => sum + r.share, 0));
    return { rows, internal, external: 100 - internal };
  }, [speakers]);
  const [hoverSpeaker, setHoverSpeaker] = useState<string>();

  /* Moments and the clip player. Position lives in a ref and paints through a CSS variable, so playback never re-renders per frame. */
  const [selectedId, setSelectedId] = useState(() => defaultMomentId ?? moments[0]?.id);
  const moment = moments.find(m => m.id === selectedId) ?? moments[0];
  const [play, setPlay] = useState<PlayState>("idle");
  const [shown, setShown] = useState(0);
  const position = useRef(0);
  const wave = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const endTimer = useRef<number | undefined>(undefined);
  const [tour, setTour] = useState(autoPlay);
  const tourOn = tour && !reduced && moments.length > 0;
  const tourRef = useRef(tourOn);
  useEffect(() => { tourRef.current = tourOn; }, [tourOn]);
  const kicked = useRef(false);
  const [cycle, setCycle] = useState(0);

  const paint = useCallback((seconds: number, clip: number) => {
    position.current = seconds;
    wave.current?.style.setProperty("--p", String(clip ? Math.min(1, seconds / clip) : 0));
    const whole = Math.floor(seconds);
    setShown(prev => prev === whole ? prev : whole);
  }, []);

  const select = useCallback((next: CallMoment) => {
    abort.current?.abort();
    window.clearTimeout(endTimer.current);
    paint(0, next.clip);
    setPlay("idle");
    setSelectedId(next.id);
    setCycle(count => count + 1);
    onMomentChange?.(next);
  }, [onMomentChange, paint]);

  const start = useCallback(async (target: CallMoment) => {
    window.clearTimeout(endTimer.current);
    if (position.current >= target.clip) paint(0, target.clip);
    if (position.current > 0) { setPlay("playing"); return; }
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setPlay("loading");
    const load = loadClip ?? ((_: CallMoment, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(resolve, 260);
      signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
    }));
    try { await load(target, controller.signal); }
    catch {
      if (controller.signal.aborted) return;
      setPlay("error");
      setStatus("The clip could not be loaded.");
      return;
    }
    if (controller.signal.aborted) return;
    setPlay("playing");
    setStatus(`Playing the ${clock(target.at)} clip from ${speakerFor(target.speakerId).name}. Simulated, no audio.`);
  }, [loadClip, paint, speakerFor]);

  const finish = useCallback((target: CallMoment) => {
    setPlay("idle");
    endTimer.current = window.setTimeout(() => {
      paint(0, target.clip);
      if (!tourRef.current) return;
      const index = moments.findIndex(m => m.id === target.id);
      select(moments[(index + 1) % moments.length]);
    }, 520);
  }, [moments, paint, select]);

  useEffect(() => {
    if (play !== "playing" || !inView || !moment) return;
    let frame = 0, last = performance.now();
    const tick = (now: number) => {
      const next = Math.min(moment.clip, position.current + (now - last) / 1000);
      last = now;
      paint(next, moment.clip);
      if (next >= moment.clip) { finish(moment); return; }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [play, inView, moment, paint, finish]);

  /* The tour: wait a beat on each idle moment, then play it. The first start waits for the summary to land. */
  useEffect(() => {
    if (!tourOn || !inView || play !== "idle" || !moment || position.current > 0) return;
    const timer = window.setTimeout(() => { kicked.current = true; void start(moment); }, kicked.current ? 640 : 2200);
    return () => window.clearTimeout(timer);
  }, [tourOn, inView, play, moment, start, cycle]);

  useEffect(() => () => { abort.current?.abort(); window.clearTimeout(endTimer.current); }, []);

  const stopTour = () => { if (tour) setTour(false); };

  const toggle = () => {
    if (!moment) return;
    if (play === "playing") { setPlay("paused"); setStatus("Paused."); return; }
    if (play === "loading") { abort.current?.abort(); setPlay("idle"); return; }
    if (play === "error") paint(0, moment.clip);
    void start(moment);
  };

  const markerKeys = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = moments.length - 1;
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? Math.min(last, index + 1)
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? Math.max(0, index - 1)
      : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (next < 0) return;
    event.preventDefault();
    select(moments[next]);
    root.current?.querySelector<HTMLButtonElement>(`[data-marker="${moments[next].id}"]`)?.focus();
  };

  /* Seeking: press or drag across the waveform, or use the arrow keys on it. */
  const seekTo = (clientX: number, element: HTMLElement) => {
    if (!moment || play === "error" || play === "loading") return;
    const box = element.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - box.left) / box.width));
    window.clearTimeout(endTimer.current);
    paint(ratio * moment.clip, moment.clip);
    if (play === "idle") setPlay("paused");
  };
  const seekPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.type === "pointerdown") event.currentTarget.setPointerCapture(event.pointerId);
    else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    seekTo(event.clientX, event.currentTarget);
  };
  const seekKeys = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!moment || play === "error" || play === "loading") return;
    const step = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
    const target = step ? position.current + step : event.key === "Home" ? 0 : event.key === "End" ? moment.clip - .01 : -1;
    if (target < 0 && !step) return;
    event.preventDefault();
    paint(Math.min(moment.clip - .01, Math.max(0, target)), moment.clip);
    if (play === "idle") setPlay("paused");
  };

  const bars = useMemo(() => moment ? waveform(moment.at % 97) : waveform(1), [moment]);

  /* Summary: a short thinking beat, then fast chunked streaming over a reserved block, so the card never grows. */
  const chunks = useMemo(() => chunkWords(summary), [summary]);
  const [streamed, setStreamed] = useState(0);
  const [streamPhase, setPhase] = useState<"waiting" | "streaming" | "done">("waiting");
  const phase = reduced ? "done" : streamPhase;
  const visibleChunks = reduced ? chunks.length : streamed;
  useEffect(() => {
    if (!summary || reduced || !seen) return;
    let count = 0, interval = 0;
    const think = window.setTimeout(() => {
      setPhase("streaming");
      interval = window.setInterval(() => {
        count += 1;
        setStreamed(count);
        if (count >= chunks.length) { window.clearInterval(interval); setPhase("done"); }
      }, 35);
    }, 720);
    return () => { window.clearTimeout(think); window.clearInterval(interval); };
  }, [seen, reduced, summary, chunks]);

  /* Next steps and the risk they carry. */
  const [done, setDone] = useState<Record<string, boolean>>(() => Object.fromEntries(nextSteps.map(step => [step.id, !!step.done])));
  const risk = riskProp ?? deriveRisk(nextSteps, done);
  const doneCount = nextSteps.filter(step => done[step.id]).length;
  const setStep = (step: CallNextStep, value: boolean) => {
    const next = { ...done, [step.id]: value };
    setDone(next);
    onNextStepChange?.(step, value);
    const nextRisk = riskProp ?? deriveRisk(nextSteps, next);
    setStatus(`${value ? "Done" : "Reopened"}: ${step.label}.${nextRisk !== risk ? ` Deal risk is now ${nextRisk}.` : ""}`);
  };

  const meta = moment ? momentMeta[moment.type] : undefined;
  const duration = clock(call.duration);
  const minutes = Math.round(call.duration / 60);

  return <section ref={root} className={cx(styles.root, className)} aria-label={`${call.company} call insights`}
    onPointerDownCapture={stopTour} onKeyDownCapture={stopTour}>
    <span className={styles.srOnly} role="status" aria-live="polite">{status}</span>

    <header className={cx(styles.section, styles.header)} data-frame-keep="">
      <span className={styles.logo} role="img" aria-label={call.company}>{call.logo ?? call.company.slice(0, 1)}</span>
      <div className={styles.headText}>
        <h2 className={styles.title}>{call.title}</h2>
        <p className={styles.meta}>
          <span className={styles.company}>{call.company}<span className={styles.dot} aria-hidden="true">·</span></span>
          {call.platformMark ? <span className={styles.platform} role="img" aria-label={call.platform ?? "Meeting"}>{call.platformMark}</span> : null}
          {call.platform ? <span className={styles.platformName}>{call.platform}</span> : null}
          {call.platform || call.platformMark ? <span className={styles.dot} aria-hidden="true">·</span> : null}
          <span>{call.date}</span>
          <span className={styles.dot} aria-hidden="true">·</span>
          <span className={styles.num}>{minutes} min</span>
        </p>
      </div>
      <div className={styles.headAside}>
        <span className={styles.risk} data-risk={risk}>
          {(Object.keys(riskMeta) as CallRisk[]).map(key => <span key={key} className={styles.riskFace} data-active={key === risk || undefined} aria-hidden={key !== risk}>
            {riskMeta[key].icon}<span>{riskMeta[key].label}</span>
          </span>)}
        </span>
        <span className={styles.attendees} role="img" aria-label={`${speakers.length} attendees: ${speakers.map(s => s.name).join(", ")}`}>
          {speakers.slice(0, 4).map(speaker => <Avatar key={speaker.id} name={speaker.name} src={speaker.avatar} size="sm" className={styles.mini} aria-hidden="true" />)}
        </span>
      </div>
    </header>

    <div className={styles.section} data-frame-keep="">
      <SectionHead title="Talk time">
        <span className={styles.num}>Your team {talk.internal}%</span>
        <span className={styles.dot} aria-hidden="true">·</span>
        <span>{call.company} <span className={styles.num}>{talk.external}%</span></span>
      </SectionHead>
      <div className={styles.bar} data-in={seen || reduced || undefined} role="img"
        aria-label={talk.rows.map(r => `${r.speaker.name} ${Math.round(r.share)}%`).join(", ")}>
        {talk.rows.map((row, index) => {
          const next = talk.rows[index + 1];
          return <span key={row.speaker.id} className={styles.segment}
            data-dim={hoverSpeaker && hoverSpeaker !== row.speaker.id || undefined}
            data-side-break={next && next.speaker.side !== row.speaker.side || undefined}
            style={{ flexGrow: row.share, background: row.color } as CSSProperties}
            onPointerEnter={() => setHoverSpeaker(row.speaker.id)} onPointerLeave={() => setHoverSpeaker(undefined)} />;
        })}
      </div>
      <ul className={styles.legend}>
        {talk.rows.map(row => <li key={row.speaker.id} className={styles.legendItem} data-dim={hoverSpeaker && hoverSpeaker !== row.speaker.id || undefined}
          onPointerEnter={() => setHoverSpeaker(row.speaker.id)} onPointerLeave={() => setHoverSpeaker(undefined)}>
          <span className={styles.swatch} style={{ background: row.color }} aria-hidden="true" />
          <span className={styles.legendName}>{row.speaker.name}</span>
          <span className={styles.legendShare}>{Math.round(row.share)}%</span>
        </li>)}
      </ul>
    </div>

    <div className={styles.section} data-frame-keep="">
      <SectionHead title="Key moments"><span className={styles.num}>{moments.length} flagged</span></SectionHead>
      <div className={styles.track}>
        <span className={styles.rail} aria-hidden="true" />
        <span className={styles.railFill} aria-hidden="true" style={{ transform: `scaleX(${moment ? moment.at / call.duration : 0})` }} />
        <div className={styles.markers} role="radiogroup" aria-label="Key moments">
          {moments.map((m, index) => <button key={m.id} type="button" role="radio" data-marker={m.id}
            aria-checked={m.id === moment?.id} tabIndex={m.id === moment?.id ? 0 : -1}
            aria-label={`${momentMeta[m.type].label} at ${clock(m.at)}, ${speakerFor(m.speakerId).name}`}
            className={styles.marker} style={{ left: `clamp(12px, ${m.at / call.duration * 100}%, calc(100% - 12px))` }}
            onClick={() => { if (m.id !== moment?.id) select(m); }} onKeyDown={event => markerKeys(event, index)}>
            {momentMeta[m.type].icon}
          </button>)}
        </div>
      </div>
      <div className={styles.ticks} aria-hidden="true">
        <span className={styles.num}>00:00</span>
        <span className={styles.types}>
          {(Object.keys(momentMeta) as CallMomentType[]).map(type => <span key={type} className={styles.type}>{momentMeta[type].icon}{momentMeta[type].label}</span>)}
        </span>
        <span className={styles.num}>{duration}</span>
      </div>

      <div className={styles.panel}>
        {moment && meta ? <>
          <div className={styles.quotes}>
            {moments.map(m => {
              const speaker = speakerFor(m.speakerId);
              const active = m.id === moment.id;
              return <figure key={m.id} className={styles.quote} data-active={active || undefined} aria-hidden={!active}>
                <figcaption className={styles.quoteHead}>
                  <Avatar name={speaker.name} src={speaker.avatar} size="sm" className={styles.mini} aria-hidden="true" />
                  <span className={styles.quoteName}>{speaker.name}</span>
                  {speaker.title ? <span className={styles.quoteRole}>{speaker.title}</span> : null}
                  <span className={styles.quoteType}>{momentMeta[m.type].icon}<span>{momentMeta[m.type].label}</span><span className={styles.dot} aria-hidden="true">·</span><span className={styles.num}>{clock(m.at)}</span></span>
                </figcaption>
                <blockquote className={styles.quoteText}>{`“${m.quote}”`}</blockquote>
              </figure>;
            })}
          </div>
          <div className={styles.player} data-state={play}>
            <button type="button" className={styles.play} onClick={toggle}
              aria-label={play === "playing" ? "Pause clip" : play === "loading" ? "Cancel loading" : play === "error" ? "Retry clip" : `Play clip at ${clock(moment.at)}`}>
              <span className={styles.playFace} data-active={play === "idle" || play === "paused" || undefined}><Play size={14} strokeWidth={1.75} fill="currentColor" aria-hidden="true" /></span>
              <span className={styles.playFace} data-active={play === "playing" || undefined}><Pause size={14} strokeWidth={1.75} fill="currentColor" aria-hidden="true" /></span>
              <span className={styles.playFace} data-active={play === "loading" || undefined}><Spinner /></span>
              <span className={styles.playFace} data-active={play === "error" || undefined}><RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" /></span>
            </button>
            <div className={styles.waveSlot}>
              <div ref={wave} className={styles.wave} role="slider" tabIndex={play === "error" ? -1 : 0}
                aria-label="Clip position" aria-valuemin={0} aria-valuemax={moment.clip} aria-valuenow={Math.min(shown, moment.clip)}
                aria-valuetext={`${clipClock(shown)} of ${clipClock(moment.clip)}`}
                onPointerDown={seekPointer} onPointerMove={seekPointer} onKeyDown={seekKeys}>
                <span className={styles.bars} aria-hidden="true">{bars.map((h, i) => <span key={i} style={{ height: `${h * 100}%` }} />)}</span>
                <span className={cx(styles.bars, styles.played)} aria-hidden="true">{bars.map((h, i) => <span key={i} style={{ height: `${h * 100}%` }} />)}</span>
              </div>
              <span className={styles.clipError} aria-hidden={play !== "error"}><CircleAlert size={14} strokeWidth={1.75} aria-hidden="true" />Clip unavailable, try again</span>
            </div>
            <span className={styles.clipTime}>{clipClock(Math.min(shown, moment.clip))}<span className={styles.clipTotal}> / {clipClock(moment.clip)}</span></span>
          </div>
        </> : <p className={styles.empty}>No key moments were flagged on this call.</p>}
      </div>
    </div>

    <div className={styles.section} data-frame-keep="">
      <SectionHead title={<><ClaudeMark width={14} height={14} className={styles.titleMark} /><span>Summary</span><span className={styles.model}>{summaryModel}</span></>}>
        {summary ? <CopyButton value={summary} label="Copy summary" iconOnly variant="plain" className={styles.copy} disabled={phase !== "done"} /> : null}
      </SectionHead>
      {summary ? <div className={styles.summary} aria-busy={phase !== "done"}>
        <p className={styles.summaryGhost} aria-hidden="true">{summary}</p>
        <p className={styles.summaryText} aria-hidden={phase !== "done"}>
          {chunks.slice(0, visibleChunks).map((chunk, i) => <span key={i} className={reduced ? undefined : styles.chunk}>{chunk}</span>)}
        </p>
        {phase === "done" ? null : <p className={styles.srOnly}>Summarizing the call.</p>}
        <span className={styles.thinking} data-active={phase === "waiting" || undefined} aria-hidden="true">
          <TextShimmer active={phase === "waiting" && seen}>{`Summarizing ${minutes} min call`}</TextShimmer>
        </span>
      </div> : <p className={styles.empty}>No summary for this call yet.</p>}
    </div>

    <div className={styles.section} data-frame-keep="">
      <SectionHead title="Next steps"><span className={styles.num}>{doneCount} of {nextSteps.length} done</span></SectionHead>
      {nextSteps.length ? <ul className={styles.steps}>
        {nextSteps.map(step => {
          const owner = speakerFor(step.ownerId);
          const checked = !!done[step.id];
          return <li key={step.id} className={styles.step} data-done={checked || undefined}>
            <Checkbox checked={checked} onCheckedChange={value => setStep(step, value === true)} aria-label={step.label} className={styles.check} />
            <span className={styles.stepLabel}>{step.label}</span>
            <span className={styles.owner} title={owner.name}>
              <Avatar name={owner.name} src={owner.avatar} size="sm" className={styles.mini} aria-hidden="true" />
              <span className={styles.ownerName}>{owner.name.split(" ")[0]}</span>
              <span className={styles.srOnly}>{`, owner ${owner.name}${owner.side === "external" ? `, ${call.company}` : ""}`}</span>
            </span>
            <span className={styles.due}><span className={styles.srOnly}>due </span>{step.due}</span>
          </li>;
        })}
      </ul> : <p className={styles.empty}>No next steps yet.</p>}
    </div>
  </section>;
}

export default CallInsights;
