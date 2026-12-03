"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, CircleAlert, Plus } from "lucide-react";
import { Button } from "../../button/button";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { Fade } from "./memory-parts";
import styles from "./agent-memory.module.css";

type Phase = { kind: "idle" } | { kind: "sorting" } | { kind: "added"; label: string } | { kind: "error"; message: string };

/**
 * The footer field. Enter sorts the sentence into a group (onAdd resolves with the group's label) and the field
 * hands its text to the flight. The slot on the right crossfades between Add, Sorting, Added and errors.
 */
export function MemoryAdd({ reduced, onAdd }: { reduced: boolean; onAdd: (text: string, field: HTMLElement) => Promise<string> }) {
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const field = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const fieldId = useId();
  const statusId = useId();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const busy = phase.kind === "sorting";

  function settle(next: Phase, ms: number) {
    window.clearTimeout(timer.current);
    setPhase(next);
    timer.current = window.setTimeout(() => setPhase({ kind: "idle" }), ms);
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy || !text.trim() || !field.current) return;
    window.clearTimeout(timer.current);
    setPhase({ kind: "sorting" });
    try {
      const label = await onAdd(text, field.current);
      setText("");
      settle({ kind: "added", label }, 2200);
    } catch (reason) {
      settle({ kind: "error", message: reason instanceof Error && reason.message ? reason.message : "Couldn't add it. Try again." }, 3200);
    }
  }

  const slot = phase.kind === "idle" ? (text.trim() ? "add" : "empty") : phase.kind;
  return <form className={styles.add} onSubmit={submit} data-frame-keep="" data-busy={busy || undefined}>
    <Plus className={styles.addIcon} aria-hidden="true" />
    <label className={styles.srOnly} htmlFor={fieldId}>Add memory</label>
    <input id={fieldId} ref={field} className={styles.addField} placeholder="Add memory" value={text} readOnly={busy} autoComplete="off"
      aria-describedby={statusId} maxLength={240}
      onChange={event => { setText(event.target.value); if (phase.kind === "error") setPhase({ kind: "idle" }); }} />
    <span id={statusId} className={styles.addSlot} data-error={phase.kind === "error" || undefined}>
      <Fade id={slot} reduced={reduced} align="end">
        {slot === "add" ? <Button type="submit" variant="primary" size="sm">Add</Button>
          : slot === "sorting" ? <TextShimmer className={styles.addNote}>Sorting into a group</TextShimmer>
          : phase.kind === "added" ? <span className={styles.addNote}><Check aria-hidden="true" />Added to {phase.label}</span>
          : phase.kind === "error" ? <span className={styles.addNote}><CircleAlert aria-hidden="true" />{phase.message}</span>
          : null}
      </Fade>
    </span>
  </form>;
}
