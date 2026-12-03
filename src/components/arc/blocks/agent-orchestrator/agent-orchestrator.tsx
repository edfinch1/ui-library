"use client";

import { useCallback, useEffect, useId, useReducer, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence, motion, useInView } from "motion/react";
import { ChevronDown, Play, RotateCcw, Square, Zap } from "lucide-react";
import { Button } from "../../button/button";
import { CopyButton } from "../../copy-button/copy-button";
import SegmentedControl from "../../segmented-control/segmented-control";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { ClaudeMark, GeminiColorMark, OpenaiMark } from "./agent-orchestrator-marks";
import {
  Connectors, CountUp, Countdown, Elapsed, StatusGlyph, StreamLine, StreamedText, SummaryText, ToolIcon,
  cx, fadeIn, fadeOut, formatCost, useReducedFlag, formatSeconds, formatTokens, glide, instant, swapMotion, toolName, type GlyphKind, type WireLane,
} from "./agent-orchestrator-parts";
import { sampleGoal, samplePlan, type OrchestratorEvent, type OrchestratorSubtask } from "./agent-orchestrator-data";
import { simulateOrchestration, type OrchestratorRun } from "./agent-orchestrator-sim";
import styles from "./agent-orchestrator.module.css";

export type { OrchestratorEvent, OrchestratorSubtask, OrchestratorToolKind } from "./agent-orchestrator-data";
export type { OrchestratorRun, OrchestratorRunContext } from "./agent-orchestrator-sim";
export { simulateOrchestration } from "./agent-orchestrator-sim";

export interface OrchestratorWorker {
  id: string;
  /** Model name shown on the lane, such as "Claude Sonnet 5.5". */
  name: string;
  /** A 14px mark. */
  mark?: ReactNode;
}

export interface OrchestratorLead {
  name: string;
  mark?: ReactNode;
}

export interface OrchestratorLaneResult {
  subtaskId: string;
  workerId: string;
  status: "done" | "failed" | "stopped";
  text?: string;
  tokens: number;
  cost: number;
  ms: number;
}

export interface OrchestratorResult {
  summary: string;
  tokens: number;
  cost: number;
  /** Wall time of the whole run. */
  wallMs: number;
  /** The same run with every subtask in sequence: wall time minus the parallel stretch plus every lane's own time. */
  sequentialMs: number;
  /** sequentialMs divided by wallMs. */
  speedup: number;
  lanes: OrchestratorLaneResult[];
}

export interface AgentOrchestratorProps {
  /** What the lead agent is asked to do. */
  goal?: string;
  /** Subtasks for the run hook. The built in simulation writes this plan; your hook may write its own. */
  plan?: OrchestratorSubtask[];
  /** The worker lanes, left to right (top to bottom when stacked). Up to 4 sit side by side. */
  workers?: OrchestratorWorker[];
  /** The lead agent. Defaults to Claude Opus 5.5. */
  lead?: OrchestratorLead;
  /** Yields orchestration events. Defaults to a local simulation; nothing is sent anywhere. */
  run?: OrchestratorRun;
  /** Concurrency limit, controlled. Leave it out to let the built in control own it. */
  concurrency?: number;
  /** Starting concurrency when uncontrolled. Defaults to the number of workers, at most 4. */
  defaultConcurrency?: number;
  onConcurrencyChange?: (value: number) => void;
  /** Start the first run when the block scrolls into view. Defaults to true; never with reduced motion. */
  autoStart?: boolean;
  /** Called once the summary is written, with totals and every lane's result. */
  onComplete?: (result: OrchestratorResult) => void;
  className?: string;
}

const defaultLead: OrchestratorLead = { name: "Claude Opus 5.5", mark: <ClaudeMark className={styles.claude} /> };
const sampleWorkers: OrchestratorWorker[] = [
  { id: "sonnet", name: "Claude Sonnet 5.5", mark: <ClaudeMark className={styles.claude} /> },
  { id: "haiku", name: "Claude Haiku 5.5", mark: <ClaudeMark className={styles.claude} /> },
  { id: "flash", name: "Gemini 3.8 Flash", mark: <GeminiColorMark /> },
  { id: "luna", name: "GPT-6 Luna", mark: <OpenaiMark /> },
];

/* ---------------------------------------------------------------------------------------------------------------
 * State
 * ------------------------------------------------------------------------------------------------------------- */

type LanePhase = "waiting" | "planned" | "starting" | "working" | "error" | "done" | "failed" | "stopped";
type RunPhase = "idle" | "planning" | "running" | "synthesizing" | "done" | "stopped";

