"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { ArrowDownRight, ArrowUpRight, Check, CircleAlert, CircleCheck, Minus, RotateCw, TriangleAlert } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { Button } from "../../button/button";
import SegmentedControl from "../../segmented-control/segmented-control";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { demoAccount, demoAsOf, demoPeriods } from "./account-health-data";
import type { AccountHealthAccount, AccountHealthAction, AccountHealthPeriod, AccountHealthSignal, AccountSignalStatus } from "./account-health-data";
import { ClaudeMark } from "./account-health-marks";
import styles from "./account-health.module.css";

export type { AccountHealthAccount, AccountHealthAction, AccountHealthPeriod, AccountHealthSignal, AccountSignalStatus } from "./account-health-data";
export { demoAccount, demoPeriods } from "./account-health-data";

export interface AccountHealthModel {
  /** "Claude Sonnet 5.5". */
  name: string;
  /** The model's mark, 14px. Defaults to the Claude mark. */
  mark?: ReactNode;
}

export interface AccountHealthSummaryInput {
  account: AccountHealthAccount;
  period: AccountHealthPeriod;
}

export interface AccountHealthProps {
  /** The customer. Defaults to the Linear sample account. */
  account?: AccountHealthAccount;
  /** One entry per time range, each with its own score, signals, summary and recommended action. Defaults to 30 and 90 day samples. */
  periods?: AccountHealthPeriod[];
  /** Controls the selected period id. Pair with onPeriodChange. */
  period?: string;
  defaultPeriod?: string;
  onPeriodChange?: (period: string) => void;
  /** Writes the risk summary. Return the full text; the card streams it in. Leave it out to use each period's summary, simulated. */
  summarize?: (input: AccountHealthSummaryInput, signal: AbortSignal) => Promise<string>;
  /** Runs the recommended action, such as booking a QBR. Reject to show the error state. Leave it out to simulate it. */
  onAction?: (action: AccountHealthAction, input: AccountHealthSummaryInput, signal: AbortSignal) => Promise<void> | void;
  /** The model credited on the summary. Defaults to Claude Sonnet 5.5. */
  model?: AccountHealthModel;
  /** "Today" for the renewal countdown. Defaults to the current date (the sample account uses Oct 27, 2026). */
  asOf?: Date | string;
  className?: string;
}

type SummaryStatus = "idle" | "thinking" | "streaming" | "done" | "error";
type ActionStatus = "idle" | "running" | "done" | "error";

const DAY = 86_400_000;
const ease = [...motionTokens.ease.standard] as [number, number, number, number];
const fade = { duration: motionTokens.duration.fast, ease };
const defaultModel: AccountHealthModel = { name: "Claude Sonnet 5.5" };

const toDate = (value: Date | string) => typeof value === "string" ? new Date(`${value.length === 10 ? `${value}T00:00:00` : value}`) : value;
const dayStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const formatDate = (date: Date) => date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const noopSubscribe = () => () => {};
const readToday = () => dayStart(new Date());
const readNoDay = (): number | null => null;

const signalMeta: Record<AccountSignalStatus, { label: string; Icon: typeof CircleCheck }> = {
  good: { label: "Good", Icon: CircleCheck },
  watch: { label: "Watch", Icon: CircleAlert },
  risk: { label: "At risk", Icon: TriangleAlert },
};

function scoreBand(score: number): { status: AccountSignalStatus; label: string } {
  if (score >= 75) return { status: "good", label: "Healthy" };
  if (score >= 50) return { status: "watch", label: "Needs attention" };
  return { status: "risk", label: "At risk" };
}

/** Splits text into chunks of 3 to 6 words, so it streams like a chat model. */
function chunkText(text: string) {
  const words = text.split(/(\s+)/).filter(Boolean);
  const sizes = [4, 6, 3, 5];
  const chunks: string[] = [];
  let index = 0;
  while (index < words.length) {
    const take = sizes[chunks.length % sizes.length];
    let chunk = "";
    for (let count = 0; index < words.length && count < take; index++) {
      chunk += words[index];
      if (/\S/.test(words[index])) count++;
    }
    while (index < words.length && !/\S/.test(words[index])) chunk += words[index++];
    chunks.push(chunk);
  }
  return chunks;
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const id = window.setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { window.clearTimeout(id); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
  });
}

