"use client";

import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CalendarCheck, Check, CircleHelp, FileSearch, FileText, Hash, Link2, LockKeyhole, MessagesSquare, ShieldCheck, Sparkles, TextQuote, Undo2, UserRound, UserRoundCheck, WandSparkles } from "lucide-react";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { avatar } from "../../lib/media";
import { motionTokens } from "../../lib/motion-tokens";
import { ClaudeMark, LinearMark, NotionMark, SlackColorMark } from "./ai-feature-launch-marks";
import { TICK } from "./ai-feature-launch-data";
import type { LaunchStep } from "./ai-feature-launch-data";
import styles from "./ai-feature-launch.module.css";

/** One clean crossfade: the outgoing item fades out in 100ms, the new one fades in over 150ms and rises 2px. Both share one grid cell, so nothing reflows. */
export function Swap({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  return (
    <span className={[styles.swap, className].filter(Boolean).join(" ")}>
      <AnimatePresence initial={false}>
        <motion.span
          key={id}
          className={styles.swapItem}
          initial={{ opacity: 0, y: 2 }}
          animate={{ opacity: 1, y: 0, transition: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.enter] } }}
          exit={{ opacity: 0, y: 0, transition: { duration: motionTokens.duration.instant, ease: [...motionTokens.ease.standard] } }}
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Chunked streaming as a pure function of time: `size` words per tick, each chunk only fades in. */
function chunked(text: string, size = 3) {
  const words = text.split(" ");
  const chunks: string[] = [];
  for (let index = 0; index < words.length; index += size) chunks.push(words.slice(index, index + size).join(" "));
  return chunks;
}
function revealed(start: number, time: number, total: number) {
  return time < start ? 0 : Math.min(total, Math.floor((time - start) / TICK) + 1);
}
function Stream({ chunks, shown, offset = 0 }: { chunks: string[]; shown: number; offset?: number }) {
  return <>{chunks.slice(0, Math.max(0, shown - offset)).map((chunk, index) => <span key={index} className={styles.chunk}>{index ? " " : ""}{chunk}</span>)}</>;
}

const claude = <ClaudeMark className={styles.claudeMark} width={14} height={14} aria-hidden="true" />;

/* Step 1: inline rewrite --------------------------------------------------------------------- */

const draft = "hey all, pricing page is basically done i think but we still need someone to double check the numbers before friday";
const rewrite = chunked("The pricing page is nearly done. Could someone double-check the numbers before Friday's launch?");
const REWRITE_AT = 2120;

export function RewriteDemo({ time }: { time: number }) {
  const rewritten = time >= REWRITE_AT && time < 6000;
  const selected = time >= 480 && time < 4400;
  const bar = time >= 800 && time < 4400 ? (time < 1320 ? "prompt" : time < REWRITE_AT ? "working" : "review") : null;
  return (
    <div className={styles.panel}>
      <div className={styles.miniHead}>
        <FileText size={14} aria-hidden="true" />
        <span className={styles.miniTitle}>Q4 launch notes</span>
        <span className={styles.miniMeta}>Edited just now</span>
      </div>
      <Swap id={rewritten ? "rewrite" : "draft"} className={styles.docText}>
        <span className={styles.selection} data-selected={selected || undefined}>
          {rewritten ? <Stream chunks={rewrite} shown={revealed(REWRITE_AT, time, rewrite.length)} /> : draft}
        </span>
      </Swap>
      <AnimatePresence initial={false}>
        {bar ? (
          <motion.div
            key="bar"
            className={styles.toolbar}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0, transition: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.enter] } }}
            exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }}
          >
            <Swap id={bar} className={styles.toolbarSwap}>
              {bar === "prompt" ? <span className={styles.toolbarRow}><WandSparkles size={14} aria-hidden="true" />Improve writing</span>
                : bar === "working" ? <span className={styles.toolbarRow}>{claude}<TextShimmer>Rewriting</TextShimmer></span>
                : (
                  <span className={styles.toolbarRow}>
                    <span className={styles.toolbarAction} data-tone="accent" data-pressed={time >= 3960 || undefined}><Check size={14} aria-hidden="true" />Accept</span>
                    <span className={styles.toolbarAction}>Discard</span>
                  </span>
                )}
            </Swap>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/* Step 2: thread summary --------------------------------------------------------------------- */

const thread = [
  { id: "sofia-ramirez", name: "Sofia", text: "Can we move launch to Tuesday? Pricing still needs a pass." },
  { id: "daniel-kim", name: "Daniel", text: "Tuesday works. I'll update the changelog tonight." },
  { id: "chloe-nguyen", name: "Chloe", text: "Are we doing 15% or 20% off annual plans?" },
] as const;
const summary = [
  { icon: CalendarCheck, chunks: chunked("Launch moves to Tuesday, Nov 3") },
  { icon: UserRound, chunks: chunked("Sofia owns the final pricing check") },
  { icon: CircleHelp, chunks: chunked("Open: 15% or 20% off annual plans") },
];
const SUMMARY_AT = 1520;
const summaryOffsets = summary.reduce<number[]>((acc, item, index) => [...acc, index ? acc[index - 1] + summary[index - 1].chunks.length : 0], []);
const summaryTotal = summary.reduce((sum, item) => sum + item.chunks.length, 0);