interface LogEntry {
  id: number;
  kind: "tool" | "retry" | "result" | "fail";
  tool?: string;
  target?: string;
  detail?: string;
  at: number;
  end?: number;
  failed?: boolean;
}

interface Lane {
  subtask?: OrchestratorSubtask;
  phase: LanePhase;
  tool?: { kind: string; target?: string; retry: boolean };
  line: string;
  lineKey: number;
  tokens: number;
  cost: number;
  dispatchedAt?: number;
  endedAt?: number;
  attempt: number;
  error?: string;
  retryAt?: number;
  log: LogEntry[];
  tools: number;
}

interface RunState {
  run: number;
  phase: RunPhase;
  simulated: boolean;
  order: string[];
  names: Record<string, string>;
  plan: OrchestratorSubtask[];
  lanes: Record<string, Lane>;
  owner: Record<string, string>;
  summary: string;
  leadTokens: number;
  leadCost: number;
  startedAt?: number;
  endedAt?: number;
  firstDispatchAt?: number;
  lastReturnAt?: number;
  notice: string;
}

type Action =
  | { type: "reset"; now: number; simulated: boolean }
  | { type: "event"; event: OrchestratorEvent; now: number }
  | { type: "stop"; now: number }
  | { type: "workers"; workers: OrchestratorWorker[] };

const blankLane = (): Lane => ({ phase: "waiting", line: "", lineKey: 0, tokens: 0, cost: 0, attempt: 1, log: [], tools: 0 });

function initialState(workers: OrchestratorWorker[]): RunState {
  return {
    run: 0, phase: "idle", simulated: true, order: workers.map(worker => worker.id),
    names: Object.fromEntries(workers.map(worker => [worker.id, worker.name])),
    plan: [], lanes: Object.fromEntries(workers.map(worker => [worker.id, blankLane()])), owner: {},
    summary: "", leadTokens: 0, leadCost: 0, notice: "",
  };
}

const live = (phase: RunPhase) => phase === "planning" || phase === "running" || phase === "synthesizing";
const busy = (phase: LanePhase) => phase === "starting" || phase === "working" || phase === "error";

function closeLog(log: LogEntry[], now: number, change: Partial<LogEntry> = {}) {
  const index = log.findLastIndex(entry => entry.kind === "tool" && entry.end === undefined);
  if (index < 0) return log;
  return log.map((entry, i) => i === index ? { ...entry, end: now, ...change } : entry);
}

