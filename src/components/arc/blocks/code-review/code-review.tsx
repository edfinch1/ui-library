"use client";

import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import Image from "next/image";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, type AnimationPlaybackControls, type Transition, type Variants } from "motion/react";
import { Check, ChevronRight, CircleCheck, FileCode2, FileText, MessageSquare, Plus } from "lucide-react";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import { Button } from "../../button/button";
import { motionTokens } from "../../lib/motion-tokens";
import { FILES, PULL, THREADS, VIEWER, type DiffLine, type Language, type Person, type PullRequest, type ReviewComment, type ReviewFile, type ReviewThread } from "./code-review-data";
import styles from "./code-review.module.css";

const { spring, duration, ease } = motionTokens;
const enterEase = [...ease.enter] as [number, number, number, number];
const standardEase = [...ease.standard] as [number, number, number, number];
const INSTANT: Transition = { duration: 0 };

export type ReviewEvent = "comment" | "approve" | "request_changes";
export type SubmittedReview = { event: ReviewEvent; body: string; comments: ReviewThread[] };

export type CodeReviewProps = {
  pull?: PullRequest;
  /** Changed files, shown as tabs in this order. */
  files?: ReviewFile[];
  threads?: ReviewThread[];
  /** The person reviewing; new comments are written as them. */
  viewer?: Person;
  /** The file shown first. Defaults to the first file with an open conversation. */
  defaultFileId?: string;
  /** Called when a comment is added to a line. The thread stays pending until the review is submitted. */
  onComment?: (thread: ReviewThread) => void;
  onReply?: (threadId: string, comment: ReviewComment) => void;
  onResolve?: (threadId: string, resolved: boolean) => void;
  /** Called with the thread and the file's new lines after a suggestion is applied. */
  onApplySuggestion?: (thread: ReviewThread, lines: DiffLine[]) => void;
  onViewedChange?: (fileId: string, viewed: boolean) => void;
  /** Sends the approval with the pending comments. While a returned promise is pending the button shows progress. */
  onSubmitReview?: (review: SubmittedReview) => void | Promise<void>;
  className?: string;
};

type Numbered = DiffLine & { old?: number; new?: number };
type Draft = { fileId: string; lineId: string };
type Motion = ReturnType<typeof useMotionPrefs>;

/* ---------- Diff helpers ---------- */

/** Numbers each line from its hunk start, so a rewritten line renumbers everything after it. */
function numberLines(lines: DiffLine[]): Numbered[] {
  let oldN = 0, newN = 0;
  return lines.map(line => {
    if (line.kind === "hunk") { oldN = line.oldStart ?? 0; newN = line.newStart ?? 0; return line; }
    if (line.kind === "ctx") return { ...line, old: oldN++, new: newN++ };
    if (line.kind === "add") return { ...line, new: newN++ };
    return { ...line, old: oldN++ };
  });
}

function hunkHeader(lines: Numbered[], at: number) {
  const head = lines[at];
  let oldCount = 0, newCount = 0;
  for (let i = at + 1; i < lines.length && lines[i].kind !== "hunk"; i++) {
    if (lines[i].kind !== "add") oldCount++;
    if (lines[i].kind !== "del") newCount++;
  }
  return `@@ −${head.oldStart},${oldCount} +${head.newStart},${newCount} @@`;
}

const stats = (lines: DiffLine[]) => lines.reduce((acc, line) => {
  if (line.kind === "add") acc.add++;
  else if (line.kind === "del") acc.del++;
  return acc;
}, { add: 0, del: 0 });

