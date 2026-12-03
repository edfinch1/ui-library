"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CalendarClock, Plus } from "lucide-react";
import { Button } from "../../button/button";
import { RoutineItem } from "./routine-item";
import { RoutineComposer, type NewRoutineDraft } from "./routine-composer";
import { Collapse, ease, idleState, smooth, type LiveState } from "./routine-ui";
import { createSampleRoutines, demoNow, describeSchedule, nextRunAfter, scriptedRun, type Routine, type RoutineRun, type RoutineRunResult, type RoutineSchedule } from "./agent-routines-data";
import styles from "./agent-routines.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export type { ConnectorId, Routine, RoutineFrequency, RoutineModelId, RoutineRun, RoutineRunResult, RoutineSchedule, RunStatus } from "./agent-routines-data";
export type { NewRoutineDraft } from "./routine-composer";

export interface AgentRoutinesProps {
  /** Routines to show. Defaults to four sample routines. A new array replaces the list. */
  routines?: Routine[];
  /**
   * Called when a run starts, from Run now or when a schedule comes due. Return a promise of the result to drive the row
   * from your backend: the steps advance while it is pending and the result lands when it resolves (a rejection shows its
   * message as the error). Return nothing to keep the built-in simulation.
   */
  onRun?: (routine: Routine) => Promise<RoutineRunResult> | RoutineRunResult | void;
  /** Called when a routine's schedule is switched on or off. */
  onToggle?: (id: string, enabled: boolean) => void;
  /** Called with the full routine after its schedule changes, and with `created: true` for a new routine. */
  onSave?: (routine: Routine, meta: { created: boolean }) => void;
  /** The current time for countdowns. Defaults to a demo clock on 20 October 2026 when no routines are passed, and the real clock otherwise. */
  now?: number | Date;
  /** The routine that starts open. Defaults to none. */
  defaultOpenId?: string | null;
  /** The card title. Defaults to "Routines". */
  title?: string;
  className?: string;
}

/** How long each simulated step takes. The progress line under a running row fills at the same pace. */
const STEP_MS = 680;

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(new DOMException("Stopped", "AbortError")); }, { once: true });
});
const isPromise = <T,>(value: unknown): value is Promise<T> => typeof (value as Promise<T> | undefined)?.then === "function";
const defaultSteps = (routine: Pick<Routine, "destination">) => ["Reading sources", "Following the instructions", "Writing the summary", routine.destination === "Direct message" ? "Sending a direct message" : `Posting to ${routine.destination}`];