function reduce(state: RunState, action: Action): RunState {
  if (action.type === "workers") {
    if (live(state.phase)) return state;
    return { ...initialState(action.workers), run: state.run };
  }
  if (action.type === "reset") {
    return { ...initialState(state.order.map(id => ({ id, name: state.names[id] ?? id }))), run: state.run + 1, phase: "planning", simulated: action.simulated, startedAt: action.now, notice: action.simulated ? "Planning. This is a simulated run; nothing is sent." : "Planning" };
  }
  if (action.type === "stop") {
    if (!live(state.phase)) return state;
    const lanes = Object.fromEntries(Object.entries(state.lanes).map(([id, lane]) => [id, busy(lane.phase) || lane.phase === "planned"
      ? { ...lane, phase: "stopped" as const, endedAt: lane.dispatchedAt ? action.now : undefined, log: closeLog(lane.log, action.now) } : lane]));
    return { ...state, phase: "stopped", lanes, endedAt: action.now, notice: "Stopped" };
  }

  const { event, now } = action;
  const laneId = "subtaskId" in event && event.subtaskId ? state.owner[event.subtaskId] : undefined;
  const lane = laneId ? state.lanes[laneId] : undefined;
  const put = (change: Partial<Lane>, extra: Partial<RunState> = {}): RunState => laneId && lane ? { ...state, ...extra, lanes: { ...state.lanes, [laneId]: { ...lane, ...change } } } : state;
  const name = laneId ? state.names[laneId] ?? "A subagent" : "A subagent";

  switch (event.type) {
    case "plan": {
      const preferred = event.subtask.workerId && state.lanes[event.subtask.workerId] ? event.subtask.workerId : undefined;
      const target = preferred ?? state.order.find(id => !Object.values(state.owner).includes(id));
      if (!target) return state;
      const plan = [...state.plan, event.subtask];
      return { ...state, plan, owner: { ...state.owner, [event.subtask.id]: target }, lanes: { ...state.lanes, [target]: { ...state.lanes[target]!, subtask: event.subtask, phase: "planned" } } };
    }
    case "dispatch":
      return put({ phase: "starting", dispatchedAt: now }, { phase: state.phase === "planning" ? "running" : state.phase, firstDispatchAt: state.firstDispatchAt ?? now, notice: state.firstDispatchAt ? state.notice : `Plan ready. Dispatching ${state.plan.length} subtasks.` });
    case "tool":
      if (!lane) return state;
      return put({
        phase: "working", error: undefined, retryAt: undefined, tools: lane.tools + 1,
        tool: { kind: event.tool, target: event.target, retry: lane.phase === "working" && lane.log.at(-1)?.kind === "retry" },
        log: [...closeLog(lane.log, now), { id: lane.log.length, kind: "tool", tool: event.tool, target: event.target, at: now }],
      });
    case "toolResult":
      return lane ? put({ log: closeLog(lane.log, now, { detail: event.detail }) }) : state;
    case "output":
      if (!lane) return state;
      return put(event.newLine || !lane.line ? { line: event.delta, lineKey: lane.lineKey + 1 } : { line: lane.line + event.delta });
    case "usage":
      if (!event.subtaskId) return { ...state, leadTokens: state.leadTokens + event.tokens, leadCost: state.leadCost + event.cost };
      return lane ? put({ tokens: lane.tokens + event.tokens, cost: lane.cost + event.cost }) : state;
    case "error":
      if (!lane) return state;
      return put({ phase: "error", error: event.message, retryAt: event.retryInMs ? now + event.retryInMs : undefined, log: closeLog(lane.log, now, { failed: true, detail: event.message }) }, { notice: `${name} hit an error: ${event.message}.${event.retryInMs ? " Retrying." : ""}` });
    case "retry":
      if (!lane) return state;
      return put({ phase: "working", attempt: event.attempt, error: undefined, retryAt: undefined, tool: undefined, log: [...lane.log, { id: lane.log.length, kind: "retry", detail: `Attempt ${event.attempt}`, at: now, end: now }] }, { notice: `${name} is retrying` });
    case "result": {
      if (!lane) return state;
      const returned = Object.values(state.lanes).filter(item => item.phase === "done" || item.phase === "failed").length + 1;
      const text = event.text ?? lane.line;
      return put({ phase: "done", endedAt: now, error: undefined, line: text || lane.line, log: [...closeLog(lane.log, now), { id: lane.log.length, kind: "result", detail: text, at: now, end: now }] },
        { lastReturnAt: now, notice: `${name} returned. ${returned} of ${state.plan.length} done.` });
    }
    case "fail":
      if (!lane) return state;
      return put({ phase: "failed", endedAt: now, error: event.message, log: [...closeLog(lane.log, now, { failed: true }), { id: lane.log.length, kind: "fail", detail: event.message, at: now, end: now }] },
        { lastReturnAt: now, notice: `${name} failed: ${event.message}` });
    case "summary":
      return { ...state, phase: "synthesizing", summary: state.summary + event.delta, notice: state.phase === "synthesizing" ? state.notice : "Every subagent returned. Writing the summary." };
    case "done":
      return { ...state, phase: "done", endedAt: now };
  }
}

function totalsOf(state: RunState) {
  const lanes = Object.values(state.lanes);
  const tokens = state.leadTokens + lanes.reduce((sum, lane) => sum + lane.tokens, 0);
  const cost = state.leadCost + lanes.reduce((sum, lane) => sum + lane.cost, 0);
  const wallMs = (state.endedAt ?? 0) - (state.startedAt ?? 0);
  const spans = lanes.reduce((sum, lane) => sum + (lane.dispatchedAt !== undefined && lane.endedAt !== undefined ? lane.endedAt - lane.dispatchedAt : 0), 0);
  const parallel = state.firstDispatchAt !== undefined && state.lastReturnAt !== undefined ? state.lastReturnAt - state.firstDispatchAt : 0;
  const sequentialMs = Math.max(wallMs, wallMs - parallel + spans);
  return { tokens, cost, wallMs, sequentialMs, speedup: wallMs > 0 ? sequentialMs / wallMs : 1 };
}

const statusWords: Record<LanePhase | "queued", string> = {
  waiting: "Waiting for the plan", planned: "Planned", queued: "Queued", starting: "Starting", working: "Working",
  error: "Failed, retrying", done: "Returned", failed: "Gave up", stopped: "Stopped",
};

const ordinal = (value: number) => value === 2 ? "2nd" : value === 3 ? "3rd" : `${value}th`;

/* ---------------------------------------------------------------------------------------------------------------
 * Lane
 * ------------------------------------------------------------------------------------------------------------- */