const lineLabel = (line: Numbered) => line.kind === "del" ? `Deleted line ${line.old}` : `Line ${line.new}`;
const kindWord = (line: Numbered) => line.kind === "add" ? "added " : line.kind === "del" ? "deleted " : "";
/** The comment box's slot key; the thread it becomes takes the same key, so the band morphs instead of closing and reopening. */
const draftKey = (lineId: string, threads: ReviewThread[]) => `draft-${lineId}-${threads.filter(thread => thread.anchorId === lineId).length}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Rewrites the lines a suggestion covers: added lines are replaced, unchanged lines become deletions, and the new lines follow. */
function applySuggestion(lines: DiffLine[], thread: ReviewThread): { lines: DiffLine[]; anchorId: string; freshIds: string[] } {
  const suggestion = thread.suggestion!;
  const covered = new Set(suggestion.lineIds);
  const lastId = [...lines].reverse().find(line => covered.has(line.id))?.id;
  const freshIds = suggestion.after.map((_, i) => `${thread.id}-s${i}`);
  const next: DiffLine[] = [];
  for (const line of lines) {
    if (covered.has(line.id)) {
      if (line.kind === "ctx") next.push({ ...line, kind: "del" });
      else if (line.kind === "del") next.push(line);
      if (line.id === lastId) suggestion.after.forEach((text, i) => next.push({ id: freshIds[i], kind: "add", text }));
    } else next.push(line);
  }
  return { lines: next, anchorId: freshIds[freshIds.length - 1] ?? thread.anchorId, freshIds };
}

/* ---------- Syntax tint ---------- */

const KEYWORD = /^(?:as|async|await|const|describe|else|export|expect|false|from|function|if|import|it|let|new|null|return|true|type|undefined)$/;
const TYPE = /^(?:Endpoint|WebhookEvent|Math|AbortSignal|JSON|number|string|boolean|Promise)$/;
const TOKEN = /\/\/.*|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\b\d[\d_]*(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*\b/g;

function tint(text: string, language: Language): ReactNode {
  if (language === "md") {
    if (/^#{1,6} /.test(text)) return <span className={styles.tokHeading}>{text}</span>;
    return text.split(/(`[^`]+`)/).map((part, i) => part.startsWith("`") ? <span key={i} className={styles.tokString}>{part}</span> : part);
  }
  if (/^\s*(?:\/\*\*|\*\/|\* |\*$)/.test(text)) return <span className={styles.tokComment}>{text}</span>;
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(TOKEN)) {
    const value = match[0], at = match.index ?? 0;
    if (cursor < at) parts.push(text.slice(cursor, at));
    const after = text.slice(at + value.length);
    const kind = value.startsWith("//") ? "tokComment" : value[0] === "\"" || value[0] === "`" ? "tokString" : /^\d/.test(value) ? "tokNumber"
      : KEYWORD.test(value) ? "tokKeyword" : TYPE.test(value) ? "tokType" : /^\s*\(/.test(after) ? "tokFunction" : /^\s*:(?!:)/.test(after) && /[{,]\s*$/.test(text.slice(0, at)) ? "tokProperty" : null;
    parts.push(kind ? <span key={at} className={styles[kind]}>{value}</span> : value);
    cursor = at + value.length;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts;
}

/* ---------- Motion ---------- */

function useMotionPrefs() {
  const reduce = !!useReducedMotion();
  return useMemo(() => ({
    reduce,
    smooth: reduce ? INSTANT : spring.smooth as Transition,
    snappy: reduce ? INSTANT : spring.snappy as Transition,
    morph: reduce ? INSTANT : spring.morph as Transition,
    fadeIn: reduce ? INSTANT : { duration: duration.standard, ease: enterEase } as Transition,
    fadeOut: reduce ? INSTANT : { duration: duration.instant, ease: standardEase } as Transition,
  }), [reduce]);
}

/** Opens and closes in the flow, height and opacity together, so whatever sits below slides instead of jumping. */
function Band({ children, className, motion: m }: { children: ReactNode; className?: string; motion: Motion }) {
  return <motion.div className={`${styles.band} ${className ?? ""}`}
    initial={{ height: 0, opacity: 0 }}
    animate={{ height: "auto", opacity: 1, transition: { height: m.smooth, opacity: m.fadeIn } }}
    exit={{ height: 0, opacity: 0, transition: { height: m.smooth, opacity: m.fadeOut } }}>
    {children}
  </motion.div>;
}

/**
 * Holds one of two views and springs its height only when `switchKey` changes. The outgoing view pops out of flow and fades
 * while the incoming one is measured, so the height runs once from the old size to the new one. Between switches the height
 * is auto, so nested bands animate on their own instead of chasing each other.
 */
function SwitchHeight({ switchKey, children, className, motion: m }: { switchKey: string; children: ReactNode; className?: string; motion: Motion }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const height = useMotionValue<number | "auto">("auto");
  const last = useRef(0);
  const shownKey = useRef(switchKey);
  const controls = useRef<AnimationPlaybackControls | null>(null);
  const transition = useRef(m.smooth);
  useEffect(() => { transition.current = m.smooth; }, [m.smooth]);

  useEffect(() => {
    const el = outer.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    last.current = el.offsetHeight;
    const observer = new ResizeObserver(() => { if (height.get() === "auto") last.current = el.offsetHeight; });
    observer.observe(el);
    return () => { observer.disconnect(); controls.current?.stop(); };
  }, [height]);

  useLayoutEffect(() => {
    if (shownKey.current === switchKey) return;
    shownKey.current = switchKey;
    const el = inner.current;
    if (!el) return;
    const current = height.get();
    const from = typeof current === "number" ? current : last.current;
    const to = el.offsetHeight;
    controls.current?.stop();
    if (!from || Math.abs(from - to) < 1 || transition.current === INSTANT) { height.jump("auto"); return; }
    height.jump(from);
    controls.current = animate(height, to, { ...transition.current, onComplete: () => { height.jump("auto"); last.current = outer.current?.offsetHeight ?? to; } });
  }, [switchKey, height]);

  return <motion.div ref={outer} className={styles.switch} style={{ height }}>
    <div ref={inner} className={className}>{children}</div>
  </motion.div>;
}

/* ---------- Small parts ---------- */

function Avatar({ person, size = 24 }: { person: Person; size?: number }) {
  return <Image className={styles.avatar} src={person.src} alt="" width={size} height={size} loading="eager" style={{ width: size, height: size }} />;
}

/** A checkbox whose tick draws itself. */
function ViewedBox({ checked, onChange, label, motion: m }: { checked: boolean; onChange: () => void; label: string; motion: Motion }) {
  return <button type="button" role="checkbox" aria-checked={checked} className={styles.viewed} onClick={onChange} aria-label={label}>
    <span className={styles.box} data-on={checked || undefined} aria-hidden="true">
      <svg viewBox="0 0 16 16" width="12" height="12"><motion.path d="M3.5 8.4 6.6 11.3 12.5 4.9" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
        initial={false} animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }} transition={m.reduce ? INSTANT : { pathLength: spring.snappy, opacity: { duration: duration.instant } }} /></svg>
    </span>
    <span className={styles.viewedText}>Viewed</span>
  </button>;
}

