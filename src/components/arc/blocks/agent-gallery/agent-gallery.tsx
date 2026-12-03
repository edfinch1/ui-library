"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import { AnimatePresence, LayoutGroup, animate, motion, useIsPresent, useMotionValue, useReducedMotion } from "motion/react";
import { ArrowDownToLine, Check, CircleAlert, CircleCheck, Search, Star, X } from "lucide-react";
import { Button } from "../../button/button";
import { defaultAgents, defaultCategories, defaultWorkspaces } from "./agent-gallery-data";
import type { AgentTemplate, AgentWorkspace } from "./agent-gallery-data";
import styles from "./agent-gallery.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export type { AgentApp, AgentModel, AgentPreviewStep, AgentTemplate, AgentWorkspace } from "./agent-gallery-data";
export { defaultAgents, defaultCategories, defaultWorkspaces } from "./agent-gallery-data";

export interface AgentGalleryProps {
  /** The catalog. Defaults to 20 sample agents across five teams. */
  agents?: AgentTemplate[];
  /** Filter chips, in order. Each agent's `category` should match one. */
  categories?: string[];
  /** The selected category. Pair with onCategoryChange. */
  category?: string;
  defaultCategory?: string;
  onCategoryChange?: (category: string) => void;
  /** The search text. Pair with onQueryChange. Search matches name, job, apps and model within the selected category. */
  query?: string;
  defaultQuery?: string;
  onQueryChange?: (query: string) => void;
  /** Workspaces offered on the first install step. With one workspace that step is skipped. */
  workspaces?: AgentWorkspace[];
  /** Ids of installed agents. Pair with onInstalledChange. */
  installed?: string[];
  defaultInstalled?: string[];
  onInstalledChange?: (installed: string[]) => void;
  /**
   * Installs the agent once the person grants access. Reject to show the error state; the signal aborts when they cancel.
   * Leave it out to simulate a 1.2s install.
   */
  onInstall?: (agent: AgentTemplate, workspace: AgentWorkspace, signal: AbortSignal) => Promise<void>;
  /** Called when a card opens its sample run. */
  onPreview?: (agent: AgentTemplate) => void;
  /** Opens an installed agent, for example its settings page. */
  onOpen?: (agent: AgentTemplate) => void;
  title?: string;
  description?: string;
  className?: string;
}

type View = "idle" | "preview" | "workspace" | "grant" | "done";
type Phase = "ready" | "connecting" | "error";

const move = { ...motionTokens.spring.smooth } as const;
const quick = { ...motionTokens.spring.snappy } as const;
const ease = motionTokens.ease.standard;
const SIMULATED_INSTALL = 1200;
const STEP_GAP = 340;

const formatCount = (value: number) => value >= 1000 ? `${(value / 1000).toFixed(value >= 100000 ? 0 : 1).replace(/\.0$/, "")}k` : String(value);
const listNames = (names: string[]) => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
    const id = window.setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { window.clearTimeout(id); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
  });
}

function matches(agent: AgentTemplate, query: string) {
  if (!query) return true;
  const haystack = [agent.name, agent.job, agent.model.name, ...agent.apps.map(app => app.name)].join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every(word => haystack.includes(word));
}

/** Tracks a node's height and springs to each new value. Width changes (a resize) jump, so only content changes animate. */
function useAnimatedHeight(ref: RefObject<HTMLElement | null>, reduced: boolean) {
  const height = useMotionValue<number | "auto">("auto");
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    let lastWidth = -1;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const next = entry.borderBoxSize?.[0]?.blockSize ?? node.offsetHeight;
      const width = entry.borderBoxSize?.[0]?.inlineSize ?? node.offsetWidth;
      if (reduced || width !== lastWidth) height.jump(next);
      else animate(height, next, move);
      lastWidth = width;
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, reduced, height]);
  return height;
}

/**
 * A marketplace of AI agent templates for a product's integrations or agents page. Filter by team, search, preview a sample run
 * and install inline: choose a workspace, grant access per app, and the card confirms with a check. With no props it shows a
 * sample catalog and simulates installs.
 */