interface LaneProps {
  worker: OrchestratorWorker;
  lane: Lane;
  index: number;
  queue: number;
  open: boolean;
  reduced: boolean;
  onToggle: () => void;
  nodeRef: (node: HTMLElement | null) => void;
}

function Activity({ lane, queue, reduced }: { lane: Lane; queue: number; reduced: boolean }) {
  const swap = swapMotion(reduced);
  let key: string, glyph: ReactNode, label: ReactNode, tone: string | undefined;
  const retrying = lane.phase === "error" && lane.retryAt !== undefined;
  if (queue > 0) { key = `queued-${queue}`; glyph = <StatusGlyph kind="queued" reduced={reduced} />; label = queue === 1 ? "Queued, next in line" : `Queued, ${ordinal(queue)} in line`; }
  else switch (lane.phase) {
    case "waiting": key = "waiting"; glyph = <StatusGlyph kind="idle" reduced={reduced} />; label = "Waiting for the plan"; break;
    case "planned": key = "planned"; glyph = <StatusGlyph kind="idle" reduced={reduced} />; label = "Planned"; break;
    case "starting": key = "starting"; glyph = <StatusGlyph kind="active" reduced={reduced} />; label = <TextShimmer className={styles.shimmer}>Starting</TextShimmer>; break;
    case "working": {
      const tool = lane.tool;
      key = `tool-${lane.tools}-${tool?.kind ?? "retry"}`;
      glyph = tool ? <ToolIcon kind={tool.kind} /> : <StatusGlyph kind="active" reduced={reduced} />;
      const text = tool ? `${toolName(tool.kind)}${tool.retry ? `, attempt ${lane.attempt}` : ""}${tool.target ? ` · ${tool.target}` : ""}` : "Retrying";
      label = <TextShimmer className={styles.shimmer}>{text}</TextShimmer>;
      break;
    }
    case "error": key = "error"; tone = "danger"; glyph = <StatusGlyph kind="error" reduced={reduced} />; label = retrying ? <>Failed, retrying in <Countdown at={lane.retryAt!} /></> : "Failed"; break;
    case "done": key = "done"; tone = "success"; glyph = <StatusGlyph kind="done" reduced={reduced} />; label = `Returned after ${lane.tools} tool ${lane.tools === 1 ? "call" : "calls"}`; break;
    case "failed": key = "failed"; tone = "danger"; glyph = <StatusGlyph kind="error" reduced={reduced} />; label = "Gave up"; break;
    default: key = "stopped"; glyph = <StatusGlyph kind="stopped" reduced={reduced} />; label = lane.dispatchedAt ? "Stopped" : "Not started";
  }
  return <span className={styles.swapBox}>
    <AnimatePresence initial={false} mode="popLayout">
      <motion.span key={key} className={styles.activity} data-tone={tone} {...swap}>
        <span className={styles.activityIcon}>{glyph}</span>
        <span className={styles.activityLabel}>{label}</span>
      </motion.span>
    </AnimatePresence>
  </span>;
}

function Output({ lane, reduced }: { lane: Lane; reduced: boolean }) {
  const swap = swapMotion(reduced);
  const hint = lane.subtask?.instruction ?? lane.subtask?.title;
  let key: string, content: ReactNode, tone: string | undefined;
  if ((lane.phase === "error" || lane.phase === "failed") && lane.error) { key = "error"; tone = "danger"; content = <span className={styles.clip}>{lane.error}</span>; }
  else if (lane.line && (lane.phase === "working" || lane.phase === "starting" || lane.phase === "error")) { key = `line-${lane.lineKey}`; content = <StreamLine text={lane.line} reduced={reduced} />; }
  else if (lane.line) { key = `rest-${lane.lineKey}`; content = <StreamLine text={lane.line} reduced={reduced} settled />; }
  else { key = hint ? "hint" : "empty"; tone = "muted"; content = <span className={styles.clip}>{hint ?? "\u00a0"}</span>; }
  return <span className={styles.swapBox}>
    <AnimatePresence initial={false} mode="popLayout">
      <motion.span key={key} className={styles.output} data-tone={tone} {...swap}>{content}</motion.span>
    </AnimatePresence>
  </span>;
}