function SuggestionPreview({ before, after, language }: { before: string[]; after: string[]; language: Language }) {
  return <div className={styles.suggestion}>
    <p className={styles.suggestionHead}>Suggested change</p>
    <pre className={styles.suggestionCode}>
      {before.map((text, i) => <span key={`b${i}`} className={styles.sLine} data-kind="del"><span className={styles.sSign} aria-hidden="true">−</span><span className={styles.srOnly}>Remove: </span>{tint(text, language)}{"\n"}</span>)}
      {after.map((text, i) => <span key={`a${i}`} className={styles.sLine} data-kind="add"><span className={styles.sSign} aria-hidden="true">+</span><span className={styles.srOnly}>Add: </span>{tint(text, language)}{"\n"}</span>)}
    </pre>
  </div>;
}

/** A text box with Cancel and a primary action. Cmd or Ctrl + Enter posts, Escape cancels. */
function Reply({ viewer, label, action, onCancel, onSubmit, children }: {
  viewer: Person; label: string; action: string; onCancel: () => void; onSubmit: (body: string) => void; children?: ReactNode;
}) {
  const [body, setBody] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { field.current?.focus({ preventScroll: true }); }, []);
  const submit = () => { if (body.trim()) onSubmit(body.trim()); };
  return <div className={styles.reply}>
    <Avatar person={viewer} />
    <div className={styles.replyMain}>
      <textarea ref={field} className={styles.textarea} rows={2} value={body} aria-label={label} placeholder="Leave a comment"
        onChange={event => setBody(event.target.value)}
        onKeyDown={event => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); submit(); }
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); }
        }} />
      {children}
      <div className={styles.actions}>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
        <Button type="button" size="sm" className={styles.accent} disabled={!body.trim()} onClick={submit}>{action}</Button>
      </div>
    </div>
  </div>;
}

/* ---------- Threads ---------- */

type ThreadProps = {
  thread: ReviewThread; language: Language; viewer: Person; motion: Motion;
  onResolve: (id: string, resolved: boolean) => void; onApply: (id: string) => void; onReply: (id: string, body: string) => void;
};

