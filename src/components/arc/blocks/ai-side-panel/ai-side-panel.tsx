"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowUp, Check, CircleAlert, FileText, PanelRightClose, PenLine, RotateCcw, Square, TextSelect, X } from "lucide-react";
import { Button } from "../../button/button";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { Tooltip } from "../../tooltip/tooltip";
import { ClaudeMark } from "./ai-side-panel-marks";
import { PageView } from "./ai-side-panel-page";
import { StreamedText } from "./ai-side-panel-stream";
import { wordDiff } from "./ai-side-panel-diff";
import { blockLabel, createScriptedResponder, findBlock, sampleSuggestions, samplePage, wordCount } from "./ai-side-panel-sample";
import type { AppliedChange, PageBlock, PanelPage, PanelSelection, ProposedChange, RespondHook } from "./ai-side-panel-sample";
import styles from "./ai-side-panel.module.css";
import { motionTokens } from "../../lib/motion-tokens";

/**
 * An assistant docked beside a page that reads the page and edits it. Context chips show what it sees (the page, plus any text you
 * select and send over), answers stream in fast chunks, and edits arrive as a word diff with Apply and Discard. Applying sweeps a
 * soft tint across the changed part of the page while the new text crosses in, and an Undo pill puts it back. On narrow containers
 * the panel becomes a bottom sheet over the page. Answers in the preview are scripted; pass `respond` to call your model.
 */

export type { AppliedChange, PageBlock, PanelPage, PanelReply, PanelRequest, PanelSelection, ProposedChange, RespondHook } from "./ai-side-panel-sample";

export interface AiSidePanelProps {
  /** The page the assistant reads and edits. The panel keeps its own copy; a new object resets it. */
  page?: PanelPage;
  /** Answers a prompt with text (a string or an async iterable of deltas) and an optional proposed change. Defaults to the scripted demo. */
  respond?: RespondHook;
  /** Called after Apply with the change (including the block it replaced) and the page after it. */
  onApply?: (change: AppliedChange, page: PanelPage) => void;
  /** Called after Undo with the change that was reverted and the restored page. */
  onUndo?: (change: AppliedChange, page: PanelPage) => void;
  /** Whether the panel starts open. Defaults to true. */
  defaultOpen?: boolean;
  /** Suggestion chips for an empty thread; unused ones follow each answer. */
  suggestions?: string[];
  /** Name, model and mark in the panel header. */
  assistant?: { name?: string; model?: string; mark?: ReactNode };
  className?: string;
}

type ChangeState = "proposed" | "applied" | "discarded" | "undone";
interface Turn {
  id: string;
  prompt: string;
  selection?: PanelSelection;
  attempt: number;
  status: "thinking" | "streaming" | "done" | "stopped" | "error";
  text: string;
  final: boolean;
  error?: string;
  change?: ProposedChange;
  /** The block when the change was proposed, for the diff. */
  base?: PageBlock;
  changeState?: ChangeState;
}

const PANEL = 360;
const slide = { ...motionTokens.spring.smooth } as const;
const fade = { duration: motionTokens.duration.fast, ease: motionTokens.ease.standard } as const;
const out = { opacity: 0, transition: { duration: motionTokens.duration.instant } };
const noop = () => () => {};

function useReduced() {
  const prefers = useReducedMotion();
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  return Boolean(hydrated && prefers);
}

function Diff({ base, after }: { base: PageBlock; after: PageBlock }) {
  if (base.kind === "table" && after.kind === "table") {
    return <table className={styles.diffTable}>
      <thead><tr>{after.columns.map(column => <th key={column} scope="col">{base.columns.includes(column) ? column : <ins>{column}</ins>}</th>)}</tr></thead>
      <tbody>{after.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => {
        const column = after.columns[c], old = base.columns.includes(column) ? base.rows[r]?.[base.columns.indexOf(column)] : undefined;
        return <td key={c}>{old === undefined ? <ins>{cell}</ins> : old === cell ? cell : <><del>{old}</del> <ins>{cell}</ins></>}</td>;
      })}</tr>)}</tbody>
    </table>;
  }
  const ops = wordDiff(base.kind === "table" ? "" : base.text, after.kind === "table" ? "" : after.text);
  return <p className={styles.diffText}>{ops.map((op, index) => <span key={index}>{index ? " " : ""}{op.type === "del" ? <del>{op.text}</del> : op.type === "ins" ? <ins>{op.text}</ins> : op.text}</span>)}</p>;
}

