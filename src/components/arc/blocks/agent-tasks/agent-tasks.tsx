"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { AnimatePresence, motion, useReducedMotion, type Transition } from "motion/react";
import { Archive, ArrowUp, ChevronDown, CircleAlert, GitBranch, GitPullRequestArrow, LoaderCircle, RotateCcw, Square, Undo2 } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { Button } from "../../button/button";
import { Kbd } from "../../kbd/kbd";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Tooltip } from "../../tooltip/tooltip";
import { GithubMark } from "./agent-tasks-marks";
import { Checks, Count, DiffStat, Fade, FileList, LiveStep, ModelMark, Picker, StatusIcon, StepLog, Swap, cx, formatDuration, isActive, spokenDuration, statusLabel } from "./agent-tasks-parts";
import { sampleModels, sampleRepositories, sampleTasks, scriptFor, type AgentModel, type AgentTask, type PullRequest, type Repository, type StartRequest, type TaskStatus } from "./agent-tasks-data";
import styles from "./agent-tasks.module.css";

export type { AgentModel, AgentTask, ChangedFile, PullRequest, Repository, StartRequest, TaskChecks, TaskStatus, TaskStep } from "./agent-tasks-data";

const { spring, duration, ease } = motionTokens;
const standard = [...ease.standard] as [number, number, number, number];
/** Wall clock time for event handlers and timers. */
const clock = () => Date.now();

export type TaskFilter = "all" | "running" | "review" | "merged";

export interface AgentTasksProps {
  /** The tasks to show. Passing them makes the list controlled: nothing is simulated and every action calls back. Leave it out for the demo. */
  tasks?: AgentTask[];
  /** Repositories for the composer, each with its branches. */
  repositories?: Repository[];
  /** Models for the composer chip. The first one is picked by default. */
  models?: AgentModel[];
  /** Called with the prompt, repository, branch and model when someone starts a task. Throw or reject to show a failure. */
  onStart?: (request: StartRequest) => void | Promise<void>;
  /** Opens a pull request for a task that is ready for review. Return its number and link; throw to show a failure. */
  onCreatePullRequest?: (task: AgentTask) => PullRequest | Promise<PullRequest>;
  onCancel?: (task: AgentTask) => void;
  onRetry?: (task: AgentTask) => void;
  onArchive?: (task: AgentTask) => void;
  /** Filter shown first. */
  defaultFilter?: TaskFilter;
  className?: string;
}

const inFilter = (status: TaskStatus, filter: TaskFilter) =>
  filter === "all" || (filter === "running" ? isActive(status) : filter === "review" ? status === "ready" : status === "merged");

const emptyCopy: Record<TaskFilter, { title: string; body: string }> = {
  all: { title: "No tasks yet", body: "Describe a task above. An agent works on it in the background and comes back with a branch to review." },
  running: { title: "Nothing running", body: "Started tasks show here while an agent works on them." },
  review: { title: "Nothing to review", body: "Finished runs wait here until you open a pull request." },
  merged: { title: "Nothing merged yet", body: "Pull requests from agent runs land here once they merge." },
};

function titleFrom(prompt: string) {
  const line = prompt.split("\n").find(part => part.trim())?.trim().replace(/\s+/g, " ") ?? "";
  const clipped = line.length > 110 ? `${line.slice(0, 107).trimEnd()}…` : line;
  return clipped.charAt(0).toUpperCase() + clipped.slice(1);
}

