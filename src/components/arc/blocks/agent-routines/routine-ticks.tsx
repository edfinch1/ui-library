"use client";

import { useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Tooltip } from "../../tooltip/tooltip";
import { slide, statusIcon } from "./routine-ui";
import { durationText, runTimeText, statusLabel, type RoutineRun, type RunStatus } from "./agent-routines-data";
import styles from "./agent-routines.module.css";

export const TICK_COUNT = 14;
const TICK = 4;
const GAP = 3;
const STEP = TICK + GAP;
export const TICKS_WIDTH = TICK_COUNT * STEP - GAP;

export interface RunTicksProps {
  runs: RoutineRun[];
  now: number;
  reduced: boolean;
  routineName: string;
}

/**
 * The last 14 runs as small rounded ticks, newest on the right, in soft tints: green for success, red for a failure, muted
 * for a skipped run. Every tick sits in a fixed slot, so a new run slides in from the right while the others tween one slot
 * left and the oldest fades out. Nothing measures layout, so the strip never drifts while rows around it open or close.
 * The strip is one tab stop; arrow keys, Home and End move between runs and show each run's tooltip.
 */
export function RunTicks({ runs, now, reduced, routineName }: RunTicksProps) {
  const shown = runs.slice(-TICK_COUNT);
  const offset = TICK_COUNT - shown.length;
  const [active, setActive] = useState<string | null>(null);
  const activeIndex = shown.findIndex(run => run.id === active);
  const focusIndex = activeIndex === -1 ? shown.length - 1 : activeIndex;
  const counts = shown.reduce((sum, run) => ({ ...sum, [run.status]: sum[run.status] + 1 }), { success: 0, failed: 0, skipped: 0 } as Record<RunStatus, number>);
  const summary = shown.length
    ? `${routineName}, last ${shown.length} runs: ${counts.success} succeeded, ${counts.failed} failed, ${counts.skipped} skipped`
    : `${routineName} has no runs yet`;

  const onKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    const last = shown.length - 1;
    const next = event.key === "ArrowRight" ? Math.min(last, focusIndex + 1)
      : event.key === "ArrowLeft" ? Math.max(0, focusIndex - 1)
        : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (next < 0 || !shown[next]) return;
    event.preventDefault();
    setActive(shown[next].id);
    event.currentTarget.closest(`.${styles.ticks}`)?.querySelector<HTMLElement>(`[data-run="${CSS.escape(shown[next].id)}"]`)?.focus();
  };

  return (
    <div className={styles.ticks} role="group" aria-label={summary} style={{ width: TICKS_WIDTH }}>
      {Array.from({ length: offset }, (_, index) => (
        <span key={`empty-${index}`} className={styles.tickSlot} style={{ transform: `translateX(${index * STEP}px)` }} aria-hidden="true">
          <span className={styles.tick} data-status="empty" />
        </span>
      ))}
      <AnimatePresence initial={false}>
        {shown.map((run, index) => {
          const slot = offset + index;
          const Icon = statusIcon[run.status];
          const time = runTimeText(run.at, now);
          const duration = durationText(run.durationMs);
          return (
            <motion.span key={run.id} className={styles.tickSlot}
              // A new run arrives from one slot to the right; the oldest leaves one slot to the left.
              initial={reduced ? { x: slot * STEP, opacity: 0 } : { x: (slot + 1) * STEP, opacity: 0 }}
              animate={{ x: slot * STEP, opacity: 1 }}
              exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { x: (slot - 1) * STEP, opacity: 0, transition: slide }}
              transition={reduced ? { duration: 0 } : slide}>
              <Tooltip content={
                <span className={styles.runTip}>
                  <span className={styles.runTipHead} data-status={run.status}>
                    <Icon size={14} strokeWidth={1.75} aria-hidden="true" />{statusLabel[run.status]}
                    <span className={styles.runTipMeta}>{time}{duration ? ` · ${duration}` : ""}</span>
                  </span>
                  <span className={styles.runTipText}>{run.summary}</span>
                </span>
              }>
                <span role="img" className={styles.tick} data-status={run.status} data-run={run.id} tabIndex={index === focusIndex ? 0 : -1}
                  aria-label={`${statusLabel[run.status]}, ${time}${duration ? `, ${duration}` : ""}: ${run.summary}`}
                  onKeyDown={onKeyDown} onFocus={() => setActive(run.id)} />
              </Tooltip>
            </motion.span>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
