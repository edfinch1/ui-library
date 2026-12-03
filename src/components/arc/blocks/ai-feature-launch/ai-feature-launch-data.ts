import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export interface LaunchBenefit {
  /** A 16px line icon, such as one from lucide-react. */
  icon: LucideIcon;
  /** One short line. Keep it under about 45 characters so it stays on one line at 360px. */
  label: string;
}

export interface LaunchStep {
  /** Stable key for the step. */
  id: string;
  /** The step title, sentence case. */
  title: string;
  /** One sentence under the title. */
  description: string;
  /** Up to three benefit rows. */
  benefits: LaunchBenefit[];
  /**
   * The preview at the top of the card. A function receives the loop time in milliseconds
   * (0 to `stepDuration`) so a mini demo can be a pure function of time; a node renders as is.
   */
  demo?: ReactNode | ((time: number) => ReactNode);
  /** Loop time shown as a still frame when reduced motion is on. Defaults to 60% of the loop. */
  posterTime?: number;
}

/** Loop length for each tour step, in milliseconds. */
export const DEFAULT_STEP_DURATION = 6400;
/** Streaming tick: every timeline in the demos moves on this grid. */
export const TICK = 40;
