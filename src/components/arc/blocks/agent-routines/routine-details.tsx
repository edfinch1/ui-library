"use client";

import { useId } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, CircleAlert } from "lucide-react";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { RoutineReport } from "./routine-report";
import { ScheduleEditor } from "./routine-schedule";
import { motionTokens } from "../../lib/motion-tokens";
import { ConnectorMark, Fade, ease, statusIcon, type LiveState } from "./routine-ui";
import { durationText, models, runTimeText, statusLabel, type Routine, type RoutineSchedule } from "./agent-routines-data";
import styles from "./agent-routines.module.css";

export interface RoutineDetailsProps {
  routine: Routine;
  live: LiveState;
  now: number;
  reduced: boolean;
  /** True while the latest report should stream in (a run just finished while the row was open). */
  streaming: boolean;
  onStreamDone: () => void;
  onScheduleChange: (schedule: RoutineSchedule) => void;
}

/** The open row: the latest run's output, the instruction prompt and a compact schedule editor. */
export function RoutineDetails({ routine, live, now, reduced, streaming, onStreamDone, onScheduleChange }: RoutineDetailsProps) {
  const id = useId();
  const running = live.status === "running";
  const last = routine.history.at(-1);
  const failed = !running && (live.status === "failed" || last?.status === "failed");
  const bodyKey = running ? "running" : failed ? "failed" : routine.report ? "report" : "empty";
  const total = Math.max(1, live.steps.length);
  const LastIcon = last ? statusIcon[last.status] : null;
  const failedStep = live.status === "failed" ? live.steps[live.step] : undefined;

  return (
    <div className={styles.details}>
      <section className={styles.section} aria-labelledby={`${id}-latest`}>
        <div className={styles.sectionHead}>
          <h4 id={`${id}-latest`} className={styles.sectionTitle}>Latest run</h4>
          <span className={styles.metaSlot}>
            <Fade swapKey={running ? "running" : last?.id ?? "none"} reduced={reduced} className={styles.runMeta}>
              {running ? <span className={styles.nums}>Step {live.step + 1} of {total}</span>
                : last && LastIcon ? (
                  <>
                    <LastIcon size={14} strokeWidth={1.75} className={styles.statusIcon} data-status={last.status} aria-hidden="true" />
                    <span className={styles.runMetaLabel}>{statusLabel[last.status]}</span>
                    <span>{runTimeText(last.at, now)}</span>
                    {last.durationMs ? <><span aria-hidden="true">·</span><span className={styles.nums}>{durationText(last.durationMs)}</span></> : null}
                    <span aria-hidden="true">·</span>
                    <span>{models[routine.model].name}</span>
                  </>
                ) : <span>No runs yet</span>}
            </Fade>
          </span>
        </div>
        <div className={styles.latestBody}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div key={bodyKey} className={styles.latestPhase}
              initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: reduced ? motionTokens.duration.instant : motionTokens.duration.fast, ease } }}
              exit={{ opacity: 0, transition: { duration: reduced ? 0 : motionTokens.duration.instant, ease } }}>
              {bodyKey === "running" ? (
                <ol className={styles.steps} aria-label="Run progress">
                  {live.steps.map((step, index) => {
                    const state = index < live.step ? "done" : index === live.step ? "active" : "pending";
                    return (
                      <li key={step} className={styles.step} data-state={state} aria-current={state === "active" ? "step" : undefined}>
                        <span className={styles.stepIcon} aria-hidden="true">
                          {state === "done" ? <Check size={14} strokeWidth={2} /> : <span className={styles.stepDot} />}
                        </span>
                        <TextShimmer active={state === "active"}>{step}</TextShimmer>
                        <span className={styles.srOnly}>{state === "done" ? ", done" : state === "active" ? ", in progress" : ", waiting"}</span>
                      </li>
                    );
                  })}
                </ol>
              ) : bodyKey === "failed" ? (
                <div className={styles.errorNote} role="alert">
                  <CircleAlert size={14} strokeWidth={1.75} className={styles.statusIcon} data-status="failed" aria-hidden="true" />
                  <div>
                    <p className={styles.errorTitle}>{failedStep ? `Failed while ${failedStep.charAt(0).toLowerCase()}${failedStep.slice(1)}` : "The last run failed"}</p>
                    <p className={styles.errorText}>{live.error ?? `${last?.summary ?? "The run stopped early"}.`} Run it again when the service is back.</p>
                  </div>
                </div>
              ) : bodyKey === "report" && routine.report ? (
                <>
                  <RoutineReport report={routine.report} streaming={streaming} streamKey={live.streamKey} onDone={onStreamDone} />
                  <p className={styles.postedTo}>
                    <ConnectorMark id="slack" size={12} />
                    {last?.status === "skipped" ? "Nothing posted" : routine.destination === "Direct message" ? "Sent as a direct message" : <>Posted to <span className={styles.reportToken}>{routine.destination}</span></>}
                  </p>
                </>
              ) : (
                <p className={styles.emptyNote}>No runs yet. Run it now to see the output here.</p>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </section>

      <section className={styles.section} aria-labelledby={`${id}-instructions`}>
        <h4 id={`${id}-instructions`} className={styles.sectionTitle}>Instructions</h4>
        <p className={styles.instruction}>{routine.instruction}</p>
      </section>

      <section className={styles.section} aria-labelledby={`${id}-schedule`}>
        <h4 id={`${id}-schedule`} className={styles.sectionTitle}>Schedule</h4>
        <ScheduleEditor idPrefix={id} value={routine.schedule} onChange={onScheduleChange} label={`${routine.name} schedule`} />
      </section>
    </div>
  );
}