function changeSummary(base: PageBlock, after: PageBlock) {
  if (base.kind === "table" && after.kind === "table") {
    const added = after.columns.filter(column => !base.columns.includes(column));
    return added.length ? `Adds ${added.join(", ")} column` : "Edits cells";
  }
  if (base.kind !== "table" && after.kind !== "table") return `${wordCount(after.text)} words, was ${wordCount(base.text)}`;
  return "Replaces block";
}

function ChangeCard({ turn, onApply, onDiscard, applyRef }: { turn: Turn; onApply: () => void; onDiscard: () => void; applyRef: (node: HTMLButtonElement | null) => void }) {
  const { base, change, changeState = "proposed" } = turn;
  if (!base || !change) return null;
  return <div className={styles.change} data-state={changeState}>
    <div className={styles.changeHead}>
      <PenLine size={14} aria-hidden="true" />
      <span className={styles.changeLabel}>{blockLabel(base)}</span>
      <span className={styles.changeMeta}>{changeSummary(base, change.after)}</span>
    </div>
    <div className={styles.changeBody}><Diff base={base} after={change.after} /></div>
    <div className={styles.changeFoot}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div key={changeState} className={styles.changeFootInner} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }} exit={out}>
          {changeState === "applied" ? <span className={styles.footStatus} data-tone="success"><Check size={14} aria-hidden="true" /> Applied to the page</span> : null}
          {changeState === "discarded" ? <span className={styles.footStatus}><X size={14} aria-hidden="true" /> Discarded</span> : null}
          {changeState === "undone" ? <span className={styles.footStatus}><RotateCcw size={13} aria-hidden="true" /> Undone</span> : null}
          {changeState === "proposed" || changeState === "undone" ? <span className={styles.footActions}>
            {changeState === "proposed" ? <Button type="button" variant="ghost" size="sm" className={styles.footButton} onClick={onDiscard}>Discard</Button> : null}
            <Button ref={applyRef} type="button" size="sm" className={`${styles.footButton} ${styles.applyButton}`} onClick={onApply}>Apply</Button>
          </span> : null}
        </motion.div>
      </AnimatePresence>
    </div>
  </div>;
}

