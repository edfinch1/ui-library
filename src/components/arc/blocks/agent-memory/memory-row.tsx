"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { AnimatePresence, motion, type Transition, type Variants } from "motion/react";
import { CircleAlert, PenLine, Trash2 } from "lucide-react";
import { Avatar } from "../../avatar/avatar";
import { Button } from "../../button/button";
import { Tooltip } from "../../tooltip/tooltip";
import { formatDate, type MemoryItem } from "./agent-memory-data";
import { AutoHeight, CountdownRing, Highlighted, cx, easeOut } from "./memory-parts";
import styles from "./agent-memory.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export const MAX_LENGTH = 200;

/** Rows, groups and notes open and close on a critically damped spring; their content fades in a beat behind. */
const slot: Transition = { ...motionTokens.spring.smooth };
export const presence: Variants = {
  hidden: { height: 0, opacity: 0 },
  shown: (reduced: boolean) => ({ height: "auto", opacity: 1, transition: reduced ? { duration: 0 } : { height: slot, opacity: { duration: motionTokens.duration.fast, ease: easeOut, delay: 0.04 } } }),
  gone: (reduced: boolean) => ({ height: 0, opacity: 0, transition: reduced ? { duration: 0 } : { height: slot, opacity: { duration: motionTokens.duration.instant, ease: easeOut } } }),
};

/** The text inside a row crossfades with opacity only: out in 100ms, in over 160ms. */
const phase: Variants = {
  hidden: { opacity: 0 },
  shown: { opacity: 1, transition: { duration: motionTokens.duration.fast, ease: easeOut } },
  gone: { opacity: 0, transition: { duration: motionTokens.duration.instant, ease: easeOut } },
};

export interface UndoState { deadline: number; total: number }

interface MemoryRowProps {
  memory: MemoryItem;
  query: string;
  reduced: boolean;
  editing: boolean;
  undo?: UndoState;
  now: number;
  /** True while the flying copy is on its way; the row keeps its text hidden until it lands. */
  landing: boolean;
  /** Changes each time the row should flash its soft highlight. */
  flash?: number;
  onEdit: () => void;
  onCloseEdit: () => void;
  onSave: (text: string) => Promise<void>;
  onForget: () => void;
  onUndo: () => void;
}

export function MemoryRow(props: MemoryRowProps) {
  const { memory, reduced, editing, undo } = props;
  const mode = undo ? "undo" : editing ? "edit" : "view";
  // Focus follows the row through its states: into the field, back to Edit after it closes, onto Undo after Forget, back to Forget after Undo.
  const focusNext = useRef<"edit" | "forget" | "undo" | "field" | null>(null);
  const root = useRef<HTMLLIElement>(null);
  const previous = useRef(mode);
  useLayoutEffect(() => {
    if (previous.current === mode) return;
    const within = root.current?.contains(document.activeElement) || document.activeElement === document.body;
    if (within) focusNext.current = mode === "edit" ? "field" : mode === "undo" ? "undo" : previous.current === "undo" ? "forget" : "edit";
    previous.current = mode;
  }, [mode]);
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const node = root.current?.querySelector<HTMLElement>(`[data-focus="${target}"]`);
    node?.focus({ preventScroll: true });
    if (target === "field" && node instanceof HTMLTextAreaElement) node.setSelectionRange(node.value.length, node.value.length);
  });

  return <motion.li ref={root} className={styles.rowItem} data-memory-id={memory.id} custom={reduced} variants={presence} initial="hidden" animate="shown" exit="gone">
    <AutoHeight reduced={reduced}>
      <div className={styles.stack}>
        <AnimatePresence initial={false}>
          {mode === "undo" && undo ? <motion.div key="undo" variants={phase} initial="hidden" animate="shown" exit="gone">
            <UndoBar text={memory.text} undo={undo} now={props.now} reduced={reduced} onUndo={props.onUndo} />
          </motion.div>
            : mode === "edit" ? <motion.div key="edit" variants={phase} initial="hidden" animate="shown" exit="gone">
              <Editor memory={memory} onSave={props.onSave} onClose={props.onCloseEdit} />
            </motion.div>
            // Keyed by the text, so a saved edit crossfades the old sentence into the new one.
            : <motion.div key={`view:${memory.text}`} variants={phase} initial="hidden" animate="shown" exit="gone">
              <MemoryView {...props} />
            </motion.div>}
        </AnimatePresence>
      </div>
    </AutoHeight>
  </motion.li>;
}

