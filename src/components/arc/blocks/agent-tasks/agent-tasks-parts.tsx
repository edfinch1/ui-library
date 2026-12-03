"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, type Variants } from "motion/react";
import { Check, ChevronDown, CircleCheck, CircleSlash, CircleX, Clock3, FileDiff, FileMinus, FilePlus, GitMerge, LoaderCircle, ShieldAlert, ShieldCheck, ShieldEllipsis, Square } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { ClaudeMark, GeminiColorMark, OpenaiMark } from "./agent-tasks-marks";
import type { AgentModel, ChangedFile, TaskChecks, TaskStatus, TaskStep } from "./agent-tasks-data";
import styles from "./agent-tasks.module.css";

const { spring, duration, ease } = motionTokens;
/** Moves and width changes settle without overshoot. */
const settle = { ...motionTokens.spring.snappy } as const;
const enter = [...ease.enter] as [number, number, number, number];
export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/* ---------------------------------------------------------------------------------------------------------------
 * Formatting
 * ------------------------------------------------------------------------------------------------------------- */

export function formatDuration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m}m ${s % 60}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function spokenDuration(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const parts: string[] = [];
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) parts.push(`${h} hour${h === 1 ? "" : "s"}`);
  if (m) parts.push(`${m} minute${m === 1 ? "" : "s"}`);
  if (!h && (sec || !parts.length)) parts.push(`${sec} second${sec === 1 ? "" : "s"}`);
  return parts.join(" ");
}

export const isActive = (status: TaskStatus) => status === "queued" || status === "setting-up" || status === "running";

/* ---------------------------------------------------------------------------------------------------------------
 * Motion helpers
 * ------------------------------------------------------------------------------------------------------------- */

/**
 * One minimal crossfade for a label, mark or control that changes: the old content fades out fast, the new one fades in
 * from 2px below, and the slot's width follows on the morph spring from a measured width, so nothing beside it jumps.
 */
