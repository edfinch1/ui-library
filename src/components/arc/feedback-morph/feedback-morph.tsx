"use client";

import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import { AnimatePresence, animate, motion, stagger, useMotionValue, useReducedMotion, useTransform, useVelocity } from "motion/react";
import type { MotionValue, TargetAndTransition, Transition, Variants } from "motion/react";
import { Angry, ArrowUp, CircleAlert, Frown, Laugh, LoaderCircle, Meh, MessageSquareText, Smile, X } from "lucide-react";
import { motionTokens } from "../lib/motion-tokens";
import styles from "./feedback-morph.module.css";

export interface FeedbackMood {
  /** Stable value sent with the note. */
  value: string;
  /** Spoken name, also shown under the faces, such as “Love it”. */
  label: string;
  icon: ReactNode;
  /** Prompt in the empty note once this mood is picked, such as “What did you love?”. */
  prompt: string;
}

export interface FeedbackSubmission { mood: string | null; message: string; }

/**
 * A “Send feedback” pill that is one continuous shape: it springs open into a small feedback panel, folds into a thank-you pill once the
 * note is sent, and folds back into the button a few seconds later. Use it for quick, in-context feedback on a page or feature where a
 * dialog would interrupt the task. Prefer a full form when you need contact details, attachments, or several required fields.
 */
export interface FeedbackMorphProps {
  /** The pill’s label. */
  label?: string;
  /** The question at the top of the panel. */
  title?: string;
  /** Five faces read best; any count from three works. */
  moods?: FeedbackMood[];
  /** Prompt in the empty note before a mood is picked. */
  placeholder?: string;
  maxLength?: number;
  /** Shown in the success pill. */
  successLabel?: string;
  /** Receives the note. Return a promise to hold the sending state; a rejection keeps the panel open with an error and the draft intact. */
  onSubmit?: (feedback: FeedbackSubmission) => void | Promise<unknown>;
  /** Milliseconds the success pill stays before it folds back into the button. */
  resetAfter?: number;
  /** Where the panel grows: “bottom” grows down from the pill’s top edge, “top” grows up from its bottom edge. */
  side?: "bottom" | "top";
  align?: "start" | "center" | "end";
  className?: string;
}

type Phase = "idle" | "open" | "sending" | "sent";
type ShapeKey = "idle" | "open" | "sent";
type Size = { w: number; h: number; r: number };

const face = { size: 24, strokeWidth: 1.75, "aria-hidden": true } as const;
export const defaultFeedbackMoods: FeedbackMood[] = [
  { value: "frustrated", label: "Frustrated", icon: <Angry {...face} />, prompt: "What went wrong? Steps help us fix it" },
  { value: "not-great", label: "Not great", icon: <Frown {...face} />, prompt: "What got in your way?" },
  { value: "okay", label: "Okay", icon: <Meh {...face} />, prompt: "What would make it better?" },
  { value: "good", label: "Good", icon: <Smile {...face} />, prompt: "What worked well for you?" },
  { value: "love", label: "Love it", icon: <Laugh {...face} />, prompt: "What did you love? Say it all" },
];

const { spring, blur } = motionTokens;
const enter = [...motionTokens.ease.enter] as [number, number, number, number];
const standard = [...motionTokens.ease.standard] as [number, number, number, number];
/** Opening, turning into the thank-you pill and folding back all ride the morph spring without overshoot, so exits never outlast entries. */
const grow: Transition = spring.morph;
const fold: Transition = spring.morph;
/** Reduced motion keeps every value and only swaps the transition: transforms land at once, opacity takes a short fade. */
const still: Transition = { default: { duration: 0 }, opacity: { duration: motionTokens.duration.fast, ease: standard } };
const stillOut: Transition = { default: { duration: 0, delay: .12 }, opacity: { duration: motionTokens.duration.instant, ease: standard } };
const quickOut: Transition = { duration: motionTokens.duration.instant, ease: standard };
const shapeOf = (phase: Phase): ShapeKey => phase === "sending" ? "open" : phase;
const none: Size = { w: 0, h: 0, r: 0 };

