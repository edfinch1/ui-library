"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { AnimatePresence, animate, motion, useIsPresent, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform } from "motion/react";
import type { AnimationPlaybackControls, MotionValue, TargetAndTransition } from "motion/react";
import { Check, CircleAlert, Info, LockKeyhole } from "lucide-react";
import { Button } from "../../button/button";
import { Switch } from "../../switch/switch";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { motionTokens } from "../../lib/motion-tokens";
import { ClaudeMark } from "./ai-feature-launch-marks";
import { DEFAULT_STEP_DURATION, TICK } from "./ai-feature-launch-data";
import type { LaunchStep } from "./ai-feature-launch-data";
import { Swap, defaultLaunchSteps } from "./ai-feature-launch-demos";
import styles from "./ai-feature-launch.module.css";

export type { LaunchBenefit, LaunchStep } from "./ai-feature-launch-data";
export { defaultLaunchSteps } from "./ai-feature-launch-demos";

export interface AiFeatureLaunchProps {
  /** Tour steps, each with a looping preview, a title, a sentence and up to three benefits. Defaults to a three-step writing, summary and search tour. */
  steps?: LaunchStep[];
  /** Controlled step index. */
  step?: number;
  /** Starting step when uncontrolled. Defaults to 0. */
  defaultStep?: number;
  /** Called when the step changes, from the dots, the arrow keys or autoplay. */
  onStepChange?: (index: number) => void;
  /** Advance through the steps on their own until someone interacts. Pauses while hovered and off screen. Defaults to true. */
  autoPlay?: boolean;
  /** Length of one preview loop in milliseconds. Defaults to 6400. */
  stepDuration?: number;
  /** Workspace name shown in the admin note. */
  workspaceName?: string;
  /** Member count shown in the admin note. */
  memberCount?: number;
  /** Whether the viewer can change the workspace setting. When false the switch is disabled and the note says who can. Defaults to true. */
  canManage?: boolean;
  /** Controlled workspace setting. */
  enabled?: boolean;
  /** Starting workspace setting when uncontrolled. Defaults to false. */
  defaultEnabled?: boolean;
  /** Save the workspace setting. While it runs the switch shows the new value; toggling again aborts the signal and reverts. Throwing reverts and shows an error. Simulated when omitted. */
  onEnabledChange?: (enabled: boolean, signal: AbortSignal) => Promise<void> | void;
  /** Primary action. The button shows a spinner while the promise runs. Simulated when omitted. */
  onTry?: (signal: AbortSignal) => Promise<void> | void;
  /** Secondary action, for example opening the docs. Simulated when omitted. */
  onLearnMore?: () => void;
  /** Model credited in the footer. Defaults to "Claude Sonnet 5.5". */
  modelName?: string;
  /** Mark shown before the model name. Defaults to the Claude mark. */
  modelMark?: ReactNode;
  /** Label of the switch. Defaults to "Enable for my workspace". */
  enableLabel?: string;
  /** Primary action label. Defaults to "Try it now". */
  tryLabel?: string;
  /** Secondary action label. Defaults to "Learn more". */
  learnMoreLabel?: string;
  className?: string;
}

type SaveState = "idle" | "pending" | "error";
type Flash = { id: number; text: string };

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
});
const plural = (count: number) => `${count} member${count === 1 ? "" : "s"}`;

/** Copy crossfade: the outgoing layer fades out in 100ms, the incoming one fades in over 150ms and rises 2px. Every layer shares one grid cell, so the card is always as tall as its tallest step. */
const copyShown: TargetAndTransition = { opacity: 1, y: 0, transition: { duration: motionTokens.duration.fast, delay: 0.06, ease: [...motionTokens.ease.enter] } };
const copyHidden: TargetAndTransition = { opacity: 0, y: 2, transition: { opacity: { duration: motionTokens.duration.instant, ease: [...motionTokens.ease.standard] }, y: { duration: 0, delay: motionTokens.duration.instant } } };
const copyStill = { duration: 0 };

