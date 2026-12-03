"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import styles from "./credit-topup.module.css";
import { motionTokens } from "../../lib/motion-tokens";

const STRIP = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0];
const ease = [0.22, 1, 0.36, 1] as const;

interface Change { up: boolean; diff: number; version: number }

function Digit({ value, place, change, duration, spin, reduced }: { value: number; place: number; change: Change; duration: number; spin: boolean; reduced: boolean }) {
  // pos counts cells travelled; the digit shown is pos mod 10, so a roll always moves one way and wraps 9 to 0 seamlessly.
  const pos = useMotionValue(value);
  const y = useTransform(pos, p => `${-(((p % 10) + 10) % 10) * 1.2}em`);
  const { up, diff, version } = change;
  const seen = useRef(version);
  useEffect(() => {
    const fresh = seen.current !== version;
    seen.current = version;
    const current = pos.get();
    const shown = ((Math.round(current) % 10) + 10) % 10;
    if (reduced) { pos.jump(value); return; }
    // Lower places take one extra lap on a big change, so the balance reads as counting rather than snapping.
    const laps = fresh && spin && place <= 2 && diff >= 10 ** place ? 1 : 0;
    if (shown === value && !laps) return;
    const steps = up ? ((value - shown + 10) % 10) + laps * 10 : -(((shown - value + 10) % 10) + laps * 10);
    const controls = animate(pos, Math.round(current) + steps, { duration, ease });
    return () => controls.stop();
  }, [value, version, up, diff, duration, spin, place, reduced, pos]);
  return (
    <span className={styles.digit}>
      <span className={styles.digitGhost}>0</span>
      <motion.span className={styles.digitStrip} style={{ y }} aria-hidden="true">
        {STRIP.map((digit, index) => <span key={index} className={styles.digitCell}>{digit}</span>)}
      </motion.span>
    </span>
  );
}

/**
 * Tabular numerals that roll to each new value. Slots are keyed from the right, so places keep their digit as the number grows,
 * and a new leading place opens its width on a bounce-free spring instead of pushing the row.
 */
export function RollingNumber({ value, format, duration = 0.24, spin = false, className }: { value: number; format: (value: number) => string; duration?: number; spin?: boolean; className?: string }) {
  const reduced = useReducedMotion() ?? false;
  // The direction and size of the last change, derived during render from the previous value.
  const [last, setLast] = useState<{ value: number; change: Change }>({ value, change: { up: true, diff: 0, version: 0 } });
  let change = last.change;
  if (last.value !== value) {
    change = { up: value > last.value, diff: Math.abs(value - last.value), version: last.change.version + 1 };
    setLast({ value, change });
  }
  const text = format(value);
  const chars = text.split("");
  let place = 0;
  const slots = chars.map((char, index) => ({ char, fromRight: chars.length - index, digit: /\d/.test(char) })).reverse().map(slot => ({ ...slot, place: slot.digit ? place++ : -1 })).reverse();

  return (
    <span className={[styles.rolling, className].filter(Boolean).join(" ")}>
      <span className={styles.srOnly}>{text}</span>
      <span aria-hidden="true">
        <AnimatePresence initial={false}>
          {slots.map(slot => (
            <motion.span
              key={`${slot.fromRight}-${slot.digit ? "d" : slot.char}`}
              className={styles.slot}
              initial={reduced ? { opacity: 0 } : { width: 0, opacity: 0 }}
              animate={{ width: "auto", opacity: 1 }}
              exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { width: 0, opacity: 0 }}
              transition={reduced ? { duration: 0 } : { width: { ...motionTokens.spring.snappy }, opacity: { duration: motionTokens.duration.fast, ease } }}
            >
              {slot.digit ? <Digit value={Number(slot.char)} place={slot.place} change={change} duration={duration} spin={spin} reduced={reduced} /> : slot.char}
            </motion.span>
          ))}
        </AnimatePresence>
      </span>
    </span>
  );
}