export function AiSidePanel({
  page = samplePage,
  respond,
  onApply,
  onUndo,
  defaultOpen = true,
  suggestions = sampleSuggestions,
  assistant,
  className,
}: AiSidePanelProps) {
  const uid = useId();
  const reduced = useReduced();
  const name = assistant?.name ?? "Assistant";
  const model = assistant?.model ?? "Claude Sonnet 5.5";
  const mark = assistant?.mark ?? <ClaudeMark className={styles.mark} aria-hidden="true" title="" />;
  const [scripted] = useState(createScriptedResponder);
  const responder = respond ?? scripted;

  const [source, setSource] = useState(page);
  const [doc, setDoc] = useState(page);
  if (page !== source) { setSource(page); setDoc(page); }

  const rootRef = useRef<HTMLDivElement>(null);
  const pageScrollRef = useRef<HTMLDivElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const threadInnerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const reopenRef = useRef<HTMLButtonElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const applyRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const abortRef = useRef<AbortController | null>(null);
  const counter = useRef(0);
  const stick = useRef(true);

  const [open, setOpen] = useState(defaultOpen);
  const [sheet, setSheet] = useState(false);
  const [measured, setMeasured] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [selection, setSelection] = useState<PanelSelection | null>(null);
  const [flash, setFlash] = useState<{ blockId: string; n: number } | null>(null);
  const [undo, setUndo] = useState<{ turnId: string; change: AppliedChange; label: string } | null>(null);
  const [announcement, setAnnouncement] = useState("");

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => { setSheet(root.clientWidth < 640); setMeasured(true); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => { if (!flash) return; const id = window.setTimeout(() => setFlash(null), 1600); return () => window.clearTimeout(id); }, [flash]);

  // Follow the newest text unless the reader scrolled up. Small growth (a streamed line) snaps; a card appearing glides.
  useEffect(() => {
    const thread = threadRef.current, inner = threadInnerRef.current;
    if (!thread || !inner) return;
    const observer = new ResizeObserver(() => {
      if (!stick.current) return;
      const target = thread.scrollHeight - thread.clientHeight, delta = target - thread.scrollTop;
      if (delta <= 0) return;
      if (delta > 48 && !reduced) thread.scrollTo({ top: target, behavior: "smooth" }); else thread.scrollTop = target;
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, [reduced]);

  const patch = useCallback((id: string, update: (turn: Turn) => Turn) => setTurns(list => list.map(turn => turn.id === id ? update(turn) : turn)), []);
  const busy = turns.some(turn => turn.status === "thinking" || turn.status === "streaming");

  const run = useCallback(async (turnId: string, prompt: string, context: PanelSelection | undefined, snapshot: PanelPage) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAnnouncement(`${model} is reading the page`);
    try {
      const reply = await responder({ prompt, page: snapshot, selection: context, signal: controller.signal });
      if (controller.signal.aborted) return;
      const base = reply.change ? findBlock(snapshot, reply.change.blockId) : undefined;
      const change = base ? reply.change : undefined;
      if (typeof reply.text === "string") {
        const text = reply.text;
        patch(turnId, turn => ({ ...turn, status: "streaming", text, final: true, change, base, changeState: change ? "proposed" : undefined }));
      } else {
        patch(turnId, turn => ({ ...turn, status: "streaming", change, base, changeState: change ? "proposed" : undefined }));
        for await (const delta of reply.text) {
          if (controller.signal.aborted) return;
          patch(turnId, turn => ({ ...turn, text: turn.text + delta }));
        }
        patch(turnId, turn => ({ ...turn, final: true }));
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error ? error.message : "Something went wrong";
      patch(turnId, turn => ({ ...turn, status: "error", error: message }));
      setAnnouncement(`${model} did not respond. ${message}. Retry is available.`);
    }
  }, [model, patch, responder]);

  const ask = (prompt: string) => {
    const text = prompt.trim();
    if (!text || busy) return;
    const id = `${uid}-t${++counter.current}`;
    const context = selection ?? undefined;
    setTurns(list => [...list, { id, prompt: text, selection: context, attempt: 0, status: "thinking", text: "", final: false }]);
    setDraft("");
    stick.current = true;
    void run(id, text, context, doc);
  };

  const settle = useCallback((turn: Turn) => {
    patch(turn.id, current => current.status === "streaming" ? { ...current, status: "done" } : current);
    setAnnouncement(turn.change && turn.base ? `Answer ready with a proposed change to ${blockLabel(turn.base)}` : "Answer ready");
  }, [patch]);

  const stop = () => {
    abortRef.current?.abort();
    setTurns(list => list.map(turn => turn.status === "thinking" || turn.status === "streaming" ? { ...turn, status: "stopped", change: undefined, changeState: undefined } : turn));
    setAnnouncement("Stopped");
  };

  const retry = (turn: Turn) => {
    patch(turn.id, current => ({ ...current, status: "thinking", attempt: current.attempt + 1, error: undefined, text: "", final: false }));
    stick.current = true;
    void run(turn.id, turn.prompt, turn.selection, doc);
  };

  const reveal = (blockId: string) => requestAnimationFrame(() => {
    const scroller = pageScrollRef.current, target = scroller?.querySelector<HTMLElement>(`[data-block="${blockId}"]`);
    if (!scroller || !target) return;
    const box = target.getBoundingClientRect(), view = scroller.getBoundingClientRect();
    const bottom = sheet ? view.top + view.height * .3 : view.bottom;
    if (box.top < view.top + 12 || box.bottom > bottom - 12) scroller.scrollBy({ top: box.top - view.top - 24, behavior: reduced ? "auto" : "smooth" });
  });

  const apply = (turn: Turn) => {
    if (!turn.change) return;
    const before = findBlock(doc, turn.change.blockId);
    if (!before) { setAnnouncement("That part of the page no longer exists"); return; }
    const applied: AppliedChange = { ...turn.change, before };
    const next = { ...doc, blocks: doc.blocks.map(block => block.id === applied.blockId ? applied.after : block) };
    setDoc(next);
    patch(turn.id, current => ({ ...current, changeState: "applied" }));
    setFlash(current => ({ blockId: applied.blockId, n: (current?.n ?? 0) + 1 }));
    const label = `${blockLabel(before)} updated`;
    setUndo({ turnId: turn.id, change: applied, label });
    setAnnouncement(`Applied. ${label}. Undo is available.`);
    reveal(applied.blockId);
    requestAnimationFrame(() => undoRef.current?.focus({ preventScroll: true }));
    onApply?.(applied, next);
  };

  const revert = () => {
    if (!undo) return;
    const { change, turnId } = undo;
    const next = { ...doc, blocks: doc.blocks.map(block => block.id === change.blockId ? change.before : block) };
    setDoc(next);
    patch(turnId, current => ({ ...current, changeState: "undone" }));
    setFlash(current => ({ blockId: change.blockId, n: (current?.n ?? 0) + 1 }));
    setUndo(null);
    setAnnouncement(`Undone. ${blockLabel(change.before)} restored.`);
    reveal(change.blockId);
    requestAnimationFrame(() => applyRefs.current[turnId]?.focus({ preventScroll: true }));
    onUndo?.(change, next);
  };

  const discard = (turn: Turn) => {
    patch(turn.id, current => ({ ...current, changeState: "discarded" }));
    setAnnouncement("Change discarded");
    inputRef.current?.focus({ preventScroll: true });
  };

  const setPanel = (next: boolean) => {
    const hadFocus = rootRef.current?.querySelector("aside")?.contains(document.activeElement);
    setOpen(next);
    if (next) requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    else if (hadFocus) requestAnimationFrame(() => reopenRef.current?.focus({ preventScroll: true }));
  };

  const addSelection = (next: PanelSelection) => {
    setSelection(next);
    setAnnouncement(`Added selection from ${next.label} as context`);
    setPanel(true);
  };

  const last = turns[turns.length - 1];
  const asked = new Set(turns.map(turn => turn.prompt));
  const followUps = last && (last.status === "done" || last.status === "stopped") ? suggestions.filter(item => !asked.has(item)) : [];
  const transition = measured && !reduced ? slide : { duration: 0 };
  const panelId = `${uid}-panel`;

  const panel = <aside id={panelId} className={styles.panel} aria-label={name} data-sheet={sheet || undefined} onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); setPanel(false); } }}>
    <header className={styles.head}>
      <div className={styles.titleRow}>
        <span className={styles.identity}>{mark}<span className={styles.name}>{name}</span><span className={styles.model}>{model}</span></span>
        <Tooltip content="Close">
          <button type="button" className={styles.iconButton} aria-label={`Close ${name.toLowerCase()}`} aria-controls={panelId} aria-expanded={open} onClick={() => setPanel(false)}>
            {sheet ? <X size={16} aria-hidden="true" /> : <PanelRightClose size={16} aria-hidden="true" />}
          </button>
        </Tooltip>
      </div>
      <ul className={styles.chips} aria-label="Context">
        <li className={styles.chip}><FileText size={13} aria-hidden="true" /><span>This page</span></li>
        <AnimatePresence initial={false}>
          {selection ? <motion.li key={`${selection.blockId}-${selection.text}`} className={styles.chip} data-selection="" title={selection.text} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }} exit={out}>
            <TextSelect size={13} aria-hidden="true" /><span className={styles.chipText}>Selection: {selection.label}</span>
            <button type="button" className={styles.chipRemove} aria-label={`Remove selection from ${selection.label}`} onClick={() => { setSelection(null); setAnnouncement("Selection removed"); inputRef.current?.focus({ preventScroll: true }); }}><X size={12} aria-hidden="true" /></button>
          </motion.li> : null}
        </AnimatePresence>
      </ul>
    </header>

    <div
      ref={threadRef}
      className={styles.thread}
      onWheel={event => { if (event.deltaY < 0) stick.current = false; }}
      onTouchMove={() => { stick.current = false; }}
      onScroll={event => { const el = event.currentTarget; if (el.scrollHeight - el.scrollTop - el.clientHeight < 24) stick.current = true; }}
    >
      <div ref={threadInnerRef} className={styles.threadInner}>
        <AnimatePresence initial={false} mode="popLayout">
          {!turns.length ? <motion.div key="empty" className={styles.empty} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }} exit={out}>
            <p className={styles.emptyTitle}>Ask about {doc.title}</p>
            <p className={styles.emptyText}>{name} reads this page and proposes edits. Nothing changes until you apply it.{respond ? "" : " Answers in this preview are simulated."}</p>
            <div className={styles.suggestions}>
              {suggestions.map(item => <button key={item} type="button" className={styles.suggestion} onClick={() => ask(item)}>{item}</button>)}
            </div>
          </motion.div> : <motion.ol key="turns" className={styles.turns} aria-label="Conversation" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }}>
            {turns.map(turn => <li key={turn.id} className={styles.turn}>
              <motion.div className={styles.ask} initial={{ opacity: 0, y: reduced ? 0 : 3 }} animate={{ opacity: 1, y: 0, transition: fade }}>
                {turn.selection ? <span className={styles.askContext}><TextSelect size={12} aria-hidden="true" /> Selection: {turn.selection.label}</span> : null}
                <p className={styles.askBubble}>{turn.prompt}</p>
              </motion.div>
              <div className={styles.answer}>
                {turn.status === "thinking" ? <TextShimmer className={styles.thinking}>Reading the page</TextShimmer> : null}
                {turn.status === "error" ? <div className={styles.error}>
                  <CircleAlert size={16} className={styles.errorIcon} aria-hidden="true" />
                  <span className={styles.errorText}><span>{model} did not respond</span><span className={styles.errorDetail}>{turn.error}</span></span>
                  <Button type="button" variant="secondary" size="sm" className={styles.footButton} onClick={() => retry(turn)}><RotateCcw size={13} aria-hidden="true" /> Retry</Button>
                </div> : null}
                {turn.status === "streaming" || turn.status === "done" || (turn.status === "stopped" && turn.text) ? <div className={styles.answerText}>
                  <StreamedText key={turn.attempt} text={turn.text} final={turn.final} frozen={turn.status === "stopped"} onDone={() => settle(turn)} />
                </div> : null}
                {turn.status === "stopped" ? <span className={styles.stopped}><Square size={10} fill="currentColor" aria-hidden="true" /> Stopped</span> : null}
                {turn.status === "done" && turn.change ? <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }}>
                  <ChangeCard turn={turn} onApply={() => apply(turn)} onDiscard={() => discard(turn)} applyRef={node => { applyRefs.current[turn.id] = node; }} />
                </motion.div> : null}
              </div>
            </li>)}
            {followUps.length ? <motion.li key={`follow-${turns.length}`} className={styles.suggestions} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }}>
              {followUps.map(item => <button key={item} type="button" className={styles.suggestion} onClick={() => ask(item)}>{item}</button>)}
            </motion.li> : null}
          </motion.ol>}
        </AnimatePresence>
      </div>
    </div>

    <div className={styles.composerArea}>
      <div className={styles.pillSlot}>
        <AnimatePresence>
          {undo ? <motion.button
            ref={undoRef}
            key={undo.turnId}
            type="button"
            className={styles.undoPill}
            aria-label={`Undo: ${undo.label}`}
            initial={{ opacity: 0, y: reduced ? 0 : 4 }}
            animate={{ opacity: 1, y: 0, transition: { duration: motionTokens.duration.standard, ease: motionTokens.ease.standard } }}
            exit={out}
            onClick={revert}
          >
            <span className={styles.pillLabel}>{undo.label}</span><span className={styles.pillRule} aria-hidden="true" /><RotateCcw size={13} aria-hidden="true" /> Undo
          </motion.button> : null}
        </AnimatePresence>
      </div>
      <form className={styles.composer} onSubmit={event => { event.preventDefault(); ask(draft); }}>
        <input
          ref={inputRef}
          className={styles.input}
          value={draft}
          placeholder={selection ? `Ask about the ${selection.label.toLowerCase()}` : "Ask about this page"}
          aria-label={`Message ${name.toLowerCase()}`}
          onChange={event => setDraft(event.target.value)}
        />
        {busy ? <button type="button" className={styles.send} aria-label="Stop answering" onClick={stop}><Square size={11} fill="currentColor" aria-hidden="true" /></button>
          : <button type="submit" className={styles.send} aria-label="Send" disabled={!draft.trim()}><ArrowUp size={16} aria-hidden="true" /></button>}
      </form>
    </div>
  </aside>;

  return <div ref={rootRef} className={[styles.root, className].filter(Boolean).join(" ")} data-sheet={sheet || undefined}>
    <div className={styles.pageCol} inert={sheet && open ? true : undefined}>
      <div ref={pageScrollRef} className={styles.pageScroll}>
        <PageView page={doc} flash={flash} contextBlockId={selection?.blockId} reduced={reduced} onAskSelection={addSelection} />
      </div>
      <button
        ref={reopenRef}
        type="button"
        className={styles.reopen}
        data-hidden={open || undefined}
        inert={open ? true : undefined}
        aria-controls={panelId}
        aria-expanded={open}
        onClick={() => setPanel(true)}
      >
        <ClaudeMark className={styles.mark} aria-hidden="true" title="" /> {name}
      </button>
    </div>

    {sheet ? <>
      <motion.div className={styles.scrim} aria-hidden="true" initial={false} animate={{ opacity: open ? 1 : 0 }} transition={{ duration: reduced ? 0 : motionTokens.duration.standard }} style={{ pointerEvents: open ? "auto" : "none" }} onClick={() => setPanel(false)} />
      <motion.div key="sheet" className={styles.sheet} initial={false} animate={{ y: open ? 0 : "104%" }} transition={transition} inert={open ? undefined : true}>{panel}</motion.div>
    </> : <motion.div key="dock" className={styles.dock} initial={false} animate={{ width: open ? PANEL : 0 }} transition={transition} inert={open ? undefined : true}>
      <div className={styles.dockInner} style={{ width: PANEL }}>{panel}</div>
    </motion.div>}

    <p className={styles.srOnly} role="status" aria-live="polite">{announcement}</p>
  </div>;
}

export default AiSidePanel;