/** Each face fades in a beat after the shape starts moving, then hands a stagger to its rows. */
function faceVariants(reduced: boolean, children: number, startDelay: number): Variants {
  return {
    shown: { opacity: 1, scale: 1, filter: "blur(0px)", transition: reduced ? still : { opacity: { duration: motionTokens.duration.standard, ease: enter, delay: .07 }, filter: { duration: motionTokens.duration.standard, ease: enter, delay: .07 }, scale: { ...spring.morph, delay: .04 }, delayChildren: stagger(children, { startDelay }) } },
    hidden: { opacity: 0, scale: .92, filter: `blur(${blur.soft}px)`, transition: reduced ? stillOut : quickOut },
  };
}

/** Rows trail the growing edge: they start a few pixels behind it and settle on the smooth spring. */
function rowVariants(reduced: boolean, from: number, extra?: Transition): Variants {
  return {
    shown: { opacity: 1, y: 0, filter: "blur(0px)", transition: reduced ? still : { y: spring.smooth, opacity: { duration: motionTokens.duration.standard, ease: enter }, filter: { duration: motionTokens.duration.standard, ease: enter }, ...extra } },
    hidden: { opacity: 0, y: from, filter: `blur(${blur.subtle}px)`, transition: reduced ? stillOut : { duration: motionTokens.duration.instant, ease: standard } },
  };
}

function popVariants(reduced: boolean, rotate = 0): Variants {
  return {
    shown: { opacity: 1, scale: 1, rotate: 0, transition: reduced ? still : { ...spring.morph, opacity: { duration: motionTokens.duration.standard, ease: enter } } },
    hidden: { opacity: 0, scale: .7, rotate, transition: reduced ? stillOut : { duration: motionTokens.duration.instant, ease: standard } },
  };
}

function drawVariants(reduced: boolean, delay: number, length: number): Variants {
  return {
    shown: { pathLength: 1, opacity: 1, transition: reduced ? still : { pathLength: { duration: length, ease: enter, delay }, opacity: { duration: motionTokens.duration.instant, delay } } },
    hidden: { pathLength: 0, opacity: 0, transition: stillOut },
  };
}

/** Text that changes rises into place with a small blur; the old text leaves upward, faster. */
const textIn: TargetAndTransition = { opacity: 0, y: "0.45em", filter: `blur(${blur.soft}px)` };
const textRest: TargetAndTransition = { opacity: 1, y: 0, filter: "blur(0px)" };
function textOut(reduced: boolean): TargetAndTransition {
  return { opacity: 0, y: "-0.45em", filter: `blur(${blur.subtle}px)`, transition: reduced ? { duration: motionTokens.duration.instant } : { duration: motionTokens.duration.fast, ease: standard } };
}
function textMotion(reduced: boolean): Transition {
  return reduced ? still : { y: spring.snappy, opacity: { duration: motionTokens.duration.standard, ease: enter }, filter: { duration: motionTokens.duration.standard, ease: enter } };
}

const digitVariants: Variants = {
  enter: (direction: number) => ({ y: `${direction * 60}%`, opacity: 0, filter: `blur(${blur.subtle}px)` }),
  rest: { y: "0%", opacity: 1, filter: "blur(0px)" },
  exit: (direction: number) => ({ y: `${direction * -60}%`, opacity: 0, filter: `blur(${blur.subtle}px)` }),
};

/** Each digit rolls on its own, upward when the value grows and downward when it shrinks. */
function RollingNumber({ value, reduced }: { value: number; reduced: boolean }) {
  const [previous, setPrevious] = useState(value);
  const [direction, setDirection] = useState(1);
  if (value !== previous) { setPrevious(value); setDirection(value > previous ? 1 : -1); }
  const digits = String(value).split("");
  const transition: Transition = reduced ? still : { y: spring.snappy, opacity: { duration: motionTokens.duration.fast, ease: enter }, filter: { duration: motionTokens.duration.fast, ease: enter } };
  return <span className={styles.number}>
    {digits.map((digit, index) => <span key={digits.length - index} className={styles.digit}>
      <AnimatePresence mode="popLayout" initial={false} custom={direction}>
        <motion.span key={digit} className={styles.digitFace} custom={direction} variants={digitVariants} initial="enter" animate="rest" exit="exit" transition={transition}>{digit}</motion.span>
      </AnimatePresence>
    </span>)}
  </span>;
}

/** A decaying sideways shake: a spring at rest kicked with velocity, the way a refused password field answers. */
function nudge(value: MotionValue<number>, reduced: boolean) {
  if (reduced) return;
  // motion: a velocity-kicked shake is a physical effect, so it keeps its own spring.
  animate(value, 0, { type: "spring", stiffness: 900, damping: 57, velocity: -280 });
}

