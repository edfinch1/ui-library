"use client";

import { forwardRef, useId, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, ChevronDown, Play, Square } from "lucide-react";
import { Button } from "../../button/button";
import { Switch } from "../../switch/switch";
import { Tooltip } from "../../tooltip/tooltip";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { RunTicks } from "./routine-ticks";
import { RoutineDetails } from "./routine-details";
import { AutoWidth, Collapse, ConnectorMark, Fade, ModelMark, ease, statusIcon, type LiveState } from "./routine-ui";
import { accentOf, connectors, countdownText, describeSchedule, models, nextRunAfter, runTimeText, statusLabel, type Routine, type RoutineSchedule } from "./agent-routines-data";
import styles from "./agent-routines.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export interface RoutineItemProps {
  routine: Routine;
  live: LiveState;
  now: number | null;
  reduced: boolean;
  open: boolean;
  streaming: boolean;
  /** How long one run step takes, so the progress line fills at the same pace. */
  stepMs: number;
  onOpenChange: (open: boolean) => void;
  onRun: () => void;
  onStop: () => void;
  onToggle: (enabled: boolean) => void;
  onScheduleChange: (schedule: RoutineSchedule) => void;
  onStreamDone: () => void;
  onNavigate: (direction: -1 | 1 | "first" | "last") => void;
}

/** "Last run today 6:47": today and yesterday read in lowercase inside the sentence. */
const lastRunText = (at: Parameters<typeof runTimeText>[0], now: number) => runTimeText(at, now).replace(/^(Today|Yesterday)/, word => word.toLowerCase());

/** Run now and Stop share one button and one width: both labels sit in the same cell and crossfade. */
function RunLabel({ running, reduced }: { running: boolean; reduced: boolean }) {
  const fade = { duration: reduced ? 0 : motionTokens.duration.fast, ease };
  return (
    <span className={styles.runStack}>
      <motion.span className={styles.runLayer} aria-hidden={running || undefined} initial={false} animate={{ opacity: running ? 0 : 1 }} transition={fade}>
        <Play size={14} strokeWidth={1.75} className={styles.playIcon} aria-hidden="true" /><span className={styles.runText}>Run now</span>
      </motion.span>
      <motion.span className={styles.runLayer} aria-hidden={!running || undefined} initial={false} animate={{ opacity: running ? 1 : 0 }} transition={fade}>
        <Square size={12} strokeWidth={2} aria-hidden="true" /><span className={styles.runText}>Stop</span>
      </motion.span>
    </span>
  );
}

/**
 * One routine. Line one: the name and the schedule switch, with Run now in a reserved slot that shows on hover or focus.
 * Line two: the schedule in plain words and a live countdown, with the last run on the right. Line three: the connectors,
 * destination and model as small marks in a fixed, non-wrapping slot, and the run history. Clicking the row opens it in place.
 */