export function SummaryDemo({ time }: { time: number }) {
  const summarized = time >= SUMMARY_AT && time < 6000;
  const pill = time < 700 || time >= 6000 ? "idle" : time < SUMMARY_AT ? "working" : "done";
  const shown = revealed(SUMMARY_AT, time, summaryTotal);
  return (
    <div className={styles.panel}>
      <div className={styles.miniHead}>
        <Hash size={14} aria-hidden="true" />
        <span className={styles.miniTitle}>launch-q4</span>
        <span className={styles.miniMetaInline}>42 replies</span>
        <span className={styles.miniPill} data-state={pill}>
          <Swap id={pill} className={styles.miniPillSwap}>
            {pill === "idle" ? <span className={styles.toolbarRow}><Sparkles size={14} aria-hidden="true" />Summarize</span>
              : pill === "working" ? <span className={styles.toolbarRow}>{claude}<TextShimmer>Summarizing</TextShimmer></span>
              : <span className={styles.toolbarRow}><Check size={14} aria-hidden="true" />Summarized</span>}
          </Swap>
        </span>
      </div>
      <Swap id={summarized ? "summary" : "thread"} className={styles.rows}>
        {summarized ? (
          <span className={styles.rowList}>
            {summary.map((item, index) => {
              const Icon = item.icon;
              const visible = shown > summaryOffsets[index];
              return (
                <span key={index} className={styles.sumRow}>
                  {visible ? <Icon size={14} className={`${styles.sumIcon} ${styles.chunk}`} aria-hidden="true" /> : <span className={styles.sumIconSpace} />}
                  <span className={styles.truncate}><Stream chunks={item.chunks} shown={shown} offset={summaryOffsets[index]} /></span>
                </span>
              );
            })}
          </span>
        ) : (
          <span className={styles.rowList}>
            {thread.map(message => (
              <span key={message.id} className={styles.threadRow}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={styles.avatar} src={avatar(message.id)} alt="" width={20} height={20} />
                <span className={styles.threadName}>{message.name}</span>
                <span className={styles.threadText}>{message.text}</span>
              </span>
            ))}
          </span>
        )}
      </Swap>
    </div>
  );
}

/* Step 3: ask the workspace ------------------------------------------------------------------ */

const answer = chunked("Annual plans get 20% off, agreed in Monday's pricing review. It ships with the new pricing page on Tuesday, Nov 3.");
const ANSWER_AT = 1520;
const SOURCES_AT = ANSWER_AT + answer.length * TICK + 200;
const sources = [
  { mark: <NotionMark width={14} height={14} aria-hidden="true" />, label: "Pricing review" },
  { mark: <LinearMark width={14} height={14} aria-hidden="true" />, label: "GRO-412" },
  { mark: <SlackColorMark width={14} height={14} aria-hidden="true" />, label: "#launch-q4" },
];

export function AskDemo({ time }: { time: number }) {
  const live = time >= 160 && time < 6000;
  const phase = time < 640 ? "idle" : time < ANSWER_AT ? "working" : "answer";
  return (
    <div className={styles.panel}>
      <AnimatePresence initial={false}>
        {live ? (
          <motion.div
            key="conversation"
            className={styles.conversation}
            initial={{ opacity: 0, y: 2 }}
            animate={{ opacity: 1, y: 0, transition: { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.enter] } }}
            exit={{ opacity: 0, transition: { duration: motionTokens.duration.fast } }}
          >
            <span className={styles.bubble}>What did we decide on annual pricing?</span>
            <span className={styles.answerRow} data-visible={phase !== "idle" || undefined}>
              {claude}
              <Swap id={phase === "answer" ? "answer" : "working"} className={styles.answerSwap}>
                {phase === "answer" ? <span><Stream chunks={answer} shown={revealed(ANSWER_AT, time, answer.length)} /></span> : <TextShimmer>Searching 3 sources</TextShimmer>}
              </Swap>
            </span>
            {time >= SOURCES_AT ? (
              <span className={styles.sources}>
                {sources.map((source, index) => (
                  <span key={source.label} className={`${styles.source} ${styles.chunk}`} style={{ animationDelay: `${index * 40}ms` }}>
                    {source.mark}
                    <span className={styles.truncate}>{source.label}</span>
                  </span>
                ))}
              </span>
            ) : null}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/* Default tour ------------------------------------------------------------------------------- */

export const defaultLaunchSteps: LaunchStep[] = [
  {
    id: "rewrite",
    title: "Rewrite anything in place",
    description: "Select any text and AI rewrites it in your team's voice, right where you write.",
    benefits: [
      { icon: WandSparkles, label: "Fixes tone, clarity and grammar" },
      { icon: Link2, label: "Keeps your links and formatting" },
      { icon: Undo2, label: "Undo any change in one keystroke" },
    ],
    demo: time => <RewriteDemo time={time} />,
    posterTime: 3400,
  },
  {
    id: "summarize",
    title: "Catch up on any thread",
    description: "Turn a long discussion into its decisions, owners and open questions.",
    benefits: [
      { icon: MessagesSquare, label: "Turns 42 replies into three lines" },
      { icon: UserRoundCheck, label: "Finds decisions, owners and dates" },
      { icon: TextQuote, label: "Every point links to its message" },
    ],
    demo: time => <SummaryDemo time={time} />,
    posterTime: 3600,
  },
  {
    id: "ask",
    title: "Ask your whole workspace",
    description: "Get answers from your docs, issues and chats, with every source linked.",
    benefits: [
      { icon: FileSearch, label: "Answers cite the pages they used" },
      { icon: LockKeyhole, label: "Respects every page permission" },
      { icon: ShieldCheck, label: "Never used to train models" },
    ],
    demo: time => <AskDemo time={time} />,
    posterTime: 3600,
  },
];