/** Sparkline geometry: the same number of points always gives the same path commands, so periods morph point to point. */
const SPARK_W = 64, SPARK_H = 20, SPARK_PAD = 2;
function sparkPoints(trend: number[]) {
  const values = trend.length > 1 ? trend : [trend[0] ?? 0, trend[0] ?? 0];
  const min = Math.min(...values), max = Math.max(...values), range = max - min || 1;
  return values.map((value, index) => [
    +(SPARK_PAD + (index / (values.length - 1)) * (SPARK_W - SPARK_PAD * 2)).toFixed(2),
    +(SPARK_PAD + (1 - (value - min) / range) * (SPARK_H - SPARK_PAD * 2)).toFixed(2),
  ] as const);
}

/**
 * A customer success account health card: the customer and plan, a health score gauge with its trend, a renewal countdown,
 * five signal rows with sparklines and status, and an AI risk summary that ends in one recommended next step.
 * With no props it plays a sample Linear Enterprise account and simulates the summary and the action.
 */
export function AccountHealth({
  account = demoAccount, periods = demoPeriods, period: periodProp, defaultPeriod, onPeriodChange,
  summarize, onAction, model = defaultModel, asOf, className,
}: AccountHealthProps) {
  const reduced = useReducedMotion() ?? false;
  const rootRef = useRef<HTMLElement>(null);
  const isDemo = account === demoAccount;

  const [ownPeriod, setOwnPeriod] = useState(defaultPeriod ?? periods[0]?.id ?? "");
  const periodId = periodProp ?? ownPeriod;
  const current = periods.find(item => item.id === periodId) ?? periods[0];
  const setPeriod = useCallback((next: string) => {
    if (periodProp === undefined) setOwnPeriod(next);
    onPeriodChange?.(next);
  }, [periodProp, onPeriodChange]);

  // Start the entrance when the card first scrolls into view, so a clip or screenshot always opens on it.
  const [started, setStarted] = useState(false);
  useEffect(() => {
    const node = rootRef.current;
    if (!node || started) return;
    if (typeof IntersectionObserver === "undefined") { const id = requestAnimationFrame(() => setStarted(true)); return () => cancelAnimationFrame(id); }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setStarted(true); observer.disconnect(); }
    }, { threshold: .35 });
    observer.observe(node);
    return () => observer.disconnect();
  }, [started]);

  // The renewal countdown needs "today". Without asOf it is read after mount, so server and client markup agree.
  const clientToday = useSyncExternalStore(noopSubscribe, readToday, readNoDay);
  const today = asOf ? dayStart(toDate(asOf)) : isDemo ? dayStart(toDate(demoAsOf)) : clientToday;
  const renewal = toDate(account.renewalDate);
  const daysLeft = today === null ? null : Math.round((dayStart(renewal) - today) / DAY);
  const termStart = account.termStart ? toDate(account.termStart) : new Date(renewal.getFullYear() - 1, renewal.getMonth(), renewal.getDate());
  const termTotal = Math.max(1, dayStart(renewal) - dayStart(termStart));
  const termDone = today === null ? 0 : Math.min(1, Math.max(0, (today - dayStart(termStart)) / termTotal));

  // Score: one motion value drives the number and the arc, so they can never drift apart.
  const score = useMotionValue(0);
  const scoreText = useTransform(score, value => String(Math.round(value)));
  const arc = useTransform(score, value => Math.max(0, Math.min(1, value / 100)));
  const arcOpacity = useTransform(score, value => value < .5 ? 0 : 1);
  const firstScore = useRef(true);
  const target = current?.score ?? 0;
  useEffect(() => {
    if (!started) return;
    if (reduced) { score.jump(target); firstScore.current = false; return; }
    // motion: the score counts up on first reveal (number drawing in); later changes use the standard token.
    const controls = animate(score, target, firstScore.current ? { duration: .56, ease } : { duration: motionTokens.duration.standard, ease });
    firstScore.current = false;
    return () => controls.stop();
  }, [started, target, reduced, score]);

  // Summary: thinking, then fast chunked streaming. A new period or a regenerate aborts the run in flight.
  const [summary, setSummary] = useState<{ status: SummaryStatus; chunks: string[]; shown: number }>({ status: "idle", chunks: [], shown: 0 });
  const [runKey, setRunKey] = useState(0);
  const [hasSummary, setHasSummary] = useState(false);
  const [notice, setNotice] = useState("");
  const latest = useRef({ summarize, account, current, reduced });
  useEffect(() => { latest.current = { summarize, account, current, reduced }; });
  useEffect(() => {
    const { current: period } = latest.current;
    if (!started || !period) return;
    const controller = new AbortController();
    let timer = 0;
    setSummary({ status: "thinking", chunks: [], shown: 0 });
    (async () => {
      try {
        const { summarize: write, account: who, reduced: still } = latest.current;
        const text = write ? await write({ account: who, period }, controller.signal) : (await wait(900, controller.signal), period.summary ?? "");
        if (controller.signal.aborted) return;
        const chunks = chunkText(text.trim());
        if (still || !chunks.length) {
          setSummary({ status: "done", chunks, shown: chunks.length });
          setHasSummary(true);
          return;
        }
        let shown = 1;
        setSummary({ status: "streaming", chunks, shown });
        timer = window.setInterval(() => {
          shown += 1;
          const done = shown >= chunks.length;
          setSummary({ status: done ? "done" : "streaming", chunks, shown });
          if (done) { window.clearInterval(timer); setHasSummary(true); }
        }, 34);
      } catch {
        if (controller.signal.aborted) return;
        setSummary({ status: "error", chunks: [], shown: 0 });
        setNotice("The summary could not be written. Try again.");
      }
    })();
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [started, periodId, runKey]);

  // Recommended action.
  const [action, setAction] = useState<ActionStatus>("idle");
  const actionAbort = useRef<AbortController | null>(null);
  useEffect(() => () => actionAbort.current?.abort(), []);
  const runAction = useCallback(async () => {
    if (!current?.action || action === "running" || action === "done") return;
    const controller = new AbortController();
    actionAbort.current?.abort();
    actionAbort.current = controller;
    setAction("running");
    setNotice("");
    try {
      if (onAction) await onAction(current.action, { account, period: current }, controller.signal);
      else await wait(900, controller.signal);
      if (controller.signal.aborted) return;
      setAction("done");
      setNotice(onAction ? `${current.action.label} done.` : `${current.action.label} done. Simulated, no invite was sent.`);
    } catch {
      if (controller.signal.aborted) return;
      setAction("error");
      setNotice(`${current.action.label} failed. Try again.`);
    }
  }, [action, current, onAction, account]);

  if (!current) {
    return (
      <section ref={rootRef} className={[styles.root, className].filter(Boolean).join(" ")} aria-label={`${account.name} account health`}>
        <p className={styles.empty}>No health data for {account.name} yet. Signals appear after the first sync.</p>
      </section>
    );
  }

  const band = scoreBand(current.score);
  const delta = current.score - current.previousScore;
  const DeltaIcon = delta < 0 ? ArrowDownRight : delta > 0 ? ArrowUpRight : Minus;
  const span = current.spanLabel ?? current.label;
  const deltaText = delta === 0 ? `No change in ${span}` : `${delta > 0 ? "Up" : "Down"} ${Math.abs(delta)} pts in ${span}`;
  const thinking = summary.status === "thinking" || summary.status === "idle";
  const busy = thinking || summary.status === "streaming";
  const headLabel = summary.status === "error" ? "Summary unavailable" : thinking ? `Reading ${current.signals.length} signals` : "Risk summary";
  const ghostTexts = periods.map(item => item.summary).filter((text): text is string => Boolean(text));
  const streamed = summary.chunks.join("");
  if (streamed && !ghostTexts.includes(streamed)) ghostTexts.push(streamed);
  const actionInfo = current.action;
  const actionVisible = hasSummary && Boolean(actionInfo);
  const actionMeta = action === "done" ? actionInfo?.doneLabel ?? "Done" : action === "error" ? "Could not complete. Try again." : actionInfo?.reason ?? "";
  const actionMetaKey = action === "done" || action === "error" ? action : `reason:${current.id}`;

  return (
    <section ref={rootRef} className={[styles.root, className].filter(Boolean).join(" ")} aria-label={`${account.name} account health`}>
      <div className={styles.top}>
        <header className={styles.header}>
          {account.logo ? <span className={styles.logo} aria-hidden="true">{account.logo}</span> : null}
          <div className={styles.identity}>
            <h3 className={styles.name}>{account.name}</h3>
            <p className={styles.meta}>{[account.plan, account.arr].filter(Boolean).join(" · ")}</p>
          </div>
          {periods.length > 1 ? (
            <SegmentedControl className={styles.periods} label="Time range" value={current.id} onValueChange={setPeriod}
              options={periods.map(item => ({ value: item.id, label: item.label }))} />
          ) : null}
        </header>

        <div className={styles.overview}>
          <div className={styles.scoreCell}>
            <div className={styles.gauge} role="img" aria-label={`Health score ${current.score} out of 100, ${band.label.toLowerCase()}`}>
              <svg viewBox="0 0 112 60" width="112" height="60" aria-hidden="true">
                <path className={styles.gaugeTrack} d="M8 56a48 48 0 0 1 96 0" />
                <motion.path className={styles.gaugeValue} data-status={band.status} d="M8 56a48 48 0 0 1 96 0" style={{ pathLength: arc, opacity: arcOpacity }} />
              </svg>
              <motion.span className={styles.scoreNumber} aria-hidden="true">{scoreText}</motion.span>
            </div>
            <div className={styles.scoreText}>
              <span className={styles.band} data-status={band.status}>
                <StatusIcon status={band.status} />
                <span className={styles.truncate}>{band.label}</span>
              </span>
              <Swap swapKey={`${current.id}:${delta}`} className={styles.trend} reduced={reduced}>
                <DeltaIcon size={14} strokeWidth={2} aria-hidden="true" />
                <span className={styles.truncate}>{deltaText}</span>
              </Swap>
            </div>
          </div>

          <div className={styles.renewalCell}>
            <p className={styles.renewalLabel}>
              <span className={styles.truncate}>Renews {formatDate(renewal)}</span>
            </p>
            <span className={styles.term} aria-hidden="true">
              <motion.span className={styles.termFill} initial={{ scaleX: 0 }} animate={{ scaleX: started ? termDone : 0 }}
                transition={/* motion: term bar draws in with the score count-up */ reduced ? { duration: 0 } : { duration: .56, ease }} />
            </span>
            <p className={styles.renewalDays} aria-label={daysLeft === null ? undefined : `${daysLeft} days until renewal`}>
              {daysLeft === null ? <span className={styles.placeholder}>&nbsp;</span>
                : daysLeft > 0 ? <><span className={styles.bigNumber}>{daysLeft}</span><span className={styles.unit}>{daysLeft === 1 ? "day left" : "days left"}</span></>
                  : <span className={styles.unit}>{daysLeft === 0 ? "Renews today" : `Overdue by ${-daysLeft} days`}</span>}
            </p>
          </div>
        </div>
      </div>

      {current.signals.length ? (
        <ul className={styles.signals} aria-label="Signals">
          {current.signals.map((signal, index) => <SignalRow key={signal.id} signal={signal} index={index} started={started} reduced={reduced} />)}
        </ul>
      ) : (
        <p className={styles.noSignals}>No signals synced for this period yet.</p>
      )}

      <div className={styles.ai}>
        <div className={styles.aiHead}>
          <span className={styles.modelMark} aria-hidden="true">{model.mark ?? <ClaudeMark />}</span>
          <Swap swapKey={headLabel} className={styles.aiLabel} reduced={reduced}>
            {thinking ? <TextShimmer>{headLabel}</TextShimmer> : <span className={styles.truncate}>{headLabel}</span>}
          </Swap>
          <span className={styles.modelName}>{model.name}</span>
          <Button variant="ghost" size="sm" className={styles.regenerate} aria-label="Regenerate summary" disabled={busy}
            onClick={() => { setNotice(""); setRunKey(key => key + 1); }}>
            <RotateCw size={14} strokeWidth={2} aria-hidden="true" />
          </Button>
        </div>

        <div className={styles.summary} aria-busy={busy || undefined}>
          {ghostTexts.map((text, index) => <p key={index} className={styles.ghost} aria-hidden="true">{text}</p>)}
          {summary.status === "error" ? (
            <p className={styles.summaryError}>
              <CircleAlert size={14} strokeWidth={2} aria-hidden="true" />
              <span>Claude did not respond. Your signals are unchanged, so try again in a moment.</span>
            </p>
          ) : (
            <p className={styles.summaryText}>
              {summary.chunks.slice(0, summary.shown).map((chunk, index) => (
                <motion.span key={`${runKey}:${periodId}:${index}`} initial={reduced ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: motionTokens.duration.fast, ease: "linear" }}>{chunk}</motion.span>
              ))}
            </p>
          )}
        </div>

        {actionInfo ? (
          <motion.div className={styles.action} initial={false} animate={{ opacity: actionVisible ? 1 : 0, y: actionVisible || reduced ? 0 : 2 }}
            transition={reduced ? { duration: 0 } : { duration: motionTokens.duration.standard, ease }} aria-hidden={!actionVisible || undefined} inert={!actionVisible || undefined}>
            <div className={styles.actionText}>
              <p className={styles.actionTitle}>{actionInfo.title}</p>
              <Swap swapKey={actionMetaKey} className={styles.actionMeta} reduced={reduced} data-tone={action === "error" || action === "done" ? action : undefined}>
                {action === "done" ? <Check size={14} strokeWidth={2} aria-hidden="true" /> : action === "error" ? <CircleAlert size={14} strokeWidth={2} aria-hidden="true" /> : null}
                <span className={styles.truncate}>{actionMeta}</span>
              </Swap>
            </div>
            <Button size="sm" variant={action === "done" ? "secondary" : "primary"} className={styles.actionButton} loading={action === "running"}
              aria-disabled={action === "done" || undefined} onClick={runAction}>
              {action === "done" ? <><Check size={14} strokeWidth={2} aria-hidden="true" />Scheduled</> : action === "error" ? "Try again" : actionInfo.label}
            </Button>
          </motion.div>
        ) : null}
      </div>

      <p className={styles.srOnly} role="status" aria-live="polite">{notice}</p>
    </section>
  );
}

