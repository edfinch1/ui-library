"use client";

import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import type { AnimationPlaybackControls } from "motion/react";
import { Check, CircleAlert, Clock, Copy, CornerDownLeft, RotateCcw, Search, Sparkles, X } from "lucide-react";
import { Kbd } from "../../kbd/kbd";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { defaultGroups, defaultModel, defaultRecent, defaultSuggestions, demoAnswer, demoSearch, sampleResults, searchTerms, statusLabel } from "./ai-search-bar-data";
import type { AiSearchAnswerEvent, AiSearchAnswerRequest, AiSearchGroup, AiSearchIssueStatus, AiSearchModel, AiSearchResult } from "./ai-search-bar-data";
import styles from "./ai-search-bar.module.css";
import { writeClipboard } from "../../lib/use-copy-feedback";
import { motionTokens } from "../../lib/motion-tokens";

export type { AiSearchAnswerEvent, AiSearchAnswerRequest, AiSearchGroup, AiSearchIssueStatus, AiSearchModel, AiSearchResult } from "./ai-search-bar-data";
export { sampleResults, demoSearch, demoAnswer } from "./ai-search-bar-data";

export interface AiSearchBarProps {
  /** Placeholder in the empty field. */
  placeholder?: string;
  /** Sections results are listed under, in order. Defaults to Docs, Customers and Issues (from Linear). */
  groups?: AiSearchGroup[];
  /** Returns results for a query. Sync results show at once; a promise keeps the previous results with a spinner until it resolves. Stop when `signal` aborts. Defaults to the sample search. */
  search?: (query: string, signal: AbortSignal) => AiSearchResult[] | Promise<AiSearchResult[]>;
  /** Streams the AI answer. Yield { type: "sources", ids } then { type: "text", text } pieces; [n] in the text cites ids[n - 1]. Throw to show the error state. Defaults to a scripted demo that sends nothing. */
  answer?: (request: AiSearchAnswerRequest) => AsyncIterable<AiSearchAnswerEvent>;
  /** Recent searches shown when the field is empty. */
  recent?: string[];
  /** Suggested questions shown when the field is empty. Picking one asks AI right away. */
  suggestions?: string[];
  /** The model named in the footer and on the answer. */
  model?: AiSearchModel;
  /** Plays a short scripted search and answer while untouched and on screen. Defaults to true when neither `search` nor `answer` is passed. */
  autoPlay?: boolean;
  /** Called when a result is opened with Enter or a click. */
  onSelect?: (result: AiSearchResult) => void;
  /** Called when AI is asked, just before the answer streams. */
  onAsk?: (query: string) => void;
  className?: string;
}

type Option =
  | { kind: "ask" }
  | { kind: "result"; result: AiSearchResult }
  | { kind: "recent"; text: string }
  | { kind: "suggestion"; text: string };

type AiStatus = "idle" | "thinking" | "streaming" | "done" | "error";
type AiState = { run: number; status: AiStatus; query: string; sources: string[]; text: string; streamDone: boolean; startedAt: number; error?: string };
type Unit = { kind: "text"; value: string } | { kind: "code"; value: string; space: string } | { kind: "cite"; n: number };

const idleAi: AiState = { run: 0, status: "idle", query: "", sources: [], text: "", streamDone: false, startedAt: 0 };
const TICK = 34;
const MIN_THINK = 560;
const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const fade = { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.standard] } as const;
const fadeOut = { duration: motionTokens.duration.instant, ease: [...motionTokens.ease.exit] } as const;
const sizeSpring = { ...motionTokens.spring.snappy } as const;