export function FeedbackMorph({ label = "Send feedback", title = "How is it going?", moods = defaultFeedbackMoods, placeholder = "Tell us what you think", maxLength = 500,
  successLabel = "Thanks, we read every note", onSubmit, resetAfter = 3200, side = "bottom", align = "center", className }: FeedbackMorphProps) {
  const reduced = useReducedMotion() ?? false;
  const id = useId();
  const titleId = `${id}-title`, panelId = `${id}-panel`;
  const [phase, setPhase] = useState<Phase>("idle");
  const [mood, setMood] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState(false);
  const [announcement, setAnnouncement] = useState({ text: "", id: 0 });

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const sentRef = useRef<HTMLDivElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const moodRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const targets = useRef<Record<ShapeKey, Size>>({ idle: none, open: none, sent: none });
  const flight = useRef({ settled: true });
  const shown = useRef<ShapeKey>("idle");
  const pendingFocus = useRef<"trigger" | "sent" | "mood" | null>(null);
  const submitToken = useRef(0);

  // The shape starts as CSS sizes the server can render, then springs between measured faces.
  const width = useMotionValue<number | string>("100%");
  const height = useMotionValue<number | string>("100%");
  const radius = useMotionValue<number | string>("9999px");
  const press = useMotionValue(1);
  const fieldHeight = useMotionValue<number | string>("auto");
  const shakeMoods = useMotionValue(0);
  const shakeSend = useMotionValue(0);
  // The mood highlight glides by index and stretches with its own speed, keeping its area as it thins.
  const slot = useMotionValue(0);
  const pop = useMotionValue(0);
  const slotSpeed = useVelocity(slot);
  const stretch = useTransform(slotSpeed, speed => 1 + Math.min(Math.abs(speed) * .06, .42));
  const slotX = useTransform(slot, index => `${index * 100}%`);
  const slotScaleX = useTransform(() => stretch.get() * (.5 + .5 * pop.get()));
  const slotScaleY = useTransform(() => (1 - (stretch.get() - 1) * .4) * (.5 + .5 * pop.get()));

  const busy = phase === "sending";
  const panelShown = phase === "open" || busy;
  const moodIndex = moods.findIndex(item => item.value === mood);
  const captionMood = moods.find(item => item.value === (hovered ?? mood));
  const caption = captionMood?.label ?? "Pick the face that fits";
  const prompt = moods[moodIndex]?.prompt ?? placeholder;
  const canSend = moodIndex >= 0 || message.trim().length > 0;
  const remaining = maxLength - message.length;
  const slotKey = error ? "error" : hint ? "hint" : message ? "count" : "empty";
  const from = side === "bottom" ? -10 : 10;

  const moveShape = useEffectEvent((key: ShapeKey, transition: Transition | null) => {
    const { w, h, r } = targets.current[key];
    if (!transition) { width.jump(w); height.jump(h); radius.jump(r); flight.current = { settled: true }; return; }
    const state = { settled: false };
    flight.current = state;
    Promise.all([animate(width, w, transition), animate(height, h, transition), animate(radius, r, transition)]).then(() => { state.settled = true; });
  });
  // A resting shape follows its face exactly, so the growing note carries the edge with it; a shape in flight retargets and keeps its velocity.
  const remeasured = useEffectEvent((first: boolean) => {
    const key = shapeOf(phase);
    if (first || reduced || flight.current.settled) moveShape(key, null);
    else moveShape(key, key === "idle" ? fold : grow);
  });
  useLayoutEffect(() => {
    const root = rootRef.current, panel = panelRef.current, sent = sentRef.current;
    if (!root || !panel || !sent) return;
    let first = true;
    const read = () => {
      const corner = parseFloat(getComputedStyle(panel).borderTopLeftRadius);
      targets.current = {
        idle: { w: root.offsetWidth, h: root.offsetHeight, r: root.offsetHeight / 2 },
        open: { w: panel.offsetWidth, h: panel.offsetHeight, r: Number.isFinite(corner) ? corner : 26 },
        sent: { w: sent.offsetWidth, h: sent.offsetHeight, r: sent.offsetHeight / 2 },
      };
      remeasured(first);
      first = false;
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    [root, panel, sent].forEach(node => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const key = shapeOf(phase);
    if (key === shown.current) return;
    shown.current = key;
    moveShape(key, reduced ? null : key === "idle" ? fold : grow);
  }, [phase, reduced]);

  // The note grows a line at a time on the smooth spring; a hidden mirror of the text says how tall it wants to be.
  const fieldResized = useEffectEvent((next: number, first: boolean) => {
    if (first || reduced || !panelShown) fieldHeight.jump(next);
    else animate(fieldHeight, next, spring.smooth);
  });
  useLayoutEffect(() => {
    const mirror = mirrorRef.current;
    if (!mirror) return;
    let first = true;
    const read = () => { fieldResized(mirror.offsetHeight, first); first = false; };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(mirror);
    return () => observer.disconnect();
  }, []);

  // The first pick pops the highlight in place; later picks glide it across.
  useEffect(() => {
    if (moodIndex < 0) { animate(pop, 0, { duration: reduced ? 0 : .12 }); return; }
    if (pop.get() < .05) slot.jump(moodIndex);
    else animate(slot, moodIndex, reduced ? { duration: 0 } : spring.morph);
    animate(pop, 1, reduced ? { duration: 0 } : spring.snappy);
  }, [moodIndex, pop, reduced, slot]);

  const focusMood = useEffectEvent(() => moodRefs.current[Math.max(0, moodIndex)]?.focus({ preventScroll: true }));
  useLayoutEffect(() => {
    const target = pendingFocus.current;
    pendingFocus.current = null;
    if (target === "mood") focusMood();
    else if (target === "sent") sentRef.current?.focus({ preventScroll: true });
    else if (target === "trigger") triggerRef.current?.focus({ preventScroll: true });
  }, [phase]);

  function announce(text: string) { setAnnouncement(current => ({ text, id: current.id + 1 })); }

  function openPanel() {
    if (phase !== "idle") return;
    setError(null);
    setHint(false);
    pendingFocus.current = "mood";
    setPhase("open");
  }

  function close() {
    if (phase === "idle") return;
    submitToken.current += 1;
    const active = document.activeElement;
    if (active && rootRef.current?.contains(active)) pendingFocus.current = "trigger";
    setHint(false);
    setHovered(null);
    setPhase("idle");
  }

  async function submit() {
    if (phase !== "open") return;
    if (!canSend) { setError(null); setHint(true); announce("Pick a face or write a note first"); nudge(shakeMoods, reduced); return; }
    const token = submitToken.current + 1;
    submitToken.current = token;
    setError(null);
    setHint(false);
    setPhase("sending");
    announce("Sending feedback");
    try {
      await onSubmit?.({ mood, message: message.trim() });
    } catch {
      if (token !== submitToken.current) return;
      setPhase("open");
      setError("Couldn’t send. Try again.");
      announce("Couldn’t send your feedback. Your note is still here.");
      nudge(shakeSend, reduced);
      return;
    }
    if (token !== submitToken.current) return;
    const active = document.activeElement;
    if (active && panelRef.current?.contains(active)) pendingFocus.current = "sent";
    setMood(null);
    setMessage("");
    setHovered(null);
    setPhase("sent");
    announce(successLabel);
  }

  const foldBack = useEffectEvent(() => {
    const active = document.activeElement;
    if (active && sentRef.current?.contains(active)) pendingFocus.current = "trigger";
    setPhase("idle");
  });
  useEffect(() => {
    if (phase !== "sent") return;
    const timer = window.setTimeout(foldBack, resetAfter);
    return () => window.clearTimeout(timer);
  }, [phase, resetAfter]);

  // Escape folds the shape back from any state; a press outside folds an open panel and keeps the draft.
  const onDocumentKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    close();
  });
  const onDocumentDown = useEffectEvent((event: PointerEvent) => {
    if (phase !== "open" || rootRef.current?.contains(event.target as Node)) return;
    close();
  });
  const listening = phase !== "idle";
  useEffect(() => {
    if (!listening) return;
    const key = (event: KeyboardEvent) => onDocumentKey(event);
    const down = (event: PointerEvent) => onDocumentDown(event);
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", down);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", down); };
  }, [listening]);

  function select(index: number) {
    if (phase !== "open" || !moods[index]) return;
    setMood(moods[index].value);
    setHint(false);
    setError(null);
  }

  function onMoodKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    const count = moods.length;
    const current = moodRefs.current.findIndex(node => node === event.target);
    if (current < 0) return;
    const steps: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    const next = event.key in steps ? (current + steps[event.key] + count) % count : event.key === "Home" ? 0 : event.key === "End" ? count - 1 : null;
    if (next === null) return;
    event.preventDefault();
    select(next);
    moodRefs.current[next]?.focus();
  }

  // The whole shape answers a press, since the pill is the shape.
  function pressIn(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0 || reduced) return;
    animate(press, .96, spring.snappy);
  }
  function pressOut() { animate(press, 1, spring.snappy); }

  const trigger = faceVariants(reduced, motionTokens.stagger.word, .06);
  const panel = faceVariants(reduced, .05, .08);
  const sent = faceVariants(reduced, motionTokens.stagger.word, .2);
  const row = rowVariants(reduced, from);
  const moodRow = rowVariants(reduced, from, { delayChildren: stagger(motionTokens.stagger.item, { from: "center", startDelay: .05 }) });
  const cell = popVariants(reduced);
  const glyph = popVariants(reduced, -14);
  const word = rowVariants(reduced, 7);
  const outText = textOut(reduced);
  const textTransition = textMotion(reduced);
  const countStyle = { "--mood-count": moods.length } as CSSProperties;
  const words = successLabel.split(" ");

  return <div ref={rootRef} className={[styles.root, className].filter(Boolean).join(" ")} data-side={side} data-align={align} data-phase={phase}
    onBlur={event => { const next = event.relatedTarget as Node | null; if (phase === "open" && next && !event.currentTarget.contains(next)) close(); }}>
    <span className={`${styles.pill} ${styles.ghost}`} aria-hidden="true"><MessageSquareText size={16} strokeWidth={1.75} /><span>{label}</span></span>

    <motion.div className={styles.shape} style={{ width, height, borderRadius: radius, scale: press }}>
      <motion.button ref={triggerRef} type="button" className={`${styles.face} ${styles.pill} ${styles.trigger}`} variants={trigger} initial={false} animate={phase === "idle" ? "shown" : "hidden"}
        inert={phase !== "idle"} aria-haspopup="dialog" aria-expanded={phase !== "idle"} aria-controls={panelId}
        onClick={openPanel} onPointerDown={pressIn} onPointerUp={pressOut} onPointerLeave={pressOut} onPointerCancel={pressOut}>
        <motion.span className={styles.glyph} variants={glyph}><MessageSquareText size={16} strokeWidth={1.75} aria-hidden="true" /></motion.span>
        <motion.span variants={word}>{label}</motion.span>
      </motion.button>

      <motion.div ref={panelRef} id={panelId} role="dialog" aria-labelledby={titleId} className={`${styles.face} ${styles.panel}`} data-busy={busy || undefined}
        variants={panel} initial={false} animate={panelShown ? "shown" : "hidden"} inert={!panelShown}>
        <motion.div className={styles.header} variants={row}>
          <p id={titleId} className={styles.title}>{title}</p>
          <button type="button" className={styles.close} aria-label="Close feedback" onClick={close}><X size={16} strokeWidth={1.75} aria-hidden="true" /></button>
        </motion.div>

        <motion.div className={styles.moodBlock} variants={moodRow} style={{ x: shakeMoods }}>
          <div className={styles.moods} role="radiogroup" aria-label="Mood" aria-disabled={busy || undefined} style={countStyle} onKeyDown={onMoodKey}>
            <motion.span className={styles.highlight} style={{ x: slotX, scaleX: slotScaleX, scaleY: slotScaleY, opacity: pop }} aria-hidden="true" />
            {moods.map((item, index) => {
              const selected = index === moodIndex;
              return <motion.div key={item.value} className={styles.moodCell} variants={cell}>
                <motion.button ref={node => { moodRefs.current[index] = node; }} type="button" role="radio" aria-checked={selected} aria-label={item.label} className={styles.mood}
                  tabIndex={index === Math.max(0, moodIndex) ? 0 : -1} initial={false}
                  animate={{ scale: selected ? 1.14 : moodIndex >= 0 ? .92 : 1, opacity: moodIndex >= 0 && !selected ? .62 : 1 }} whileTap={{ scale: .86 }}
                  transition={reduced ? still : { scale: spring.snappy, opacity: { duration: motionTokens.duration.standard, ease: standard } }}
                  onClick={() => select(index)} onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(item.value); }} onPointerLeave={() => setHovered(null)}>
                  {item.icon}
                </motion.button>
              </motion.div>;
            })}
          </div>
          <div className={styles.caption} aria-hidden="true">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span key={caption} className={styles.captionText} data-picked={captionMood ? "" : undefined} initial={textIn} animate={textRest} exit={outText} transition={textTransition}>{caption}</motion.span>
            </AnimatePresence>
          </div>
        </motion.div>

        <motion.div className={styles.field} variants={row} style={{ height: fieldHeight }}>
          <div ref={mirrorRef} className={styles.mirror} aria-hidden="true">{message}{"​"}</div>
          <textarea className={styles.textarea} value={message} maxLength={maxLength} rows={3} aria-label="Your note" readOnly={busy}
            onChange={event => { setMessage(event.target.value); setHint(false); setError(null); }}
            onKeyDown={event => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submit(); } }} />
          <span className={styles.prompt} aria-hidden="true">
            <AnimatePresence mode="popLayout" initial={false}>
              {!message && <motion.span key={prompt} className={styles.promptText} initial={textIn} animate={textRest} exit={outText} transition={textTransition}>{prompt}</motion.span>}
            </AnimatePresence>
          </span>
        </motion.div>

        <motion.div className={styles.actions} variants={row}>
          <div className={styles.status}>
            <AnimatePresence mode="popLayout" initial={false}>
              {slotKey === "error" && <motion.span key="error" className={styles.error} initial={textIn} animate={textRest} exit={outText} transition={textTransition}><CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" />{error}</motion.span>}
              {slotKey === "hint" && <motion.span key="hint" className={styles.hint} initial={textIn} animate={textRest} exit={outText} transition={textTransition}>Pick a face or write a note</motion.span>}
              {slotKey === "count" && <motion.span key="count" className={styles.count} initial={textIn} animate={textRest} exit={outText} transition={textTransition}><RollingNumber value={remaining} reduced={reduced} /> left</motion.span>}
            </AnimatePresence>
          </div>
          <motion.button type="button" className={styles.send} data-empty={!canSend || undefined} aria-disabled={busy || undefined} aria-keyshortcuts="Meta+Enter Control+Enter"
            style={{ x: shakeSend }} whileTap={{ scale: .95 }} transition={reduced ? still : spring.snappy} onClick={() => void submit()}>
            <span className={styles.sendSizer} aria-hidden="true"><span>Send<ArrowUp size={16} strokeWidth={1.75} /></span><span><LoaderCircle size={16} strokeWidth={1.75} />Sending</span></span>
            <span className={styles.sendFace}>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={busy ? "busy" : "ready"} className={styles.sendLabel} initial={textIn} animate={textRest} exit={outText} transition={textTransition}>
                  {busy ? <><LoaderCircle className={styles.spinner} size={16} strokeWidth={1.75} aria-hidden="true" />Sending</> : <>Send<ArrowUp size={16} strokeWidth={1.75} aria-hidden="true" /></>}
                </motion.span>
              </AnimatePresence>
            </span>
          </motion.button>
        </motion.div>
      </motion.div>

      <motion.div ref={sentRef} className={`${styles.face} ${styles.sent}`} tabIndex={-1} variants={sent} initial={false} animate={phase === "sent" ? "shown" : "hidden"} inert={phase !== "sent"}>
        <svg className={styles.mark} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <motion.circle className={styles.markFill} cx={12} cy={12} r={10} variants={popVariants(reduced)} />
          <motion.circle cx={12} cy={12} r={10} transform="rotate(-90 12 12)" variants={drawVariants(reduced, .12, motionTokens.duration.considered)} />
          <motion.path d="M7.75 12.4l2.9 2.9 5.6-6" variants={drawVariants(reduced, .34, motionTokens.duration.standard)} />
        </svg>
        <span className={styles.sentText}>
          {words.map((item, index) => <span key={index}>{index > 0 && " "}<motion.span className={styles.word} variants={word}>{item}</motion.span></span>)}
        </span>
      </motion.div>
    </motion.div>

    <span className={styles.srOnly} role="status" aria-live="polite"><span key={announcement.id}>{announcement.text}</span></span>
  </div>;
}

export default FeedbackMorph;
