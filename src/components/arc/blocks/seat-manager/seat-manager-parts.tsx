"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import styles from "./seat-manager.module.css";
import { motionTokens } from "../../lib/motion-tokens";

const ease = motionTokens.ease.standard;
const show = { duration: motionTokens.duration.fast, ease } as const;
const hide = { duration: motionTokens.duration.instant, ease } as const;
const instant = { duration: 0 } as const;
export const resize = { ...motionTokens.spring.snappy } as const;

/** One crossfade per swap: old content fades out in 100ms, the new one fades in over 160ms with a 2px rise. Both share one grid cell, so nothing reflows. */
export function Swap({ id, children, className, reduced }: { id: string; children: ReactNode; className?: string; reduced: boolean }) {
  return <span className={[styles.swap, className].filter(Boolean).join(" ")}>
    <AnimatePresence initial={false}>
      <motion.span key={id} className={styles.swapItem} initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, transition: reduced ? instant : hide }} transition={reduced ? instant : show}>{children}</motion.span>
    </AnimatePresence>
  </span>;
}

const DIGITS = "0123456789".split("");

/** Rolling number. Each digit is a 0 to 9 strip that slides to its value; digits are keyed from the right so ones roll into ones.
 *  Tabular numerals keep every digit the same width. Only digits that did not exist before fade in, never on first paint. */
export function Roll({ value, className }: { value: string; className?: string }) {
  const chars = [...value];
  const keys = chars.map((char, index) => `${/\d/.test(char) ? "d" : `c${char}`}${chars.length - index}`);
  // Keys of the previous value, kept with the render-time state pattern so no ref is read during render.
  const [track, setTrack] = useState<{ value: string; prev: string[] | null; keys: string[] }>({ value, prev: null, keys });
  if (track.value !== value) setTrack({ value, prev: track.keys, keys });
  const known = track.value !== value ? new Set(track.keys) : track.prev ? new Set(track.prev) : null;
  return <span className={[styles.roll, className].filter(Boolean).join(" ")}>
    <span className={styles.srOnly}>{value}</span>
    <span className={styles.rollTrack} aria-hidden="true">
      {chars.map((char, index) => {
        const key = keys[index]!;
        const fresh = known !== null && !known.has(key);
        if (!/\d/.test(char)) return <span key={key} className={styles.rollChar} data-fresh={fresh || undefined}>{char}</span>;
        return <span key={key} className={styles.digit} data-fresh={fresh || undefined}>
          <span className={styles.strip} style={{ transform: `translateY(${-Number(char) * 10}%)` }}>
            {DIGITS.map(digit => <span key={digit}>{digit}</span>)}
          </span>
        </span>;
      })}
    </span>
  </span>;
}

export type CellKind = "member" | "invited" | "open" | "adding" | "removing";

/** The seat meter: one cell per seat. New cells grow in from zero width and removed cells shrink out, so neighbours glide instead of jumping.
 *  Past 40 seats it groups cells into one segment per kind. */
export function SeatMeter({ cells, reduced, label }: { cells: CellKind[]; reduced: boolean; label: string }) {
  const grouped = cells.length > 40;
  const transition = reduced ? instant : resize;
  const items: { key: string; kind: CellKind; grow: number }[] = grouped
    ? (["member", "invited", "open", "adding", "removing"] as const).map(kind => ({ key: kind, kind, grow: cells.filter(cell => cell === kind).length })).filter(item => item.grow > 0)
    : cells.map((kind, index) => ({ key: String(index), kind, grow: 1 }));
  return <div className={styles.meter} role="img" aria-label={label} data-grouped={grouped || undefined}>
    <AnimatePresence initial={false}>
      {items.map(item => <motion.span key={item.key} className={styles.cell} data-kind={item.kind}
        initial={{ flexGrow: 0, paddingLeft: 0, paddingRight: 0 }} animate={{ flexGrow: item.grow, paddingLeft: 1.5, paddingRight: 1.5 }}
        exit={{ flexGrow: 0, paddingLeft: 0, paddingRight: 0 }} transition={transition}>
        <span className={styles.cellFill} />
      </motion.span>)}
    </AnimatePresence>
  </div>;
}

/** Stripe mark (Simple Icons), brand fill. */
export function StripeMark({ size = 14 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path fill="#635BFF" d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z" />
  </svg>;
}