const ThreadBand = memo(function ThreadBand({ thread, language, viewer, motion: m, onResolve, onApply, onReply }: ThreadProps) {
  const [peek, setPeek] = useState(false);
  const [replying, setReplying] = useState(false);
  const [seenResolved, setSeenResolved] = useState(thread.resolved);
  if (seenResolved !== thread.resolved) { setSeenResolved(thread.resolved); setPeek(false); setReplying(false); }
  const folded = thread.resolved && !peek;
  const foldedRef = useRef<HTMLButtonElement>(null);
  const first = thread.comments[0];
  const faces = [...new Map(thread.comments.map(comment => [comment.author.id, comment.author])).values()].slice(0, 3);
  // The outgoing view fades slowly enough that the band folds over it instead of collapsing around empty space.
  const swap = { initial: { opacity: 0 }, animate: { opacity: 1, transition: m.fadeIn }, exit: { opacity: 0, transition: m.reduce ? INSTANT : { duration: duration.standard, ease: standardEase } } };

  // When the button that had focus folds away, focus lands on the folded summary instead of the page.
  const wasFolded = useRef(folded);
  useEffect(() => {
    if (folded && !wasFolded.current && document.activeElement === document.body) foldedRef.current?.focus({ preventScroll: true });
    wasFolded.current = folded;
  }, [folded]);

  return <div className={styles.thread} data-resolved={thread.resolved || undefined}>
    <SwitchHeight switchKey={folded ? "folded" : "open"} motion={m}>
      <AnimatePresence mode="popLayout" initial={false}>
        {folded ? <motion.button key="folded" ref={foldedRef} type="button" className={styles.folded} aria-expanded={false} onClick={() => setPeek(true)} {...swap}>
          <CircleCheck size={16} strokeWidth={1.75} aria-hidden="true" className={styles.foldedIcon} />
          <span className={styles.foldedText}>{thread.applied ? "Suggestion applied" : "Resolved"}<span className={styles.muted}> · {thread.label} · {first.author.name}</span></span>
          <span className={styles.faces} aria-hidden="true">{faces.map(person => <Avatar key={person.id} person={person} size={20} />)}</span>
          <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" className={styles.muted} />
        </motion.button> : <motion.div key="open" className={styles.threadOpen} {...swap}>
          <div className={styles.threadHead}>
            <span className={styles.threadLabel}>{thread.label}</span>
            {thread.pending ? <span className={styles.pendingTag}>Pending</span> : null}
            {thread.resolved ? <button type="button" className={styles.linkButton} aria-expanded onClick={() => setPeek(false)}>Hide</button> : null}
          </div>
          <ol className={styles.comments}>
            <AnimatePresence initial={false}>
              {thread.comments.map(comment => <motion.li key={comment.id} className={styles.commentItem}
                initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1, transition: { height: m.smooth, opacity: m.fadeIn } }}>
                <div className={styles.comment}>
                  <Avatar person={comment.author} />
                  <div className={styles.commentMain}>
                    <p className={styles.commentMeta}><span className={styles.author}>{comment.author.name}</span><span className={styles.muted}>{comment.time}</span></p>
                    <p className={styles.commentText}>{comment.body}</p>
                  </div>
                </div>
              </motion.li>)}
            </AnimatePresence>
          </ol>
          {thread.suggestion ? <SuggestionPreview before={thread.suggestion.before} after={thread.suggestion.after} language={language} /> : null}
          <SwitchHeight switchKey={replying ? "reply" : "actions"} motion={m}>
            <AnimatePresence mode="popLayout" initial={false}>
              {replying ? <motion.div key="reply" {...swap}>
                <Reply viewer={viewer} label={`Reply to ${thread.label}`} action="Reply" onCancel={() => setReplying(false)} onSubmit={body => { onReply(thread.id, body); setReplying(false); }} />
              </motion.div> : <motion.div key="actions" className={styles.threadActions} {...swap}>
                {thread.suggestion ? <Button type="button" size="sm" className={styles.accent} data-applied={thread.applied || undefined} aria-disabled={thread.applied || undefined}
                  onClick={thread.applied ? undefined : () => onApply(thread.id)}>{thread.applied ? <><Check size={16} strokeWidth={2} aria-hidden="true" />Applied</> : "Apply suggestion"}</Button> : null}
                <Button type="button" variant="ghost" size="sm" onClick={() => setReplying(true)}>Reply</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => onResolve(thread.id, !thread.resolved)}>{thread.resolved ? "Reopen" : "Resolve"}</Button>
              </motion.div>}
            </AnimatePresence>
          </SwitchHeight>
        </motion.div>}
      </AnimatePresence>
    </SwitchHeight>
  </div>;
});

function Composer({ line, label, viewer, motion: m, onCancel, onSubmit }: {
  line: Numbered; label: string; viewer: Person; motion: Motion; onCancel: () => void; onSubmit: (body: string, after?: string[]) => void;
}) {
  const [suggest, setSuggest] = useState(false);
  const [code, setCode] = useState(line.text);
  const canSuggest = line.kind !== "del";
  return <div className={styles.thread}>
    <div className={styles.threadOpen}>
      <div className={styles.threadHead}><span className={styles.threadLabel}>{label}</span></div>
      <Reply viewer={viewer} label={`Comment on ${label.toLowerCase()}`} action="Comment" onCancel={onCancel}
        onSubmit={body => onSubmit(body, suggest && code !== line.text ? code.split("\n") : undefined)}>
        <AnimatePresence initial={false}>
          {suggest ? <Band key="code" motion={m}>
            <label className={styles.codeField}>
              <span className={styles.codeFieldLabel}>Suggested change</span>
              <textarea className={`${styles.textarea} ${styles.codeInput}`} rows={Math.max(1, code.split("\n").length)} value={code} spellCheck={false} onChange={event => setCode(event.target.value)} />
            </label>
          </Band> : null}
        </AnimatePresence>
        {canSuggest ? <button type="button" className={styles.suggestToggle} aria-pressed={suggest} onClick={() => setSuggest(value => !value)}>
          <span className={styles.box} data-on={suggest || undefined} aria-hidden="true">{suggest ? <Check size={11} strokeWidth={2.25} /> : null}</span>
          Suggest a change
        </button> : null}
      </Reply>
    </div>
  </div>;
}

/* ---------- Diff rows ---------- */

type RowProps = {
  line: Numbered; language: Language; fileId: string; motion: Motion; focusable: boolean; active: boolean; fresh: boolean;
  onComment: (fileId: string, lineId: string) => void; onKey: (event: ReactKeyboardEvent<HTMLButtonElement>, lineId: string) => void;
};