export function AgentGallery({
  agents = defaultAgents, categories = defaultCategories, category: categoryProp, defaultCategory, onCategoryChange,
  query: queryProp, defaultQuery = "", onQueryChange, workspaces = defaultWorkspaces, installed: installedProp, defaultInstalled,
  onInstalledChange, onInstall, onPreview, onOpen, title = "Agent templates", description = "Ready made agents that work in the tools your team already uses.", className,
}: AgentGalleryProps) {
  const reduced = useReducedMotion() ?? false;
  const titleId = useId();
  const chipGroup = useId();

  const [ownCategory, setOwnCategory] = useState(defaultCategory ?? categories[0] ?? "");
  const category = categoryProp ?? ownCategory;
  const setCategory = useCallback((next: string) => {
    if (categoryProp === undefined) setOwnCategory(next);
    onCategoryChange?.(next);
  }, [categoryProp, onCategoryChange]);

  const [ownQuery, setOwnQuery] = useState(defaultQuery);
  const query = queryProp ?? ownQuery;
  const setQuery = useCallback((next: string) => {
    if (queryProp === undefined) setOwnQuery(next);
    onQueryChange?.(next);
  }, [queryProp, onQueryChange]);

  const [ownInstalled, setOwnInstalled] = useState<string[]>(defaultInstalled ?? []);
  const installed = installedProp ?? ownInstalled;
  const [installedIn, setInstalledIn] = useState<Record<string, string>>({});
  const markInstalled = useCallback((agent: AgentTemplate, workspace: AgentWorkspace) => {
    setInstalledIn(current => ({ ...current, [agent.id]: workspace.name }));
    if (installed.includes(agent.id)) return;
    const next = [...installed, agent.id];
    if (installedProp === undefined) setOwnInstalled(next);
    onInstalledChange?.(next);
  }, [installed, installedProp, onInstalledChange]);

  const [notice, setNotice] = useState("");
  const trimmed = query.trim();
  const visible = useMemo(() => agents.filter(agent => agent.category === category && matches(agent, trimmed)), [agents, category, trimmed]);
  const elsewhere = useMemo(() => {
    if (!trimmed || visible.length) return null;
    const counts = new Map<string, number>();
    for (const agent of agents) if (agent.category !== category && matches(agent, trimmed)) counts.set(agent.category, (counts.get(agent.category) ?? 0) + 1);
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return best ? { category: best[0], count: best[1] } : null;
  }, [agents, category, trimmed, visible.length]);

  // Announce result counts after the person filters, never on mount.
  const announced = useRef(false);
  useEffect(() => {
    if (!announced.current) { announced.current = true; return; }
    const noun = visible.length === 1 ? "agent" : "agents";
    setNotice(trimmed ? `${visible.length} ${category} ${noun} match ${trimmed}` : `${visible.length} ${category} ${noun}`);
  }, [category, trimmed, visible.length]);

  const innerRef = useRef<HTMLDivElement>(null);
  const height = useAnimatedHeight(innerRef, reduced);
  const runInstall = onInstall ?? ((_agent: AgentTemplate, _workspace: AgentWorkspace, signal: AbortSignal) => sleep(SIMULATED_INSTALL, signal));

  return (
    <section className={cx(styles.root, className)} aria-labelledby={titleId}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 id={titleId} className={styles.title}>{title}</h2>
          {description ? <p className={styles.description}>{description}</p> : null}
        </div>
        <SearchField value={query} onChange={setQuery} reduced={reduced} />
      </header>

      <LayoutGroup id={chipGroup}>
        <CategoryChips categories={categories} value={category} onChange={setCategory} reduced={reduced} />
      </LayoutGroup>

      <motion.div className={styles.viewport} style={{ height }}>
        <div ref={innerRef} className={styles.inner}>
          <ul className={styles.grid} role="list" aria-label={`${category} agents`}>
            <AnimatePresence mode="popLayout" initial={false}>
              {visible.map((agent, index) => (
                <motion.li key={agent.id} className={styles.cell} layout={reduced ? false : "position"}
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduced ? 0 : motionTokens.duration.instant, ease } }}
                  transition={{ layout: move, opacity: { duration: reduced ? 0 : motionTokens.duration.fast, delay: reduced ? 0 : motionTokens.stagger.word + Math.min(index, 3) * motionTokens.stagger.item, ease } }}>
                  <AgentCard agent={agent} workspaces={workspaces} installed={installed.includes(agent.id)} installedIn={installedIn[agent.id]}
                    runInstall={runInstall} simulated={!onInstall} onInstalled={markInstalled} onPreview={onPreview} onOpen={onOpen} notify={setNotice} reduced={reduced} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <AnimatePresence initial={false}>
            {visible.length === 0 ? (
              <motion.div key="empty" className={styles.empty} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: motionTokens.duration.fast, delay: reduced ? 0 : .06, ease } }} exit={{ opacity: 0, transition: { duration: .09 } }}>
                <Search className={styles.emptyIcon} aria-hidden="true" />
                <p className={styles.emptyTitle}>{trimmed ? `No ${category} agents match “${trimmed}”` : `No ${category} agents yet`}</p>
                <p className={styles.emptyText}>{elsewhere ? `${elsewhere.count} ${elsewhere.count === 1 ? "match" : "matches"} in ${elsewhere.category}.` : trimmed ? "Try an app name, like Slack or GitHub." : "Check back soon."}</p>
                {elsewhere ? <Button size="sm" variant="secondary" onClick={() => setCategory(elsewhere.category)}>Show in {elsewhere.category}</Button>
                  : trimmed ? <Button size="sm" variant="secondary" onClick={() => setQuery("")}>Clear search</Button> : null}
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
      </motion.div>

      <p className={styles.srOnly} role="status" aria-live="polite">{notice}</p>
    </section>
  );
}

