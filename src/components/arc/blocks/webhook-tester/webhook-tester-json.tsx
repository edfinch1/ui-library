"use client";

import { useEffect, useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import styles from "./webhook-tester.module.css";

const TOKEN = /("(?:\\.|[^"\\\n])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])/g;

/** Tints JSON without reformatting it: every character comes back in order, so it can sit under a textarea exactly. */
export function highlightJson(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0, index = 0;
  for (const match of text.matchAll(TOKEN)) {
    const start = match.index ?? 0;
    if (start > last) out.push(text.slice(last, start));
    const [whole, str, colon, num, lit, punct] = match;
    if (str !== undefined) {
      out.push(<span key={index++} className={colon ? styles.tKey : styles.tString}>{str}</span>);
      if (colon) out.push(<span key={index++} className={styles.tPunct}>{colon}</span>);
    } else if (num !== undefined) out.push(<span key={index++} className={styles.tNumber}>{num}</span>);
    else if (lit !== undefined) out.push(<span key={index++} className={styles.tLiteral}>{lit}</span>);
    else if (punct !== undefined) out.push(<span key={index++} className={styles.tPunct}>{punct}</span>);
    else out.push(whole);
    last = start + whole.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Parses JSON and, on failure, names the line so the footer can say where it broke. */
export function checkJson(text: string): { ok: true; bytes: number } | { ok: false; line?: number } {
  try {
    JSON.parse(text);
    return { ok: true, bytes: new TextEncoder().encode(text).length };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const lineMatch = message.match(/line (\d+)/);
    if (lineMatch) return { ok: false, line: Number(lineMatch[1]) };
    const posMatch = message.match(/position (\d+)/);
    if (posMatch) return { ok: false, line: text.slice(0, Number(posMatch[1])).split("\n").length };
    return { ok: false, line: text.trim() ? undefined : 1 };
  }
}

interface JsonEditorProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  invalidLine?: number;
  label: string;
  id?: string;
  /** Changing it scrolls back to the top and fades the new text in, for example when the event type changes. */
  resetKey?: string;
}

/**
 * A plain textarea over a tinted copy of its own text. The textarea owns typing, selection, undo and scrolling; the
 * layer underneath follows its scroll with a transform, so highlighting never lags or reflows.
 */
export function JsonEditor({ value, onChange, onSubmit, invalidLine, label, id, resetKey }: JsonEditorProps) {
  const layer = useRef<HTMLDivElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const el = input.current;
    if (el) { el.scrollTop = 0; el.scrollLeft = 0; }
    if (layer.current) {
      layer.current.style.transform = "";
      layer.current.classList.remove(styles.codeFade);
      void layer.current.offsetWidth;
      layer.current.classList.add(styles.codeFade);
    }
    if (gutter.current) gutter.current.style.transform = "";
  }, [resetKey]);
  const lines = value.split("\n").length;

  const sync = (event: { currentTarget: HTMLTextAreaElement }) => {
    const { scrollTop, scrollLeft } = event.currentTarget;
    if (layer.current) layer.current.style.transform = `translate(${-scrollLeft}px, ${-scrollTop}px)`;
    if (gutter.current) gutter.current.style.transform = `translateY(${-scrollTop}px)`;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); onSubmit?.(); return; }
    if (event.key === "Enter" && !event.shiftKey && !event.altKey) {
      /* Keep the indentation of the current line, like a code editor. */
      const el = event.currentTarget;
      const start = el.selectionStart;
      const lineStart = value.lastIndexOf("\n", start - 1) + 1;
      const indent = value.slice(lineStart).match(/^ */)?.[0] ?? "";
      const extra = /[{[]\s*$/.test(value.slice(lineStart, start)) ? "  " : "";
      if (!indent && !extra) return;
      event.preventDefault();
      const insert = `\n${indent}${extra}`;
      /* insertText keeps the browser's undo stack; setRangeText is the fallback where it is unsupported. */
      if (!document.execCommand?.("insertText", false, insert)) {
        el.setRangeText(insert, start, el.selectionEnd, "end");
        onChange(el.value);
      }
    }
  };

  return (
    <div className={styles.editor}>
      <div className={styles.gutter} aria-hidden="true">
        <div ref={gutter} className={styles.gutterInner}>
          {Array.from({ length: lines }, (_, i) => <span key={i} className={i + 1 === invalidLine ? styles.gutterBad : undefined}>{i + 1}</span>)}
        </div>
      </div>
      <div className={styles.code}>
        <div className={styles.codeClip} aria-hidden="true">
          <div ref={layer} className={styles.codeLayer}>{highlightJson(value)}{"\n "}</div>
        </div>
        <textarea
          ref={input}
          id={id}
          className={styles.codeInput}
          value={value}
          onChange={event => onChange(event.target.value)}
          onScroll={sync}
          onKeyDown={onKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          wrap="off"
          aria-label={label}
          aria-invalid={invalidLine !== undefined || undefined}
        />
      </div>
    </div>
  );
}
