"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import type { AnimationPlaybackControls, Transition } from "motion/react";
import { Check, ChevronLeft, ChevronRight, CircleAlert, CornerDownLeft, RotateCcw } from "lucide-react";
import { Button } from "../../button/button";
import { Kbd } from "../../kbd/kbd";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { motionTokens } from "../../lib/motion-tokens";
import { onboardingSurveySampleQuestions, onboardingSurveySampleSteps } from "./onboarding-survey-data";
import type { OnboardingSurveyAnswers, OnboardingSurveyQuestion } from "./onboarding-survey-data";
import styles from "./onboarding-survey.module.css";

export type { OnboardingSurveyAnswers, OnboardingSurveyOption, OnboardingSurveyQuestion } from "./onboarding-survey-data";
export { onboardingSurveySampleQuestions, onboardingSurveySampleSteps } from "./onboarding-survey-data";

export interface OnboardingSurveyProps {
  /** The questions, one per step. Defaults to role, team size and first action. */
  questions?: OnboardingSurveyQuestion[];
  /** Answers to start from, for example when someone returns to the survey. */
  defaultAnswers?: OnboardingSurveyAnswers;
  /** Checklist shown while the workspace is personalized. A function receives the final answers. */
  setupSteps?: string[] | ((answers: OnboardingSurveyAnswers) => string[]);
  /** Your real setup work. The checklist holds its last item until this resolves; a rejection shows the error state with Try again. */
  personalize?: (answers: OnboardingSurveyAnswers, signal: AbortSignal) => Promise<void>;
  /** Fires on every pick or skip. `value` is undefined when a question is skipped. */
  onAnswer?: (questionId: string, value: string | undefined, answers: OnboardingSurveyAnswers) => void;
  /** Runs when the finish button is pressed. The button shows a spinner while a returned promise is pending. */
  onComplete?: (answers: OnboardingSurveyAnswers) => void | Promise<void>;
  /** Plays a sample run until someone interacts. Defaults to true only for the sample questions. */
  autoPlay?: boolean;
  doneTitle?: string;
  doneDescription?: string;
  /** Label of the finish button. Defaults to "Open workspace". */
  finishLabel?: string;
  className?: string;
  "aria-label"?: string;
}

type Phase = "question" | "setup" | "done";
type StepState = "pending" | "active" | "done" | "error";

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const STEP_MS = 520;
const FLASH_MS = 150;
/** Sample picks for the self-playing run, alternating between two people so the loop never feels canned. */
const SCRIPTS = [[0, 2, 0], [1, 1, 3]];
const ease = [...motionTokens.ease.standard] as [number, number, number, number];
const heightSpring: Transition = { ...motionTokens.spring.smooth };
const iconSwap: Transition = { ...motionTokens.spring.snappy, opacity: { duration: motionTokens.duration.instant } };

/**
 * Springs the stage to the height of the incoming step so the footer glides instead of jumping. A width change from
 * the container cuts straight to the new height, so resizing never wobbles.
 */
function useAutoHeight(reduced: boolean) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = outer.current, content = inner.current;
    if (!box || !content || typeof ResizeObserver === "undefined") return;
    let height = content.offsetHeight, width = content.offsetWidth;
    let controls: AnimationPlaybackControls | undefined;
    const release = () => { box.style.height = ""; box.style.overflow = ""; controls = undefined; };
    const observer = new ResizeObserver(() => {
      const nextHeight = content.offsetHeight, nextWidth = content.offsetWidth;
      const resized = nextWidth !== width;
      width = nextWidth;
      if (nextHeight === height) return;
      const from = controls ? box.getBoundingClientRect().height : height;
      height = nextHeight;
      controls?.stop();
      if (reduced || resized) { release(); return; }
      box.style.overflow = "hidden";
      controls = animate(box, { height: [from, nextHeight] }, { ...heightSpring, onComplete: release });
    });
    observer.observe(content);
    return () => { observer.disconnect(); controls?.stop(); };
  }, [reduced]);
  return { outer, inner };
}

function Spinner() {
  return <svg className={styles.spinner} width={16} height={16} viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity=".2" strokeWidth="1.75" />
    <path d="M8 2a6 6 0 0 1 6 6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
  </svg>;
}

/** The tick draws itself once, quick to start and easing into place. */
function DrawnCheck({ reduced, size = 16 }: { reduced: boolean; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <motion.path d="M3.25 8.5 6.5 11.75 12.75 4.75" initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: motionTokens.duration.standard, ease, delay: .04 }} />
  </svg>;
}