const Row = memo(function Row({ line, language, fileId, motion: m, focusable, active, fresh, onComment, onKey }: RowProps) {
  return <motion.div className={styles.row} data-kind={line.kind} data-fresh={fresh || undefined} data-active={active || undefined}
    initial={{ height: 0, opacity: 0 }}
    animate={{ height: "auto", opacity: 1, transition: { height: m.smooth, opacity: m.fadeIn } }}
    exit={{ height: 0, opacity: 0, transition: { height: m.smooth, opacity: m.fadeOut } }}>
    <div className={styles.line}>
      <button type="button" className={styles.gutter} data-line={line.id} tabIndex={focusable ? 0 : -1} aria-label={`Comment on ${kindWord(line)}line ${line.new ?? line.old}`}
        aria-expanded={active} onClick={() => onComment(fileId, line.id)} onKeyDown={event => onKey(event, line.id)}>
        <span className={styles.num} data-side="old">{line.old ?? ""}</span>
        <span className={styles.num} data-side="new">{line.new ?? ""}</span>
        <span className={styles.num} data-side="one">{line.new ?? line.old}</span>
        <span className={styles.plus} aria-hidden="true"><Plus size={12} strokeWidth={2.25} /></span>
      </button>
      <span className={styles.sign} aria-hidden="true">{line.kind === "add" ? "+" : line.kind === "del" ? "−" : ""}</span>
      {line.kind !== "ctx" ? <span className={styles.srOnly}>{line.kind === "add" ? "Added: " : "Removed: "}</span> : null}
      <code className={styles.src}>{tint(line.text, language)}</code>
    </div>
  </motion.div>;
});

/**
 * A band in the diff that can change what it holds. A comment box that is posted keeps its slot and crossfades into the new
 * thread while the height springs from one to the other, instead of one band closing as another opens.
 */
function Slot({ kind, children, motion: m }: { kind: string; children: ReactNode; motion: Motion }) {
  return <Band motion={m} className={styles.bandSticky}>
    <SwitchHeight switchKey={kind} motion={m}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.div key={kind} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: m.fadeIn }}
          exit={{ opacity: 0, transition: m.reduce ? INSTANT : { duration: duration.standard, ease: standardEase } }}>
          {children}
        </motion.div>
      </AnimatePresence>
    </SwitchHeight>
  </Band>;
}

type PanelProps = {
  file: ReviewFile; threads: ReviewThread[]; viewer: Person; viewed: boolean; draft: Draft | null; fresh: Set<string>; slotKeys: Record<string, string>; motion: Motion; panelId: string; tabId: string;
  onToggleViewed: (fileId: string) => void; onOpenDraft: (fileId: string, lineId: string) => void; onCloseDraft: () => void;
  onSubmitDraft: (file: ReviewFile, line: Numbered, body: string, after?: string[]) => void;
  onResolve: (id: string, resolved: boolean) => void; onApply: (id: string) => void; onReply: (id: string, body: string) => void;
};

function FilePanel({ file, threads, viewer, viewed, draft, fresh, slotKeys, motion: m, panelId, tabId, onToggleViewed, onOpenDraft, onCloseDraft, onSubmitDraft, onResolve, onApply, onReply }: PanelProps) {
  const lines = useMemo(() => numberLines(file.lines), [file.lines]);
  const { add, del } = useMemo(() => stats(file.lines), [file.lines]);
  const diffRef = useRef<HTMLDivElement>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const commentable = lines.filter(line => line.kind !== "hunk");
  const tabStop = commentable.some(line => line.id === focusId) ? focusId : commentable[0]?.id;
  const slash = file.path.lastIndexOf("/");

  const onKey = useCallback((event: ReactKeyboardEvent<HTMLButtonElement>, lineId: string) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    const buttons = Array.from(diffRef.current?.querySelectorAll<HTMLButtonElement>("[data-line]") ?? []);
    const at = buttons.findIndex(button => button.dataset.line === lineId);
    const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : Math.min(buttons.length - 1, Math.max(0, at + (event.key === "ArrowDown" ? 1 : -1)));
    const target = buttons[next];
    if (!target) return;
    setFocusId(target.dataset.line ?? null);
    target.focus();
  }, []);

  const closeDraft = useCallback(() => {
    const lineId = draft?.lineId;
    onCloseDraft();
    if (lineId) requestAnimationFrame(() => diffRef.current?.querySelector<HTMLButtonElement>(`[data-line="${lineId}"]`)?.focus({ preventScroll: true }));
  }, [draft, onCloseDraft]);

  const thread = (item: ReviewThread) => <Slot key={slotKeys[item.id] ?? `t-${item.id}`} kind="thread" motion={m}>
    <ThreadBand thread={item} language={file.language} viewer={viewer} motion={m} onResolve={onResolve} onApply={onApply} onReply={onReply} />
  </Slot>;

  const lineIds = new Set(lines.map(line => line.id));
  const rows: ReactNode[] = [];
  lines.forEach((line, index) => {
    if (line.kind === "hunk") {
      rows.push(<motion.div key={line.id} className={styles.hunk} exit={{ height: 0, opacity: 0, transition: { height: m.smooth, opacity: m.fadeOut } }}>
        <span className={styles.hunkText}>{hunkHeader(lines, index)}{line.text ? <span className={styles.hunkContext}>{line.text}</span> : null}</span>
      </motion.div>);
      return;
    }
    const active = draft?.lineId === line.id;
    rows.push(<Row key={line.id} line={line} language={file.language} fileId={file.id} motion={m} focusable={line.id === tabStop} active={active} fresh={fresh.has(line.id)} onComment={onOpenDraft} onKey={onKey} />);
    for (const item of threads) if (item.anchorId === line.id) rows.push(thread(item));
    if (active) rows.push(<Slot key={draftKey(line.id, threads)} kind="composer" motion={m}>
      <Composer line={line} label={lineLabel(line)} viewer={viewer} motion={m} onCancel={closeDraft} onSubmit={(body, after) => onSubmitDraft(file, line, body, after)} />
    </Slot>);
  });
  for (const item of threads) if (!lineIds.has(item.anchorId)) rows.push(thread(item));

  return <div id={panelId} role="tabpanel" aria-labelledby={tabId} className={styles.panel}>
    <div className={styles.fileHead}>
      <span className={styles.path} title={file.path}><span className={styles.dir}>{file.path.slice(0, slash + 1)}</span><span className={styles.base}>{file.path.slice(slash + 1)}</span></span>
      {file.status === "added" ? <span className={styles.newTag}>New</span> : null}
      <span className={styles.diffstat} aria-label={`${plural(add, "addition")}, ${plural(del, "deletion")}`}>
        <span className={styles.plusCount} aria-hidden="true">+<AnimatedCounter value={add} /></span>
        <span className={styles.minusCount} aria-hidden="true">−<AnimatedCounter value={del} /></span>
      </span>
      <ViewedBox checked={viewed} onChange={() => onToggleViewed(file.id)} label={`Viewed ${file.path}`} motion={m} />
    </div>
    <div ref={diffRef} className={styles.diff} onKeyDown={event => { if (event.key === "Escape" && draft) { event.preventDefault(); closeDraft(); } }}>
      <div className={styles.lines}>
        <AnimatePresence initial={false}>{rows}</AnimatePresence>
      </div>
    </div>
  </div>;
}

