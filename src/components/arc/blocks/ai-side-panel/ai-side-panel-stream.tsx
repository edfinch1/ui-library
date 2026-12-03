"use client";

import { memo, useEffect, useRef, useState } from "react";
import styles from "./ai-side-panel.module.css";

/*
 * Fast chunked streaming. Text that has arrived is revealed on a requestAnimationFrame clock: every ~34ms the next 3 to 8 words
 * (about 95 words a second) are committed as one span that fades in once and is never rendered again, so settled text stays still.
 * A backlog is drained faster, so a burst from a real model never queues up. Reduced motion keeps the chunks and drops the fade (CSS).
 */

/** Milliseconds between chunks. */
const TICK = 34;
/** Characters per second at the steady pace, about 95 words per second. */
const RATE = 560;
/** A larger backlog is drained within about this many seconds. */
const CATCH_UP = 1.1;

/** Ends a chunk on a word boundary. While more text may come, a half arrived last word waits for the next delta. */
function cutAt(text: string, from: number, want: number, final: boolean) {
  let index = Math.min(text.length, from + want);
  while (index < text.length && !/\s/.test(text[index])) index++;
  if (index < text.length || final) return index;
  const space = text.slice(from).search(/\s\S*$/);
  return space > 0 ? from + space : from;
}

export interface StreamedTextProps {
  /** Text received so far. Only ever grows. */
  text: string;
  /** No more text will arrive. */
  final: boolean;
  /** Stop revealing, for a stopped answer. */
  frozen?: boolean;
  /** Called once when every character of a final text is shown. */
  onDone?: () => void;
}

export const StreamedText = memo(function StreamedText({ text, final, frozen = false, onDone }: StreamedTextProps) {
  const [cuts, setCuts] = useState<number[]>([]);
  const shown = useRef(0);
  const live = useRef({ text, final, onDone });
  useEffect(() => { live.current = { text, final, onDone }; }, [text, final, onDone]);

  useEffect(() => {
    if (frozen) return;
    let frame = 0, last = 0, carry = 0, finished = false;
    const tick = (now: number) => {
      const current = live.current;
      if (!last) last = now;
      if (now - last >= TICK) {
        const dt = Math.min(100, now - last);
        last = now;
        const backlog = current.text.length - shown.current;
        if (backlog > 0) {
          carry += Math.max(RATE, backlog / CATCH_UP) * dt / 1000;
          const cut = cutAt(current.text, shown.current, Math.max(1, Math.round(carry)), current.final);
          if (cut > shown.current) {
            carry = Math.max(0, carry - (cut - shown.current));
            shown.current = cut;
            setCuts(list => [...list, cut]);
          }
        }
      }
      if (current.final && shown.current >= current.text.length) {
        if (!finished) { finished = true; current.onDone?.(); }
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [frozen]);

  return <>{cuts.map((end, index) => {
    const start = index ? cuts[index - 1] : 0;
    return <span key={start} className={styles.chunk}>{text.slice(start, end)}</span>;
  })}</>;
});