/** The working branch an agent pushes to, named after the task. */
function branchFrom(title: string) {
  const words = title.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter(word => word && !["the", "a", "an", "to", "and", "in", "of", "for", "on"].includes(word));
  return `agent/${words.slice(0, 4).join("-") || "task"}`;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Simulated runs: a queue wait, environment setup, then the script's steps, each one a timed event.
 * ------------------------------------------------------------------------------------------------------------- */

interface Phase { live: string; done: string; ms: number; status: "setting-up" | "running" }
type RunEvent = { delay: number; apply: (task: AgentTask, now: number) => AgentTask; announce?: string };

function phasesFor(task: Pick<AgentTask, "title" | "repo" | "baseBranch">): { phases: Phase[]; files: ReturnType<typeof scriptFor>["files"] } {
  const script = scriptFor(task.title, task.repo);
  const setup: Phase[] = [
    { live: `Cloning ${task.repo}`, done: `Cloned ${task.repo} at ${task.baseBranch ?? "main"}`, ms: 900, status: "setting-up" },
    { live: "Installing dependencies", done: "Installed dependencies with pnpm", ms: 1500, status: "setting-up" },
  ];
  const work = script.steps.map((step, index): Phase => ({ ...step, ms: 1150 + ((index * 389) % 700), status: "running" }));
  return { phases: [...setup, ...work], files: script.files };
}

/** Builds the events from the phase after `active` (or from the queue when nothing is active yet) to ready for review. */
function eventsFor(task: AgentTask, active: number): RunEvent[] {
  const { phases, files } = phasesFor(task);
  const events: RunEvent[] = [];
  const begin = (index: number, delay: number) => events.push({
    delay,
    apply: current => {
      const phase = phases[index]!;
      const previous = phases[index - 1];
      const steps = (current.steps ?? []).map(step => step.state === "active" ? { ...step, text: previous?.done ?? step.text, state: "done" as const, seconds: Math.max(1, Math.round((previous?.ms ?? 1000) / 1000)) } : step);
      return { ...current, status: phase.status, step: phase.status === "setting-up" ? "Setting up environment" : phase.live, steps: [...steps, { text: phase.live, state: "active" }] };
    },
  });
  if (active < 0) begin(0, 1100);
  for (let index = Math.max(1, active + 1); index < phases.length; index++) begin(index, phases[index - 1]!.ms);
  const last = phases[phases.length - 1]!;
  events.push({
    delay: last.ms,
    announce: `${task.title} is ready for review.`,
    apply: (current, now) => ({
      ...current,
      status: "ready",
      step: undefined,
      finishedAt: now,
      steps: (current.steps ?? []).map(step => step.state === "active" ? { ...step, text: last.done, state: "done" as const, seconds: Math.max(1, Math.round(last.ms / 1000)) } : step),
      files,
      checks: { state: "passed" },
    }),
  });
  return events;
}

/** The phase a sample task is on when the preview opens, so its run picks up where the data leaves it. */
function activePhase(task: AgentTask) {
  const live = task.steps?.find(step => step.state === "active")?.text;
  return live ? phasesFor(task).phases.findIndex(phase => phase.live === live) : -1;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Composer
 * ------------------------------------------------------------------------------------------------------------- */

interface ComposerProps {
  repositories: Repository[];
  models: AgentModel[];
  onSubmit: (request: StartRequest) => Promise<boolean>;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

function Composer({ repositories, models, onSubmit, textareaRef }: ComposerProps) {
  const id = useId();
  const [prompt, setPrompt] = useState("");
  const [repo, setRepo] = useState(repositories[0]?.name ?? "");
  const repository = repositories.find(item => item.name === repo) ?? repositories[0];
  const [branch, setBranch] = useState(repository?.defaultBranch ?? repository?.branches[0] ?? "main");
  const [model, setModel] = useState(models[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reduced = useReducedMotion() ?? false;
  const ready = prompt.trim().length > 0 && !busy;

  // The field grows with its text up to six lines, then scrolls.
  useLayoutEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 168)}px`;
  }, [prompt, textareaRef]);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError("");
    const ok = await onSubmit({ prompt: prompt.trim(), repo, branch, model });
    setBusy(false);
    if (ok) setPrompt("");
    else setError("Could not start the task. Check the connection and try again.");
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submit(); }
  };

  const pickRepo = (name: string) => {
    const next = repositories.find(item => item.name === name);
    setRepo(name);
    setBranch(next?.defaultBranch ?? next?.branches[0] ?? "main");
  };

  return <form className={styles.composer} onSubmit={submit} aria-label="New task">
    <div className={styles.field}>
      <label className={styles.srOnly} htmlFor={`${id}-prompt`}>Describe a task</label>
      <textarea ref={textareaRef} id={`${id}-prompt`} className={styles.textarea} rows={2} placeholder="Describe a task" value={prompt}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={event => { setPrompt(event.target.value); if (error) setError(""); }} onKeyDown={onKeyDown} />
      <div className={styles.bar}>
        <div className={styles.pickers}>
          <Picker label="Repository" value={repo} onChange={pickRepo} icon={<GithubMark className={styles.mark} aria-hidden="true" />}
            options={repositories.map(item => ({ value: item.name, label: item.name }))} />
          <Picker label="Branch" value={branch} onChange={setBranch} icon={<GitBranch className={styles.lucideMark} aria-hidden="true" />}
            options={(repository?.branches ?? [branch]).map(name => ({ value: name, label: name }))} />
          <Picker label="Model" value={model} onChange={setModel}
            options={models.map(item => ({ value: item.id, label: item.short, icon: <ModelMark model={item} /> }))} />
        </div>
        <div className={styles.submit}>
          <Kbd keys="mod+enter" size="sm" className={styles.hint} aria-hidden="true" />
          <Button type="submit" size="sm" className={styles.start} disabled={!prompt.trim()} loading={busy}><span className={styles.startText}>Start</span><ArrowUp className={styles.startIcon} aria-hidden="true" /></Button>
        </div>
      </div>
    </div>
    <AnimatePresence initial={false}>
      {error ? <motion.p key="error" id={`${id}-error`} className={styles.composerError} role="alert"
        initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={reduced ? { duration: 0 } : spring.smooth}>
        <CircleAlert aria-hidden="true" />{error}
      </motion.p> : null}
    </AnimatePresence>
  </form>;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Task card
 * ------------------------------------------------------------------------------------------------------------- */

type PrPhase = "creating" | "failed";

interface CardProps {
  task: AgentTask;
  model?: AgentModel;
  now: number;
  open: boolean;
  fresh: boolean;
  pullRequest?: PullRequest;
  prPhase?: PrPhase;
  reduced: boolean;
  onToggle: () => void;
  onCancel: () => void;
  onRetry: () => void;
  onArchive: () => void;
  onCreatePullRequest: () => void;
}

function TaskCard({ task, model, now, open, fresh, pullRequest, prPhase, reduced, onToggle, onCancel, onRetry, onArchive, onCreatePullRequest }: CardProps) {
  const detailsId = useId();
  const active = isActive(task.status);
  const elapsed = (task.finishedAt ?? Math.max(now, task.startedAt)) - task.startedAt;
  const files = task.files ?? [];
  const steps = task.steps ?? [];
  const panel: Transition = reduced ? { duration: 0 } : spring.smooth;
  const creating = prPhase === "creating";

  // The state line: what the agent is doing now, or what it left behind.
  let state = <span className={styles.status} data-status={task.status}><StatusIcon status={task.status} /><span>{statusLabel(task.status)}</span></span>;
  if (task.status === "running" || task.status === "setting-up") {
    state = <span className={styles.status} data-status={task.status}><StatusIcon status={task.status} /><span className={styles.srOnly}>{statusLabel(task.status)}: </span><LiveStep text={task.step ?? statusLabel(task.status)} live={!reduced} /></span>;
  }

  let facts = null;
  if (task.status === "queued") facts = <span className={styles.quietFact}>Waiting for a runner</span>;
  else if (task.status === "failed") facts = <span className={styles.reason}>{task.error ?? "The run stopped with an error"}</span>;
  else if ((task.status === "ready" || task.status === "merged") && files.length) facts = <>
    <DiffStat files={files} />
    {task.checks ? <Checks checks={task.checks} /> : null}
  </>;

  // Actions crossfade as a group when the status moves on, and the slot's width follows.
  let actionsKey = "none";
  let actions = null;
  if (active) {
    actionsKey = "cancel";
    actions = <button type="button" className={styles.action} data-focus="cancel" onClick={onCancel} aria-label={`Cancel ${task.title}`}><Square aria-hidden="true" />Cancel</button>;
  } else if (task.status === "failed" || task.status === "cancelled") {
    actionsKey = "retry";
    actions = <>
      <button type="button" className={styles.action} data-focus="retry" onClick={onRetry} aria-label={`Retry ${task.title}`}><RotateCcw aria-hidden="true" />Retry</button>
      <ArchiveButton title={task.title} onArchive={onArchive} />
    </>;
  } else if (task.status === "ready" || task.status === "merged") {
    const pr = pullRequest;
    actionsKey = pr ? `pr-${pr.number}` : "create";
    actions = <>
      {pr
        ? (pr.url
          ? <a className={styles.prChip} href={pr.url} target="_blank" rel="noreferrer" data-focus="pr"><GithubMark className={styles.mark} aria-hidden="true" />PR #{pr.number}{pr.state === "merged" ? null : " open"}</a>
          : <span className={styles.prChip}><GithubMark className={styles.mark} aria-hidden="true" />PR #{pr.number}{pr.state === "merged" ? null : " open"}</span>)
        : <button type="button" className={styles.primary} data-focus="create" aria-busy={creating || undefined} aria-disabled={creating || undefined}
          onClick={() => { if (!creating) onCreatePullRequest(); }}>
          <Swap id={creating ? "creating" : prPhase === "failed" ? "again" : "create"}>
            <span className={styles.primaryLabel}>
              {creating ? <LoaderCircle className={styles.spin} aria-hidden="true" /> : <GitPullRequestArrow aria-hidden="true" />}
              {creating ? "Creating pull request" : prPhase === "failed" ? "Try again" : "Create pull request"}
            </span>
          </Swap>
        </button>}
      <ArchiveButton title={task.title} onArchive={onArchive} />
    </>;
  }

  return <motion.li className={styles.card} data-task-id={task.id} data-open={open || undefined} data-fresh={fresh || undefined} data-status={task.status}
    initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}
    exit={reduced ? { opacity: 0, transition: { duration: duration.instant } } : { opacity: 0, height: 0, transition: { ...spring.smooth, opacity: { duration: duration.fast, ease: standard } } }}
    transition={reduced ? { duration: duration.fast } : { ...spring.smooth, opacity: { duration: duration.standard, ease: standard } }}>
      <div className={styles.summary}>
        <button type="button" className={styles.toggle} data-focus="toggle" aria-expanded={open} aria-controls={detailsId} onClick={onToggle}>
          <span className={styles.titleRow}>
            <span className={styles.title}>{task.title}</span>
            <span className={styles.time} aria-hidden="true" suppressHydrationWarning>{formatDuration(elapsed)}</span>
            <span className={styles.srOnly} suppressHydrationWarning>{active ? `, running for ${spokenDuration(elapsed)}` : `, took ${spokenDuration(elapsed)}`}</span>
            <ChevronDown className={styles.chevron} data-open={open || undefined} aria-hidden="true" />
          </span>
          <span className={styles.meta}>
            <span className={styles.metaItem}><GithubMark className={styles.mark} aria-hidden="true" /><span className={styles.metaText}>{task.repo}</span></span>
            <span className={cx(styles.metaItem, styles.metaBranch)}><GitBranch className={styles.lucideMark} aria-hidden="true" /><span className={styles.metaText}>{task.branch}</span></span>
            <span className={styles.metaItem}><ModelMark model={model} /><span className={styles.metaText}>{model?.short ?? task.model}</span></span>
          </span>
        </button>
        <div className={styles.stateRow} data-actions={actionsKey === "cancel" ? "compact" : "wide"}>
          <Fade id={task.status} className={styles.stateFade}>
            <span className={styles.stateLine}>{state}{facts}</span>
          </Fade>
          {actions ? <Swap id={actionsKey} align="end" className={styles.actionsSwap}><span className={styles.actions}>{actions}</span></Swap> : null}
        </div>
      </div>
      <motion.div id={detailsId} className={styles.clip} initial={false} animate={{ height: open ? "auto" : 0, opacity: open ? 1 : 0 }} transition={panel} inert={!open || undefined}>
        <div className={styles.details} data-files={files.length > 0 || undefined}>
          <section className={styles.section} aria-labelledby={`${detailsId}-steps`}>
            <span id={`${detailsId}-steps`} className={styles.sectionTitle}>Steps</span>
            <StepLog steps={steps} reduced={reduced} />
          </section>
          {files.length ? <section className={styles.section} aria-labelledby={`${detailsId}-files`}>
            <span id={`${detailsId}-files`} className={styles.sectionTitle}>Changed files<span className={styles.sectionCount}>{files.length}</span></span>
            <FileList files={files} />
          </section> : null}
        </div>
      </motion.div>
  </motion.li>;
}

function ArchiveButton({ title, onArchive }: { title: string; onArchive: () => void }) {
  return <Tooltip content="Archive">
    <button type="button" className={styles.iconAction} data-focus="archive" onClick={onArchive} aria-label={`Archive ${title}`}><Archive aria-hidden="true" /></button>
  </Tooltip>;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Agent tasks
 * ------------------------------------------------------------------------------------------------------------- */

/**
 * A home for background coding agents: describe a task, pick the repository, branch and model, and start it. Each task
 * moves through queued, setting up and running with its live step shimmering, then lands as ready for review with a
 * diff stat and checks. Open a pull request in place, expand a card for its step log and changed files, cancel, retry
 * or archive. Without `tasks` the block runs a simulated demo.
 */
export function AgentTasks({ tasks: tasksProp, repositories = sampleRepositories, models = sampleModels, onStart, onCreatePullRequest, onCancel, onRetry, onArchive, defaultFilter = "all", className }: AgentTasksProps) {
  const controlled = tasksProp !== undefined;
  const reduced = useReducedMotion() ?? false;
  const [initial] = useState(() => { const base = clock(); return { base, tasks: sampleTasks(base) }; });
  const [demoTasks, setDemoTasks] = useState<AgentTask[]>(initial.tasks);
  const [now, setNow] = useState(initial.base);
  const [filter, setFilter] = useState<TaskFilter>(defaultFilter);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const [undo, setUndo] = useState<{ id: string; title: string } | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [opened, setOpened] = useState<Record<string, PullRequest>>({});
  const [prPhase, setPrPhase] = useState<Record<string, PrPhase>>({});
  const [message, setMessage] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const timers = useRef(new Map<string, number>());
  const pendingFocus = useRef<{ id: string; target: string } | null>(null);
  const nextPr = useRef(482);
  const undoTimer = useRef(0);

  const all = controlled ? tasksProp : demoTasks;
  const visible = useMemo(() => all.filter(task => !hidden.has(task.id)), [all, hidden]);
  const shown = visible.filter(task => inFilter(task.status, filter));
  const counts = {
    all: visible.length,
    running: visible.filter(task => isActive(task.status)).length,
    review: visible.filter(task => task.status === "ready").length,
    merged: visible.filter(task => task.status === "merged").length,
  };
  const anyActive = visible.some(task => isActive(task.status));
  const modelById = (id: string) => models.find(item => item.id === id) ?? sampleModels.find(item => item.id === id);

  // One clock for every running card, ticking only while something runs.
  useEffect(() => {
    if (!anyActive) return;
    const id = window.setInterval(() => setNow(clock()), 1000);
    return () => window.clearInterval(id);
  }, [anyActive]);

  const announce = useCallback((text: string) => setMessage(text), []);

  /* Demo runs ------------------------------------------------------------------------------------------------- */

  const stop = useCallback((id: string) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  }, []);

  const play = useCallback((id: string, events: RunEvent[]) => {
    stop(id);
    let index = 0;
    const next = () => {
      const event = events[index++];
      if (!event) { timers.current.delete(id); return; }
      timers.current.set(id, window.setTimeout(() => {
        const at = clock();
        setDemoTasks(list => list.map(task => task.id === id ? event.apply(task, at) : task));
        if (event.announce) announce(event.announce);
        next();
      }, event.delay));
    };
    next();
  }, [announce, stop]);

  // Sample tasks that are mid run when the preview opens pick up where the data leaves them.
  useEffect(() => {
    if (controlled) return;
    const running = timers.current;
    initial.tasks.forEach(task => {
      if (!isActive(task.status)) return;
      const phase = activePhase(task);
      if (phase >= 0) play(task.id, eventsFor(task, phase));
    });
    return () => { running.forEach(timer => window.clearTimeout(timer)); running.clear(); };
  }, [controlled, initial, play]);

  useEffect(() => () => window.clearTimeout(undoTimer.current), []);

  // The flash on a new card plays once; clearing it keeps a filter switch from replaying it.
  useEffect(() => {
    if (!fresh) return;
    const id = window.setTimeout(() => setFresh(null), 2000);
    return () => window.clearTimeout(id);
  }, [fresh]);

  // Focus follows the control that replaced the one that was pressed.
  useEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) return;
    pendingFocus.current = null;
    const root = rootRef.current;
    if (pending.id === "composer") { textareaRef.current?.focus(); return; }
    const card = root?.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(pending.id)}"]`);
    const target = card?.querySelector<HTMLElement>(`[data-focus="${pending.target}"]`) ?? card?.querySelector<HTMLElement>('[data-focus="toggle"]');
    target?.focus({ preventScroll: true });
  });

  /* Actions --------------------------------------------------------------------------------------------------- */

  const start = async (request: StartRequest) => {
    if (controlled) {
      try { await onStart?.(request); } catch { return false; }
      announce(`Started ${titleFrom(request.prompt)} on ${request.repo}.`);
      return true;
    }
    try { await onStart?.(request); } catch { return false; }
    const title = titleFrom(request.prompt);
    const task: AgentTask = {
      id: `task-${clock().toString(36)}`,
      title,
      repo: request.repo,
      branch: branchFrom(title),
      baseBranch: request.branch,
      model: request.model,
      status: "queued",
      startedAt: clock(),
      steps: [],
    };
    setDemoTasks(list => [task, ...list]);
    setNow(clock());
    if (filter === "review" || filter === "merged") setFilter("all");
    setFresh(task.id);
    announce(`Started ${task.title} on ${task.repo}. The agent run is simulated in this preview.`);
    play(task.id, eventsFor(task, -1));
    return true;
  };

  /** Where focus goes when a card is about to leave the current filter: its neighbour, or the task field. */
  const focusAfterLeaving = (task: AgentTask) => {
    const index = shown.findIndex(item => item.id === task.id);
    const neighbour = shown[index + 1] ?? shown[index - 1];
    pendingFocus.current = neighbour ? { id: neighbour.id, target: "toggle" } : { id: "composer", target: "" };
  };

  const cancel = (task: AgentTask) => {
    // Cancelled tasks leave the Running filter, so focus moves on instead of following the card out.
    if (filter === "running") focusAfterLeaving(task);
    else pendingFocus.current = { id: task.id, target: "retry" };
    onCancel?.(task);
    if (controlled) return;
    stop(task.id);
    const at = clock();
    setDemoTasks(list => list.map(item => item.id === task.id ? {
      ...item, status: "cancelled", step: undefined, finishedAt: at,
      steps: (item.steps ?? []).map(step => step.state === "active" ? { ...step, state: "stopped" as const } : step),
    } : item));
    announce(`Cancelled ${task.title}.`);
  };

  const retry = (task: AgentTask) => {
    pendingFocus.current = { id: task.id, target: "cancel" };
    onRetry?.(task);
    if (controlled) return;
    const reset: AgentTask = { ...task, status: "queued", startedAt: clock(), finishedAt: undefined, step: undefined, steps: [], files: undefined, checks: undefined, error: undefined, pullRequest: undefined };
    setDemoTasks(list => list.map(item => item.id === task.id ? reset : item));
    setNow(clock());
    announce(`Retrying ${task.title}. The agent run is simulated in this preview.`);
    play(task.id, eventsFor(reset, -1));
  };

  const archive = (task: AgentTask) => {
    focusAfterLeaving(task);
    onArchive?.(task);
    setHidden(set => new Set(set).add(task.id));
    setUndo({ id: task.id, title: task.title });
    announce(`Archived ${task.title}.`);
    window.clearTimeout(undoTimer.current);
    undoTimer.current = window.setTimeout(() => setUndo(null), 6000);
  };

  const restore = () => {
    if (!undo) return;
    setHidden(set => { const next = new Set(set); next.delete(undo.id); return next; });
    pendingFocus.current = { id: undo.id, target: "toggle" };
    announce(`Restored ${undo.title}.`);
    setUndo(null);
    window.clearTimeout(undoTimer.current);
  };

  const createPullRequest = async (task: AgentTask) => {
    setPrPhase(map => ({ ...map, [task.id]: "creating" }));
    try {
      const pr = onCreatePullRequest
        ? await onCreatePullRequest(task)
        : await new Promise<PullRequest>(resolve => window.setTimeout(() => resolve({ number: nextPr.current++, state: "open" }), 1100));
      // If the button had focus, keep focus on the card instead of dropping it to the page.
      if (rootRef.current?.querySelector(`[data-task-id="${CSS.escape(task.id)}"] [data-focus="create"]`) === document.activeElement) pendingFocus.current = { id: task.id, target: "toggle" };
      setOpened(map => ({ ...map, [task.id]: { state: "open", ...pr } }));
      setPrPhase(map => { const next = { ...map }; delete next[task.id]; return next; });
      announce(onCreatePullRequest ? `Opened pull request #${pr.number} for ${task.title}.` : `Opened pull request #${pr.number} for ${task.title}. Simulated in this preview.`);
    } catch {
      setPrPhase(map => ({ ...map, [task.id]: "failed" }));
      announce(`Could not open a pull request for ${task.title}. Try again.`);
    }
  };

  const toggle = (id: string) => setExpanded(set => { const next = new Set(set); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const filters = [
    { value: "all", label: "All", accessory: <Count value={counts.all} /> },
    { value: "running", label: "Running", accessory: <Count value={counts.running} /> },
    { value: "review", label: "Ready for review", accessory: <Count value={counts.review} /> },
    { value: "merged", label: "Merged", accessory: <Count value={counts.merged} /> },
  ];

  const empty = emptyCopy[filter];

  return <div ref={rootRef} className={cx(styles.root, className)}><div className={styles.panel}>
    <Composer repositories={repositories} models={models} onSubmit={start} textareaRef={textareaRef} />

    <div className={styles.toolbar}>
      <SegmentedControl label="Filter tasks" options={filters} value={filter} onValueChange={value => setFilter(value as TaskFilter)} className={styles.filters} />
    </div>

    <ul className={styles.list} aria-label="Tasks">
      <AnimatePresence initial={false}>
        {shown.map(task => <TaskCard key={task.id} task={task} model={modelById(task.model)} now={now} reduced={reduced}
          open={expanded.has(task.id)} fresh={fresh === task.id} pullRequest={task.pullRequest ?? opened[task.id]} prPhase={prPhase[task.id]}
          onToggle={() => toggle(task.id)} onCancel={() => cancel(task)} onRetry={() => retry(task)} onArchive={() => archive(task)}
          onCreatePullRequest={() => void createPullRequest(task)} />)}
        {shown.length === 0 ? <motion.li key={`empty-${filter}`} className={styles.empty}
          initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: duration.fast, delay: reduced ? 0 : 0.12 } }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }}>
          <span className={styles.emptyTitle}>{empty.title}</span>
          <span className={styles.emptyBody}>{empty.body}</span>
        </motion.li> : null}
      </AnimatePresence>
    </ul>

    <AnimatePresence initial={false}>
      {undo ? <motion.div key="undo" className={styles.clip} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
        transition={reduced ? { duration: 0 } : { ...spring.smooth, opacity: { duration: duration.fast } }}>
        <div className={styles.undo}>
          <span className={styles.undoText}>Archived <span className={styles.undoTitle}>{undo.title}</span></span>
          <button type="button" className={styles.action} onClick={restore}><Undo2 aria-hidden="true" />Undo</button>
        </div>
      </motion.div> : null}
    </AnimatePresence>

    <p className={styles.srOnly} role="status" aria-live="polite">{message}</p>
  </div></div>;
}

export default AgentTasks;