function Transcript({ lane, reduced }: { lane: Lane; reduced: boolean }) {
  if (!lane.log.length) return <p className={styles.logEmpty}>{lane.subtask ? "No tool calls yet." : "This lane has no subtask yet."}</p>;
  return <ol className={styles.log}>
    {lane.log.map(entry => {
      let icon: ReactNode, title: string, tone: string | undefined;
      if (entry.kind === "tool") { icon = entry.failed ? <StatusGlyph kind="error" reduced={reduced} /> : <ToolIcon kind={entry.tool ?? ""} />; title = `${toolName(entry.tool ?? "Tool")}${entry.failed ? " failed" : ""}`; tone = entry.failed ? "danger" : undefined; }
      else if (entry.kind === "retry") { icon = <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />; title = "Retried"; }
      else if (entry.kind === "result") { icon = <StatusGlyph kind="done" reduced /> ; title = "Returned to the lead"; tone = "success"; }
      else { icon = <StatusGlyph kind="error" reduced />; title = "Gave up"; tone = "danger"; }
      return <li key={entry.id} className={styles.logRow} data-tone={tone}>
        <span className={styles.logIcon}>{icon}</span>
        <span className={styles.logMain}>
          <span className={styles.logTitle}>{title}{entry.target && <span className={styles.logTarget}> {entry.target}</span>}</span>
          {entry.detail && <span className={styles.logDetail}>{entry.detail}</span>}
        </span>
        {entry.kind === "tool" && <Elapsed from={entry.at} to={entry.end} className={styles.logTime} />}
      </li>;
    })}
  </ol>;
}