export function Swap({ id, children, className, align = "start" }: { id: string; children: ReactNode; className?: string; align?: "start" | "end" }) {
  const reduced = useReducedMotion() ?? false;
  const content = useRef<HTMLSpanElement>(null);
  const width = useMotionValue<number | "auto">("auto");
  const lastId = useRef(id);
  const armedUntil = useRef(0);
  useLayoutEffect(() => {
    if (lastId.current === id) return;
    lastId.current = id;
    armedUntil.current = performance.now() + 600;
  }, [id]);
  useEffect(() => {
    const node = content.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    let measured = false;
    const observer = new ResizeObserver(([entry]) => {
      const next = entry?.borderBoxSize?.[0]?.inlineSize ?? node.offsetWidth;
      // Only a new id springs; the first measure, font loads and container changes settle at once.
      if (!measured || reduced || performance.now() > armedUntil.current) { measured = next > 0; width.jump(next || "auto"); return; }
      animate(width, next, settle);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [reduced, width]);
  return <motion.span className={cx(styles.swap, className)} data-align={align} style={{ width }}>
    <span ref={content} className={styles.swapContent}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={id} className={styles.swapItem}
          initial={{ opacity: 0, y: reduced ? 0 : 2 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: { duration: reduced ? 0 : duration.instant } }}
          transition={{ duration: reduced ? duration.instant : duration.fast, ease: enter }}>{children}</motion.span>
      </AnimatePresence>
    </span>
  </motion.span>;
}

/** The same crossfade for content whose width is set by its container, such as a line that truncates. */
export function Fade({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const reduced = useReducedMotion() ?? false;
  return <span className={cx(styles.fade, className)}>
    <AnimatePresence initial={false}>
      <motion.span key={id} className={styles.fadeItem}
        initial={{ opacity: 0, y: reduced ? 0 : 2 }} animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, transition: { duration: reduced ? 0 : duration.instant } }}
        transition={{ duration: reduced ? duration.instant : duration.fast, ease: enter }}>{children}</motion.span>
    </AnimatePresence>
  </span>;
}

const roll: Variants = {
  enter: (direction: number) => ({ y: `${direction * 0.7}em`, opacity: 0 }),
  center: { y: 0, opacity: 1, transition: { ...settle, opacity: { duration: duration.fast } } },
  exit: (direction: number) => ({ y: `${direction * -0.7}em`, opacity: 0, transition: { duration: duration.instant } }),
};
const rollReduced: Variants = { enter: { opacity: 0 }, center: { opacity: 1, transition: { duration: duration.instant } }, exit: { opacity: 0, transition: { duration: 0 } } };

/** A count that rolls up or down with tabular numerals. The visible digits are decorative; the real value is in the text. */
export function Count({ value }: { value: number }) {
  const reduced = useReducedMotion() ?? false;
  const [previous, setPrevious] = useState(value);
  const [direction, setDirection] = useState(1);
  if (previous !== value) { setPrevious(value); setDirection(value > previous ? 1 : -1); }
  return <span className={styles.count}>
    <span className={styles.srOnly}>{value}</span>
    <span className={styles.countClip} aria-hidden="true">
      <AnimatePresence mode="popLayout" initial={false} custom={direction}>
        <motion.span key={value} custom={direction} variants={reduced ? rollReduced : roll} initial="enter" animate="center" exit="exit">{value}</motion.span>
      </AnimatePresence>
    </span>
  </span>;
}

/** The step a running agent is on. The line shimmers while live and crossfades when the agent moves on. */
export function LiveStep({ text, live }: { text: string; live: boolean }) {
  const reduced = useReducedMotion() ?? false;
  return <span className={styles.live}>
    <AnimatePresence initial={false}>
      <motion.span key={text} className={cx(styles.liveText, live && styles.shimmer)} title={text}
        initial={{ opacity: 0, y: reduced ? 0 : 3 }} animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, transition: { duration: reduced ? 0 : duration.instant } }}
        transition={{ duration: reduced ? duration.instant : duration.fast, ease: enter }}>{text}</motion.span>
    </AnimatePresence>
  </span>;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Marks and small readouts
 * ------------------------------------------------------------------------------------------------------------- */

export function ModelMark({ model, className }: { model?: AgentModel; className?: string }) {
  const props = { className: cx(styles.mark, className), "aria-hidden": true as const, title: undefined };
  if (model?.provider === "anthropic") return <ClaudeMark {...props} className={cx(styles.mark, styles.claude, className)} />;
  if (model?.provider === "openai") return <OpenaiMark {...props} />;
  if (model?.provider === "google") return <GeminiColorMark {...props} />;
  return <span className={cx(styles.mark, styles.markLetter, className)} aria-hidden="true">{model?.short[0] ?? "?"}</span>;
}

export function sumFiles(files: ChangedFile[] = []) {
  return files.reduce((total, file) => ({ additions: total.additions + file.additions, deletions: total.deletions + file.deletions }), { additions: 0, deletions: 0 });
}

/** Lines added and removed, a tiny bar in proportion, and the file count. Signs carry the meaning, color repeats it. */
export function DiffStat({ files }: { files: ChangedFile[] }) {
  const { additions, deletions } = sumFiles(files);
  const total = additions + deletions || 1;
  const share = Math.round((additions / total) * 100);
  return <span className={styles.diff}>
    <span className={styles.srOnly}>{additions} lines added, {deletions} removed, {files.length} {files.length === 1 ? "file" : "files"} changed</span>
    <span className={styles.diffNumbers} aria-hidden="true"><span className={styles.add}>+{additions}</span><span className={styles.del}>−{deletions}</span></span>
    <span className={styles.diffBar} aria-hidden="true">
      {share > 0 ? <span className={styles.diffAdd} style={{ flexGrow: share }} /> : null}
      {share < 100 ? <span className={styles.diffDel} style={{ flexGrow: 100 - share }} /> : null}
    </span>
    <span className={styles.diffFiles} aria-hidden="true">{files.length} {files.length === 1 ? "file" : "files"}</span>
  </span>;
}

export function Checks({ checks }: { checks: TaskChecks }) {
  if (checks.state === "passed") return <span className={styles.fact} data-tone="success"><ShieldCheck aria-hidden="true" /><span>Checks passed</span></span>;
  if (checks.state === "failed") {
    const n = checks.failed ?? 1;
    return <span className={styles.fact} data-tone="danger"><ShieldAlert aria-hidden="true" /><span>{n} {n === 1 ? "check" : "checks"} failed</span></span>;
  }
  return <span className={styles.fact}><ShieldEllipsis aria-hidden="true" /><span>Checks running</span></span>;
}

const statusCopy: Record<TaskStatus, string> = {
  queued: "Queued",
  "setting-up": "Setting up environment",
  running: "Running",
  ready: "Ready for review",
  failed: "Failed",
  cancelled: "Cancelled",
  merged: "Merged",
};
export const statusLabel = (status: TaskStatus) => statusCopy[status];

/** The status icon. Working states spin; finished ones settle into a glyph that matches their label. */
export function StatusIcon({ status }: { status: TaskStatus }) {
  switch (status) {
    case "queued": return <Clock3 aria-hidden="true" />;
    case "setting-up":
    case "running": return <LoaderCircle className={styles.spin} aria-hidden="true" />;
    case "ready": return <CircleCheck aria-hidden="true" />;
    case "failed": return <CircleX aria-hidden="true" />;
    case "cancelled": return <CircleSlash aria-hidden="true" />;
    case "merged": return <GitMerge aria-hidden="true" />;
  }
}

/* ---------------------------------------------------------------------------------------------------------------
 * Step log and changed files
 * ------------------------------------------------------------------------------------------------------------- */

function StepIcon({ state }: { state: TaskStep["state"] }) {
  if (state === "done") return <Check aria-hidden="true" />;
  if (state === "failed") return <CircleX aria-hidden="true" />;
  if (state === "stopped") return <Square aria-hidden="true" />;
  return <LoaderCircle className={styles.spin} aria-hidden="true" />;
}

const stepState: Record<TaskStep["state"], string> = { done: "Done", active: "In progress", failed: "Failed", stopped: "Stopped" };

export function StepLog({ steps, reduced }: { steps: TaskStep[]; reduced: boolean }) {
  if (!steps.length) return <p className={styles.quiet}>Waiting for a runner</p>;
  return <ol className={styles.steps}>
    <AnimatePresence initial={false}>
      {steps.map((step, index) => <motion.li key={`${index}-${step.text}`} className={styles.step} data-state={step.state}
        initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }}
        transition={reduced ? { duration: duration.instant } : { ...spring.smooth, opacity: { duration: duration.standard, ease: enter } }}>
        <span className={styles.stepRow}>
          <span className={styles.stepIcon}><StepIcon state={step.state} /></span>
          <span className={styles.srOnly}>{stepState[step.state]}: </span>
          <span className={styles.stepText}>{step.text}</span>
          {step.seconds !== undefined && step.state !== "active" ? <span className={styles.stepTime}>{formatDuration(step.seconds * 1000)}</span> : null}
        </span>
        {step.detail ? <span className={styles.stepDetail}>{step.detail}</span> : null}
      </motion.li>)}
    </AnimatePresence>
  </ol>;
}

