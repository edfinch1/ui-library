"use client";

import { useEffect, useRef, useState, type ReactNode, type SVGProps } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CircleCheck, CircleMinus, CircleX } from "lucide-react";
import { ClaudeMark, GeminiColorMark, GithubMark, GoogleCalendarMark, LinearMark, NotionMark, OpenaiMark, SentryMark, SlackColorMark } from "./agent-routines-marks";
import { connectors, models, type ConnectorId, type RoutineModelId, type RunStatus } from "./agent-routines-data";
import styles from "./agent-routines.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export const ease = motionTokens.ease.standard;
/** Height and width changes: critically damped, never overshoots. */
export const smooth = { ...motionTokens.spring.smooth } as const;
/** Small position moves, such as the run ticks shifting by one slot. */
export const slide = { duration: motionTokens.duration.standard, ease } as const;

export const statusIcon: Record<RunStatus, typeof CircleCheck> = { success: CircleCheck, failed: CircleX, skipped: CircleMinus };

/** What the block knows about a routine beyond its data: a run in progress, or the error from the last failed run. */
export interface LiveState {
  status: "idle" | "running" | "failed";
  step: number;
  steps: string[];
  error?: string;
  /** Runs started in this session, manual or scheduled. */
  attempts: number;
  /** Bumped when a finished run brings a new report, so an open row streams it in. */
  streamKey: number;
}
export const idleState: LiveState = { status: "idle", step: 0, steps: [], attempts: 0, streamKey: 0 };

/**
 * One minimal crossfade for a changing label: the old one fades out in 100ms while the new one fades in over 160ms from 2px
 * below. The outgoing label is popped out of flow at once, so the slot never holds two widths. The parent must be positioned.
 */
export function Fade({ swapKey, reduced, className, children }: { swapKey: string; reduced: boolean; className?: string; children: ReactNode }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span key={swapKey} className={className}
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, transition: { duration: reduced ? 0 : motionTokens.duration.instant, ease } }}
        transition={{ duration: reduced ? motionTokens.duration.instant : motionTokens.duration.fast, ease }}>
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

/** Follows the natural width of its content on a critically damped spring, so text after it slides instead of jumping. */
export function AutoWidth({ reduced, className, children }: { reduced: boolean; className?: string; children: ReactNode }) {
  const inner = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const node = inner.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setWidth(node.offsetWidth));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <motion.span className={[styles.autoWidth, className].filter(Boolean).join(" ")} initial={false}
      animate={width === null ? undefined : { width }} transition={reduced ? { duration: 0 } : smooth}>
      <span ref={inner} className={styles.autoWidthInner}>{children}</span>
    </motion.span>
  );
}

/** Open and close timing, shared with the chevron and the row tint in CSS (about 340ms, no bounce). */
export const openSpring = { ...motionTokens.spring.smooth } as const;

/**
 * Follows its content's height on a critically damped spring once it is on screen, so a report that streams in or a
 * step list that replaces it never resizes the card in one frame. The first measurement only settles, it never animates.
 */
function AutoHeight({ reduced, children }: { reduced: boolean; children: ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");
  useEffect(() => {
    const node = inner.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setHeight(node.offsetHeight));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <motion.div className={styles.autoHeight} initial={false} animate={{ height }} transition={reduced ? { duration: 0 } : smooth}>
      <div ref={inner}>{children}</div>
    </motion.div>
  );
}

/**
 * Opens from height 0 to auto and back on a critically damped spring. Opacity starts a beat after the height and finishes
 * a beat before it on close, while the content rises 6px into place. Content that is open on the first render shows
 * without animating; reduced motion opens and closes at once.
 */
export function Collapse({ open, reduced, id, className, children }: { open: boolean; reduced: boolean; id?: string; className?: string; children: ReactNode }) {
  const instant = { duration: 0 };
  return (
    <AnimatePresence initial={false}>
      {open ? (
        <motion.div key="collapse" id={id} className={[styles.collapse, className].filter(Boolean).join(" ")}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1, transition: reduced ? instant : { height: openSpring, opacity: { duration: motionTokens.duration.standard, delay: 0.06, ease } } }}
          exit={{ height: 0, opacity: 0, transition: reduced ? instant : { height: openSpring, opacity: { duration: 0.18, ease } } }}>
          <motion.div initial={reduced ? false : { y: 6 }} animate={{ y: 0, transition: reduced ? instant : openSpring }}
            exit={reduced ? undefined : { y: 6, transition: openSpring }}>
            <AutoHeight reduced={reduced}>{children}</AutoHeight>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

type Mark = (props: SVGProps<SVGSVGElement> & { title?: string }) => React.JSX.Element;
const connectorMarks: Record<ConnectorId, Mark> = {
  linear: LinearMark, slack: SlackColorMark, github: GithubMark, sentry: SentryMark, "google-calendar": GoogleCalendarMark, notion: NotionMark,
};

/** A connector's real mark in its brand color, 14px by default. Decorative: pair it with text or a hidden sentence. */
export function ConnectorMark({ id, size = 14 }: { id: ConnectorId; size?: number }) {
  const Mark = connectorMarks[id];
  return <Mark width={size} height={size} title={connectors[id].name} aria-hidden="true" className={styles.mark} data-brand={id} />;
}

export function ModelMark({ id, size = 14 }: { id: RoutineModelId; size?: number }) {
  const provider = models[id].provider;
  const props = { width: size, height: size, "aria-hidden": true as const, className: styles.mark, "data-brand": provider };
  if (provider === "anthropic") return <ClaudeMark {...props} />;
  if (provider === "google") return <GeminiColorMark {...props} />;
  return <OpenaiMark {...props} />;
}