function MemoryView({ memory, query, landing, flash, onEdit, onForget }: MemoryRowProps) {
  return <div className={styles.row} data-landing={landing || undefined}>
    {flash ? <span key={flash} className={styles.flash} aria-hidden="true" /> : null}
    <RowFace memory={memory} query={query} />
    <div className={styles.rowActions}>
      <Tooltip content="Edit"><button type="button" className={styles.iconButton} data-focus="edit" aria-label={`Edit memory: ${memory.text}`} onClick={onEdit}><PenLine aria-hidden="true" /></button></Tooltip>
      <Tooltip content="Forget"><button type="button" className={styles.iconButton} data-focus="forget" aria-label={`Forget memory: ${memory.text}`} onClick={onForget}><Trash2 aria-hidden="true" /></button></Tooltip>
    </div>
  </div>;
}

/** The portrait, the sentence and its source. The flying copy renders the same face, so it lands exactly on the row. */
export function RowFace({ memory, query }: { memory: MemoryItem; query: string }) {
  const { source } = memory;
  return <>
    {memory.person ? <Avatar className={styles.portrait} name={memory.person.name} src={memory.person.src} size="sm" /> : null}
    <div className={styles.rowBody}>
      <p className={styles.rowText} data-row-text=""><Highlighted text={memory.text} query={query} /></p>
      <p className={styles.rowMeta}>
        {source.kind === "manual" ? <span>Added by you</span>
          : source.href ? <a className={styles.sourceLink} href={source.href}>From a chat</a>
          : <span>From a chat</span>}
        <span aria-hidden="true">·</span>
        <time dateTime={source.date}>{formatDate(source.date)}</time>
      </p>
    </div>
  </>;
}

function Editor({ memory, onSave, onClose }: { memory: MemoryItem; onSave: (text: string) => Promise<void>; onClose: () => void }) {
  const [draft, setDraft] = useState(memory.text);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const hintId = useId();
  useLayoutEffect(() => {
    const node = field.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight}px`;
  }, [draft]);
  const length = draft.trim().length;

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (saving) return;
    const text = draft.trim();
    if (!text) { setError("Write something, or use Forget to remove it."); field.current?.focus(); return; }
    if (length > MAX_LENGTH) { setError(`Keep it under ${MAX_LENGTH} characters.`); field.current?.focus(); return; }
    if (text === memory.text) { onClose(); return; }
    setSaving(true);
    setError("");
    try { await onSave(text); }
    catch (reason) { setSaving(false); setError(reason instanceof Error && reason.message ? reason.message : "Couldn't save. Try again."); }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (!saving) onClose(); }
    else if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); }
  }

  return <form className={styles.editor} onSubmit={submit}>
    <label className={styles.srOnly} htmlFor={fieldId}>Edit memory</label>
    <textarea id={fieldId} ref={field} data-focus="field" className={styles.editorField} rows={1} value={draft} readOnly={saving}
      aria-invalid={!!error || undefined} aria-describedby={hintId}
      onChange={event => { setDraft(event.target.value); if (error) setError(""); }} onKeyDown={onKeyDown} />
    <div className={styles.editorFooter}>
      <p id={hintId} className={styles.editorHint} data-error={error || length > MAX_LENGTH ? "" : undefined} aria-live="polite">
        {error ? <><CircleAlert aria-hidden="true" />{error}</>
          : length > MAX_LENGTH ? <><CircleAlert aria-hidden="true" />{length} of {MAX_LENGTH} characters</>
          : "Enter to save, Esc to cancel"}
      </p>
      <div className={styles.editorActions}>
        <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" variant="primary" size="sm" loading={saving}>Save</Button>
      </div>
    </div>
  </form>;
}

/** "Forgot …" with an Undo button that counts down the seconds left. */
function UndoBar({ text, undo, now, reduced, onUndo }: { text: string; undo: UndoState; now: number; reduced: boolean; onUndo: () => void }) {
  const left = Math.max(0, Math.ceil((undo.deadline - now) / 1000));
  return <div className={styles.undoBar} role="group" aria-label="Forgotten memory">
    <p className={styles.undoText}>Forgot <q className={styles.undoQuote}>{text}</q></p>
    <button type="button" className={cx(styles.undoButton)} data-focus="undo" onClick={onUndo}>
      <CountdownRing total={undo.total} deadline={undo.deadline} reduced={reduced} />
      Undo
      <span className={styles.undoSeconds} aria-label={`${left} seconds left`}>{left}s</span>
    </button>
  </div>;
}