function FileIcon({ change }: { change?: ChangedFile["change"] }) {
  if (change === "added") return <FilePlus aria-hidden="true" />;
  if (change === "deleted") return <FileMinus aria-hidden="true" />;
  return <FileDiff aria-hidden="true" />;
}

const changeWord = { added: "Added", deleted: "Deleted", modified: "Modified" } as const;

export function FileList({ files }: { files: ChangedFile[] }) {
  return <ul className={styles.files}>
    {files.map(file => {
      const cut = file.path.lastIndexOf("/");
      return <li key={file.path} className={styles.file} data-change={file.change ?? "modified"}>
        <span className={styles.fileIcon}><FileIcon change={file.change} /></span>
        <span className={styles.srOnly}>{changeWord[file.change ?? "modified"]}: </span>
        <span className={styles.path} title={file.path}>
          {cut > 0 ? <span className={styles.dir}>{file.path.slice(0, cut + 1)}</span> : null}
          <span className={styles.base}>{file.path.slice(cut + 1)}</span>
        </span>
        <span className={styles.fileStat}>
          <span className={styles.add}>+{file.additions}</span>
          <span className={styles.del}>−{file.deletions}</span>
        </span>
      </li>;
    })}
  </ul>;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Composer pickers
 * ------------------------------------------------------------------------------------------------------------- */

export interface PickerOption { value: string; label: string; icon?: ReactNode }

/** A compact chip that opens a radio menu. The chip's label and mark crossfade and its width follows the new value. */
export function Picker({ label, value, options, onChange, icon }: { label: string; value: string; options: PickerOption[]; onChange: (value: string) => void; icon?: ReactNode }) {
  const current = options.find(option => option.value === value) ?? options[0];
  return <Menu.Root modal={false}>
    <Menu.Trigger className={styles.chip} aria-label={`${label}: ${current?.label ?? "none"}`}>
      <Swap id={value}>
        <span className={styles.chipValue}>
          {current?.icon ?? icon}
          <span className={styles.chipText}>{current?.label}</span>
        </span>
      </Swap>
      <ChevronDown className={styles.chipChevron} aria-hidden="true" />
    </Menu.Trigger>
    <Menu.Portal>
      <Menu.Content className={styles.menu} align="start" sideOffset={6} collisionPadding={12} loop>
        <Menu.Label className={styles.menuLabel}>{label}</Menu.Label>
        <Menu.RadioGroup value={value} onValueChange={onChange}>
          {options.map(option => <Menu.RadioItem key={option.value} value={option.value} className={styles.menuItem}>
            <span className={styles.menuIcon} aria-hidden="true">{option.icon ?? icon}</span>
            <span className={styles.menuText}>{option.label}</span>
            <Menu.ItemIndicator className={styles.menuCheck}><Check aria-hidden="true" /></Menu.ItemIndicator>
          </Menu.RadioItem>)}
        </Menu.RadioGroup>
      </Menu.Content>
    </Menu.Portal>
  </Menu.Root>;
}