function SearchField({ value, onChange, reduced }: { value: string; onChange: (value: string) => void; reduced: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className={styles.search}>
      <Search className={styles.searchIcon} aria-hidden="true" />
      <input ref={inputRef} className={styles.searchInput} type="search" value={value} placeholder="Search agents or apps" aria-label="Search agents"
        spellCheck={false} autoComplete="off" onChange={event => onChange(event.target.value)}
        onKeyDown={event => { if (event.key === "Escape" && value) { event.preventDefault(); onChange(""); } }} />
      <AnimatePresence initial={false}>
        {value ? (
          <motion.button key="clear" type="button" className={styles.clear} aria-label="Clear search"
            initial={{ opacity: 0, scale: reduced ? 1 : .8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: reduced ? 1 : .8, transition: { duration: motionTokens.duration.instant } }}
            transition={{ ...quick, opacity: { duration: motionTokens.duration.instant } }} onClick={() => { onChange(""); inputRef.current?.focus(); }}>
            <X aria-hidden="true" />
          </motion.button>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function CategoryChips({ categories, value, onChange, reduced }: { categories: string[]; value: string; onChange: (value: string) => void; reduced: boolean }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = Math.max(0, categories.indexOf(value));
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = categories.length - 1;
    const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (selectedIndex === last ? 0 : selectedIndex + 1)
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (selectedIndex === 0 ? last : selectedIndex - 1)
      : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (next < 0) return;
    event.preventDefault();
    onChange(categories[next]);
    refs.current[next]?.focus();
    refs.current[next]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  return (
    <div className={styles.chipScroller}>
      <div className={styles.chips} role="radiogroup" aria-label="Team" onKeyDown={onKeyDown}>
        {categories.map((item, index) => {
          const selected = index === selectedIndex;
          return (
            <button key={item} ref={node => { refs.current[index] = node; }} type="button" role="radio" aria-checked={selected} tabIndex={selected ? 0 : -1}
              className={styles.chip} data-selected={selected || undefined} onClick={() => onChange(item)}>
              {selected ? <motion.span layoutId="agent-gallery-chip" className={styles.chipHighlight} transition={reduced ? { duration: 0 } : quick} /> : null}
              <span className={styles.chipLabel}>{item}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface AgentCardProps {
  agent: AgentTemplate;
  workspaces: AgentWorkspace[];
  installed: boolean;
  installedIn?: string;
  runInstall: (agent: AgentTemplate, workspace: AgentWorkspace, signal: AbortSignal) => Promise<void>;
  simulated: boolean;
  onInstalled: (agent: AgentTemplate, workspace: AgentWorkspace) => void;
  onPreview?: (agent: AgentTemplate) => void;
  onOpen?: (agent: AgentTemplate) => void;
  notify: (message: string) => void;
  reduced: boolean;
}

/** One view of the card. Views crossfade in place; a leaving view is inert so it never takes a click or focus. */
function CardView({ name, children, reduced }: { name: View; children: ReactNode; reduced: boolean }) {
  const present = useIsPresent();
  return (
    <motion.div className={styles.view} data-view={name} inert={!present || undefined}
      initial={{ opacity: 0, y: reduced ? 0 : 2 }} animate={{ opacity: 1, y: 0, transition: { duration: reduced ? 0 : motionTokens.duration.fast, delay: reduced ? 0 : motionTokens.stagger.word, ease } }}
      exit={{ opacity: 0, transition: { duration: reduced ? 0 : motionTokens.duration.instant, ease } }}>
      {children}
    </motion.div>
  );
}

function AgentCard({ agent, workspaces, installed, installedIn, runInstall, simulated, onInstalled, onPreview, onOpen, notify, reduced }: AgentCardProps) {
  const cardRef = useRef<HTMLElement>(null);
  const [view, setView] = useState<View>("idle");
  const [workspaceId, setWorkspaceId] = useState(workspaces[0]?.id ?? "");
  const [phase, setPhase] = useState<Phase>("ready");
  const [connected, setConnected] = useState(0);
  const [installedTo, setInstalledTo] = useState<string | undefined>(installedIn);
  const abortRef = useRef<AbortController | null>(null);
  const focusNext = useRef(false);
  const workspace = workspaces.find(item => item.id === workspaceId) ?? workspaces[0];
  const steps = workspaces.length > 1 ? 2 : 1;
  const appNames = listNames(agent.apps.map(app => app.name));

  useEffect(() => () => abortRef.current?.abort(), []);

  // After a step change made by the person, focus the new view's main control so keyboard users never land on the page.
  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    const frame = requestAnimationFrame(() => cardRef.current?.querySelector<HTMLElement>(`[data-view="${view}"] [data-autofocus]`)?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [view]);

  const go = (next: View) => { focusNext.current = true; setView(next); };
  const reset = () => { abortRef.current?.abort(); setPhase("ready"); setConnected(0); };
  const close = () => { reset(); go("idle"); };
  const startInstall = () => { reset(); go(steps > 1 ? "workspace" : "grant"); };
  const openPreview = () => { go("preview"); onPreview?.(agent); };
  const open = () => {
    onOpen?.(agent);
    if (!onOpen) notify(`Opening ${agent.name}. Simulated, nothing was opened.`);
  };

  const install = async () => {
    if (!workspace) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase("connecting");
    setConnected(0);
    notify(`Connecting ${appNames}`);
    const outcome = Promise.resolve().then(() => runInstall(agent, workspace, controller.signal)).then(() => null, (error: unknown) => error ?? new Error("Install failed"));
    try {
      for (let index = 1; index < agent.apps.length; index++) {
        await sleep(reduced ? 0 : STEP_GAP, controller.signal);
        setConnected(index);
      }
      const error = await outcome;
      if (controller.signal.aborted) return;
      if (error) {
        setPhase("error");
        notify(`${agent.name} could not be installed. ${error instanceof Error && error.message ? error.message : "Try again."}`);
        return;
      }
      setConnected(agent.apps.length);
      await sleep(reduced ? 0 : 280, controller.signal);
      setPhase("ready");
      setInstalledTo(workspace.name);
      onInstalled(agent, workspace);
      go("done");
      notify(`${agent.name} installed in ${workspace.name}.${simulated ? " Simulated, nothing was connected." : ""}`);
    } catch {
      // Aborted: the person canceled or the card left the list.
    }
  };

  const cancel = () => { reset(); notify("Install canceled"); };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || view === "idle") return;
    event.stopPropagation();
    if (phase === "connecting") cancel(); else close();
  };

  const isInstalled = installed || Boolean(installedTo);

  return (
    <article ref={cardRef} className={styles.card} data-view={view} data-installed={isInstalled || undefined} aria-label={agent.name} onKeyDown={onKeyDown}>
      <AnimatePresence initial={false}>
        {view === "idle" ? (
          <CardView key="idle" name="idle" reduced={reduced}>
            <div className={styles.top}>
              <span className={styles.apps} aria-hidden="true">{agent.apps.map(app => <span key={app.id} className={styles.mark} title={app.name}>{app.mark}</span>)}</span>
              <span className={styles.srOnly}>Connects to {appNames}.</span>
              <span className={styles.model}><span className={styles.mark} aria-hidden="true">{agent.model.mark}</span><span className={styles.modelName}><span className={styles.srOnly}>Runs on </span>{agent.model.name}</span></span>
            </div>
            <h3 className={styles.name}>{agent.name}</h3>
            <p className={styles.job}>{agent.job}</p>
            <div className={styles.footer}>
              <span className={styles.meta}>
                <span className={styles.metaItem} aria-hidden="true"><Star className={styles.star} />{agent.rating.toFixed(1)}</span>
                <span className={styles.metaItem} aria-hidden="true"><ArrowDownToLine />{formatCount(agent.installs)}</span>
                <span className={styles.srOnly}>Rated {agent.rating.toFixed(1)} out of 5, {agent.installs.toLocaleString("en-US")} installs.</span>
              </span>
              <span className={styles.right}>
                {isInstalled ? <span className={styles.installedTag}><Check aria-hidden="true" />Installed</span> : null}
                <span className={styles.actions}>
                  <Button size="sm" variant="ghost" onClick={openPreview}>Preview</Button>
                  {isInstalled
                    ? <Button size="sm" variant="secondary" data-autofocus onClick={open}>Open</Button>
                    : <Button size="sm" className={styles.accent} data-autofocus onClick={startInstall}>Install</Button>}
                </span>
              </span>
            </div>
          </CardView>
        ) : null}

        {view === "preview" ? (
          <CardView key="preview" name="preview" reduced={reduced}>
            <div className={styles.flowHead}><span className={styles.flowTitle}>{agent.name}</span><span className={styles.flowMeta}>Sample run</span></div>
            <ol className={styles.steps}>
              {(agent.preview ?? []).slice(0, 3).map((item, index) => (
                <motion.li key={index} className={styles.step} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reduced ? 0 : motionTokens.duration.fast, delay: reduced ? 0 : motionTokens.stagger.word + index * motionTokens.stagger.word, ease }}>
                  <span className={styles.mark} aria-hidden="true">{item.mark}</span>
                  <span className={styles.stepText}><span className={styles.srOnly}>{item.source}: </span>{item.text}</span>
                </motion.li>
              ))}
            </ol>
            <div className={styles.flowFooter}>
              <span />
              <span className={styles.flowActions}>
                <Button size="sm" variant="ghost" onClick={close}>Back</Button>
                {isInstalled
                  ? <Button size="sm" variant="secondary" data-autofocus onClick={open}>Open</Button>
                  : <Button size="sm" className={styles.accent} data-autofocus onClick={startInstall}>Install</Button>}
              </span>
            </div>
          </CardView>
        ) : null}

        {view === "workspace" ? (
          <CardView key="workspace" name="workspace" reduced={reduced}>
            <div className={styles.flowHead}><span className={styles.flowTitle}>Install to</span><span className={styles.flowMeta}>Step 1 of {steps}</span></div>
            <WorkspaceOptions workspaces={workspaces} value={workspace?.id ?? ""} onChange={setWorkspaceId} />
            <div className={styles.flowFooter}>
              <span />
              <span className={styles.flowActions}>
                <Button size="sm" variant="ghost" onClick={close}>Cancel</Button>
                <Button size="sm" className={styles.accent} onClick={() => go("grant")}>Continue</Button>
              </span>
            </div>
          </CardView>
        ) : null}

        {view === "grant" ? (
          <CardView key="grant" name="grant" reduced={reduced}>
            <div className={styles.flowHead}><span className={styles.flowTitle}>Allow access in {workspace?.name}</span><span className={styles.flowMeta}>Step {steps} of {steps}</span></div>
            <ul className={styles.scopes}>
              {agent.apps.map((app, index) => {
                const state = index < connected ? "done" : phase === "connecting" && index === connected ? "busy" : "idle";
                return (
                  <li key={app.id} className={styles.scope} data-state={state}>
                    <span className={styles.mark} aria-hidden="true">{app.mark}</span>
                    <span className={styles.scopeText}><span className={styles.srOnly}>{app.name}: </span>{app.scope}</span>
                    <span className={styles.scopeStatus} aria-hidden="true">
                      <AnimatePresence initial={false} mode="popLayout">
                        {state === "busy" ? <motion.span key="busy" className={styles.spinner} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }} transition={{ duration: motionTokens.duration.instant }} />
                          : state === "done" ? <motion.span key="done" className={styles.scopeDone} initial={{ opacity: 0, scale: reduced ? 1 : .7 }} animate={{ opacity: 1, scale: 1 }} transition={{ ...quick, opacity: { duration: motionTokens.duration.instant } }}><Check /></motion.span> : null}
                      </AnimatePresence>
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className={styles.flowFooter}>
              <span className={styles.flowStatus}>
                <AnimatePresence initial={false} mode="popLayout">
                  {phase === "error" ? (
                    <motion.span key="error" className={styles.error} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }} transition={{ duration: motionTokens.duration.fast }}>
                      <CircleAlert aria-hidden="true" />Could not connect
                    </motion.span>
                  ) : phase === "connecting" ? (
                    <motion.span key="busy" className={styles.flowStatusText} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }} transition={{ duration: motionTokens.duration.fast }}>
                      {Math.min(connected, agent.apps.length)} of {agent.apps.length} connected
                    </motion.span>
                  ) : null}
                </AnimatePresence>
              </span>
              <span className={styles.flowActions}>
                {phase === "connecting"
                  ? <Button size="sm" variant="ghost" onClick={cancel}>Cancel</Button>
                  : <Button size="sm" variant="ghost" onClick={() => { reset(); go(steps > 1 ? "workspace" : "idle"); }}>Back</Button>}
                <Button size="sm" className={styles.accent} data-autofocus aria-disabled={phase === "connecting" || undefined} onClick={phase === "connecting" ? undefined : install}>{phase === "error" ? "Try again" : phase === "connecting" ? "Connecting" : "Allow"}</Button>
              </span>
            </div>
          </CardView>
        ) : null}

        {view === "done" ? (
          <CardView key="done" name="done" reduced={reduced}>
            <div className={styles.flowHead}>
              <span className={styles.doneTitle}>
                <motion.span className={styles.doneIcon} initial={{ opacity: 0, scale: reduced ? 1 : .7 }} animate={{ opacity: 1, scale: 1 }} transition={{ ...quick, delay: reduced ? 0 : motionTokens.stagger.word, opacity: { duration: motionTokens.duration.instant, delay: reduced ? 0 : motionTokens.stagger.word } }}>
                  <CircleCheck aria-hidden="true" />
                </motion.span>
                <span className={styles.flowTitle}>Installed</span>
              </span>
              <span className={styles.flowMeta}>{installedTo ?? workspace?.name}</span>
            </div>
            <p className={styles.doneText}>{agent.name} is live and connected to {appNames}. Turn it off any time from its settings.</p>
            <div className={styles.flowFooter}>
              <span />
              <span className={styles.flowActions}>
                <Button size="sm" variant="ghost" onClick={open}>Open agent</Button>
                <Button size="sm" className={styles.accent} data-autofocus onClick={close}>Done</Button>
              </span>
            </div>
          </CardView>
        ) : null}
      </AnimatePresence>
    </article>
  );
}

function WorkspaceOptions({ workspaces, value, onChange }: { workspaces: AgentWorkspace[]; value: string; onChange: (id: string) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = Math.max(0, workspaces.findIndex(item => item.id === value));
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = workspaces.length - 1;
    const next = event.key === "ArrowDown" || event.key === "ArrowRight" ? (selectedIndex === last ? 0 : selectedIndex + 1)
      : event.key === "ArrowUp" || event.key === "ArrowLeft" ? (selectedIndex === 0 ? last : selectedIndex - 1) : -1;
    if (next < 0) return;
    event.preventDefault();
    onChange(workspaces[next].id);
    refs.current[next]?.focus();
  };
  return (
    <div className={styles.options} role="radiogroup" aria-label="Workspace" onKeyDown={onKeyDown}>
      {workspaces.map((item, index) => {
        const selected = index === selectedIndex;
        return (
          <button key={item.id} ref={node => { refs.current[index] = node; }} type="button" role="radio" aria-checked={selected} tabIndex={selected ? 0 : -1}
            className={styles.option} data-selected={selected || undefined} data-autofocus={selected || undefined} onClick={() => onChange(item.id)}>
            {item.mark ? <span className={styles.workspaceMark} aria-hidden="true">{item.mark}</span>
              : <span className={styles.monogram} data-tone={index % 2} aria-hidden="true">{item.name.slice(0, 1).toUpperCase()}</span>}
            <span className={styles.optionName}>{item.name}</span>
            {item.detail ? <span className={styles.optionDetail}>{item.detail}</span> : null}
            <span className={styles.radio} aria-hidden="true">{selected ? <Check /> : null}</span>
          </button>
        );
      })}
    </div>
  );
}

export default AgentGallery;