function StepIcon({ state, reduced }: { state: StepState; reduced: boolean }) {
  const icon = state === "active" ? <Spinner />
    : state === "done" ? <DrawnCheck reduced={reduced} />
    : state === "error" ? <CircleAlert size={16} strokeWidth={1.75} />
    : <svg width={16} height={16} viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="5.25" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.5 2.5" /></svg>;
  return <span className={styles.stepIcon} aria-hidden="true">
    <AnimatePresence initial={false} mode="popLayout">
      <motion.span key={state} className={styles.layer} data-state={state}
        initial={reduced ? { opacity: 0 } : { opacity: 0, scale: .7 }} animate={{ opacity: 1, scale: 1 }} exit={reduced ? { opacity: 0 } : { opacity: 0, scale: .7 }}
        transition={reduced ? { duration: 0 } : iconSwap}>{icon}</motion.span>
    </AnimatePresence>
  </span>;
}

/** A short line that crossfades when its text changes: old out in 100ms, new in over 150ms with a 2px rise. */
function Swap({ id, children, className, reduced }: { id: string; children: string; className?: string; reduced: boolean }) {
  return <span className={cx(styles.swap, className)}>
    <AnimatePresence initial={false} mode="popLayout">
      <motion.span key={id} className={styles.swapText}
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0, transition: { duration: motionTokens.duration.fast, ease, delay: .04 } }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant, ease } }}>{children}</motion.span>
    </AnimatePresence>
  </span>;
}

/**
 * A post-signup onboarding survey. One question per step on large option cards, keys 1 to 9 to pick and Enter to
 * continue, then a short personalization checklist that lands on a summary. Without props it plays a sample run and
 * hands over to the person the moment they interact; nothing is sent anywhere.
 */