/* ---------- Block ---------- */

const panelVariants: Variants = {
  enter: (direction: number) => ({ opacity: 0, x: direction * 16 }),
  center: { opacity: 1, x: 0 },
  exit: (direction: number) => ({ opacity: 0, x: direction * -16 }),
};

export function CodeReview({
  pull = PULL, files: initialFiles = FILES, threads: initialThreads = THREADS, viewer = VIEWER, defaultFileId,
  onComment, onReply, onResolve, onApplySuggestion, onViewedChange, onSubmitReview, className,
}: CodeReviewProps) {
  const m = useMotionPrefs();
  const uid = useId();
  const [files, setFiles] = useState(initialFiles);
  const [threads, setThreads] = useState(initialThreads);
  const [activeId, setActiveId] = useState(() => defaultFileId ?? initialFiles.find(file => initialThreads.some(thread => thread.fileId === file.id && !thread.resolved))?.id ?? initialFiles[0]?.id);
  const [direction, setDirection] = useState(1);
  const [viewed, setViewed] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(() => new Set());
  const [slotKeys, setSlotKeys] = useState<Record<string, string>>({});
  const [review, setReview] = useState<"idle" | "submitting" | "approved" | "failed">("idle");
  const [submittedCount, setSubmittedCount] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  const timers = useRef<number[]>([]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const pending = timers.current;
    return () => { mounted.current = false; pending.forEach(window.clearTimeout); };
  }, []);
  const later = useCallback((fn: () => void, ms: number) => { timers.current.push(window.setTimeout(() => { if (mounted.current) fn(); }, ms)); }, []);

  const file = files.find(item => item.id === activeId) ?? files[0];
  const totals = useMemo(() => files.reduce((acc, item) => { const s = stats(item.lines); return { add: acc.add + s.add, del: acc.del + s.del }; }, { add: 0, del: 0 }), [files]);
  const viewedCount = files.filter(item => viewed[item.id]).length;
  const openCount = (fileId: string) => threads.filter(thread => thread.fileId === fileId && !thread.resolved).length;
  const fileThreads = useMemo(() => threads.filter(thread => thread.fileId === file?.id), [threads, file?.id]);

  const select = (id: string, focus = false) => {
    if (id === activeId) return;
    const from = files.findIndex(item => item.id === activeId), to = files.findIndex(item => item.id === id);
    setDirection(to > from ? 1 : -1);
    setActiveId(id);
    setDraft(null);
    const tab = tabRefs.current.get(id);
    if (focus) tab?.focus();
    tab?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: m.reduce ? "auto" : "smooth" });
  };

  const onTabKey = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = files.length - 1;
    const next = event.key === "ArrowRight" ? Math.min(last, index + 1) : event.key === "ArrowLeft" ? Math.max(0, index - 1) : event.key === "Home" ? 0 : event.key === "End" ? last : null;
    if (next === null) return;
    event.preventDefault();
    select(files[next].id, true);
  };

  const toggleViewed = useCallback((fileId: string) => {
    const value = !viewed[fileId];
    setViewed(current => ({ ...current, [fileId]: value }));
    onViewedChange?.(fileId, value);
    setAnnouncement(`${files.find(item => item.id === fileId)?.path ?? "File"} marked ${value ? "viewed" : "not viewed"}`);
  }, [files, viewed, onViewedChange]);

  const openDraft = useCallback((fileId: string, lineId: string) => {
    setDraft(current => current?.lineId === lineId ? null : { fileId, lineId });
  }, []);
  const closeDraft = useCallback(() => setDraft(null), []);

  const submitDraft = useCallback((target: ReviewFile, line: Numbered, body: string, after?: string[]) => {
    const stamp = Date.now().toString(36);
    const thread: ReviewThread = {
      id: `t-${stamp}`, fileId: target.id, anchorId: line.id, label: lineLabel(line), resolved: false, pending: true,
      comments: [{ id: `c-${stamp}`, author: viewer, time: "Just now", body }],
      suggestion: after ? { lineIds: [line.id], before: [line.text], after } : undefined,
    };
    setSlotKeys(current => ({ ...current, [thread.id]: draftKey(line.id, threads) }));
    setThreads(current => [...current, thread]);
    setDraft(null);
    onComment?.(thread);
    setAnnouncement(`Comment added on ${thread.label.toLowerCase()}. It is pending until you approve.`);
  }, [viewer, onComment, threads]);

  const reply = useCallback((threadId: string, body: string) => {
    const comment: ReviewComment = { id: `c-${Date.now().toString(36)}`, author: viewer, time: "Just now", body };
    setThreads(current => current.map(thread => thread.id === threadId ? { ...thread, comments: [...thread.comments, comment] } : thread));
    onReply?.(threadId, comment);
    setAnnouncement("Reply posted");
  }, [viewer, onReply]);

  const resolve = useCallback((threadId: string, resolved: boolean) => {
    setThreads(current => current.map(thread => thread.id === threadId ? { ...thread, resolved } : thread));
    onResolve?.(threadId, resolved);
    setAnnouncement(resolved ? "Conversation resolved" : "Conversation reopened");
  }, [onResolve]);

  // The diff rewrites first, so the eye lands on the new line, then the thread folds a beat later.
  const apply = useCallback((threadId: string) => {
    const thread = threads.find(item => item.id === threadId);
    const target = thread && files.find(item => item.id === thread.fileId);
    if (!thread?.suggestion || !target || thread.applied) return;
    const result = applySuggestion(target.lines, thread);
    const updated: ReviewThread = { ...thread, anchorId: result.anchorId, applied: true };
    setFiles(current => current.map(item => item.id === target.id ? { ...item, lines: result.lines } : item));
    setThreads(current => current.map(item => item.id === threadId ? updated : item));
    setFresh(current => new Set([...current, ...result.freshIds]));
    later(() => setFresh(current => { const next = new Set(current); result.freshIds.forEach(id => next.delete(id)); return next; }), 1600);
    later(() => resolve(threadId, true), m.reduce ? 0 : 700);
    onApplySuggestion?.(updated, result.lines);
    setAnnouncement(`Suggestion applied to ${thread.label.toLowerCase()}`);
  }, [threads, files, later, resolve, m.reduce, onApplySuggestion]);

  const approve = async () => {
    if (review === "submitting" || review === "approved") return;
    const comments = threads.filter(thread => thread.pending);
    setReview("submitting");
    try {
      const result = onSubmitReview?.({ event: "approve", body: "", comments });
      if (result instanceof Promise) await result;
      else if (!onSubmitReview && !m.reduce) await new Promise(done => setTimeout(done, 650));
      if (!mounted.current) return;
      setThreads(current => current.map(thread => thread.pending ? { ...thread, pending: false } : thread));
      setSubmittedCount(comments.length);
      setReview("approved");
      setAnnouncement(`You approved these changes${comments.length ? ` with ${plural(comments.length, "comment")}` : ""}`);
    } catch {
      if (!mounted.current) return;
      setReview("failed");
      setAnnouncement("The review could not be submitted. Try again.");
    }
  };

  const approved = review === "approved";
  const panelId = `${uid}-panel`;

  return <section className={`${styles.root} ${className ?? ""}`} data-frame-keep aria-label={`Review of pull request ${pull.number}`}>
    <header className={styles.header}>
      <div className={styles.titleBlock}>
        <h2 className={styles.title}>{pull.title} <span className={styles.number}>#{pull.number}</span></h2>
        <p className={styles.byline}>
          <Avatar person={pull.author} size={20} />
          <span><span className={styles.author}>{pull.author.name}</span> wants to merge {plural(pull.commits, "commit")} into <code className={styles.branch}>{pull.base}</code> from <code className={styles.branch}>{pull.head}</code></span>
        </p>
      </div>
      <Button type="button" className={`${styles.accent} ${styles.approve}`} data-approved={approved || undefined} loading={review === "submitting"}
        aria-disabled={approved || undefined} onClick={approved ? undefined : approve}>
        {approved ? <><Check size={16} strokeWidth={2} aria-hidden="true" />Approved</> : "Approve"}
      </Button>
    </header>

    <AnimatePresence initial={false}>
      {approved || review === "failed" ? <Band key="status" motion={m}>
        <div className={styles.status}>
          {approved ? <>
            <CircleCheck size={16} strokeWidth={1.75} aria-hidden="true" className={styles.statusIcon} />
            <span className={styles.statusText}>You approved these changes{submittedCount ? <span className={styles.muted}> with {plural(submittedCount, "comment")}</span> : null}</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => { setReview("idle"); setAnnouncement("Approval withdrawn"); }}>Undo</Button>
          </> : <>
            <span className={styles.statusText}>The review could not be submitted</span>
            <Button type="button" variant="ghost" size="sm" onClick={approve}>Try again</Button>
          </>}
        </div>
      </Band> : null}
    </AnimatePresence>

    <div className={styles.toolbar}>
      <div className={styles.tabs} role="tablist" aria-label="Changed files">
        {files.map((item, index) => {
          const selected = item.id === file?.id, done = !!viewed[item.id], open = openCount(item.id);
          const name = item.path.slice(item.path.lastIndexOf("/") + 1);
          return <button key={item.id} ref={node => { if (node) tabRefs.current.set(item.id, node); else tabRefs.current.delete(item.id); }}
            id={`${uid}-tab-${item.id}`} type="button" role="tab" aria-selected={selected} aria-controls={panelId} tabIndex={selected ? 0 : -1}
            className={styles.tab} data-viewed={done || undefined} title={item.path}
            aria-label={`${item.path}${done ? ", viewed" : ""}${open ? `, ${plural(open, "open conversation")}` : ""}`}
            onClick={() => select(item.id)} onKeyDown={event => onTabKey(event, index)}>
            {selected ? <motion.span layoutId={`${uid}-tab`} className={styles.tabHighlight} transition={m.morph} /> : null}
            <span className={styles.tabIcon} aria-hidden="true">
              <AnimatePresence initial={false}>
                {done ? <motion.span key="done" className={styles.tabIconInner} data-done initial={{ opacity: 0, scale: .6 }} animate={{ opacity: 1, scale: 1, transition: m.snappy }} exit={{ opacity: 0, scale: .6, transition: m.fadeOut }}>
                  <Check size={14} strokeWidth={2.25} />
                </motion.span> : <motion.span key="file" className={styles.tabIconInner} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: m.fadeIn }} exit={{ opacity: 0, transition: m.fadeOut }}>
                  {item.language === "md" ? <FileText size={14} strokeWidth={1.75} /> : <FileCode2 size={14} strokeWidth={1.75} />}
                </motion.span>}
              </AnimatePresence>
            </span>
            <span className={styles.tabName}>{name}</span>
            <AnimatePresence initial={false}>
              {open ? <motion.span key="open" className={styles.tabCount} aria-hidden="true"
                initial={{ opacity: 0, width: 0 }} animate={{ opacity: 1, width: "auto", transition: { width: m.morph, opacity: m.fadeIn } }} exit={{ opacity: 0, width: 0, transition: { width: m.morph, opacity: m.fadeOut } }}>
                <span className={styles.tabCountInner}><MessageSquare size={12} strokeWidth={1.75} />{open}</span>
              </motion.span> : null}
            </AnimatePresence>
          </button>;
        })}
      </div>
      <div className={styles.progress} role="group" aria-label={`${viewedCount} of ${files.length} files viewed, ${plural(totals.add, "addition")}, ${plural(totals.del, "deletion")}`}>
        <span className={styles.progressText} aria-hidden="true"><span className={styles.progressCount}><AnimatedCounter value={viewedCount} /></span>/{files.length} viewed</span>
        <span className={styles.progressTrack} aria-hidden="true">
          <motion.span className={styles.progressFill} initial={false} animate={{ scaleX: files.length ? viewedCount / files.length : 0 }} transition={m.smooth} />
        </span>
      </div>
    </div>

    {file ? <SwitchHeight switchKey={file.id} motion={m} className={styles.panelWrap}>
      <AnimatePresence mode="popLayout" initial={false} custom={direction}>
        <motion.div key={file.id} custom={direction} variants={panelVariants} initial={m.reduce ? false : "enter"} animate="center" exit="exit"
          transition={m.reduce ? INSTANT : { x: spring.smooth, opacity: { duration: duration.standard, ease: enterEase } }}>
          <FilePanel file={file} threads={fileThreads} viewer={viewer} viewed={!!viewed[file.id]} draft={draft?.fileId === file.id ? draft : null}
            fresh={fresh} slotKeys={slotKeys} motion={m} panelId={panelId} tabId={`${uid}-tab-${file.id}`}
            onToggleViewed={toggleViewed} onOpenDraft={openDraft} onCloseDraft={closeDraft} onSubmitDraft={submitDraft}
            onResolve={resolve} onApply={apply} onReply={reply} />
        </motion.div>
      </AnimatePresence>
    </SwitchHeight> : null}

    <p className={styles.srOnly} aria-live="polite">{announcement}</p>
  </section>;
}

export default CodeReview;