/** Splits streamed text into stable units: words with their trailing space, `code` spans and [n] citations. Holds back a piece that may still grow. */
function tokenize(text: string, done: boolean): Unit[] {
  let source = text;
  if (!done) {
    if ((source.match(/`/g)?.length ?? 0) % 2) source = source.slice(0, source.lastIndexOf("`"));
    const open = source.lastIndexOf("[");
    if (open > source.lastIndexOf("]")) source = source.slice(0, open);
  }
  const units: Unit[] = [];
  for (const match of source.matchAll(/`([^`]+)`(\s*)|\[(\d+)\]|[^\s[`]+\s*|\s+|[[`]/g)) {
    if (match[1] !== undefined) units.push({ kind: "code", value: match[1], space: match[2] ?? "" });
    else if (match[3] !== undefined) units.push({ kind: "cite", n: Number(match[3]) });
    else units.push({ kind: "text", value: match[0] });
  }
  if (!done && units.length && !/\s$/.test(source)) units.pop();
  return units;
}

/** Wraps every occurrence of a search term in a highlight. */
function highlight(text: string, terms: string[]): ReactNode {
  const parts = terms.flatMap(term => [term, term.endsWith("ies") ? `${term.slice(0, -3)}y` : term.endsWith("s") && term.length > 3 ? term.slice(0, -1) : term]);
  const unique = [...new Set(parts)].filter(Boolean).sort((a, b) => b.length - a.length).map(term => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!unique.length) return text;
  const pattern = new RegExp(`(${unique.join("|")})`, "gi");
  return text.split(pattern).map((part, index) => index % 2 ? <mark key={index} className={styles.hl}>{part}</mark> : <Fragment key={index}>{part}</Fragment>);
}

function StatusIcon({ status }: { status: AiSearchIssueStatus }) {
  const common = { width: 16, height: 16, viewBox: "0 0 16 16", "aria-hidden": true, className: styles.status, "data-status": status } as const;
  if (status === "backlog") return <svg {...common}><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.2 2.2" /></svg>;
  if (status === "todo") return <svg {...common}><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>;
  if (status === "done") return <svg {...common}><circle cx="8" cy="8" r="6.75" fill="currentColor" /><path d="m5.25 8.15 1.9 1.85 3.6-3.75" fill="none" stroke="var(--surface)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  const sweep = status === "progress" ? "M8 4.5v7a3.5 3.5 0 0 0 0-7Z" : "M8 4.5A3.5 3.5 0 1 1 4.5 8H8Z";
  return <svg {...common}><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d={sweep} fill="currentColor" /></svg>;
}

/** Springs a box to the height of its content (no bounce). A width change cuts straight to the new height. */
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
      controls = animate(box, { height: [from, nextHeight] }, { ...sizeSpring, onComplete: release });
    });
    observer.observe(content);
    return () => { observer.disconnect(); controls?.stop(); };
  }, [reduced]);
  return { outer, inner };
}

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) { reject(new Error("stopped")); return; }
  const timer = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); reject(new Error("stopped")); }, { once: true });
});

/**
 * An app or docs search that mixes instant results with an AI answer. Typing lists grouped results with highlights and
 * keyboard navigation; Tab or the Ask AI row streams a short answer on top whose numbered citations point at the results below.
 */
export function AiSearchBar({
  placeholder = "Search docs, customers and issues",
  groups = defaultGroups,
  search,
  answer,
  recent: recentProp = defaultRecent,
  suggestions = defaultSuggestions,
  model = defaultModel,
  autoPlay,
  onSelect,
  onAsk,
  className,
}: AiSearchBarProps) {
  const baseId = useId();
  const reduced = Boolean(useReducedMotion());
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AiSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);
  /* Keyboard moves land on a row instantly; only pointer moves fade the highlight. */
  const [keyboardNav, setKeyboardNav] = useState(false);
  const [recent, setRecent] = useState(recentProp);
  const [ai, setAi] = useState<AiState>(idleAi);
  const [chunks, setChunks] = useState<number[]>([]);
  const [hot, setHot] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [tabPressed, setTabPressed] = useState(false);
  const [copied, setCopied] = useState(false);

  const aiRef = useRef(ai);
  const revealedRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const resultsRef = useRef(results);
  const resultsForRef = useRef("");
  useEffect(() => { aiRef.current = ai; resultsRef.current = results; });

  const terms = useMemo(() => searchTerms(query), [query]);
  const hasQuery = query.trim().length > 0;
  const aiOpen = ai.status !== "idle";

  /* Search: sync results land in the same frame; async ones keep the last list and show a spinner. */
  useEffect(() => {
    if (!hasQuery) { resultsRef.current = []; resultsForRef.current = ""; setResults([]); setSearching(false); return; }
    const run = search ?? ((value: string) => demoSearch(value, sampleResults));
    const controller = new AbortController();
    const outcome = run(query, controller.signal);
    const land = (list: AiSearchResult[]) => { resultsRef.current = list; resultsForRef.current = query; setResults(list); setSearching(false); };
    if (Array.isArray(outcome)) { land(outcome); return; }
    setSearching(true);
    (outcome as Promise<AiSearchResult[]>).then(list => { if (!controller.signal.aborted) land(list); }, () => { if (!controller.signal.aborted) { resultsForRef.current = query; setSearching(false); } });
    return () => controller.abort();
  }, [query, hasQuery, search]);

  const grouped = useMemo(() => {
    const known = new Set(groups.map(group => group.id));
    const sections = groups.map(group => ({ group, items: results.filter(result => result.group === group.id) }));
    const rest = results.filter(result => !known.has(result.group));
    if (rest.length) sections.push({ group: { id: "other", label: "Other" }, items: rest });
    return sections.filter(section => section.items.length);
  }, [groups, results]);

  const options = useMemo<Option[]>(() => {
    if (!hasQuery) return [...recent.map(text => ({ kind: "recent" as const, text })), ...suggestions.map(text => ({ kind: "suggestion" as const, text }))];
    const list: Option[] = aiOpen ? [] : [{ kind: "ask" }];
    grouped.forEach(section => section.items.forEach(result => list.push({ kind: "result", result })));
    return list;
  }, [hasQuery, recent, suggestions, aiOpen, grouped]);

  const firstResult = options.findIndex(option => option.kind === "result");
  const resultKey = results.map(result => result.id).join();
  /* A new query or result list lands on the first result: Enter opens it, Tab asks AI. */
  useEffect(() => { setActive(hasQuery ? Math.max(0, firstResult) : 0); }, [query, resultKey, aiOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const optionId = (index: number) => `${baseId}-option-${index}`;
  const scrollToOption = useCallback((index: number) => {
    const node = document.getElementById(optionId(index));
    const body = bodyRef.current?.querySelector<HTMLElement>("[data-scroll]");
    if (!node || !body) return;
    const top = node.offsetTop - 8, bottom = node.offsetTop + node.offsetHeight + 8;
    if (top < body.scrollTop) body.scrollTo({ top: Math.max(0, top - 28), behavior: reduced ? "auto" : "smooth" });
    else if (bottom > body.scrollTop + body.clientHeight) body.scrollTo({ top: bottom - body.clientHeight, behavior: reduced ? "auto" : "smooth" });
  }, [baseId, reduced]); // eslint-disable-line react-hooks/exhaustive-deps

  const flash = useCallback((text: string, spoken = text) => {
    setNotice({ id: Date.now(), text });
    setAnnouncement(spoken);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2400);
    return () => clearTimeout(timer);
  }, [notice]);

  const remember = useCallback((text: string) => {
    const value = text.trim();
    if (value) setRecent(list => [value, ...list.filter(item => item.toLowerCase() !== value.toLowerCase())].slice(0, 3));
  }, []);

  const stopAnswer = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    revealedRef.current = 0;
    setChunks([]);
    setHot(null);
    setAi(state => state.status === "idle" ? state : { ...idleAi, run: state.run });
  }, []);

  const ask = useCallback((text: string) => {
    const value = text.trim();
    if (!value) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    revealedRef.current = 0;
    setChunks([]);
    setHot(null);
    setCopied(false);
    const run = aiRef.current.run + 1;
    setAi({ run, status: "thinking", query: value, sources: [], text: "", streamDone: false, startedAt: performance.now() });
    remember(value);
    onAsk?.(value);
    setAnnouncement(answer ? "Asking AI." : "Asking AI. Simulated, nothing was sent.");
    bodyRef.current?.querySelector<HTMLElement>("[data-scroll]")?.scrollTo({ top: 0 });
    const respond = answer ?? demoAnswer;
    (async () => {
      try {
        // A suggestion sets the query and asks at once, so wait briefly for its results to land before citing them.
        for (let tries = 0; tries < 40 && resultsForRef.current !== value; tries++) await sleep(16, controller.signal);
        for await (const event of respond({ query: value, results: resultsRef.current, signal: controller.signal })) {
          if (controller.signal.aborted) return;
          if (event.type === "sources") setAi(state => state.run === run ? { ...state, sources: event.ids } : state);
          else setAi(state => state.run === run ? { ...state, text: state.text + event.text } : state);
        }
        if (!controller.signal.aborted) setAi(state => state.run === run ? { ...state, streamDone: true } : state);
      } catch (error) {
        if (controller.signal.aborted) return;
        setAi(state => state.run === run ? { ...state, status: "error", error: error instanceof Error ? error.message : "The answer could not be written." } : state);
        setAnnouncement("The answer could not be written. Try again.");
      }
    })();
  }, [answer, onAsk, remember]);

  useEffect(() => () => abortRef.current?.abort(), []);

  /* The reveal clock: every 34ms, three to eight units commit together and fade in. */
  const running = ai.status === "thinking" || ai.status === "streaming";
  useEffect(() => {
    if (!running) return;
    let frame = 0, last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < TICK) return;
      last = now;
      const current = aiRef.current;
      if (now - current.startedAt < MIN_THINK) return;
      const units = tokenize(current.text, current.streamDone);
      const shown = revealedRef.current;
      if (shown < units.length) {
        const backlog = units.length - shown;
        const step = Math.min(backlog, Math.max(3, Math.min(8, Math.ceil(backlog / 6))));
        revealedRef.current = shown + step;
        setChunks(list => [...list, shown + step]);
        if (current.status === "thinking") setAi(state => state.run === current.run ? { ...state, status: "streaming" } : state);
      } else if (current.streamDone) {
        setAi(state => state.run === current.run ? { ...state, status: "done" } : state);
        const count = current.sources.length;
        setAnnouncement(`Answer ready${count ? `, ${count} source${count === 1 ? "" : "s"}` : ""}.${answer ? "" : " Simulated answer."}`);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running, ai.run, answer]);

  const units = useMemo(() => tokenize(ai.text, ai.streamDone), [ai.text, ai.streamDone]);
  const citedShown = useMemo(() => {
    const shown = new Set<number>();
    units.slice(0, chunks[chunks.length - 1] ?? 0).forEach(unit => { if (unit.kind === "cite") shown.add(unit.n); });
    return shown;
  }, [units, chunks]);
  const citationFor = (id: string) => {
    const n = ai.sources.indexOf(id) + 1;
    return n > 0 && citedShown.has(n) ? n : 0;
  };
  const sourceTitle = (n: number) => results.find(result => result.id === ai.sources[n - 1])?.title ?? `Source ${n}`;

  const pressTab = useCallback(() => {
    setTabPressed(true);
    setTimeout(() => setTabPressed(false), 160);
  }, []);

  const changeQuery = (value: string) => {
    if (aiRef.current.status !== "idle") stopAnswer();
    setQuery(value);
  };

  const activate = (option: Option | undefined) => {
    if (!option) return;
    if (option.kind === "ask") { pressTab(); ask(query); return; }
    if (option.kind === "recent") { changeQuery(option.text); inputRef.current?.focus(); return; }
    if (option.kind === "suggestion") { changeQuery(option.text); ask(option.text); return; }
    const { result } = option;
    remember(query);
    onSelect?.(result);
    flash(`Opened ${result.title}`, onSelect ? `Opened ${result.title}.` : `Opened ${result.title}. Simulated, nothing was opened.`);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!options.length) return;
      event.preventDefault();
      const next = (active + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
      setKeyboardNav(true);
      setActive(next);
      scrollToOption(next);
    } else if (event.key === "Enter") {
      event.preventDefault();
      activate(options[active]);
    } else if (event.key === "Tab" && !event.shiftKey && hasQuery && (!aiOpen || ai.status === "error")) {
      event.preventDefault();
      pressTab();
      ask(query);
    } else if (event.key === "Escape") {
      if (aiOpen) { event.preventDefault(); stopAnswer(); setAnnouncement("Answer closed."); }
      else if (hasQuery) { event.preventDefault(); setQuery(""); }
    }
  };

  const copyAnswer = async () => {
    const text = ai.text.replace(/`/g, "");
    try { await writeClipboard(text); } catch { /* the preview may block the clipboard; the state still confirms */ }
    setCopied(true);
    flash("Copied the answer");
    setTimeout(() => setCopied(false), 1600);
  };

  const jumpToSource = (n: number) => {
    const index = options.findIndex(option => option.kind === "result" && option.result.id === ai.sources[n - 1]);
    if (index < 0) return;
    setActive(index);
    scrollToOption(index);
  };

  /* Auto play: a short scripted search, Tab, answer; then a suggested question. Stops for good on the first touch. */
  const touchedRef = useRef(false);
  const visibleRef = useRef(true);
  const playing = autoPlay ?? (!search && !answer);
  useEffect(() => {
    const root = rootRef.current;
    if (!playing || !root) return;
    const controller = new AbortController();
    const { signal } = controller;
    const observer = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(([entry]) => { visibleRef.current = Boolean(entry?.isIntersecting); });
    observer?.observe(root);
    const touch = () => { touchedRef.current = true; controller.abort(); };
    root.addEventListener("pointerdown", touch);
    root.addEventListener("keydown", touch);
    root.addEventListener("focusin", touch);
    const pause = async (ms: number) => {
      await sleep(ms, signal);
      while (!visibleRef.current || document.hidden) await sleep(400, signal);
    };
    const type = async (text: string) => {
      if (reduced) { changeQuery(text); return; }
      for (let index = 1; index <= text.length; index += 2) {
        changeQuery(text.slice(0, index));
        await sleep(42, signal);
      }
      changeQuery(text);
    };
    const waitForAnswer = async () => { while (aiRef.current.status !== "done" && aiRef.current.status !== "error") await sleep(120, signal); };
    (async () => {
      try {
        do {
          await pause(1100);
          await type("webhook retries");
          await pause(1000);
          pressTab();
          ask("webhook retries");
          await waitForAnswer();
          if (reduced) break;
          await pause(5200);
          changeQuery("");
          await pause(700);
          const target = recent.length;
          for (let index = 1; index <= target; index++) { setActive(index); await sleep(110, signal); }
          await pause(420);
          const question = suggestions[0];
          if (!question) break;
          changeQuery(question);
          ask(question);
          await waitForAnswer();
          await pause(5200);
          changeQuery("");
        } while (!touchedRef.current);
      } catch { /* stopped */ }
    })();
    return () => {
      controller.abort();
      observer?.disconnect();
      root.removeEventListener("pointerdown", touch);
      root.removeEventListener("keydown", touch);
      root.removeEventListener("focusin", touch);
    };
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  const answerHeight = useAutoHeight(reduced);
  const view = hasQuery ? "results" : "empty";
  const listboxId = `${baseId}-listbox`;
  const askListId = `${baseId}-ask`;
  const statusText = ai.status === "thinking" ? "Thinking" : ai.status === "streaming" ? "Writing" : ai.status === "error" ? "" : `${ai.sources.length || "No"} source${ai.sources.length === 1 ? "" : "s"}`;
  let index = -1;
  const nextIndex = () => ++index;

  const row = (option: Option, content: ReactNode, extra?: { hot?: boolean; label?: string }) => {
    const i = nextIndex();
    return <div
      key={option.kind === "result" ? option.result.id : `${option.kind}-${i}`}
      id={optionId(i)}
      role="option"
      aria-selected={active === i}
      aria-label={extra?.label}
      className={styles.row}
      data-active={active === i ? "" : undefined}
      data-hot={extra?.hot ? "" : undefined}
      onMouseMove={() => { setKeyboardNav(false); if (active !== i) setActive(i); }}
      onMouseDown={event => event.preventDefault()}
      onClick={() => { setActive(i); activate(option); inputRef.current?.focus(); }}
    >{content}</div>;
  };

  const askRow = () => row({ kind: "ask" }, <>
    <Sparkles className={styles.sparkle} size={16} strokeWidth={1.75} aria-hidden="true" />
    <span className={styles.text}><span className={styles.title}>Ask AI about <span className={styles.quoted}>“{query.trim()}”</span></span></span>
    <span className={styles.right}><Kbd keys="tab" size="sm" pressed={tabPressed} /></span>
  </>, { label: `Ask AI about ${query.trim()}` });

  const answerPanel = () => <div className={styles.answer} role="region" aria-label={`AI answer to ${ai.query}`} aria-busy={running}>
    <div className={styles.answerHead}>
      <span className={styles.mark}>{model.mark ?? <Sparkles size={16} strokeWidth={1.75} aria-hidden="true" />}</span>
      <span className={styles.answerTitle}>AI answer</span>
      <span className={styles.answerStatus}>
        {ai.status === "error" ? <span className={styles.errorLabel}><CircleAlert size={14} aria-hidden="true" />Failed</span> : <TextShimmer active={running}>{statusText}</TextShimmer>}
      </span>
      <span className={styles.answerActions}>
        <button type="button" className={styles.iconButton} onClick={copyAnswer} disabled={ai.status !== "done"} aria-label={copied ? "Copied" : "Copy answer"}>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span key={copied ? "check" : "copy"} className={styles.iconSwap} initial={reduced ? false : { opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={reduced ? undefined : { opacity: 0, scale: 0.8, transition: fadeOut }} transition={fade}>
              {copied ? <Check size={14} strokeWidth={2} aria-hidden="true" /> : <Copy size={14} strokeWidth={1.75} aria-hidden="true" />}
            </motion.span>
          </AnimatePresence>
        </button>
        <button type="button" className={styles.iconButton} onClick={() => { stopAnswer(); setAnnouncement("Answer closed."); inputRef.current?.focus(); }} aria-label="Close answer">
          <X size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </span>
    </div>
    {ai.status === "error" ? <div className={styles.error} role="alert">
      <span>{ai.error}</span>
      <button type="button" className={styles.retry} onClick={() => ask(ai.query)}><RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />Try again</button>
    </div> : <p className={styles.answerText}>
      {chunks.length === 0 && <span className={styles.placeholder} aria-hidden="true"><span /><span /></span>}
      {chunks.map((end, chunk) => <span key={chunk} className={styles.chunk}>
        {units.slice(chunk ? chunks[chunk - 1] : 0, end).map((unit, unitIndex) => {
          if (unit.kind === "text") return <Fragment key={unitIndex}>{unit.value}</Fragment>;
          if (unit.kind === "code") return <Fragment key={unitIndex}><code className={styles.code}>{unit.value}</code>{unit.space}</Fragment>;
          return <button key={unitIndex} type="button" className={styles.cite} data-hot={hot === unit.n ? "" : undefined}
            aria-label={`Source ${unit.n}: ${sourceTitle(unit.n)}`}
            onMouseEnter={() => setHot(unit.n)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(unit.n)} onBlur={() => setHot(null)}
            onClick={() => jumpToSource(unit.n)}>{unit.n}</button>;
        })}
      </span>)}
    </p>}
  </div>;

  const resultRow = (result: AiSearchResult, group: AiSearchGroup) => {
    const n = citationFor(result.id);
    return row({ kind: "result", result }, <>
      <span className={styles.icon}>{result.status ? <StatusIcon status={result.status} /> : result.icon ?? group.icon}</span>
      <span className={styles.text}>
        <span className={styles.title}>{highlight(result.title, terms)}</span>
        {result.description && <span className={styles.description}>{result.description}</span>}
      </span>
      <span className={styles.right}>
        <AnimatePresence initial={false}>
          {n > 0 && <motion.span key="badge" className={styles.badge} data-hot={hot === n ? "" : undefined} aria-hidden="true" initial={reduced ? false : { opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={reduced ? undefined : { opacity: 0, transition: fadeOut }} transition={fade}>{n}</motion.span>}
        </AnimatePresence>
        <span className={styles.meta}>{result.status ? statusLabel[result.status] : result.meta}</span>
      </span>
    </>, { hot: hot !== null && hot === n, label: [result.title, result.description, result.status ? statusLabel[result.status] : result.meta, n ? `cited as source ${n}` : ""].filter(Boolean).join(", ") });
  };

  return <div ref={rootRef} className={cx(styles.root, className)} data-keyboard-nav={keyboardNav ? "" : undefined}>
    <div className={styles.field}>
      <span className={styles.fieldIcon} aria-hidden="true">
        <AnimatePresence initial={false} mode="popLayout">
          {searching
            ? <motion.span key="spin" className={styles.spinner} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: fadeOut }} transition={fade} />
            : <motion.span key="search" className={styles.iconSwap} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: fadeOut }} transition={fade}><Search size={16} strokeWidth={1.75} /></motion.span>}
        </AnimatePresence>
      </span>
      <input
        ref={inputRef}
        className={styles.input}
        value={query}
        onChange={event => changeQuery(event.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        role="combobox"
        aria-expanded="true"
        aria-controls={view === "results" && !aiOpen ? `${askListId} ${listboxId}` : listboxId}
        aria-autocomplete="list"
        aria-activedescendant={options.length ? optionId(active) : undefined}
        aria-label="Search"
        autoComplete="off"
        spellCheck={false}
      />
      <AnimatePresence initial={false}>
        {hasQuery && <motion.button key="clear" type="button" className={styles.iconButton} aria-label="Clear search" onClick={() => { changeQuery(""); inputRef.current?.focus(); }} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={reduced ? undefined : { opacity: 0, transition: fadeOut }} transition={fade}>
          <X size={14} strokeWidth={1.75} aria-hidden="true" />
        </motion.button>}
      </AnimatePresence>
    </div>

    <div ref={bodyRef} className={styles.body}>
      <AnimatePresence initial={false}>
        <motion.div key={view} className={styles.view} data-scroll="" initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1, transition: fade }} exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, transition: fadeOut }}>
          {view === "empty" ? <div id={listboxId} role="listbox" aria-label="Recent searches and suggestions" className={styles.list}>
            {recent.length > 0 && <div role="group" aria-labelledby={`${baseId}-recent`} className={styles.group}>
              <div id={`${baseId}-recent`} className={styles.groupHead}>Recent</div>
              {recent.map(text => row({ kind: "recent", text }, <>
                <Clock className={styles.muted} size={16} strokeWidth={1.75} aria-hidden="true" />
                <span className={styles.text}><span className={styles.title}>{text}</span></span>
                <span className={styles.right}><CornerDownLeft className={styles.enter} size={14} strokeWidth={1.75} aria-hidden="true" /></span>
              </>))}
            </div>}
            {suggestions.length > 0 && <div role="group" aria-labelledby={`${baseId}-suggested`} className={styles.group}>
              <div id={`${baseId}-suggested`} className={styles.groupHead}>Ask AI</div>
              {suggestions.map(text => row({ kind: "suggestion", text }, <>
                <Sparkles className={styles.sparkle} size={16} strokeWidth={1.75} aria-hidden="true" />
                <span className={styles.text}><span className={styles.title}>{text}</span></span>
                <span className={styles.right}><CornerDownLeft className={styles.enter} size={14} strokeWidth={1.75} aria-hidden="true" /></span>
              </>))}
            </div>}
          </div> : <div className={styles.list}>
            <div ref={answerHeight.outer} className={styles.answerSlot}>
              <div ref={answerHeight.inner}>
                <AnimatePresence initial={false} mode="popLayout">
                  <motion.div key={aiOpen ? `answer-${ai.run}` : "ask"} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1, transition: fade }} exit={reduced ? undefined : { opacity: 0, transition: fadeOut }}>
                    {aiOpen ? answerPanel() : <div id={askListId} role="listbox" aria-label="Ask AI" className={styles.group}>{askRow()}</div>}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
            <div id={listboxId} role="listbox" aria-label="Search results">
              {grouped.map(({ group, items }) => <div key={group.id} role="group" aria-labelledby={`${baseId}-group-${group.id}`} className={styles.group}>
                <div id={`${baseId}-group-${group.id}`} className={styles.groupHead}>
                  <span>{group.label}</span>
                  {group.source && <span className={styles.source}>{group.source.mark}{group.source.name}</span>}
                </div>
                {items.map(result => resultRow(result, group))}
              </div>)}
            </div>
            {!grouped.length && !searching && <div className={styles.empty}>
              <span className={styles.emptyTitle}>No matches for “{query.trim()}”</span>
              <span className={styles.emptyHint}>Try another word, or press <Kbd keys="tab" size="sm" /> to ask AI.</span>
            </div>}
          </div>}
        </motion.div>
      </AnimatePresence>
    </div>

    <div className={styles.footer} data-frame-keep="">
      <div className={styles.footerLeft}>
        <AnimatePresence initial={false} mode="popLayout">
          {notice
            ? <motion.span key={`notice-${notice.id}`} className={styles.notice} initial={reduced ? false : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0, transition: fade }} exit={reduced ? undefined : { opacity: 0, transition: fadeOut }}>
              <Check size={14} strokeWidth={2} aria-hidden="true" />{notice.text}
            </motion.span>
            : <motion.span key="hints" className={styles.hints} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1, transition: fade }} exit={reduced ? undefined : { opacity: 0, transition: fadeOut }}>
              <span className={styles.hint} data-optional=""><Kbd keys="up+down" size="sm" />Navigate</span>
              <span className={styles.hint} data-optional=""><Kbd keys="enter" size="sm" />Open</span>
              <span className={styles.hint}><Kbd keys="tab" size="sm" />Ask AI</span>
            </motion.span>}
        </AnimatePresence>
      </div>
      <span className={styles.model}>{model.mark}<span className={styles.modelName}>{model.name}</span></span>
    </div>
    <div className={styles.srOnly} role="status" aria-live="polite">{announcement}</div>
  </div>;
}

export default AiSearchBar;