export const RoutineItem = forwardRef<HTMLButtonElement, RoutineItemProps>(function RoutineItem(
  { routine, live, now, reduced, open, streaming, stepMs, onOpenChange, onRun, onStop, onToggle, onScheduleChange, onStreamDone, onNavigate }, ref,
) {
  const detailsId = useId();
  const running = live.status === "running";
  const model = models[routine.model];
  const last = routine.history.at(-1);
  const LastIcon = last ? statusIcon[last.status] : null;
  const clock = now ?? 0;
  const progress = running ? Math.min(1, (live.step + 1) / Math.max(1, live.steps.length)) : 0;
  const sources = routine.sources.length > 3 ? routine.sources.slice(0, 2) : routine.sources;
  const hidden = routine.sources.slice(sources.length);
  const destinationName = routine.destination === "Direct message" ? "Slack direct message" : `Slack ${routine.destination}`;
  const sourceNames = routine.sources.map(id => connectors[id].name);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const direction = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : event.key === "Home" ? "first" : event.key === "End" ? "last" : null;
    if (direction === null) return;
    event.preventDefault();
    onNavigate(direction);
  };
  // The whole head opens the row, except the controls inside it. The name button carries the semantics for keyboards.
  const onHeadClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("[data-row-control]") || target.closest("button")) return;
    if (window.getSelection()?.toString()) return;
    onOpenChange(!open);
  };

  const status = running ? "running" : routine.enabled ? "next" : "paused";

  return (
    <div className={styles.itemInner} data-open={open || undefined} data-enabled={routine.enabled || undefined} data-running={running || undefined}
      style={{ "--routine-accent": `var(--series-${accentOf(routine)})` } as CSSProperties}>
      <div className={styles.head} onClick={onHeadClick}>
        <div className={styles.line}>
          <h3 className={styles.nameHeading}>
            <button ref={ref} type="button" className={styles.name} aria-expanded={open} aria-controls={open ? detailsId : undefined} onClick={() => onOpenChange(!open)} onKeyDown={onKeyDown}>
              <span className={styles.nameText}>{routine.name}</span>
              <ChevronDown size={14} strokeWidth={1.75} className={styles.chevron} aria-hidden="true" />
            </button>
          </h3>
          <div className={styles.controls} data-row-control>
            <span className={styles.runSlot}>
              <Button size="sm" variant="ghost" className={styles.runButton} onClick={running ? onStop : onRun} aria-label={running ? `Stop ${routine.name}` : `Run ${routine.name} now`}>
                <RunLabel running={running} reduced={reduced} />
              </Button>
            </span>
            <Switch className={styles.switch} checked={routine.enabled} onCheckedChange={onToggle} aria-label={`Run ${routine.name} on schedule`} />
          </div>
        </div>

        <div className={styles.line}>
          <p className={styles.when}>
            <AutoWidth reduced={reduced} className={styles.scheduleText}>
              <Fade swapKey={describeSchedule(routine.schedule)} reduced={reduced}>{describeSchedule(routine.schedule)}</Fade>
            </AutoWidth>
            <span className={styles.dot} aria-hidden="true">·</span>
            <span className={styles.statusSlot}>
              <Fade swapKey={status} reduced={reduced} className={styles.statusPhase}>
                {status === "running" ? (
                  <>
                    <TextShimmer className={styles.runningWord}>Running</TextShimmer>
                    <span className={styles.dot} aria-hidden="true">·</span>
                    <span className={styles.stepSlot}>
                      <Fade swapKey={`step-${live.step}`} reduced={reduced} className={styles.stepText}>{live.steps[live.step] ?? "Starting"}</Fade>
                    </span>
                  </>
                ) : status === "paused" ? "Paused" : now === null ? "Next run soon" : (
                  <span>Next run in <span className={styles.countdown}>{countdownText(nextRunAfter(routine.schedule, now) - now)}</span></span>
                )}
              </Fade>
            </span>
          </p>
          <p className={styles.lastRun}>
            <Fade swapKey={last?.id ?? "none"} reduced={reduced} className={styles.lastRunPhase}>
              {last && LastIcon ? (
                <>
                  <LastIcon size={14} strokeWidth={1.75} className={styles.statusIcon} data-status={last.status} aria-hidden="true" />
                  <span className={styles.srOnly}>{statusLabel[last.status]}, </span>
                  <span>Last run {lastRunText(last.at, clock)}</span>
                </>
              ) : <span>No runs yet</span>}
            </Fade>
          </p>
        </div>

        <div className={styles.line}>
          <div className={styles.meta}>
            <span className={styles.srOnly}>Reads {sourceNames.join(", ") || "no sources"}, posts to {destinationName}, runs on {model.name}.</span>
            <span className={styles.sources} aria-hidden="true">
              {sources.map(id => (
                <Tooltip key={id} content={connectors[id].name}><span className={styles.markHit}><ConnectorMark id={id} /></span></Tooltip>
              ))}
              {hidden.length ? (
                <Tooltip content={hidden.map(id => connectors[id].name).join(", ")}><span className={styles.more}>+{hidden.length}</span></Tooltip>
              ) : null}
            </span>
            <ArrowRight size={12} strokeWidth={1.75} className={styles.metaArrow} aria-hidden="true" />
            <Tooltip content={destinationName}>
              <span className={styles.destination} aria-hidden="true">
                <ConnectorMark id="slack" size={12} />
                <span className={styles.destinationText}>{routine.destination === "Direct message" ? "DM" : routine.destination}</span>
              </span>
            </Tooltip>
            <span className={styles.metaDivider} aria-hidden="true" />
            <Tooltip content={model.name}><span className={styles.markHit} aria-hidden="true"><ModelMark id={routine.model} /></span></Tooltip>
          </div>
          <div className={styles.ticksSlot} data-row-control>
            <RunTicks runs={routine.history} now={clock} reduced={reduced} routineName={routine.name} />
          </div>
        </div>

        <AnimatePresence>
          {running ? (
            <motion.span key="progress" className={styles.progress} aria-hidden="true"
              initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: motionTokens.duration.fast } }}
              exit={{ opacity: 0, transition: { duration: reduced ? 0 : motionTokens.duration.standard, delay: reduced ? 0 : 0.12, ease } }}>
              <motion.span className={styles.progressFill} initial={{ scaleX: 0 }} animate={{ scaleX: progress }}
                transition={reduced ? { duration: 0 } : { duration: stepMs / 1000, ease: "linear" }} /* motion: progress tracks the run step clock */ />
            </motion.span>
          ) : null}
        </AnimatePresence>
      </div>

      <Collapse open={open} reduced={reduced} id={detailsId}>
        <RoutineDetails routine={routine} live={live} now={clock} reduced={reduced} streaming={streaming}
          onStreamDone={onStreamDone} onScheduleChange={onScheduleChange} />
      </Collapse>
    </div>
  );
});