/** A preview layer reads the shared loop clock while it is the current step and freezes the moment it starts leaving. */
function DemoLayer({ demo, clock, poster, still }: { demo: LaunchStep["demo"]; clock: MotionValue<number>; poster: number; still: boolean }) {
  const present = useIsPresent();
  const presentRef = useRef(present);
  const [time, setTime] = useState(0);
  useLayoutEffect(() => { presentRef.current = present; }, [present]);
  useMotionValueEvent(clock, "change", value => {
    if (!presentRef.current || still) return;
    setTime(Math.floor(value / TICK) * TICK);
  });
  if (typeof demo !== "function") return <>{demo}</>;
  return <>{demo(still ? poster : time)}</>;
}

/** An in-product launch card for an AI feature: a looping preview, a three-step tour, a workspace switch with an admin note, and two actions. */
export function AiFeatureLaunch({
  steps = defaultLaunchSteps,
  step: stepProp,
  defaultStep = 0,
  onStepChange,
  autoPlay = true,
  stepDuration = DEFAULT_STEP_DURATION,
  workspaceName = "Halcyon",
  memberCount = 48,
  canManage = true,
  enabled: enabledProp,
  defaultEnabled = false,
  onEnabledChange,
  onTry,
  onLearnMore,
  modelName = "Claude Sonnet 5.5",
  modelMark,
  enableLabel = "Enable for my workspace",
  tryLabel = "Try it now",
  learnMoreLabel = "Learn more",
  className,
}: AiFeatureLaunchProps) {
  const reduced = useReducedMotion() ?? false;
  const uid = useId();
  const switchId = `${uid}-switch`;
  const noteId = `${uid}-note`;
  const rootRef = useRef<HTMLElement>(null);
  const dotRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const count = Math.max(1, steps.length);

  /* Tour ------------------------------------------------------------------------------------- */
  const [internalStep, setInternalStep] = useState(defaultStep);
  const step = Math.min(count - 1, Math.max(0, stepProp ?? internalStep));
  const current = steps[step];
  const [autoplay, setAutoplay] = useState(autoPlay);
  const playing = autoplay && autoPlay && !reduced && count > 1;
  const [loop, setLoop] = useState(0);
  const clock = useMotionValue(0);
  const fill = useTransform(clock, value => Math.min(1, value / stepDuration));
  const controlsRef = useRef<AnimationPlaybackControls | null>(null);
  const visibleRef = useRef(true);
  const hoverRef = useRef(false);

  const go = useCallback((index: number, fromUser: boolean) => {
    const next = (index + count) % count;
    if (fromUser) setAutoplay(false);
    if (next === step) return;
    if (stepProp === undefined) setInternalStep(next);
    onStepChange?.(next);
  }, [count, onStepChange, step, stepProp]);

  const onLoopEnd = useRef(() => {});
  useEffect(() => {
    onLoopEnd.current = () => {
      if (playing && !hoverRef.current) go(step + 1, false);
      else setLoop(value => value + 1);
    };
  }, [go, playing, step]);

  // Each step (and each repeat of it) starts its preview at zero before paint, so a new layer never shows a stale frame.
  useLayoutEffect(() => { clock.jump(0); }, [clock, step, loop]);
  useEffect(() => {
    if (reduced) return;
    const controls = animate(clock, stepDuration, { duration: stepDuration / 1000, ease: "linear", onComplete: () => onLoopEnd.current() });
    controlsRef.current = controls;
    if (!visibleRef.current) controls.pause();
    return () => controls.stop();
  }, [clock, loop, reduced, step, stepDuration]);

  // The loop only runs while the card is on screen.
  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      visibleRef.current = entry.isIntersecting;
      if (entry.isIntersecting) controlsRef.current?.play(); else controlsRef.current?.pause();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const onDotsKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const delta = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const target = event.key === "Home" ? 0 : event.key === "End" ? count - 1 : delta ? (step + delta + count) % count : -1;
    if (target < 0) return;
    event.preventDefault();
    go(target, true);
    dotRefs.current[target]?.focus();
  };

  /* Status ----------------------------------------------------------------------------------- */
  const [announcement, setAnnouncement] = useState("");
  const [flash, setFlash] = useState<Flash | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  const showFlash = useCallback((text: string) => {
    window.clearTimeout(flashTimer.current);
    setFlash({ id: Date.now(), text });
    setAnnouncement(text);
    flashTimer.current = window.setTimeout(() => setFlash(null), 2800);
  }, []);

  /* Workspace setting ------------------------------------------------------------------------ */
  const [internalEnabled, setInternalEnabled] = useState(defaultEnabled);
  const enabled = enabledProp ?? internalEnabled;
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const saveRef = useRef<AbortController | null>(null);
  const shownEnabled = optimistic ?? enabled;
  const members = plural(memberCount);

  const toggle = (next: boolean) => {
    setAutoplay(false);
    if (saveRef.current) {
      saveRef.current.abort();
      saveRef.current = null;
      setOptimistic(null);
      setSaveState("idle");
      setAnnouncement("Cancelled. Nothing changed.");
      return;
    }
    const controller = new AbortController();
    saveRef.current = controller;
    setOptimistic(next);
    setSaveState("pending");
    setAnnouncement(next ? `Turning on for ${members}` : `Turning off for ${members}`);
    const run = onEnabledChange ? Promise.resolve().then(() => onEnabledChange(next, controller.signal)) : wait(900, controller.signal);
    run.then(() => {
      if (controller.signal.aborted) return;
      if (enabledProp === undefined) setInternalEnabled(next);
      setSaveState("idle");
      setAnnouncement(`${next ? "On" : "Off"} for ${workspaceName}.${onEnabledChange ? "" : " Simulated, nothing was saved."}`);
    }, () => {
      if (controller.signal.aborted) return;
      setSaveState("error");
      setAnnouncement("Could not save the setting. Nothing changed.");
    }).finally(() => {
      if (saveRef.current === controller) saveRef.current = null;
      if (!controller.signal.aborted) setOptimistic(null);
    });
  };
  const [trying, setTrying] = useState(false);
  const tryRef = useRef<AbortController | null>(null);
  useEffect(() => () => { saveRef.current?.abort(); window.clearTimeout(flashTimer.current); tryRef.current?.abort(); }, []);

  type NoteKey = "off" | "on" | "turningOn" | "turningOff" | "error" | "locked";
  const noteKey: NoteKey = !canManage ? "locked" : saveState === "pending" ? (optimistic ? "turningOn" : "turningOff") : saveState === "error" ? "error" : enabled ? "on" : "off";
  const notes: Record<NoteKey, ReactNode> = {
    off: <span className={styles.noteText}>Admins only. Turns on AI for all {members}.</span>,
    turningOn: <TextShimmer active={noteKey === "turningOn"}>{`Turning on for ${members}`}</TextShimmer>,
    turningOff: <TextShimmer active={noteKey === "turningOff"}>{`Turning off for ${members}`}</TextShimmer>,
    on: <><Check size={14} className={styles.noteIconSuccess} aria-hidden="true" /><span className={styles.noteText}>On for all {members}.{onEnabledChange ? "" : " Simulated, nothing was saved."}</span></>,
    error: <><CircleAlert size={14} className={styles.noteIconDanger} aria-hidden="true" /><span className={styles.noteText}>Could not save. Nothing changed, try again.</span></>,
    locked: <><LockKeyhole size={14} className={styles.noteIcon} aria-hidden="true" /><span className={styles.noteText}>Only admins can change this. You can still try it yourself.</span></>,
  };

  /* Actions ---------------------------------------------------------------------------------- */
  const handleTry = () => {
    setAutoplay(false);
    if (trying) return;
    const controller = new AbortController();
    tryRef.current = controller;
    setTrying(true);
    const run = onTry ? Promise.resolve().then(() => onTry(controller.signal)) : wait(600, controller.signal);
    run.then(() => { if (!onTry && !controller.signal.aborted) showFlash("Simulated, nothing was opened"); }, () => {
      if (!controller.signal.aborted) showFlash("Could not open it. Try again.");
    }).finally(() => { if (!controller.signal.aborted) setTrying(false); });
  };
  const handleLearnMore = () => {
    setAutoplay(false);
    if (onLearnMore) onLearnMore(); else showFlash("Simulated, docs were not opened");
  };

  const markNode = modelMark ?? <ClaudeMark className={styles.claudeMark} width={14} height={14} aria-hidden="true" />;

  return (
    <section
      ref={rootRef}
      className={[styles.root, className].filter(Boolean).join(" ")}
      aria-roledescription="feature announcement"
      aria-label={current?.title ?? "New AI features"}
      onPointerEnter={() => { hoverRef.current = true; }}
      onPointerLeave={() => { hoverRef.current = false; }}
    >
      <div className={styles.stage} data-frame-keep="">
        <AnimatePresence initial={false}>
          <motion.div
            key={current?.id ?? "empty"}
            className={styles.demoLayer}
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: reduced ? copyStill : { duration: motionTokens.duration.fast, delay: 0.06, ease: [...motionTokens.ease.enter] } }}
            exit={{ opacity: 0, transition: reduced ? copyStill : { duration: motionTokens.duration.instant, ease: [...motionTokens.ease.standard] } }}
          >
            {current ? <DemoLayer demo={current.demo} clock={clock} poster={current.posterTime ?? stepDuration * 0.6} still={reduced} /> : null}
          </motion.div>
        </AnimatePresence>
        {count > 1 ? (
          <div className={styles.dots} role="group" aria-label="Tour steps" onKeyDown={onDotsKey}>
            {steps.map((item, index) => {
              const active = index === step;
              return (
                <button
                  key={item.id}
                  ref={node => { dotRefs.current[index] = node; }}
                  type="button"
                  className={styles.dot}
                  aria-label={`Step ${index + 1} of ${count}: ${item.title}`}
                  aria-current={active ? "step" : undefined}
                  tabIndex={active ? 0 : -1}
                  onClick={() => go(index, true)}
                >
                  <motion.span
                    className={styles.dotMark}
                    data-active={active || undefined}
                    initial={false}
                    animate={{ width: active ? 20 : 6 }}
                    transition={reduced ? copyStill : { ...motionTokens.spring.snappy }}
                  >
                    {active ? <motion.span className={styles.dotFill} style={{ scaleX: playing ? fill : 1 }} /> : null}
                  </motion.span>
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className={styles.body}>
        <div className={styles.copyStack}>
          {steps.map((item, index) => {
            const active = index === step;
            return (
              <motion.div
                key={item.id}
                className={styles.copyLayer}
                data-active={active || undefined}
                aria-hidden={active ? undefined : true}
                inert={!active}
                initial={false}
                animate={active ? copyShown : copyHidden}
              >
                <h2 className={styles.title}>{item.title}</h2>
                <p className={styles.description}>{item.description}</p>
                {item.benefits.length ? (
                  <ul className={styles.benefits}>
                    {item.benefits.slice(0, 3).map(benefit => {
                      const Icon = benefit.icon;
                      return (
                        <li key={benefit.label} className={styles.benefit}>
                          <Icon size={16} className={styles.benefitIcon} aria-hidden="true" />
                          <span>{benefit.label}</span>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </motion.div>
            );
          })}
        </div>

        <div className={styles.setting}>
          <label htmlFor={switchId} className={styles.settingLabel} data-disabled={!canManage || undefined}>{enableLabel}</label>
          <Switch
            id={switchId}
            checked={shownEnabled}
            onCheckedChange={toggle}
            disabled={!canManage}
            aria-describedby={noteId}
            className={styles.switch}
          />
          <div id={noteId} className={styles.noteStack}>
            {(Object.keys(notes) as NoteKey[]).map(key => (
              <span key={key} className={styles.note} data-active={key === noteKey || undefined} aria-hidden={key === noteKey ? undefined : true}>
                {notes[key]}
              </span>
            ))}
          </div>
        </div>

        <div className={styles.footer}>
          <div className={styles.meta}>
            <Swap id={flash ? `flash-${flash.id}` : "model"} className={styles.metaSwap}>
              {flash ? (
                <span className={styles.metaItem}><Info size={14} aria-hidden="true" /><span className={styles.truncate}>{flash.text}</span></span>
              ) : (
                <span className={styles.metaItem}>{markNode}<span className={styles.truncate}>Runs on {modelName}</span></span>
              )}
            </Swap>
          </div>
          <div className={styles.actions}>
            <Button variant="secondary" onClick={handleLearnMore}>{learnMoreLabel}</Button>
            <Button variant="primary" loading={trying} onClick={handleTry}>{tryLabel}</Button>
          </div>
        </div>
      </div>

      <span className={styles.srOnly} role="status" aria-live="polite">{announcement}</span>
    </section>
  );
}

export default AiFeatureLaunch;