function LaneCard({ worker, lane, index, queue, open, reduced, onToggle, nodeRef }: LaneProps) {
  const id = useId();
  const started = lane.dispatchedAt !== undefined;
  const status = queue > 0 ? "queued" : lane.phase;
  return <div ref={nodeRef} className={styles.lane} data-phase={status} style={{ "--lane": `var(--series-${(index % 4) + 1})` } as CSSProperties}>
    <button type="button" className={styles.laneButton} aria-expanded={open} aria-controls={id} onClick={onToggle}
      aria-label={`${lane.subtask?.title ?? "Unassigned"}, ${worker.name}. ${statusWords[status]}. ${open ? "Hide" : "Show"} transcript`}>
      <span className={styles.laneHead}>
        <span className={styles.laneMark} aria-hidden="true">{worker.mark}</span>
        <span className={styles.laneModel}>{worker.name}</span>
        <span className={styles.laneTime} data-hidden={!started || undefined}><Elapsed from={lane.dispatchedAt} to={lane.endedAt} /></span>
      </span>
      <span className={styles.laneTitle} data-muted={!lane.subtask || undefined}>
        <span className={styles.swapBox}>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span key={lane.subtask?.id ?? "none"} className={styles.laneTitleText} {...swapMotion(reduced)}>{lane.subtask?.title ?? "Unassigned"}</motion.span>
          </AnimatePresence>
        </span>
      </span>
      <Activity lane={lane} queue={queue} reduced={reduced} />
      <Output lane={lane} reduced={reduced} />
      <span className={styles.laneFoot}>
        <span className={styles.laneMetrics} data-hidden={!started || undefined}>
          <span><CountUp value={lane.tokens} format={formatTokens} reduced={reduced} /> tokens</span>
          <span className={styles.dot} aria-hidden="true" />
          <CountUp value={lane.cost} format={formatCost} reduced={reduced} />
        </span>
        <ChevronDown className={styles.chevron} data-open={open || undefined} size={14} strokeWidth={1.75} aria-hidden="true" />
      </span>
    </button>
    <motion.div id={id} className={styles.collapse} initial={false} animate={{ height: open ? "auto" : 0, opacity: open ? 1 : 0 }}
      transition={reduced ? instant : { height: glide, opacity: open ? fadeIn : fadeOut }} inert={!open || undefined}>
      <div className={styles.transcript}><Transcript lane={lane} reduced={reduced} /></div>
    </motion.div>
  </div>;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Agent orchestrator
 * ------------------------------------------------------------------------------------------------------------- */

/**
 * A lead agent splits a goal into a plan, fans the subtasks out to parallel worker lanes, and merges what they return.
 * Pulses run along the connectors when work is dispatched and when results come back; a totals row compares the wall time
 * with running every subtask in sequence. With no props it plays a local simulation.
 */
export function AgentOrchestrator({
  goal = sampleGoal, plan, workers = sampleWorkers, lead = defaultLead, run, concurrency, defaultConcurrency,
  onConcurrencyChange, autoStart = true, onComplete, className,
}: AgentOrchestratorProps) {
  const reduced = useReducedFlag();
  const [state, dispatch] = useReducer(reduce, workers, initialState);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [settledRun, setSettledRun] = useState(-1);
  const maxLimit = Math.max(1, Math.min(4, workers.length));
  const [ownLimit, setOwnLimit] = useState(() => Math.min(maxLimit, defaultConcurrency ?? maxLimit));
  const limit = Math.min(maxLimit, Math.max(1, concurrency ?? ownLimit));
  const limitRef = useRef(limit);
  const controller = useRef<AbortController | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const leadMark = useRef<HTMLSpanElement>(null);
  const summaryMark = useRef<HTMLSpanElement>(null);
  const laneNodes = useRef<(HTMLElement | null)[]>([]);
  const completeRef = useRef(onComplete);
  const inView = useInView(rootRef, { once: true, amount: .3 });
  const autoStarted = useRef(false);

  useEffect(() => { limitRef.current = limit; }, [limit]);
  useEffect(() => { completeRef.current = onComplete; });

  const workerKey = workers.map(worker => `${worker.id}:${worker.name}`).join("|");
  const workersRef = useRef(workers);
  useEffect(() => { workersRef.current = workers; });
  useEffect(() => { dispatch({ type: "workers", workers: workersRef.current }); }, [workerKey]);

  const start = useCallback(() => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    dispatch({ type: "reset", now: performance.now(), simulated: !run });
    const runner = run ?? simulateOrchestration;
    const context = {
      goal, plan: plan ?? samplePlan, workers: workersRef.current.map(({ id, name }) => ({ id, name })),
      concurrency: () => limitRef.current, signal: current.signal,
    };
    void (async () => {
      try {
        for await (const event of runner(context)) {
          if (current.signal.aborted) break;
          dispatch({ type: "event", event, now: performance.now() });
        }
      } catch {
        if (!current.signal.aborted) dispatch({ type: "stop", now: performance.now() });
      }
    })();
  }, [run, goal, plan]);

  const stop = useCallback(() => {
    controller.current?.abort();
    dispatch({ type: "stop", now: performance.now() });
  }, []);

  useEffect(() => () => controller.current?.abort(), []);

  useEffect(() => {
    if (!autoStart || reduced || !inView || autoStarted.current) return;
    const timer = window.setTimeout(() => { autoStarted.current = true; start(); }, 450);
    return () => window.clearTimeout(timer);
  }, [autoStart, reduced, inView, start]);

  const totals = totalsOf(state);
  const showTotals = state.phase === "done" && settledRun === state.run;

  // Report once per finished run, after the summary has landed.
  const reported = useRef(-1);
  useEffect(() => {
    if (!showTotals || reported.current === state.run) return;
    reported.current = state.run;
    completeRef.current?.({
      summary: state.summary, ...totals,
      lanes: state.plan.map(subtask => {
        const workerId = state.owner[subtask.id] ?? "";
        const lane = state.lanes[workerId] ?? blankLane();
        return { subtaskId: subtask.id, workerId, status: lane.phase === "done" ? "done" : lane.phase === "failed" ? "failed" : "stopped", text: lane.line, tokens: lane.tokens, cost: lane.cost, ms: (lane.endedAt ?? 0) - (lane.dispatchedAt ?? 0) };
      }),
    });
  });

  const setLimit = (value: string) => {
    const next = Number(value);
    if (concurrency === undefined) setOwnLimit(next);
    onConcurrencyChange?.(next);
  };

  /* Derived view state */
  const dispatching = state.firstDispatchAt !== undefined && live(state.phase);
  const working = state.order.filter(id => busy(state.lanes[id]?.phase ?? "waiting")).length;
  // A planned lane only reads as queued while every slot is taken; between staggered dispatches it simply stays planned.
  const queued = state.order.filter(id => dispatching && working >= limit && state.lanes[id]?.phase === "planned");
  const queueOf = (id: string) => queued.indexOf(id) + 1;
  const laneList = state.order.map(id => state.lanes[id] ?? blankLane());
  const returned = laneList.filter(lane => lane.phase === "done" || lane.phase === "failed").length;
  const assigned = state.phase === "planning" || state.phase === "idle" ? Math.max(state.plan.length, (plan ?? samplePlan).length) : state.plan.length;

  const wires: WireLane[] = state.order.map((id, index) => {
    const lane = state.lanes[id] ?? blankLane();
    return {
      color: `var(--series-${(index % 4) + 1})`,
      out: lane.phase === "working" || lane.phase === "error" || lane.phase === "done" || lane.phase === "failed" || (lane.phase === "stopped" && lane.dispatchedAt !== undefined),
      back: lane.phase === "done",
      dispatchKey: lane.dispatchedAt,
      returnKey: lane.phase === "done" ? lane.endedAt : undefined,
    };
  });

  let leadGlyph: GlyphKind = "idle", leadLabel: string, leadShimmer = false;
  switch (state.phase) {
    case "idle": leadLabel = "Ready"; break;
    case "planning": leadGlyph = "active"; leadLabel = "Planning"; leadShimmer = true; break;
    case "running": leadGlyph = "active"; leadLabel = working ? `${working} working${queued.length ? `, ${queued.length} queued` : ""}` : "Merging results"; break;
    case "synthesizing": leadGlyph = "active"; leadLabel = "Writing summary"; leadShimmer = true; break;
    case "done": leadGlyph = "done"; leadLabel = "Done"; break;
    default: leadGlyph = "stopped"; leadLabel = "Stopped";
  }

  let mergeGlyph: GlyphKind = "idle", mergeLabel: string;
  if (state.phase === "idle" || state.phase === "planning") mergeLabel = `Waits for ${assigned === 1 ? "one result" : `${assigned} results`}`;
  else if (state.phase === "running") mergeLabel = `${returned} of ${state.plan.length} returned`;
  else if (state.phase === "synthesizing") { mergeGlyph = "active"; mergeLabel = `Merging ${returned} results`; }
  else if (state.phase === "done") { mergeGlyph = "done"; mergeLabel = `Merged ${returned} results`; }
  else { mergeGlyph = "stopped"; mergeLabel = `${returned} of ${state.plan.length} returned`; }

  const swap = swapMotion(reduced);
  const running = live(state.phase);
  const speedText = totals.speedup >= 1.05 ? `${totals.speedup.toFixed(1)}x faster than running in sequence` : "About the same as running in sequence";

  return <div ref={rootRef} className={cx(styles.root, className)} data-lanes={workers.length}>
    <header className={styles.header}>
      <h3 className={styles.goal}>{goal}</h3>
      <div className={styles.toolbar}>
        <div className={styles.limit}>
          <span className={styles.limitLabel} aria-hidden="true">Concurrency</span>
          <SegmentedControl label="Concurrency limit" value={String(limit)} onValueChange={setLimit}
            options={Array.from({ length: maxLimit }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }))} />
        </div>
        <Button className={styles.run} variant={running ? "secondary" : "primary"} onClick={running ? stop : start}>
          {running ? <><Square size={14} strokeWidth={1.75} aria-hidden="true" />Stop</>
            : state.phase === "idle" ? <><Play size={14} strokeWidth={1.75} aria-hidden="true" />Run</>
              : <><RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />Run again</>}
        </Button>
      </div>
    </header>

    <div className={styles.flow}>

      <section className={styles.node} aria-label="Lead agent">
        <div className={styles.nodeRow}>
          <span ref={leadMark} className={styles.nodeMark} aria-hidden="true">{lead.mark}</span>
          <span className={styles.nodeName}>{lead.name}<span className={styles.nodeRole}>Lead</span></span>
          <span className={styles.nodeStatus}>
            <span className={styles.swapBox}>
              <AnimatePresence initial={false} mode="popLayout">
                <motion.span key={`${leadGlyph}-${leadLabel}`} className={styles.statusInner} {...swap}>
                  <span className={styles.activityIcon}><StatusGlyph kind={leadGlyph} reduced={reduced} /></span>
                  {leadShimmer ? <TextShimmer className={styles.shimmer}>{leadLabel}</TextShimmer> : <span>{leadLabel}</span>}
                </motion.span>
              </AnimatePresence>
            </span>
            {state.startedAt !== undefined && <Elapsed from={state.startedAt} to={state.endedAt} className={styles.nodeTime} />}
          </span>
        </div>
        <div className={styles.nodeBody}>
          <AnimatePresence initial={false}>
            {state.phase === "idle" && <motion.p key="hint" className={styles.hint}
              initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}
              exit={reduced ? { opacity: 0, transition: instant } : { opacity: 0, height: 0, transition: { height: glide, opacity: fadeOut } }}
              transition={reduced ? instant : { height: glide, opacity: fadeIn }}>
              <span className={styles.hintInner}>Writes a plan, then splits it across {workers.length} subagents.</span>
            </motion.p>}
          </AnimatePresence>
          <ol className={styles.plan} aria-label="Plan">
            <AnimatePresence initial={false}>
              {state.plan.map(subtask => {
                const index = state.order.indexOf(state.owner[subtask.id] ?? "");
                return <motion.li key={`${state.run}-${subtask.id}`} className={styles.planItem}
                  initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}
                  exit={reduced ? { opacity: 0, transition: instant } : { opacity: 0, height: 0, transition: { height: glide, opacity: fadeOut } }}
                  transition={reduced ? instant : { height: glide, opacity: fadeIn }}>
                  <span className={styles.planInner}>
                    <span className={styles.planDot} style={{ "--lane": `var(--series-${(Math.max(0, index) % 4) + 1})` } as CSSProperties} aria-hidden="true" />
                    <span className={styles.planText}><StreamedText text={subtask.instruction ?? subtask.title} reduced={reduced} /></span>
                  </span>
                </motion.li>;
              })}
            </AnimatePresence>
          </ol>
        </div>
      </section>

      <div className={styles.lanes} style={{ "--count": workers.length } as CSSProperties}>
        {workers.map((worker, index) => <LaneCard key={worker.id} worker={worker} index={index} lane={state.lanes[worker.id] ?? blankLane()}
          queue={queueOf(worker.id)} open={Boolean(open[worker.id])} reduced={reduced}
          onToggle={() => setOpen(current => ({ ...current, [worker.id]: !current[worker.id] }))}
          nodeRef={node => { laneNodes.current[index] = node; }} />)}
      </div>

      <section className={styles.node} aria-label="Summary">
        <div className={styles.nodeRow}>
          <span ref={summaryMark} className={styles.nodeMark} aria-hidden="true">{lead.mark}</span>
          <span className={styles.nodeName}>Summary</span>
          <span className={styles.nodeStatus}>
            <span className={styles.swapBox}>
              <AnimatePresence initial={false} mode="popLayout">
                <motion.span key={`${mergeGlyph}-${mergeLabel}`} className={styles.statusInner} {...swap}>
                  <span className={styles.activityIcon}><StatusGlyph kind={mergeGlyph} reduced={reduced} /></span>
                  <span>{mergeLabel}</span>
                </motion.span>
              </AnimatePresence>
            </span>
          </span>
        </div>
        <div className={styles.nodeBody}>
          <AnimatePresence initial={false} mode="popLayout">
            {state.summary
              ? <motion.div key={`summary-${state.run}`} initial={{ opacity: 1 }} exit={{ opacity: 0, transition: reduced ? instant : fadeOut }}>
                  <SummaryText text={state.summary} reduced={reduced} complete={state.phase === "done"} onSettled={() => setSettledRun(state.run)} />
                </motion.div>
              : <motion.p key="hint" className={styles.hint} {...swap}>
                  {state.phase === "stopped" ? "Stopped before the lead could merge the results." : "The lead merges what the subagents return here."}
                </motion.p>}
          </AnimatePresence>
          <AnimatePresence initial={false}>
            {showTotals && <motion.div key={`totals-${state.run}`} className={styles.totalsWrap}
              initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}
              exit={reduced ? { opacity: 0, transition: instant } : { opacity: 0, height: 0, transition: { height: glide, opacity: fadeOut } }}
              transition={reduced ? instant : { height: glide, opacity: { ...fadeIn, delay: .04 } }}>
              <div className={styles.totals}>
                <dl className={styles.stats}>
                  <div><dt>Tokens</dt><dd className={styles.tabular}>{formatTokens(totals.tokens)}</dd></div>
                  <div><dt>Cost</dt><dd className={styles.tabular}>{formatCost(totals.cost)}</dd></div>
                  <div><dt>Wall time</dt><dd className={styles.tabular}>{formatSeconds(totals.wallMs)}</dd></div>
                  <div><dt>In sequence</dt><dd className={styles.tabular}>{formatSeconds(totals.sequentialMs)}</dd></div>
                </dl>
                <div className={styles.speedRow}>
                  <span className={styles.speed}><Zap size={14} strokeWidth={1.75} aria-hidden="true" />{speedText}</span>
                  <CopyButton value={state.summary} label="Copy summary" variant="plain" className={styles.copy} />
                </div>
              </div>
            </motion.div>}
          </AnimatePresence>
        </div>
      </section>

      {/* Last in the flow, so every mark and lane ref is attached before it measures, and it paints over the lane borders. */}
      <Connectors lead={leadMark} summary={summaryMark} nodes={laneNodes} lanes={wires} reduced={reduced} />
    </div>

    <p className={styles.srOnly} role="status" aria-live="polite">{state.phase === "done" && showTotals ? `Done in ${formatSeconds(totals.wallMs)}, ${speedText}.` : state.notice}</p>
  </div>;
}

export default AgentOrchestrator;
