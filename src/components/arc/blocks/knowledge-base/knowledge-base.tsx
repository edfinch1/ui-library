"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type FormEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform, type Transition } from "motion/react";
import { ArrowDown, ArrowUp, Check, CircleAlert, Clock3, CornerDownLeft, FileText, Globe, Plus, Search, SlidersHorizontal, Upload, X } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { Button } from "../../button/button";
import { CopyButton } from "../../copy-button/copy-button";
import { DropdownMenu } from "../../dropdown-menu/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover/popover";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Select } from "../../select/select";
import { Slider } from "../../slider/slider";
import { Switch } from "../../switch/switch";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import {
  defaultSettings as baseSettings, sampleAdditions, sampleChunks, sampleEmbeddingModels, samplePresets, sampleSources, sampleSuggestions,
  type IngestStatus, type IngestStep, type KnowledgeChunk, type KnowledgeSource, type RetrievalSettings, type RetrievedChunk, type SourceKind,
} from "./knowledge-base-data";
import { GoogleDriveMark, NotionMark, SourceMark, kindLabel } from "./knowledge-base-marks";
import { highlight, queryTerms, searchLocal } from "./knowledge-base-search";
import styles from "./knowledge-base.module.css";

export type { IngestStatus, IngestStep, KnowledgeChunk, KnowledgeSource, RetrievalSettings, RetrievedChunk, SourceKind } from "./knowledge-base-data";

const { spring, duration, ease } = motionTokens;
const standard = [...ease.standard] as [number, number, number, number];
const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
/** Reorders and small moves: critically damped, quick. */
const glide: Transition = { ...motionTokens.spring.smooth };
const fadeIn: Transition = { duration: duration.fast, ease: standard };
const fadeOut: Transition = { duration: motionTokens.duration.instant, ease: standard };

