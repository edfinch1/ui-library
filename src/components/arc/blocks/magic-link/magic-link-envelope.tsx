"use client";

import { useId } from "react";
import { motion, useReducedMotion } from "motion/react";
import styles from "./magic-link.module.css";
import { motionTokens } from "../../lib/motion-tokens";

const enter = motionTokens.ease.enter;
const easeIn = [0.4, 0, 1, 1] as const;
const easeOut = [0, 0, 0.2, 1] as const;
const hinge = { transformBox: "view-box", transformOrigin: "32px 19px" } as const;

/**
 * The letter drops into the envelope, the open flap folds flat, the closed flap folds down over it and a sent check settles in.
 * motion: one choreographed pass of about 0.8s (the delays are the sequence), no loop and no bounce. Remount it (a new key) to play it again; with reduced motion it renders the end state.
 * The open flap sits behind the letter and the closed flap in front of it, so the fold reads correctly without swapping layers.
 * The closed flap reaches deeper than the pocket, so no sliver of the letter shows once it is sealed.
 */
export function Envelope({ play }: { play: boolean }) {
  const reduced = useReducedMotion() ?? false;
  const animated = play && !reduced;
  const clip = `${useId().replace(/:/g, "")}-body`;
  return <svg className={styles.envelope} viewBox="0 0 64 52" fill="none" aria-hidden="true">
    <defs><clipPath id={clip}><rect x="4.75" y="18.75" width="54.5" height="30.5" rx="5" /></clipPath></defs>
    <rect x="4.75" y="18.75" width="54.5" height="30.5" rx="5" className={styles.envBack} />
    <motion.path d="M5.5 19.25 32 3.75l26.5 15.5Z" className={styles.envFlapOpen} style={hinge}
      initial={animated ? { scaleY: 1 } : false} animate={{ scaleY: 0 }} transition={{ duration: motionTokens.duration.instant, delay: .36, ease: easeIn }} />
    <motion.g initial={animated ? { y: -16, opacity: 0 } : false} animate={{ y: 0, opacity: 1 }}
      transition={{ y: { duration: .3, delay: .06, ease: enter }, opacity: { duration: motionTokens.duration.instant, delay: .06 } }}>
      <rect x="12.75" y="21.75" width="38.5" height="26" rx="3" className={styles.envLetter} />
      <path d="M18.5 28h12" className={styles.envLineStrong} />
      <path d="M18.5 33h27M18.5 37.5h20" className={styles.envLine} />
    </motion.g>
    <g clipPath={`url(#${clip})`}>
      <path d="M0 18.75 32 33l32-14.25V52H0Z" className={styles.envPocket} />
      <path d="M4.75 19.5 32 33l27.25-13.5" className={styles.envStroke} />
    </g>
    <motion.path d="M5.5 19.25 32 36l26.5-16.75Z" className={styles.envFlap} style={hinge}
      initial={animated ? { scaleY: 0 } : false} animate={{ scaleY: 1 }} transition={{ duration: motionTokens.duration.fast, delay: .46, ease: easeOut }} />
    <rect x="4.75" y="18.75" width="54.5" height="30.5" rx="5" className={styles.envStroke} />
    <motion.g style={{ transformBox: "view-box", transformOrigin: "53px 43px" }} initial={animated ? { scale: .5, opacity: 0 } : false} animate={{ scale: 1, opacity: 1 }}
      transition={{ scale: { duration: motionTokens.duration.standard, delay: .62, ease: enter }, opacity: { duration: motionTokens.duration.instant, delay: .62 } }}>
      <circle cx="53" cy="43" r="8.25" className={styles.envBadge} />
      <path d="m49.6 43.1 2.3 2.3 4.5-4.6" className={styles.envCheck} />
    </motion.g>
  </svg>;
}