export function OnboardingSurvey({
  questions = onboardingSurveySampleQuestions,
  defaultAnswers,
  setupSteps,
  personalize,
  onAnswer,
  onComplete,
  autoPlay,
  doneTitle = "You're all set",
  doneDescription = "Your workspace is ready. Change any answer below.",
  finishLabel = "Open workspace",
  className,
  "aria-label": ariaLabel = "Onboarding survey",
}: OnboardingSurveyProps) {
  const reduced = useReducedMotion() ?? false;
  const uid = useId();
  const count = questions.length;
  const [phase, setPhase] = useState<Phase>("question");
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<OnboardingSurveyAnswers>(() => ({ ...defaultAnswers }));
  const [done, setDone] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pressed, setPressed] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [interacted, setInteracted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [loop, setLoop] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusInside = useRef(false);
  const flashTimer = useRef<number | undefined>(undefined);
  const finishTimer = useRef<number | undefined>(undefined);
  const { outer, inner } = useAutoHeight(reduced);

  const question = questions[Math.min(index, count - 1)];
  const current = phase === "question" && question ? answers[question.id] : undefined;
  const steps = useMemo(() => typeof setupSteps === "function" ? setupSteps(answers) : setupSteps ?? onboardingSurveySampleSteps(answers, questions), [setupSteps, answers, questions]);
  const stepKey = phase === "question" ? `q${index}` : phase;
  const progress = phase === "question" ? (index + 1) / (count + 1) : phase === "setup" ? (count + done / Math.max(steps.length, 1)) / (count + 1) : 1;
  const autoActive = (autoPlay ?? questions === onboardingSurveySampleQuestions) && !interacted && visible && !reduced;

  const flash = (key: string) => {
    window.clearTimeout(flashTimer.current);
    setPressed(key);
    flashTimer.current = window.setTimeout(() => setPressed(null), FLASH_MS);
  };

  const select = (value: string | undefined) => {
    if (!question) return;
    const next = { ...answers };
    if (value === undefined) delete next[question.id]; else next[question.id] = value;
    setAnswers(next);
    onAnswer?.(question.id, value, next);
    const label = question.options.find(option => option.value === value)?.label;
    if (label) setAnnouncement(`${label} selected`);
  };

  const startSetup = () => {
    setDone(0);
    setError(null);
    setPhase("setup");
    setAttempt(value => value + 1);
    setAnnouncement("Personalizing your workspace");
  };

  const advance = () => {
    if (phase !== "question") return;
    if (index < count - 1) {
      setIndex(index + 1);
      setAnnouncement(`Question ${index + 2} of ${count}: ${questions[index + 1].title}`);
    } else startSetup();
  };

  const skip = () => {
    if (current !== undefined) select(undefined);
    else onAnswer?.(question.id, undefined, answers);
    advance();
  };

  const back = () => {
    if (phase === "done") { restart(); return; }
    const target = phase === "setup" ? count - 1 : index - 1;
    if (target < 0) return;
    setPhase("question");
    setIndex(target);
    setError(null);
    setAnnouncement(`Question ${target + 1} of ${count}: ${questions[target].title}`);
  };

  const edit = (target: number) => {
    setPhase("question");
    setIndex(target);
    setNote(null);
    setAnnouncement(`Question ${target + 1} of ${count}: ${questions[target].title}`);
  };

  function restart() {
    window.clearTimeout(finishTimer.current);
    setPhase("question");
    setIndex(0);
    setAnswers({ ...defaultAnswers });
    setDone(0);
    setError(null);
    setNote(null);
    setFinishing(false);
    setAnnouncement(`Question 1 of ${count}: ${questions[0]?.title ?? ""}`);
  }

  const finish = async () => {
    if (finishing) return;
    setFinishing(true);
    if (onComplete) {
      try { await onComplete(answers); } finally { setFinishing(false); }
      return;
    }
    finishTimer.current = window.setTimeout(() => {
      setFinishing(false);
      setNote("Simulated. Your app would open the workspace here.");
      setAnnouncement("Simulated, nothing was saved or opened.");
    }, 600);
  };

  // Latest handlers for timers and effects, so a scheduled step always acts on the current state.
  const actions = useRef({ select, advance, restart, flash });
  useEffect(() => { actions.current = { select, advance, restart, flash }; });
  const work = useRef({ personalize, answers, steps });
  useEffect(() => { work.current = { personalize, answers, steps }; });

  // Personalization: tick one item every STEP_MS; the last waits for the real work, then land on the summary.
  useEffect(() => {
    if (phase !== "setup") return;
    const { personalize: run, answers: final, steps: list } = work.current;
    const controller = new AbortController();
    const timers: number[] = [];
    let cancelled = false;
    const wait = (ms: number) => new Promise<void>(resolve => { timers.push(window.setTimeout(resolve, ms)); });
    const job = run ? run(final, controller.signal) : Promise.resolve();
    job.catch(() => undefined);
    (async () => {
      try {
        for (let step = 0; step < list.length; step++) {
          await wait(STEP_MS);
          if (step === list.length - 1) await job;
          if (cancelled) return;
          setDone(step + 1);
        }
        await wait(420);
        if (cancelled) return;
        setPhase("done");
        setAnnouncement(run ? "You're all set." : "You're all set. Simulated, nothing was saved.");
      } catch (reason) {
        if (cancelled) return;
        setError(reason instanceof Error && reason.message ? reason.message : "Check your connection and try again.");
        setAnnouncement("Setup didn't finish.");
      }
    })();
    return () => { cancelled = true; controller.abort(); timers.forEach(timer => window.clearTimeout(timer)); };
  }, [phase, attempt]);

  // Self-playing sample run: press a number key, then Enter, question by question, and loop from the summary.
  useEffect(() => {
    if (!autoActive) return;
    const script = SCRIPTS[loop % SCRIPTS.length];
    let timer: number | undefined;
    if (phase === "question" && question) {
      if (current === undefined) {
        timer = window.setTimeout(() => {
          const pick = Math.min(script[index] ?? 0, question.options.length - 1);
          actions.current.flash(String(pick + 1));
          actions.current.select(question.options[pick].value);
        }, index === 0 ? 900 : 620);
      } else {
        timer = window.setTimeout(() => { actions.current.flash("enter"); actions.current.advance(); }, 560);
      }
    } else if (phase === "done") {
      timer = window.setTimeout(() => { setLoop(value => value + 1); actions.current.restart(); }, 3000);
    }
    return () => window.clearTimeout(timer);
  }, [autoActive, phase, index, current, loop, question]);

  // Pause the sample run while the card is off screen.
  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") { setVisible(true); return; }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry?.isIntersecting ?? false), { threshold: .35 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Keep keyboard focus in the card when the focused option leaves with its step.
  useEffect(() => {
    if (!focusInside.current) return;
    const frame = requestAnimationFrame(() => {
      const root = rootRef.current;
      if (!root) return;
      const step = root.querySelector<HTMLElement>(`[data-step="${stepKey}"]`);
      const active = document.activeElement as HTMLElement | null;
      const stale = !active || !root.contains(active) || (active.closest("[data-step]") && !step?.contains(active));
      if (!stale) return;
      const target = step?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]') ?? root;
      target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [stepKey]);

  useEffect(() => () => { window.clearTimeout(flashTimer.current); window.clearTimeout(finishTimer.current); }, []);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    setInteracted(true);
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable='true']")) return;
    const radio = target.closest<HTMLElement>('[role="radio"]');
    if (phase === "question" && question && /^[1-9]$/.test(event.key)) {
      const pick = Number(event.key) - 1;
      const option = question.options[pick];
      if (!option) return;
      event.preventDefault();
      flash(event.key);
      select(option.value);
      if (radio) requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>(`[data-step="${stepKey}"] [data-index="${pick}"]`)?.focus());
      return;
    }
    if (event.key === "Enter") {
      const button = target.closest("button");
      if (button && !radio) return;
      if (phase === "question" && current !== undefined && !event.repeat) { event.preventDefault(); flash("enter"); advance(); }
      return;
    }
    if (radio && question && ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      const from = Number(radio.dataset.index);
      const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
      const pick = (from + step + question.options.length) % question.options.length;
      select(question.options[pick].value);
      requestAnimationFrame(() => rootRef.current?.querySelector<HTMLElement>(`[data-step="${stepKey}"] [data-index="${pick}"]`)?.focus());
    }
  };

  const titleId = `${uid}-title`;
  const metaText = phase === "question" ? `Question ${index + 1} of ${count}` : phase === "setup" ? (error ? "Setup paused" : "Setting up") : "Ready";
  const showBack = (phase === "question" && index > 0) || (phase === "setup" && error !== null) || phase === "done";
  const stepTransition = { initial: reduced ? { opacity: 0 } : { opacity: 0, y: 2 }, animate: { opacity: 1, y: 0, transition: { duration: motionTokens.duration.fast, ease, delay: .04 } }, exit: { opacity: 0, transition: { duration: motionTokens.duration.instant, ease } } };

  let body;
  if (phase === "question" && question) {
    const focusable = Math.max(0, question.options.findIndex(option => option.value === current));
    body = <>
      <div className={styles.head}>
        <h3 id={titleId} className={styles.title}>{question.title}</h3>
        {question.description ? <p className={styles.description}>{question.description}</p> : null}
      </div>
      <div className={styles.options} role="radiogroup" aria-labelledby={titleId}>
        {question.options.map((option, optionIndex) => {
          const checked = option.value === current;
          const key = String(optionIndex + 1);
          return <button key={option.value} type="button" role="radio" aria-checked={checked} data-index={optionIndex} tabIndex={optionIndex === focusable ? 0 : -1}
            aria-keyshortcuts={optionIndex < 9 ? key : undefined} className={styles.option} onClick={() => select(option.value)}>
            <span className={styles.optionIcon} aria-hidden="true">{option.icon}</span>
            <span className={styles.optionKey} aria-hidden="true">
              <AnimatePresence initial={false} mode="popLayout">
                {checked
                  ? <motion.span key="check" className={styles.layer} initial={reduced ? { opacity: 0 } : { opacity: 0, scale: .7 }} animate={{ opacity: 1, scale: 1 }} exit={reduced ? { opacity: 0 } : { opacity: 0, scale: .7 }} transition={reduced ? { duration: 0 } : iconSwap}>
                    <span className={styles.check}><Check size={12} strokeWidth={2.5} /></span>
                  </motion.span>
                  : optionIndex < 9 ? <motion.span key="key" className={styles.layer} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: motionTokens.duration.instant }}>
                    <Kbd size="sm" pressed={pressed === key}>{key}</Kbd>
                  </motion.span> : null}
              </AnimatePresence>
            </span>
            <span className={styles.optionLabel}>{option.label}</span>
            {option.description ? <span className={styles.optionDescription}>{option.description}</span> : null}
          </button>;
        })}
      </div>
    </>;
  } else if (phase === "setup") {
    body = <>
      <div className={styles.head}>
        <h3 className={styles.title}><TextShimmer active={!error}>Personalizing your workspace</TextShimmer></h3>
        <p className={styles.description}><Swap id={error ? "error" : "working"} reduced={reduced}>{error ?? "This takes a few seconds."}</Swap></p>
      </div>
      <ol className={styles.list} aria-label="Setup progress">
        {steps.map((label, stepIndex) => {
          const state: StepState = stepIndex < done ? "done" : stepIndex === done ? (error ? "error" : "active") : "pending";
          return <li key={stepIndex} className={styles.row} data-state={state}>
            <StepIcon state={state} reduced={reduced} />
            <span className={styles.rowLabel}>{label}</span>
            <span className={styles.rowStatus}>{state === "error" ? "Failed" : state === "done" ? <span className={styles.srOnly}>Done</span> : null}</span>
          </li>;
        })}
      </ol>
    </>;
  } else {
    body = <>
      <div className={styles.head}>
        <h3 className={cx(styles.title, styles.doneTitle)}>
          <span className={styles.doneMark} aria-hidden="true"><DrawnCheck reduced={reduced} size={18} /></span>
          {doneTitle}
        </h3>
        <p className={styles.description}><Swap id={note ? "note" : "ready"} reduced={reduced}>{note ?? doneDescription}</Swap></p>
      </div>
      <ul className={styles.list} aria-label="Your answers">
        {questions.map((item, itemIndex) => {
          const option = item.options.find(entry => entry.value === answers[item.id]);
          const name = item.label ?? item.title;
          return <li key={item.id}>
            <button type="button" className={styles.summary} onClick={() => edit(itemIndex)} aria-label={`Change ${name.toLowerCase()}, currently ${option?.label ?? "skipped"}`}>
              <span className={styles.summaryName}>{name}</span>
              <span className={cx(styles.summaryValue, !option && styles.skipped)}>
                {option?.icon ? <span className={styles.summaryIcon} aria-hidden="true">{option.icon}</span> : null}
                <span className={styles.summaryText}>{option?.label ?? "Skipped"}</span>
              </span>
              <ChevronRight className={styles.chevron} size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </li>;
        })}
      </ul>
    </>;
  }

  const primaryLabel = phase === "question" ? <>Continue<CornerDownLeft className={styles.enter} size={14} strokeWidth={1.75} aria-hidden="true" /></>
    : phase === "setup" ? (error ? "Try again" : "Setting up")
    : finishLabel;

  return <section ref={rootRef} className={cx(styles.root, className)} aria-label={ariaLabel} tabIndex={-1}
    onKeyDown={onKeyDown} onPointerDown={() => setInteracted(true)}
    onFocus={() => { focusInside.current = true; }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) focusInside.current = false; }}>
    <div className={styles.progress} role="progressbar" aria-label="Onboarding progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
      <motion.div className={styles.progressFill} initial={false} animate={{ scaleX: progress }} transition={reduced ? { duration: 0 } : { ...motionTokens.spring.smooth }} />
    </div>

    <div className={styles.meta}>
      <Swap id={metaText} className={styles.metaText} reduced={reduced}>{metaText}</Swap>
      <button type="button" className={cx(styles.skip, phase !== "question" && styles.hidden)} onClick={skip} tabIndex={phase === "question" ? 0 : -1} aria-hidden={phase !== "question" || undefined} disabled={phase !== "question"}>Skip</button>
    </div>

    <div ref={outer} className={styles.stageClip}>
      <div ref={inner} className={styles.stage}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={stepKey} data-step={stepKey} className={styles.step} {...stepTransition}>{body}</motion.div>
        </AnimatePresence>
      </div>
    </div>

    <div className={styles.footer}>
      <Button variant="ghost" size="sm" className={cx(styles.back, !showBack && styles.hidden)} onClick={back} disabled={!showBack} tabIndex={showBack ? 0 : -1} aria-hidden={!showBack || undefined}>
        {phase === "done" ? <><RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />Start over</> : <><ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />Back</>}
      </Button>
      <Button variant="primary" size="sm" className={styles.cta} data-pressed={pressed === "enter" || undefined}
        disabled={phase === "question" && current === undefined} loading={(phase === "setup" && !error) || finishing}
        aria-keyshortcuts={phase === "question" ? "Enter" : undefined}
        onClick={phase === "question" ? advance : phase === "setup" ? startSetup : finish}>{primaryLabel}</Button>
    </div>

    <p className={styles.srOnly} aria-live="polite" role="status">{announcement}</p>
  </section>;
}

export default OnboardingSurvey;