/** The clock behind countdowns: a fixed demo morning that ticks in real time, the real time, or a controlled value. */
function useClock(mode: "demo" | "live", controlled?: number) {
  const [now, setNow] = useState<number | null>(() => controlled ?? (mode === "demo" ? demoNow() : null));
  useEffect(() => {
    if (controlled !== undefined) return;
    const origin = mode === "demo" ? demoNow() : 0;
    const started = Date.now();
    const read = () => mode === "demo" ? origin + (Date.now() - started) : Date.now();
    const first = window.setTimeout(() => setNow(read()), 0);
    const timer = window.setInterval(() => setNow(read()), 1000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [mode, controlled]);
  return controlled ?? now;
}

/**
 * Scheduled agents in one card. Each row reads as a sentence: the routine's name, when it runs and how long until the
 * next run, what it reads, where it posts and which model runs it, with its last 14 runs as small ticks. Run now fills a
 * thin line under the row and slides a new tick into the history. A row opens in place to show its latest output, its
 * instructions and a schedule editor. New routine reads a sentence into chips you can correct before adding it.
 */
export function AgentRoutines({ routines: routinesProp, onRun, onToggle, onSave, now: nowProp, defaultOpenId = null, title = "Routines", className }: AgentRoutinesProps) {
  const reduced = useReducedMotion() ?? false;
  const composerId = useId();
  const [routines, setRoutines] = useState<Routine[]>(() => routinesProp ?? createSampleRoutines());
  const [sourceProp, setSourceProp] = useState(routinesProp);
  if (routinesProp !== sourceProp) { setSourceProp(routinesProp); if (routinesProp) setRoutines(routinesProp); }
  const now = useClock(routinesProp ? "live" : "demo", nowProp === undefined ? undefined : nowProp instanceof Date ? nowProp.getTime() : nowProp);

  const [live, setLive] = useState<Record<string, LiveState>>({});
  const [streaming, setStreaming] = useState<Record<string, boolean>>({});
  const [openId, setOpenId] = useState<string | null>(defaultOpenId);
  const [composerOpen, setComposerOpen] = useState(false);
  const [message, setMessage] = useState("");

  const nameRefs = useRef(new Map<string, HTMLButtonElement>());
  const newButton = useRef<HTMLButtonElement>(null);
  const controllers = useRef(new Map<string, AbortController>());
  const routinesRef = useRef(routines);
  const liveRef = useRef(live);
  const openRef = useRef(openId);
  const clockRef = useRef(now);
  useEffect(() => { routinesRef.current = routines; liveRef.current = live; openRef.current = openId; clockRef.current = now; });

  const enabledCount = routines.filter(routine => routine.enabled).length;

  const setLiveFor = useCallback((id: string, patch: Partial<LiveState>) => {
    setLive(current => ({ ...current, [id]: { ...(current[id] ?? idleState), ...patch } }));
  }, []);
  const updateRoutine = useCallback((id: string, patch: Partial<Routine> | ((routine: Routine) => Partial<Routine>)) => {
    setRoutines(current => current.map(routine => routine.id === id ? { ...routine, ...(typeof patch === "function" ? patch(routine) : patch) } : routine));
  }, []);

  /* -------------------------------------------------------------------------------------------------------------
   * Runs: real (onRun returns a result) or simulated (scripted results per sample routine).
   * ----------------------------------------------------------------------------------------------------------- */
  const startRun = useCallback(async (id: string, trigger: "manual" | "schedule") => {
    const routine = routinesRef.current.find(item => item.id === id);
    if (!routine || controllers.current.has(id)) return;
    const attempts = liveRef.current[id]?.attempts ?? 0;
    const steps = routine.steps?.length ? routine.steps : defaultSteps(routine);
    const controller = new AbortController();
    controllers.current.set(id, controller);
    const startedAt = clockRef.current ?? Date.now();
    const realStart = Date.now();
    setLiveFor(id, { status: "running", step: 0, steps, error: undefined, attempts: attempts + 1 });
    setStreaming(current => ({ ...current, [id]: false }));

    const returned = onRun?.(routine);
    const external = returned && typeof returned === "object" ? returned : null;
    const simulated = external ? null : scriptedRun(routine, attempts, startedAt);
    setMessage(`${routine.name} ${trigger === "schedule" ? "started on schedule" : "started"}.${simulated ? " This run is simulated." : ""}`);

    const finish = (run: RoutineRun, report: string | undefined, error?: string) => {
      controllers.current.delete(id);
      updateRoutine(id, current => ({ history: [...current.history, run], report: report ?? current.report }));
      if (run.status === "failed") {
        setLiveFor(id, { status: "failed", error });
        setMessage(`${routine.name} failed. ${error ?? run.summary}`);
        return;
      }
      setLiveFor(id, { status: "idle", error: undefined, streamKey: (liveRef.current[id]?.streamKey ?? 0) + 1 });
      if (report && openRef.current === id) setStreaming(current => ({ ...current, [id]: true }));
      setMessage(`${routine.name} ${run.status === "skipped" ? "skipped" : "succeeded"}: ${run.summary}.${simulated ? " Simulated, nothing was posted to Slack." : ""}`);
    };

    try {
      for (let step = 0; step < steps.length; step += 1) {
        setLiveFor(id, { step });
        if (simulated?.failAt === step) {
          await sleep(STEP_MS, controller.signal);
          finish({ id: `${id}-${Date.now()}`, status: "failed", at: startedAt, durationMs: Date.now() - realStart, summary: simulated.summary }, undefined, simulated.error);
          return;
        }
        // A real run holds on the last step until the backend answers.
        if (external && step === steps.length - 1) break;
        await sleep(STEP_MS, controller.signal);
      }
      if (external) {
        const result = isPromise<RoutineRunResult>(external) ? await external : external as RoutineRunResult;
        if (controller.signal.aborted) return;
        finish(result.run, result.report, result.run.status === "failed" ? result.run.summary : undefined);
        return;
      }
      if (!simulated) return;
      finish({ id: `${id}-${Date.now()}`, status: simulated.status, at: startedAt, durationMs: Date.now() - realStart, summary: simulated.summary }, simulated.report);
    } catch (error) {
      if ((error as DOMException)?.name === "AbortError") return;
      const text = error instanceof Error ? error.message : "The run failed.";
      finish({ id: `${id}-${Date.now()}`, status: "failed", at: startedAt, durationMs: Date.now() - realStart, summary: text }, undefined, text);
    }
  }, [onRun, setLiveFor, updateRoutine]);

  const stopRun = useCallback((id: string) => {
    controllers.current.get(id)?.abort();
    controllers.current.delete(id);
    setLiveFor(id, { status: "idle" });
    const routine = routinesRef.current.find(item => item.id === id);
    if (routine) setMessage(`${routine.name} stopped. Nothing was posted.`);
  }, [setLiveFor]);

  useEffect(() => {
    const running = controllers.current;
    return () => { running.forEach(controller => controller.abort()); };
  }, []);

  // A schedule that comes due while the card is open starts its run.
  const lastTick = useRef<number | null>(null);
  useEffect(() => {
    if (now === null) return;
    const previous = lastTick.current;
    lastTick.current = now;
    if (previous === null || now - previous > 5 * 60_000 || now <= previous) return;
    routinesRef.current.forEach(routine => {
      if (routine.enabled && nextRunAfter(routine.schedule, previous) <= now) void startRun(routine.id, "schedule");
    });
  }, [now, startRun]);

  /* -------------------------------------------------------------------------------------------------------------
   * Rows, toggles, schedule edits and new routines
   * ----------------------------------------------------------------------------------------------------------- */
  const navigate = (from: string, direction: -1 | 1 | "first" | "last") => {
    const index = routines.findIndex(routine => routine.id === from);
    const target = direction === "first" ? 0 : direction === "last" ? routines.length - 1 : Math.min(routines.length - 1, Math.max(0, index + direction));
    const id = routines[target]?.id;
    if (id) nameRefs.current.get(id)?.focus();
  };
  const toggle = (routine: Routine, enabled: boolean) => {
    updateRoutine(routine.id, { enabled });
    onToggle?.(routine.id, enabled);
    setMessage(enabled ? `${routine.name} is on. ${describeSchedule(routine.schedule)}.` : `${routine.name} is paused.`);
  };
  const changeSchedule = (routine: Routine, schedule: RoutineSchedule) => {
    updateRoutine(routine.id, { schedule });
    onSave?.({ ...routine, schedule }, { created: false });
    setMessage(`Saved. ${routine.name} runs ${describeSchedule(schedule).replace(/^(Every|Daily|Weekdays)/, word => word.toLowerCase())}.`);
  };
  const create = (draft: NewRoutineDraft) => {
    const base = draft.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "routine";
    let routineId = base;
    for (let n = 2; routines.some(routine => routine.id === routineId); n += 1) routineId = `${base}-${n}`;
    const routine: Routine = { id: routineId, ...draft, enabled: true, history: [], steps: defaultSteps(draft), accent: ((routines.length % 4) + 1) as Routine["accent"] };
    setRoutines(current => [routine, ...current]);
    setComposerOpen(false);
    onSave?.(routine, { created: true });
    setMessage(`Added ${routine.name}. ${describeSchedule(routine.schedule)}, posts to ${routine.destination}.`);
    window.setTimeout(() => nameRefs.current.get(routine.id)?.focus({ preventScroll: true }), 80);
  };
  const closeComposer = () => {
    setComposerOpen(false);
    newButton.current?.focus({ preventScroll: true });
  };

  return (
    <section className={[styles.root, className].filter(Boolean).join(" ")} aria-label={title}>
      <header className={styles.header}>
        <div className={styles.headerText}>
          <h2 className={styles.title}>{title}</h2>
          <p className={styles.subtitle}>{routines.length ? `${enabledCount} of ${routines.length} on schedule` : "Agents that run on a schedule"}</p>
        </div>
        <Button ref={newButton} size="sm" variant="secondary" className={styles.newButton} aria-expanded={composerOpen} aria-controls={composerOpen ? composerId : undefined}
          onClick={() => setComposerOpen(open => !open)}>
          <Plus size={14} strokeWidth={1.75} className={styles.plusIcon} aria-hidden="true" />New routine
        </Button>
      </header>

      <Collapse open={composerOpen} reduced={reduced} id={composerId}>
        <div className={styles.composerWrap}>
          <RoutineComposer reduced={reduced} onCreate={create} onCancel={closeComposer} />
        </div>
      </Collapse>

      {routines.length ? (
        <ul className={styles.list} aria-label={title}>
          <AnimatePresence initial={false}>
            {routines.map(routine => (
              <motion.li key={routine.id} className={styles.item} data-open={openId === routine.id || undefined}
                initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }}
                exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
                transition={reduced ? { duration: motionTokens.duration.instant } : { height: smooth, opacity: { duration: motionTokens.duration.standard, ease } }}>
                <RoutineItem
                  ref={node => { if (node) nameRefs.current.set(routine.id, node); else nameRefs.current.delete(routine.id); }}
                  routine={routine} live={live[routine.id] ?? idleState} now={now} reduced={reduced} stepMs={STEP_MS}
                  open={openId === routine.id} streaming={Boolean(streaming[routine.id])}
                  onOpenChange={open => setOpenId(open ? routine.id : null)}
                  onRun={() => void startRun(routine.id, "manual")} onStop={() => stopRun(routine.id)}
                  onToggle={enabled => toggle(routine, enabled)} onScheduleChange={schedule => changeSchedule(routine, schedule)}
                  onStreamDone={() => setStreaming(current => ({ ...current, [routine.id]: false }))}
                  onNavigate={direction => navigate(routine.id, direction)} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      ) : (
        <div className={styles.empty}>
          <CalendarClock size={20} strokeWidth={1.75} className={styles.emptyIcon} aria-hidden="true" />
          <p className={styles.emptyTitle}>No routines yet</p>
          <p className={styles.emptyText}>A routine runs an agent on a schedule and posts what it finds, like a morning triage or a weekly digest.</p>
        </div>
      )}

      <p className={styles.srOnly} role="status" aria-live="polite">{message}</p>
    </section>
  );
}

export default AgentRoutines;