function StatusIcon({ status }: { status: AccountSignalStatus }) {
  const { Icon } = signalMeta[status];
  return <Icon className={styles.statusIcon} data-status={status} size={14} strokeWidth={2} aria-hidden="true" />;
}

/** One clean crossfade for a text swap: old out in 100ms, new in over 160ms with a 2px rise. */
function Swap({ swapKey, className, reduced, children, ...rest }: { swapKey: string; className?: string; reduced: boolean; children: ReactNode; "data-tone"?: string }) {
  return (
    <span className={[styles.swap, className].filter(Boolean).join(" ")} {...rest}>
      <AnimatePresence initial={false}>
        <motion.span key={swapKey} className={styles.swapItem}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0, transition: reduced ? { duration: motionTokens.duration.instant } : fade }}
          exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant, ease } }}>
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function SignalRow({ signal, index, started, reduced }: { signal: AccountHealthSignal; index: number; started: boolean; reduced: boolean }) {
  const meta = signalMeta[signal.status];
  const points = useMemo(() => sparkPoints(signal.trend ?? []), [signal.trend]);
  const d = points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ");
  const last = points[points.length - 1];
  const morph = reduced ? { duration: 0 } : { duration: motionTokens.duration.standard, ease };
  // motion: sparklines draw in on first reveal (chart); the end dot lands once its line has drawn.
  const draw = reduced ? { duration: 0 } : { duration: .4, ease, delay: index * motionTokens.stagger.word };
  return (
    <li className={styles.signal}>
      <span className={styles.source} aria-hidden="true">{signal.source}</span>
      <span className={styles.signalText}>
        <span className={styles.signalLabel}>
          {signal.label}
          {signal.sourceLabel ? <span className={styles.srOnly}>, {signal.sourceLabel.toLowerCase()}</span> : null}
        </span>
        {signal.detail ? <span className={styles.signalDetail}>{signal.detail}</span> : null}
      </span>
      <span className={styles.spark} data-status={signal.status} aria-hidden="true">
        {signal.trend?.length ? (
          <svg viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} width={SPARK_W} height={SPARK_H}>
            <motion.path d={d} initial={{ d, pathLength: 0 }} animate={{ d, pathLength: started ? 1 : 0 }}
              transition={{ d: morph, pathLength: draw }} />
            {last ? <motion.circle r={2.25} initial={{ cx: last[0], cy: last[1], opacity: 0 }} animate={{ cx: last[0], cy: last[1], opacity: started ? 1 : 0 }}
              transition={{ cx: morph, cy: morph, opacity: reduced ? { duration: 0 } : { duration: motionTokens.duration.fast, delay: .32 + index * motionTokens.stagger.word } }} /> : null}
          </svg>
        ) : null}
      </span>
      <span className={styles.value}>{signal.value}</span>
      <span className={styles.status} data-status={signal.status}>
        <StatusIcon status={signal.status} />
        <span>{meta.label}</span>
      </span>
    </li>
  );
}

export default AccountHealth;