const steps: IngestStep[] = ["parse", "chunk", "embed", "index"];
const stepNames: Record<IngestStep, string> = { parse: "Parse", chunk: "Chunk", embed: "Embed", index: "Index" };
const working = (status: IngestStatus): status is IngestStep => (steps as string[]).includes(status);
const supported = /\.(pdf|docx?|md|markdown|txt|html?)$/i;
const compact = (value: number) => value >= 1000 ? `${(value / 1000).toFixed(value >= 100_000 ? 0 : 1)}K` : String(Math.round(value));
const plural = (count: number, word: string) => `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
export const chunksFor = (tokens: number, settings: Pick<RetrievalSettings, "chunkSize" | "overlap">) => Math.max(1, Math.ceil(tokens / Math.max(32, settings.chunkSize - settings.overlap)));

/* ---------------------------------------------------------------------------------------------------------------
 * Props
 * ------------------------------------------------------------------------------------------------------------- */

export interface AddSourceRequest { kind: SourceKind; file?: File }

export interface KnowledgeBaseProps {
  /** Shown at the top of the card. */
  title?: string;
  /** Live sources with their ingestion status. Omit to run the built-in simulation with sample documents. */
  sources?: KnowledgeSource[];
  /** Chunks the built-in retriever searches when `onQuery` is not set. Defaults to the sample corpus in the simulation. */
  chunks?: KnowledgeChunk[];
  /** Controlled settings. Pair with `onSettingsChange`. */
  settings?: RetrievalSettings;
  defaultSettings?: Partial<RetrievalSettings>;
  onSettingsChange?: (settings: RetrievalSettings) => void;
  embeddingModels?: { value: string; label: string }[];
  /** Questions offered before the first search. Defaults to the sample questions for indexed sources. */
  suggestions?: string[];
  /** Runs a retrieval test. Return candidates with `similarity`, and `relevance` when your reranker scored them. */
  onQuery?: (query: string, settings: RetrievalSettings) => Promise<RetrievedChunk[]> | RetrievedChunk[];
  /** Called for Add source and for dropped or picked files. */
  onAddSource?: (request: AddSourceRequest) => void;
  onRetrySource?: (id: string) => void;
  onRemoveSource?: (id: string) => void;
  /** Called when someone re-indexes after changing chunking or the embedding model. */
  onReindex?: (settings: RetrievalSettings) => void;
  defaultView?: "sources" | "retrieval";
  className?: string;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Simulation: sources advance through the pipeline on one animation-frame clock, two at a time.
 * ------------------------------------------------------------------------------------------------------------- */

type SimSource = KnowledgeSource & { failAt?: { step: IngestStep; at: number; error: string }; retryable?: boolean };

function stepDuration(source: KnowledgeSource, step: IngestStep) {
  switch (step) {
    case "parse": return 520 + source.pages * 18;
    case "chunk": return 420 + source.chunks * 2.5;
    case "embed": return 900 + source.chunks * 12;
    case "index": return 420;
  }
}

function advance(list: SimSource[], dt: number): SimSource[] {
  let running = list.filter(source => working(source.status)).length;
  return list.map(source => {
    if (source.status === "queued") {
      if (running >= 2) return source;
      running++;
      return { ...source, status: "parse", progress: 0 };
    }
    if (!working(source.status)) return source;
    const step = source.status;
    const progress = (source.progress ?? 0) + dt / stepDuration(source, step);
    if (source.failAt?.step === step && progress >= source.failAt.at) return { ...source, status: "failed", failedStep: step, progress: source.failAt.at, error: source.failAt.error, failAt: undefined };
    if (progress < 1) return { ...source, progress };
    const next = steps[steps.indexOf(step) + 1];
    return next ? { ...source, status: next, progress: 0 } : { ...source, status: "indexed", progress: 1 };
  });
}

/* ---------------------------------------------------------------------------------------------------------------
 * Small pieces
 * ------------------------------------------------------------------------------------------------------------- */

/** A number that rolls to its new value with tabular numerals. */
function Roll({ value, format = String, reduced }: { value: number; format?: (value: number) => string; reduced: boolean }) {
  const motionValue = useMotionValue(value);
  const text = useTransform(motionValue, latest => format(latest));
  useEffect(() => {
    if (reduced) { motionValue.jump(value); return; }
    // motion: numbers rolling to a new value read as data, so they keep a longer count.
    const controls = animate(motionValue, value, { duration: .5, ease: standard });
    return () => controls.stop();
  }, [value, reduced, motionValue]);
  return <motion.span className={styles.tabular}>{text}</motion.span>;
}

/** One minimal crossfade for a label that changes: the old one fades out fast, the new one fades in. */
function Swap({ id, children, className, reduced }: { id: string; children: ReactNode; className?: string; reduced: boolean }) {
  return <span className={cx(styles.swap, className)}>
    <AnimatePresence initial={false} mode="popLayout">
      <motion.span key={id} className={styles.swapItem} initial={{ opacity: 0, y: reduced ? 0 : 2 }} animate={{ opacity: 1, y: 0, transition: reduced ? { duration: 0 } : fadeIn }} exit={{ opacity: 0, transition: reduced ? { duration: 0 } : fadeOut }}>{children}</motion.span>
    </AnimatePresence>
  </span>;
}

/** Height that opens and closes on the smooth spring. */
function Collapse({ open, reduced, children, className }: { open: boolean; reduced: boolean; children: ReactNode; className?: string }) {
  return <AnimatePresence initial={false}>
    {open && <motion.div className={cx(styles.collapse, className)} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
      transition={reduced ? { duration: 0 } : { height: spring.smooth, opacity: { duration: duration.fast, ease: standard } }}>{children}</motion.div>}
  </AnimatePresence>;
}

/** Four compact steps that fill as they complete. The active step carries the accent; a failed step turns quiet red. */
function Pipeline({ source }: { source: KnowledgeSource }) {
  const failedAt = source.status === "failed" ? steps.indexOf(source.failedStep ?? "parse") : -1;
  const current = source.status === "indexed" ? 4 : source.status === "queued" ? 0 : source.status === "failed" ? failedAt : steps.indexOf(source.status);
  const progress = Math.min(1, Math.max(0, source.progress ?? 0));
  const overall = source.status === "indexed" ? 100 : Math.round(((current + (working(source.status) || source.status === "failed" ? progress : 0)) / 4) * 100);
  const text = source.status === "indexed" ? "Indexed" : source.status === "queued" ? "Queued" : source.status === "failed" ? `Failed at ${stepNames[source.failedStep ?? "parse"].toLowerCase()}` : `${stepNames[source.status]}, step ${current + 1} of 4`;
  return <span className={styles.pipeline} role="progressbar" aria-label={`${source.name} ingestion`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={overall} aria-valuetext={text}>
    {steps.map((step, index) => {
      const state = index < current ? "done" : index === current ? (source.status === "failed" ? "failed" : source.status === "queued" ? "pending" : "active") : "pending";
      const fill = state === "done" ? 1 : state === "active" || state === "failed" ? Math.max(progress, state === "failed" ? .12 : 0) : 0;
      return <span key={step} className={styles.segment} data-state={state} data-complete={source.status === "indexed" || undefined}>
        <span className={styles.segmentFill} style={{ transform: `scaleX(${fill})` }} />
      </span>;
    })}
  </span>;
}

/** What a source row says under its name, by status. Counts climb as each step runs. */
function SourceMeta({ source }: { source: SimSource }) {
  const p = Math.min(1, source.progress ?? 0);
  switch (source.status) {
    case "queued": return <>Queued<Dot />{plural(source.pages, "page")}</>;
    case "parse": return <><TextShimmer>Parsing</TextShimmer><Dot /><span className={styles.count}>{Math.floor(source.pages * p)}</span>&nbsp;of {plural(source.pages, "page")}</>;
    case "chunk": return <><TextShimmer>Chunking</TextShimmer><Dot /><span className={styles.count}>{Math.floor(source.chunks * p)}</span>&nbsp;chunks</>;
    case "embed": return <><TextShimmer>Embedding</TextShimmer><Dot /><span className={styles.count}>{Math.floor(source.chunks * p)}</span>&nbsp;of {plural(source.chunks, "chunk")}</>;
    case "index": return <><TextShimmer>Writing to the index</TextShimmer><Dot />{plural(source.chunks, "chunk")}</>;
    case "failed": return <span className={styles.failText}><CircleAlert aria-hidden="true" />{source.error ?? "Ingestion failed"}</span>;
    default: return <>{plural(source.pages, "page")}<Dot />{plural(source.chunks, "chunk")}<Dot />{compact(source.tokens)} tokens{source.note && <span className={styles.note}><Dot />{source.note}</span>}</>;
  }
}

const Dot = () => <span className={styles.dot} aria-hidden="true" />;

/** Excerpt that opens from two lines to the full chunk. Heights are measured, so the open runs on a spring instead of jumping. */
function Excerpt({ text, terms, open, reduced }: { text: string; terms: string[]; open: boolean; reduced: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [size, setSize] = useState<{ full: number; clamp: number } | null>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const line = parseFloat(getComputedStyle(node).lineHeight) || 21;
      const full = Math.ceil(node.getBoundingClientRect().height);
      setSize(current => current && current.full === full ? current : { full, clamp: Math.min(full, Math.round(line * 2)) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const clipped = size ? size.full > size.clamp + 1 : true;
  const parts = useMemo(() => highlight(text, terms), [text, terms]);
  // The first measurement and resizes jump; only opening and closing travel.
  const height = useMotionValue<number | "auto">("auto");
  const lastOpen = useRef<boolean | null>(null);
  useLayoutEffect(() => {
    if (!size) return;
    const target = open ? size.full : size.clamp;
    const toggled = lastOpen.current !== null && lastOpen.current !== open;
    lastOpen.current = open;
    if (!toggled || reduced) { height.jump(target); return; }
    const controls = animate(height, target, spring.smooth);
    return () => controls.stop();
  }, [open, size, reduced, height]);
  return <motion.div className={styles.excerptClip} data-clipped={(!open && clipped) || undefined} style={{ height }}>
    <p ref={ref} className={styles.excerpt}>{parts.map((part, index) => part.hit ? <mark key={index} className={styles.hit}>{part.text}</mark> : <span key={index}>{part.text}</span>)}</p>
  </motion.div>;
}

function Score({ value, kind, reduced }: { value: number; kind: "similarity" | "relevance"; reduced: boolean }) {
  return <span className={styles.score} data-kind={kind}>
    <span className={styles.scoreTrack} aria-hidden="true">
      <motion.span className={styles.scoreFill} initial={false} animate={{ scaleX: Math.max(.02, Math.min(1, value)) }} transition={reduced ? { duration: 0 } : spring.smooth} />
    </span>
    <span className={styles.scoreValue}><Roll value={value} format={v => v.toFixed(2)} reduced={reduced} /></span>
  </span>;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Result row
 * ------------------------------------------------------------------------------------------------------------- */

interface ShownResult { item: RetrievedChunk; rank: number; vectorRank: number; score: number }

function ResultRow({ result, source, open, onToggle, terms, reranked, kind, settings, reduced, enterDelay }: {
  result: ShownResult; source?: KnowledgeSource; open: boolean; onToggle: () => void; terms: string[]; reranked: boolean; kind: "similarity" | "relevance"; settings: RetrievalSettings; reduced: boolean; enterDelay: number;
}) {
  const bodyId = useId();
  const { item, rank, vectorRank } = result;
  const moved = reranked ? vectorRank - rank : 0;
  const name = source?.name ?? "Removed source";
  const toggleFromBody = (event: ReactMouseEvent) => {
    if ((event.target as HTMLElement).closest("button, a")) return;
    if (window.getSelection()?.toString()) return;
    onToggle();
  };
  // Rows the reranker pulls up travel above the others, so the move reads as a promotion.
  return <motion.li layout="position" className={styles.result} data-open={open || undefined} style={{ zIndex: moved > 0 ? 2 : 1 }}
    initial={{ opacity: 0 }} animate={{ opacity: 1, transition: reduced ? { duration: 0 } : { ...fadeIn, delay: enterDelay } }} exit={{ opacity: 0, transition: reduced ? { duration: 0 } : fadeOut }}
    transition={{ layout: reduced ? { duration: 0 } : glide }}>
    <button type="button" className={styles.resultHead} aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
      <Swap id={String(rank)} className={styles.rank} reduced={reduced}>{rank}</Swap>
      <span className={styles.where}>
        <SourceMark kind={source?.kind ?? "file"} className={styles.resultMark} />
        <span className={styles.whereName}>{name}</span>
        {item.location && <span className={styles.whereLoc}>{item.location}</span>}
      </span>
      <span className={styles.deltaSlot}>
        <AnimatePresence initial={false}>
          {moved !== 0 && <motion.span key={moved > 0 ? "up" : "down"} className={styles.delta} data-dir={moved > 0 ? "up" : "down"}
            initial={{ opacity: 0, y: reduced ? 0 : (moved > 0 ? 3 : -3) }} animate={{ opacity: 1, y: 0, transition: reduced ? { duration: 0 } : { ...fadeIn, delay: .12 } }} exit={{ opacity: 0, transition: fadeOut }}>
            {moved > 0 ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
            <span className={styles.tabular}>{Math.abs(moved)}</span>
            <span className={styles.srOnly}>{moved > 0 ? `Up ${moved}` : `Down ${-moved}`} after reranking, was {vectorRank}</span>
          </motion.span>}
        </AnimatePresence>
      </span>
      <Score value={result.score} kind={kind} reduced={reduced} />
      <span className={styles.srOnly}>{kind === "relevance" ? "Reranker score" : "Similarity"} {result.score.toFixed(2)}</span>
    </button>
    <div id={bodyId} className={styles.resultBody} onClick={toggleFromBody}>
      <Collapse open={open && Boolean(item.before)} reduced={reduced}>
        {item.before && <div className={styles.neighbour} data-pos="before">
          <span className={styles.ctxLabel}>Previous chunk{item.before.location ? `, ${item.before.location}` : ""}</span>
          <p className={styles.neighbourText}>{item.before.text}</p>
        </div>}
      </Collapse>
      <div className={styles.focus}>
        <Excerpt text={item.text} terms={terms} open={open} reduced={reduced} />
      </div>
      <Collapse open={open} reduced={reduced}>
        {item.after && <div className={styles.neighbour} data-pos="after">
          <span className={styles.ctxLabel}>Next chunk{item.after.location ? `, ${item.after.location}` : ""}</span>
          <p className={styles.neighbourText}>{item.after.text}</p>
        </div>}
        <div className={styles.ctxFoot}>
          <span className={styles.ctxMeta}>
            <span>Similarity <span className={styles.tabular}>{item.similarity.toFixed(2)}</span></span>
            {item.relevance !== undefined && <><Dot /><span>Reranker <span className={styles.tabular}>{item.relevance.toFixed(2)}</span></span></>}
            <Dot /><span>{settings.overlap} token overlap</span>
          </span>
          <CopyButton value={item.text} label="Copy chunk" variant="plain" />
        </div>
      </Collapse>
    </div>
  </motion.li>;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Knowledge base
 * ------------------------------------------------------------------------------------------------------------- */

type Run = { query: string; status: "searching" | "done" | "error"; candidates: RetrievedChunk[]; ms?: number; error?: string; version: number };

/**
 * A retrieval knowledge base in one card: sources ingest through parse, chunk, embed and index with live counts, and a test
 * panel shows what a query retrieves, with scores, highlighted matches and each chunk in context. Turning on reranking
 * reorders the results in place, so the difference the reranker makes is visible.
 */
export function KnowledgeBase({
  title = "Support knowledge base", sources: sourcesProp, chunks: chunksProp, settings: settingsProp, defaultSettings, onSettingsChange,
  embeddingModels = sampleEmbeddingModels, suggestions: suggestionsProp, onQuery, onAddSource, onRetrySource, onRemoveSource, onReindex,
  defaultView = "sources", className,
}: KnowledgeBaseProps) {
  const reduced = useReducedMotion() ?? false;
  const simulate = sourcesProp === undefined;
  const fileInput = useRef<HTMLInputElement>(null);
  const queryInput = useRef<HTMLInputElement>(null);
  const runId = useRef(0);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(id => window.clearTimeout(id)), []);
  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(fn, ms)); };

  /* Settings */
  const [internalSettings, setInternalSettings] = useState<RetrievalSettings>(() => ({ ...baseSettings, ...defaultSettings }));
  const settings = settingsProp ?? internalSettings;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [indexedWith, setIndexedWith] = useState(() => ({ chunkSize: settings.chunkSize, overlap: settings.overlap, embeddingModel: settings.embeddingModel }));
  const dirty = indexedWith.chunkSize !== settings.chunkSize || indexedWith.overlap !== settings.overlap || indexedWith.embeddingModel !== settings.embeddingModel;
  const update = (patch: Partial<RetrievalSettings>) => {
    const next = { ...settingsRef.current, ...patch };
    if (next.overlap > next.chunkSize / 2) next.overlap = Math.floor(next.chunkSize / 2 / 16) * 16;
    settingsRef.current = next;
    if (!settingsProp) setInternalSettings(next);
    onSettingsChange?.(next);
    return next;
  };

  /* Sources */
  const [simSources, setSimSources] = useState<SimSource[]>(() => sampleSources);
  const [corpus, setCorpus] = useState<KnowledgeChunk[]>(() => sampleChunks);
  const [added, setAdded] = useState<Partial<Record<SourceKind, boolean>>>({});
  const sources: SimSource[] = sourcesProp ?? simSources;
  const chunks = useMemo(() => chunksProp ?? (simulate ? corpus : []), [chunksProp, simulate, corpus]);
  const anyWorking = simulate && simSources.some(source => source.status === "queued" || working(source.status));

  useEffect(() => {
    if (!anyWorking) return;
    let frame = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      setSimSources(list => advance(list, dt));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [anyWorking]);

  // A source becomes searchable once it has been indexed, and stays searchable while it re-indexes.
  const [ready, setReady] = useState<Set<string>>(() => new Set(sources.filter(source => source.status === "indexed").map(source => source.id)));
  const [announcement, setAnnouncement] = useState("");
  useEffect(() => {
    const fresh = sources.filter(source => source.status === "indexed" && !ready.has(source.id));
    const gone = [...ready].filter(id => !sources.some(source => source.id === id));
    if (!fresh.length && !gone.length) return;
    setReady(current => { const next = new Set(current); fresh.forEach(source => next.add(source.id)); gone.forEach(id => next.delete(id)); return next; });
    if (fresh.length) setAnnouncement(`${fresh.map(source => source.name).join(", ")} indexed and searchable.`);
  }, [sources, ready]);
  const statusAnnounced = useRef(new Map<string, IngestStatus>());
  useEffect(() => {
    for (const source of sources) {
      const before = statusAnnounced.current.get(source.id);
      if (before && before !== "failed" && source.status === "failed") setAnnouncement(`${source.name} failed: ${source.error ?? "ingestion failed"}.`);
      statusAnnounced.current.set(source.id, source.status);
    }
  }, [sources]);

  const readySources = sources.filter(source => ready.has(source.id));
  const readyChunks = readySources.reduce((sum, source) => sum + source.chunks, 0);
  const workingCount = sources.filter(source => source.status === "queued" || working(source.status)).length;
  const failedCount = sources.filter(source => source.status === "failed").length;
  const searchable = useMemo(() => chunks.filter(chunk => ready.has(chunk.sourceId)), [chunks, ready]);
  const version = ready.size * 1000 + searchable.length;
  const sourceById = useMemo(() => new Map(sources.map(source => [source.id, source])), [sources]);
  const modelLabel = (embeddingModels.find(model => model.value === settings.embeddingModel)?.label ?? settings.embeddingModel).split(",")[0];

  /* View */
  const [view, setView] = useState<"sources" | "retrieval">(defaultView);
  const [dragOver, setDragOver] = useState(false);

  function addSample(kind: Exclude<SourceKind, "file">) {
    onAddSource?.({ kind });
    setView("sources");
    if (!simulate) return;
    const sample = sampleAdditions[kind];
    const s = settingsRef.current;
    setSimSources(list => [{ ...sample.source, chunks: chunksFor(sample.source.tokens, s), status: "queued", progress: 0 }, ...list]);
    setCorpus(list => [...list, ...sample.chunks]);
    setAdded(current => ({ ...current, [kind]: true }));
    setAnnouncement(`Simulated: ${sample.source.name} added. Ingestion started.`);
  }

  function addFiles(files: File[]) {
    if (!files.length) return;
    setView("sources");
    files.forEach(file => onAddSource?.({ kind: "file", file }));
    if (!simulate) return;
    const s = settingsRef.current;
    const next: SimSource[] = files.map((file, index) => {
      const pages = Math.max(1, Math.round(file.size / 48_000));
      const tokens = pages * 1650;
      const ok = supported.test(file.name);
      return {
        id: `file-${Date.now()}-${index}`, name: file.name, kind: /\.pdf$/i.test(file.name) ? "pdf" : "file", pages, tokens, chunks: chunksFor(tokens, s),
        status: "queued", progress: 0, note: "Uploaded just now", retryable: ok,
        failAt: ok ? undefined : { step: "parse", at: .35, error: "Unsupported file type. Use PDF, DOCX, Markdown or TXT" },
      };
    });
    setSimSources(list => [...next, ...list]);
    setAnnouncement(`Simulated: ${plural(files.length, "file")} added. Files stay in this browser.`);
  }

  function retry(id: string) {
    onRetrySource?.(id);
    if (!simulate) return;
    setSimSources(list => list.map(source => source.id === id ? { ...source, status: source.failedStep ?? "parse", progress: source.failedStep === "embed" ? Math.min(.95, source.progress ?? 0) : 0, error: undefined, failedStep: undefined } : source));
    setAnnouncement(`Retrying ${sourceById.get(id)?.name ?? "source"}.`);
  }

  function remove(id: string) {
    onRemoveSource?.(id);
    if (!simulate) return;
    setSimSources(list => list.filter(source => source.id !== id));
    setAnnouncement(`${sourceById.get(id)?.name ?? "Source"} removed.`);
  }

  function reindex() {
    const s = settingsRef.current;
    setIndexedWith({ chunkSize: s.chunkSize, overlap: s.overlap, embeddingModel: s.embeddingModel });
    onReindex?.(s);
    if (!simulate) return;
    setSimSources(list => list.map(source => source.status === "indexed" ? { ...source, status: "queued", progress: 0, chunks: chunksFor(source.tokens, s) } : source));
    setView("sources");
    setAnnouncement("Simulated: re-indexing with the new settings. Search keeps using the current index until each source finishes.");
  }

  /* Retrieval */
  const [query, setQuery] = useState("");
  const [run, setRun] = useState<Run | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [reranking, setReranking] = useState(false);

  async function search(text: string, withSettings = settingsRef.current) {
    const q = text.trim();
    if (!q) return;
    const id = ++runId.current;
    setQuery(q);
    if (run?.query !== q) setOpen(null);
    setRun(current => ({ query: q, status: "searching", candidates: current?.query === q ? current.candidates : [], version }));
    const started = performance.now();
    try {
      let candidates: RetrievedChunk[];
      if (onQuery) candidates = await onQuery(q, withSettings);
      else {
        await new Promise(resolve => window.setTimeout(resolve, 360 + Math.random() * 280));
        candidates = searchLocal(q, searchable, withSettings, samplePresets);
      }
      if (id !== runId.current) return;
      const ms = Math.round(performance.now() - started);
      setRun({ query: q, status: "done", candidates, ms, version });
      const top = Math.min(withSettings.topK, candidates.length);
      setAnnouncement(top ? `${plural(top, "chunk")} retrieved in ${ms} milliseconds.` : "No chunks matched.");
    } catch (error) {
      if (id !== runId.current) return;
      setRun(current => ({ query: q, status: "error", candidates: current?.candidates ?? [], error: error instanceof Error ? error.message : "The retriever did not respond", version }));
      setAnnouncement("Search failed.");
    }
  }

  function clearQuery() {
    runId.current++;
    setQuery("");
    setRun(null);
    setOpen(null);
    queryInput.current?.focus();
  }

  function setRerank(on: boolean) {
    update({ rerank: on });
    if (!on || !run || run.status !== "done" || !run.candidates.length) { setReranking(false); return; }
    setReranking(true);
    later(() => { setReranking(false); if (settingsRef.current.rerank) setAnnouncement("Results reordered by the reranker."); }, reduced ? 120 : 420);
  }

  function setHybrid(on: boolean) {
    const next = update({ hybrid: on });
    if (run && run.status !== "searching") void search(run.query, next);
  }

  const candidates = useMemo(() => run?.candidates ?? [], [run]);
  const byVector = useMemo(() => [...candidates].sort((a, b) => b.similarity - a.similarity), [candidates]);
  const useRerank = settings.rerank && !reranking && candidates.some(item => item.relevance !== undefined);
  const ordered = useRerank ? [...byVector].sort((a, b) => (b.relevance ?? 0) - (a.relevance ?? 0)) : byVector;
  const vectorRank = new Map(byVector.map((item, index) => [item.id, index + 1]));
  const shown: ShownResult[] = ordered.slice(0, settings.topK).map((item, index) => ({ item, rank: index + 1, vectorRank: vectorRank.get(item.id) ?? index + 1, score: useRerank ? item.relevance ?? item.similarity : item.similarity }));
  const terms = useMemo(() => queryTerms(run?.query ?? ""), [run?.query]);
  const stale = run?.status === "done" && run.version !== version;

  const suggestionList = suggestionsProp
    ? suggestionsProp.map(text => ({ query: text, kind: "file" as SourceKind }))
    : [...sampleSuggestions, ...(Object.values(sampleAdditions).map(sample => ({ query: sample.suggestion, sourceId: sample.source.id })))]
      .filter(item => ready.has(item.sourceId))
      .map(item => ({ query: item.query, kind: sourceById.get(item.sourceId)?.kind ?? "file" }));

  /* Drag and drop anywhere on the card */
  const dragDepth = useRef(0);
  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
  const onDragEnter = (event: DragEvent) => { if (!hasFiles(event)) return; event.preventDefault(); dragDepth.current++; setDragOver(true); setView("sources"); };
  const onDragLeave = (event: DragEvent) => { if (!hasFiles(event)) return; dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragOver(false); };
  const onDragOver = (event: DragEvent) => { if (hasFiles(event)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; } };
  const onDrop = (event: DragEvent) => { if (!hasFiles(event)) return; event.preventDefault(); dragDepth.current = 0; setDragOver(false); addFiles(Array.from(event.dataTransfer.files)); };

  const settingsId = useId();
  const statusKey = !run ? "idle" : run.status === "searching" ? "searching" : run.status === "error" ? "error" : reranking ? "reranking" : stale ? "stale" : "done";
  const reindexCount = sources.filter(source => source.status === "indexed").length;

  const addItems = [
    { label: added.pdf ? "PDF added" : "PDF document", icon: <FileText size={16} strokeWidth={1.75} />, onSelect: () => addSample("pdf"), disabled: simulate && added.pdf },
    { label: added.notion ? "Notion page added" : "Notion page", icon: <NotionMark width={16} height={16} />, onSelect: () => addSample("notion"), disabled: simulate && added.notion },
    { label: added.drive ? "Drive doc added" : "Google Drive doc", icon: <GoogleDriveMark width={16} height={16} />, onSelect: () => addSample("drive"), disabled: simulate && added.drive },
    { label: added.web ? "Website added" : "Website crawl", icon: <Globe size={16} strokeWidth={1.75} />, onSelect: () => addSample("web"), disabled: simulate && added.web },
    { label: "Upload from computer", icon: <Upload size={16} strokeWidth={1.75} />, onSelect: () => fileInput.current?.click(), separatorBefore: true },
  ];

  return <section className={cx(styles.root, className)} aria-label={title} data-drag={dragOver || undefined} onDragEnter={onDragEnter} onDragLeave={onDragLeave} onDragOver={onDragOver} onDrop={onDrop}>
    <header className={styles.header}>
      <div className={styles.titleBlock}>
        <h2 className={styles.title}>{title}</h2>
        <p className={styles.summary}>
          <span>{plural(sources.length, "source")}</span><Dot />
          <span><Roll value={readyChunks} format={v => Math.round(v).toLocaleString("en-US")} reduced={reduced} /> chunks</span><Dot />
          <span className={styles.summaryModel}>{modelLabel}</span>
        </p>
      </div>
      <div className={styles.actions}>
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className={styles.iconButton} aria-label={dirty ? "Retrieval settings, re-index needed" : "Retrieval settings"}>
              <SlidersHorizontal aria-hidden="true" />
              {dirty && <span className={styles.badgeDot} aria-hidden="true" />}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className={styles.settings} aria-labelledby={settingsId}>
            <p id={settingsId} className={styles.settingsTitle}>Retrieval settings</p>
            <div className={styles.settingsGroup}>
              <Slider label="Chunk size" value={settings.chunkSize} min={128} max={2048} step={64} format={v => `${v} tokens`} onValueChange={value => update({ chunkSize: value })} />
              <Slider label="Overlap" value={settings.overlap} min={0} max={Math.max(16, Math.floor(settings.chunkSize / 2 / 16) * 16)} step={16} format={v => `${v} tokens`} onValueChange={value => update({ overlap: value })} />
              <Slider label="Top k" value={settings.topK} min={1} max={10} step={1} onValueChange={value => update({ topK: value })} />
            </div>
            <div className={styles.toggles}>
              <label className={styles.toggleRow}>
                <span className={styles.toggleText}><span>Hybrid search</span><span className={styles.toggleHint}>Blend keyword matches with vectors</span></span>
                <Switch checked={settings.hybrid} onCheckedChange={setHybrid} aria-label="Hybrid search" />
              </label>
              <label className={styles.toggleRow}>
                <span className={styles.toggleText}><span>Reranking</span><span className={styles.toggleHint}>Re-score the top 20 with a cross-encoder</span></span>
                <Switch checked={settings.rerank} onCheckedChange={setRerank} aria-label="Reranking" />
              </label>
            </div>
            <Select label="Embedding model" options={embeddingModels} value={settings.embeddingModel} onValueChange={value => update({ embeddingModel: value })} />
            <Collapse open={dirty} reduced={reduced}>
              <div className={styles.reindex}>
                <p>Chunking or the model changed. Re-index {plural(reindexCount, "source")} to apply it.</p>
                <button type="button" className={styles.accentButton} onClick={reindex}>Re-index</button>
              </div>
            </Collapse>
          </PopoverContent>
        </Popover>
        <DropdownMenu label="Add source" icon={<Plus size={16} strokeWidth={1.75} />} items={addItems} />
        <input ref={fileInput} type="file" multiple hidden accept=".pdf,.doc,.docx,.md,.markdown,.txt,.html" onChange={event => { addFiles(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
      </div>
    </header>

    <div className={styles.tabs}>
      <SegmentedControl label="View" value={view} onValueChange={value => setView(value as typeof view)} options={[
        { value: "sources", label: "Sources", accessory: <span className={styles.tabCount}>{sources.length}</span> },
        { value: "retrieval", label: "Test retrieval" },
      ]} />
      <span className={styles.tabStatus}>
        <Swap id={workingCount ? `w${workingCount}` : failedCount ? `f${failedCount}` : "ok"} reduced={reduced}>
          {workingCount ? <><span className={styles.spinner} aria-hidden="true" />{workingCount} indexing</>
            : failedCount ? <><CircleAlert className={styles.failIcon} aria-hidden="true" />{failedCount} failed</>
              : <><Check className={styles.okIcon} aria-hidden="true" />All indexed</>}
        </Swap>
      </span>
    </div>

    <div className={styles.body}>
      <AnimatePresence initial={false} mode="popLayout">
        {view === "sources" ? <motion.div key="sources" className={styles.panel} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: reduced ? { duration: 0 } : fadeIn }} exit={{ opacity: 0, transition: reduced ? { duration: 0 } : fadeOut }}>
          {sources.length > 0 && <div className={styles.columns} aria-hidden="true">
            <span>Source</span>
            <span className={styles.stepLabels}>{steps.map(step => <span key={step}>{stepNames[step]}</span>)}</span>
            <span />
          </div>}
          <Collapse open={dirty && reindexCount > 0} reduced={reduced}>
            <div className={styles.notice}>
              <span>Settings changed since the last index. Search uses the old chunks until you re-index.</span>
              <button type="button" className={styles.accentButton} onClick={reindex}>Re-index {reindexCount}</button>
            </div>
          </Collapse>
          <ul className={styles.sourceList}>
            <AnimatePresence initial={false}>
              {sources.map(source => <motion.li key={source.id} className={styles.sourceItem}
                initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                transition={reduced ? { duration: 0 } : { height: spring.smooth, opacity: { duration: duration.fast, ease: standard } }}>
                <div className={styles.sourceRow} data-status={source.status}>
                  <SourceMark kind={source.kind} className={styles.sourceMark} />
                  <div className={styles.sourceMain}>
                    <span className={styles.sourceName} title={source.name}>{source.name}<span className={styles.srOnly}>, {kindLabel[source.kind]}</span></span>
                    <Swap id={source.status} className={styles.sourceMeta} reduced={reduced}><SourceMeta source={source} /></Swap>
                  </div>
                  <Pipeline source={source} />
                  <span className={styles.sourceEnd}>
                    <Swap id={source.status === "failed" ? (source.retryable === false ? "remove" : "retry") : source.status === "indexed" ? "done" : source.status === "queued" ? "queued" : "work"} reduced={reduced}>
                      {source.status === "indexed" ? <Check className={styles.okIcon} aria-label="Indexed" />
                        : source.status === "queued" ? <Clock3 className={styles.mutedIcon} aria-label="Queued" />
                          : source.status === "failed" ? (source.retryable === false
                            ? <button type="button" className={styles.rowAction} onClick={() => remove(source.id)} aria-label={`Remove ${source.name}`}>Remove</button>
                            : <button type="button" className={styles.rowAction} onClick={() => retry(source.id)} aria-label={`Retry ${source.name}`}>Retry</button>)
                            : <span className={styles.percent}>{Math.round(((steps.indexOf(source.status as IngestStep) + Math.min(1, source.progress ?? 0)) / 4) * 100)}%</span>}
                    </Swap>
                  </span>
                </div>
              </motion.li>)}
            </AnimatePresence>
          </ul>
          <div className={styles.drop} data-over={dragOver || undefined} data-empty={sources.length === 0 || undefined}>
            <Upload className={styles.dropIcon} aria-hidden="true" />
            <span className={styles.dropText}>
              {sources.length === 0 ? <span className={styles.dropTitle}>No sources yet</span> : null}
              <span>{dragOver ? "Drop to add to this knowledge base" : <>Drop files here, or <button type="button" className={styles.link} onClick={() => fileInput.current?.click()}>browse</button></>}</span>
              <span className={styles.dropHint}>PDF, DOCX, Markdown or TXT{simulate ? ". Demo files stay in your browser" : ""}</span>
            </span>
          </div>
        </motion.div>
          : <motion.div key="retrieval" className={styles.panel} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: reduced ? { duration: 0 } : fadeIn }} exit={{ opacity: 0, transition: reduced ? { duration: 0 } : fadeOut }}>
            <form className={styles.query} role="search" onSubmit={(event: FormEvent) => { event.preventDefault(); void search(query); }}>
              <Search className={styles.queryIcon} aria-hidden="true" />
              <input ref={queryInput} className={styles.queryInput} value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Escape" && query) { event.preventDefault(); clearQuery(); } }}
                placeholder="Ask what a customer would ask" aria-label="Test query" enterKeyHint="search" autoComplete="off" spellCheck={false} />
              <span className={styles.clearSlot}>
                <AnimatePresence initial={false}>
                  {query && <motion.button key="clear" type="button" className={styles.clear} aria-label="Clear query" onClick={clearQuery}
                    initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fadeIn }} exit={{ opacity: 0, transition: fadeOut }}><X aria-hidden="true" /></motion.button>}
                </AnimatePresence>
              </span>
              <button type="submit" className={styles.accentButton} disabled={!query.trim() || readySources.length === 0}>Search</button>
            </form>

            <div className={styles.resultsBar}>
              <span className={styles.resultsStatus} aria-hidden="true">
                <Swap id={statusKey} reduced={reduced}>
                  {statusKey === "idle" ? <>{readyChunks.toLocaleString("en-US")} chunks from {plural(readySources.length, "source")}</>
                    : statusKey === "searching" ? <TextShimmer>{`Searching ${readyChunks.toLocaleString("en-US")} chunks`}</TextShimmer>
                      : statusKey === "reranking" ? <TextShimmer>{`Reranking ${plural(Math.min(20, candidates.length), "candidate")}`}</TextShimmer>
                        : statusKey === "error" ? <span className={styles.failText}><CircleAlert aria-hidden="true" />Search failed</span>
                          : statusKey === "stale" ? <>Index updated<Dot /><button type="button" className={styles.link} onClick={() => void search(run?.query ?? query)}>Run again</button></>
                            : <>{shown.length ? `Top ${shown.length} of ${candidates.length}` : "No matches"}<Dot /><span className={styles.tabular}>{run?.ms ?? 0} ms</span><Dot />{useRerank ? "by reranker" : "by similarity"}</>}
                </Swap>
              </span>
              <label className={styles.rerank}>
                <span>Rerank</span>
                <Switch checked={settings.rerank} onCheckedChange={setRerank} aria-label="Rerank results" />
              </label>
            </div>

            {readySources.length === 0 ? <div className={styles.empty}>
              <p className={styles.emptyTitle}>Nothing is indexed yet</p>
              <p className={styles.emptyText}>Sources become searchable as soon as they finish indexing.</p>
              <Button variant="secondary" size="sm" onClick={() => setView("sources")}>View sources</Button>
            </div>
              : !run ? <div className={styles.idle}>
                <p className={styles.idleText}>See which chunks a question pulls back, and how reranking changes the order.</p>
                <ul className={styles.suggestions}>
                  <AnimatePresence initial={false}>
                    {suggestionList.map(item => <motion.li key={item.query} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={reduced ? { duration: 0 } : { height: spring.smooth, opacity: { duration: duration.fast } }}>
                      <button type="button" className={styles.suggestion} onClick={() => void search(item.query)}>
                        <SourceMark kind={item.kind} className={styles.suggestionMark} />
                        <span className={styles.suggestionText}>{item.query}</span>
                        <CornerDownLeft className={styles.suggestionGo} aria-hidden="true" />
                      </button>
                    </motion.li>)}
                  </AnimatePresence>
                </ul>
              </div>
                : run.status === "error" ? <div className={styles.empty}>
                  <p className={styles.emptyTitle}>The retriever did not answer</p>
                  <p className={styles.emptyText}>{run.error}. Nothing was changed.</p>
                  <Button variant="secondary" size="sm" onClick={() => void search(run.query)}>Try again</Button>
                </div>
                  : run.status === "searching" && !candidates.length ? <ul className={styles.skeletons} aria-hidden="true">
                    {[0, 1, 2].map(index => <li key={index} className={styles.skeleton} style={{ animationDelay: `${index * 90}ms` }}><span /><span /><span /></li>)}
                  </ul>
                    : run.status === "done" && !shown.length ? <div className={styles.empty}>
                      <p className={styles.emptyTitle}>No chunks matched</p>
                      <p className={styles.emptyText}>{settings.hybrid ? "Try other words, or add a source that covers this." : "Try other words, or turn on hybrid search to match exact terms."}</p>
                    </div>
                      : <AnimatePresence mode="wait" initial={false}>
                        <motion.ul key={run.query} className={styles.results} data-busy={run.status === "searching" || reranking || undefined}
                          exit={{ opacity: 0, transition: reduced ? { duration: 0 } : fadeOut }}>
                          <AnimatePresence mode="popLayout">
                            {shown.map((result, index) => <ResultRow key={result.item.id} result={result} source={sourceById.get(result.item.sourceId)} open={open === result.item.id}
                              onToggle={() => setOpen(current => current === result.item.id ? null : result.item.id)} terms={terms} reranked={useRerank} kind={useRerank ? "relevance" : "similarity"}
                              settings={settings} reduced={reduced} enterDelay={useRerank ? .16 : Math.min(index * .02, .2)} />)}
                          </AnimatePresence>
                        </motion.ul>
                      </AnimatePresence>}
          </motion.div>}
      </AnimatePresence>
    </div>
    <p className={styles.srOnly} role="status" aria-live="polite">{announcement}</p>
  </section>;
}

export default KnowledgeBase;
