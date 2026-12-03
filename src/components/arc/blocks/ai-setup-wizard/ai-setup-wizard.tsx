"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowUp, CircleAlert, CircleCheck, CircleDashed, CornerDownRight, LockKeyhole, Square } from "lucide-react";
import { Button } from "../../button/button";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Switch } from "../../switch/switch";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import {
  defaultGuardrails, defaultModels, defaultSources, defaultSuggestions, defaultTones, simulateAsk, simulateConnect, simulateGoLive,
} from "./ai-setup-wizard-data";
import type { WizardAnswer, WizardConfig, WizardGuardrail, WizardModel, WizardOption, WizardSource } from "./ai-setup-wizard-data";
import { AnswerText, Citations, ModelCards, SourceRow, Stepper, Swap, chunkAnswer, ease, fmt, glide } from "./ai-setup-wizard-parts";
import type { SourceState, StepDef } from "./ai-setup-wizard-parts";
import { NorthwindMark } from "./ai-setup-wizard-marks";
import styles from "./ai-setup-wizard.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export type { WizardAnswer, WizardCitation, WizardConfig, WizardGuardrail, WizardModel, WizardOption, WizardSource } from "./ai-setup-wizard-data";
export { defaultGuardrails, defaultModels, defaultSources, defaultSuggestions, defaultTones, simulateAsk, simulateConnect, simulateGoLive } from "./ai-setup-wizard-data";

export interface AiSetupWizardProps {
  /** The AI feature being turned on, used in the title and the confirmation. */
  featureName?: string;
  /** One line under the title, such as who gets the feature. */
  audience?: string;
  /** The company or product mark left of the title, drawn at 24px. Defaults to the Northwind sample mark; pass null to hide it. */
  logo?: ReactNode;
  /** Data sources offered in step 1. */
  sources?: WizardSource[];
  /** Models offered in step 2, shown as three cards. */
  models?: WizardModel[];
  /** Tone options for the segmented control in step 2. */
  tones?: WizardOption[];
  /** Guardrail toggles in step 2. Three fit the card. */
  guardrails?: WizardGuardrail[];
  /** Sample questions offered in step 3 before the first test. */
  suggestions?: string[];
  defaultModelId?: string;
  defaultTone?: string;
  /** Connects and syncs one source. Call report with 0 to 1 as items arrive; resolve when the sync is done, reject with an Error to show it on the row. Simulated when left out. */
  onConnect?: (source: WizardSource, report: (progress: number) => void, signal: AbortSignal) => Promise<void>;
  /** Answers a test question with the current config. Simulated when left out. */
  onAsk?: (question: string, config: WizardConfig, signal: AbortSignal) => Promise<WizardAnswer>;
  /** Turns the feature on. Resolve to show the confirmation, reject to show the error in the footer. Simulated when left out. */
  onGoLive?: (config: WizardConfig, signal: AbortSignal) => Promise<void>;
  /** Called with 0, 1 or 2 for the steps and 3 for the live confirmation. */
  onStepChange?: (step: number) => void;
  onConfigChange?: (config: WizardConfig) => void;
  /** Plays the whole flow on its own and loops, until someone interacts. Defaults to true when no onConnect, onAsk or onGoLive is passed. */
  autoPlay?: boolean;
  className?: string;
}

type TestStatus = "idle" | "thinking" | "streaming" | "done" | "stopped" | "error";
interface TestState { status: TestStatus; question: string; answer: WizardAnswer | null; shown: number; startedAt: number; elapsed: number; error?: string }

const steps: StepDef[] = [
  { label: "Connect data", short: "Connect" },
  { label: "Choose behavior", short: "Behavior" },
  { label: "Test it", short: "Test" },
];
const idleTest: TestState = { status: "idle", question: "", answer: null, shown: 0, startedAt: 0, elapsed: 0 };
const idleSource: SourceState = { phase: "idle", progress: 0 };

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) return reject(signal.reason);
  const id = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { window.clearTimeout(id); reject(signal.reason); }, { once: true });
});
const message = (error: unknown, fallback: string) => error instanceof Error && error.message ? error.message : fallback;
const initialGuardrails = (list: WizardGuardrail[]) => Object.fromEntries(list.map(item => [item.id, item.defaultOn ?? false]));

/**
 * A three step setup card for turning on an AI feature: connect data sources with live sync progress, choose the model,
 * tone and guardrails, then test a question that streams an answer with citations before going live. With no props it
 * plays the Ask Northwind support assistant sample, simulated end to end.
 */
export function AiSetupWizard({
  featureName = "Ask Northwind",
  audience = "Answers for 48 agents in Northwind support",
  logo = <NorthwindMark />,
  sources = defaultSources,
  models = defaultModels,
  tones = defaultTones,
  guardrails = defaultGuardrails,
  suggestions = defaultSuggestions,
  defaultModelId,
  defaultTone,
  onConnect,
  onAsk,
  onGoLive,
  onStepChange,
  onConfigChange,
  autoPlay,
  className,
}: AiSetupWizardProps) {
  const reduced = useReducedMotion() ?? false;
  const inputId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [furthest, setFurthest] = useState(0);
  const [sourceState, setSourceState] = useState<Record<string, SourceState>>({});
  const [modelId, setModelId] = useState(defaultModelId ?? models[0]?.id ?? "");
  const [tone, setTone] = useState(defaultTone ?? tones[0]?.value ?? "");
  const [rails, setRails] = useState<Record<string, boolean>>(() => initialGuardrails(guardrails));
  const [question, setQuestion] = useState("");
  const [test, setTest] = useState<TestState>(idleTest);
  const [going, setGoing] = useState(false);
  const [goError, setGoError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [publishes, setPublishes] = useState(0);
  const [notice, setNotice] = useState("");
  const connects = useRef(new Map<string, AbortController>());
  const asking = useRef<AbortController | null>(null);
  const publishing = useRef<AbortController | null>(null);
  const autoRun = useRef<AbortController | null>(null);
  const visible = useRef(true);
  const answerRef = useRef<HTMLDivElement>(null);

  const simulated = !onConnect && !onAsk && !onGoLive;
  const playing = (autoPlay ?? simulated) && !reduced;
  const syncedIds = sources.filter(source => sourceState[source.id]?.phase === "synced").map(source => source.id);
  const syncingCount = sources.filter(source => { const phase = sourceState[source.id]?.phase; return phase === "syncing" || phase === "connecting"; }).length;
  const documents = sources.reduce((sum, source) => sum + (syncedIds.includes(source.id) ? source.count : 0), 0);
  const model = models.find(item => item.id === modelId) ?? models[0];
  const toneLabel = tones.find(item => item.value === tone)?.label ?? tone;
  const railsOn = guardrails.filter(item => rails[item.id]).length;
  const config: WizardConfig = useMemo(() => ({ sources: syncedIds, modelId, tone, guardrails: rails }), [syncedIds.join(","), modelId, tone, rails]); // eslint-disable-line react-hooks/exhaustive-deps
  const chunks = useMemo(() => test.answer ? chunkAnswer(test.answer.text) : [], [test.answer]);

  const announce = (text: string) => setNotice(text);

  useEffect(() => { onConfigChange?.(config); }, [config]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onStepChange?.(step); }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  // Abort everything in flight when the card goes away.
  useEffect(() => () => {
    connects.current.forEach(controller => controller.abort());
    asking.current?.abort();
    publishing.current?.abort();
  }, []);

  // Streaming: three to six words every 34ms, each chunk only fades in.
  useEffect(() => {
    if (test.status !== "streaming") return;
    const finished = reduced || test.shown >= chunks.length;
    const id = window.setTimeout(() => {
      if (!finished) { setTest(current => ({ ...current, shown: current.shown + 1 })); return; }
      setTest(current => ({ ...current, status: "done", shown: chunks.length, elapsed: performance.now() - current.startedAt }));
      announce(`Answer ready with ${test.answer?.citations.length ?? 0} sources.${simulated ? " Simulated, nothing was sent." : ""}`);
    }, finished && reduced ? 0 : 34);
    return () => window.clearTimeout(id);
  }, [test.status, test.shown, chunks.length, reduced]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the newest words in view if an answer runs longer than the panel.
  useEffect(() => {
    const node = answerRef.current;
    if (node && test.status === "streaming") node.scrollTop = node.scrollHeight;
  }, [test.shown, test.status]);

  const goTo = (target: number) => {
    if (target === step) return;
    setDir(target > step ? 1 : -1);
    setStep(target);
    setFurthest(current => Math.max(current, Math.min(target, 2)));
    if (target < 3) announce(`Step ${target + 1} of 3, ${steps[target].label}.`);
  };

  const connect = (source: WizardSource) => {
    connects.current.get(source.id)?.abort();
    const controller = new AbortController();
    connects.current.set(source.id, controller);
    const set = (state: SourceState) => setSourceState(current => ({ ...current, [source.id]: state }));
    set({ phase: "connecting", progress: 0 });
    const report = (progress: number) => { if (!controller.signal.aborted) set({ phase: "syncing", progress: Math.min(1, Math.max(0, progress)) }); };
    (onConnect ?? simulateConnect)(source, report, controller.signal).then(() => {
      if (controller.signal.aborted) return;
      set({ phase: "synced", progress: 1 });
      announce(`${source.name} synced, ${fmt(source.count)} ${source.unit}.${onConnect ? "" : " Simulated, nothing was sent."}`);
    }, error => {
      if (controller.signal.aborted) return;
      set({ phase: "error", progress: 0, error: message(error, "Try again.") });
      announce(`Couldn't connect ${source.name}.`);
    });
  };

  const ask = (text: string) => {
    const value = text.trim();
    if (!value) return;
    asking.current?.abort();
    const controller = new AbortController();
    asking.current = controller;
    setQuestion("");
    setTest({ ...idleTest, status: "thinking", question: value, startedAt: performance.now() });
    (onAsk ?? simulateAsk)(value, config, controller.signal).then(answer => {
      if (!controller.signal.aborted) setTest(current => ({ ...current, status: "streaming", answer, shown: 0 }));
    }, error => {
      if (controller.signal.aborted) return;
      setTest(current => ({ ...current, status: "error", error: message(error, "Something went wrong.") }));
      announce("Couldn't get an answer.");
    });
  };

  const stop = () => {
    asking.current?.abort();
    setTest(current => ({ ...current, status: current.status === "streaming" ? "stopped" : "idle" }));
    announce("Stopped.");
  };

  const goLive = () => {
    publishing.current?.abort();
    const controller = new AbortController();
    publishing.current = controller;
    setGoing(true);
    setGoError(null);
    (onGoLive ?? simulateGoLive)(config, controller.signal).then(() => {
      if (controller.signal.aborted) return;
      setGoing(false);
      setLive(true);
      setPublishes(count => count + 1);
      setDir(1);
      setStep(3);
      announce(`${featureName} is live.${onGoLive ? "" : " Simulated, nothing went live."}`);
    }, error => {
      if (controller.signal.aborted) return;
      setGoing(false);
      setGoError(message(error, "Try again."));
      announce("Couldn't go live.");
    });
  };

  const reset = () => {
    connects.current.forEach(controller => controller.abort());
    connects.current.clear();
    asking.current?.abort();
    publishing.current?.abort();
    setDir(-1);
    setStep(0);
    setFurthest(0);
    setSourceState({});
    setModelId(defaultModelId ?? models[0]?.id ?? "");
    setTone(defaultTone ?? tones[0]?.value ?? "");
    setRails(initialGuardrails(guardrails));
    setQuestion("");
    setTest(idleTest);
    setGoing(false);
    setGoError(null);
    setLive(false);
    setPublishes(0);
  };

  // The self playing demo reads fresh state and handlers through refs.
  const latest = useRef({ step, sourceState, test });
  latest.current = { step, sourceState, test };
  const actions = useRef({ connect, goTo, ask, goLive, reset, setTone, setRails, setQuestion });
  actions.current = { connect, goTo, ask, goLive, reset, setTone, setRails, setQuestion };

  useEffect(() => {
    const node = rootRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => { visible.current = entry.isIntersecting; });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!playing) return;
    const controller = new AbortController();
    autoRun.current = controller;
    const signal = controller.signal;
    // Waits only count while the card is on screen, so the loop pauses off screen.
    const pause = async (ms: number) => { let left = ms; while (left > 0) { await sleep(50, signal); if (visible.current) left -= 50; } };
    const until = async (done: () => boolean) => { while (!done()) await sleep(50, signal); };
    const picks = sources.slice(0, 3);
    const sample = suggestions[0] ?? "How do I issue a partial refund?";
    (async () => {
      for (;;) {
        await pause(800);
        for (const source of picks) { actions.current.connect(source); await pause(360); }
        await until(() => picks.every(source => latest.current.sourceState[source.id]?.phase === "synced"));
        await pause(650);
        actions.current.goTo(1);
        await pause(850);
        if (tones[1]) actions.current.setTone(tones[1].value);
        await pause(650);
        const off = guardrails.find(item => !item.defaultOn);
        if (off) actions.current.setRails(current => ({ ...current, [off.id]: true }));
        await pause(800);
        actions.current.goTo(2);
        await pause(600);
        for (let index = 2; index <= sample.length; index += 2) { actions.current.setQuestion(sample.slice(0, index)); await sleep(22, signal); }
        actions.current.setQuestion(sample);
        await pause(260);
        actions.current.ask(sample);
        await until(() => latest.current.test.status === "done");
        await pause(1500);
        actions.current.goLive();
        await until(() => latest.current.step === 3);
        await pause(3200);
        actions.current.reset();
      }
    })().catch(() => {});
    return () => controller.abort();
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Any real interaction hands the card over to the person.
  const takeOver = () => { autoRun.current?.abort(); autoRun.current = null; };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (test.status === "thinking" || test.status === "streaming") stop(); else ask(question);
  };

  const busy = test.status === "thinking" || test.status === "streaming";
  const canContinue = step === 0 ? syncedIds.length > 0 : true;
  const primaryLabel = step === 3 ? "Edit setup" : step === 2 ? (goError ? "Try again" : live ? "Publish changes" : "Go live") : "Continue";
  const onPrimary = () => {
    if (step === 3) goTo(1);
    else if (step === 2) goLive();
    else goTo(step + 1);
  };

  const footerMeta = (() => {
    if (step === 0) {
      if (syncedIds.length) return `${syncedIds.length} ${syncedIds.length === 1 ? "source" : "sources"} · ${fmt(documents)} documents`;
      if (syncingCount) return `Syncing ${syncingCount} ${syncingCount === 1 ? "source" : "sources"}`;
      return "Connect at least one source";
    }
    if (step === 1) return `${model?.shortName ?? model?.name} · ${toneLabel} · ${railsOn} ${railsOn === 1 ? "guardrail" : "guardrails"} on`;
    if (step === 2) {
      if (goError) return `Couldn't go live. ${goError}`;
      if (test.status === "done") return `Answered in ${(test.elapsed / 1000).toFixed(1)}s by ${model?.shortName ?? model?.name}`;
      if (busy) return `Answering with ${model?.shortName ?? model?.name}`;
      if (test.status === "error") return "Test failed";
      return simulated ? "Simulated, nothing is sent" : "Test before you go live";
    }
    return simulated ? "Simulated, nothing went live" : `${featureName} is live`;
  })();

  const pageMotion = {
    initial: (d: number) => ({ x: reduced ? 0 : d * 32, opacity: 0 }),
    center: { x: 0, opacity: 1, transition: { x: glide, opacity: { duration: motionTokens.duration.fast, ease } } },
    exit: (d: number) => ({ x: reduced ? 0 : d * -32, opacity: 0, transition: { x: glide, opacity: { duration: motionTokens.duration.instant, ease } } }),
  };

  return (
    <div ref={rootRef} className={[styles.root, className].filter(Boolean).join(" ")} onPointerDownCapture={takeOver} onKeyDownCapture={takeOver}>
      <header className={styles.header}>
        <div className={styles.brand}>
          {logo ? <span className={styles.logo} aria-hidden="true">{logo}</span> : null}
          <div className={styles.headText}>
            <h3 className={styles.title}>Set up {featureName}</h3>
            <p className={styles.audience}>{audience}</p>
          </div>
        </div>
        <span className={styles.status} data-live={live || undefined}>
          <span className={styles.statusIcon} aria-hidden="true">
            <Swap id={live ? "live" : "draft"} reduced={reduced} className={styles.glyphInner}>
              {live ? <CircleCheck size={14} strokeWidth={2.25} /> : <CircleDashed size={14} strokeWidth={2.25} />}
            </Swap>
          </span>
          <span className={styles.statusText}><Swap id={live ? "live" : "draft"} reduced={reduced}>{live ? "Live" : "Draft"}</Swap></span>
        </span>
      </header>

      <Stepper steps={steps} current={Math.min(step, 2)} furthest={furthest} done={step === 3} onSelect={goTo} reduced={reduced} />

      <div className={styles.viewport}>
        <AnimatePresence initial={false} custom={dir}>
          <motion.section key={step} className={styles.page} custom={dir} variants={pageMotion} initial="initial" animate="center" exit="exit"
            aria-label={step < 3 ? steps[step].label : "Live"}>
            {step === 0 ? (
              <>
                <div className={styles.labelRow}><span>Sources</span><span className={styles.labelMeta}><span><span className={styles.num}>{syncedIds.length}</span> of {sources.length} connected</span></span></div>
                <ul className={styles.list}>
                  {sources.slice(0, 4).map(source => (
                    <SourceRow key={source.id} source={source} state={sourceState[source.id] ?? idleSource} onConnect={() => connect(source)} reduced={reduced} />
                  ))}
                </ul>
                <p className={styles.hint}><LockKeyhole size={14} strokeWidth={2} aria-hidden="true" /><span>Read only. Answers respect each source&apos;s permissions.</span></p>
              </>
            ) : step === 1 ? (
              <>
                <div className={styles.labelRow}><span>Model</span></div>
                <ModelCards models={models.slice(0, 3)} value={modelId} onChange={setModelId} />
                <div className={[styles.list, styles.settings].join(" ")}>
                  <div className={styles.setRow}>
                    <span className={styles.setLabel}>Tone</span>
                    <SegmentedControl className={styles.tone} options={tones} value={tone} onValueChange={setTone} label="Tone" />
                  </div>
                  {guardrails.slice(0, 3).map(item => (
                    <label key={item.id} className={styles.setRow} htmlFor={`${inputId}-${item.id}`}>
                      <span className={styles.setLabel}>{item.label}</span>
                      <Switch id={`${inputId}-${item.id}`} checked={rails[item.id] ?? false} onCheckedChange={next => setRails(current => ({ ...current, [item.id]: next }))} aria-label={item.label} />
                    </label>
                  ))}
                </div>
              </>
            ) : step === 2 ? (
              <>
                <div className={styles.labelRow}>
                  <label htmlFor={inputId}>Test question</label>
                  <span className={styles.labelMeta}><span className={styles.metaMark} aria-hidden="true">{model?.mark}</span>{model?.name}</span>
                </div>
                <form className={styles.composer} onSubmit={submit}>
                  <input id={inputId} className={styles.input} value={question} onChange={event => setQuestion(event.target.value)} placeholder="Ask what your team asks every week" autoComplete="off" />
                  <button type="submit" className={styles.send} disabled={!busy && !question.trim()} aria-label={busy ? "Stop" : "Ask"}>
                    <Swap id={busy ? "stop" : "send"} reduced={reduced} className={styles.glyphInner}>
                      {busy ? <Square size={12} strokeWidth={0} fill="currentColor" /> : <ArrowUp size={16} strokeWidth={2.25} />}
                    </Swap>
                  </button>
                </form>
                <div className={styles.answer}>
                  <AnimatePresence mode="popLayout" initial={false}>
                    {test.status === "idle" ? (
                      <motion.div key="empty" className={styles.empty} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: motionTokens.duration.fast, ease } }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }}>
                        <p className={styles.emptyText}>Answers only use the {syncedIds.length === 1 ? "source" : `${syncedIds.length} sources`} you connected. Try one of these:</p>
                        <ul className={styles.suggestions}>
                          {suggestions.slice(0, 3).map(item => (
                            <li key={item}><button type="button" className={styles.suggestion} onClick={() => ask(item)}><CornerDownRight size={14} strokeWidth={2} aria-hidden="true" /><span className={styles.truncate}>{item}</span></button></li>
                          ))}
                        </ul>
                      </motion.div>
                    ) : (
                      <motion.div key={`answer-${test.startedAt}`} className={styles.result} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: motionTokens.duration.fast, ease } }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }}>
                        <p className={styles.question}>{test.question}</p>
                        <div ref={answerRef} className={styles.answerBody} aria-live="off">
                          {test.status === "thinking" ? (
                            <TextShimmer className={styles.thinking}>{`Searching ${fmt(documents)} documents`}</TextShimmer>
                          ) : test.status === "error" ? (
                            <div className={styles.error}>
                              <span className={styles.errorText}><CircleAlert size={14} strokeWidth={2.25} aria-hidden="true" />{`Couldn't get an answer. ${test.error ?? ""}`}</span>
                              <Button variant="secondary" size="sm" onClick={() => ask(test.question)}>Retry</Button>
                            </div>
                          ) : (
                            <AnswerText chunks={chunks} shown={test.shown} />
                          )}
                          {test.status === "stopped" ? <p className={styles.stopped}>Stopped</p> : null}
                        </div>
                        <Citations citations={test.answer?.citations ?? []} sources={sources} visible={test.status === "done"} reduced={reduced} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </>
            ) : (
              <div className={styles.live}>
                <svg className={styles.liveCheck} viewBox="0 0 40 40" aria-hidden="true">
                  <motion.circle cx="20" cy="20" r="18.25" fill="none" stroke="currentColor" strokeWidth="1.5" initial={{ pathLength: reduced ? 1 : 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }} transition={{ duration: motionTokens.duration.considered, ease }} />
                  <motion.path d="M13 20.5l4.75 4.75L27.5 15.5" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: reduced ? 1 : 0 }} animate={{ pathLength: 1 }} transition={{ duration: motionTokens.duration.standard, ease, delay: reduced ? 0 : motionTokens.duration.standard }} />
                </svg>
                <h4 className={styles.liveTitle}>{publishes > 1 ? "Your changes are live" : `${featureName} is live`}</h4>
                <p className={styles.liveText}>Agents can ask it from any ticket. It answers from {syncedIds.length} {syncedIds.length === 1 ? "source" : "sources"} and cites each one.</p>
                <dl className={styles.summary}>
                  <div className={styles.sumRow}>
                    <dt>Sources</dt>
                    <dd><span className={styles.marks} aria-hidden="true">{sources.filter(source => syncedIds.includes(source.id)).map(source => <span key={source.id} className={styles.sumMark}>{source.mark}</span>)}</span>{fmt(documents)} documents</dd>
                  </div>
                  <div className={styles.sumRow}>
                    <dt>Model</dt>
                    <dd><span className={styles.sumMark} aria-hidden="true">{model?.mark}</span>{model?.name}</dd>
                  </div>
                  <div className={styles.sumRow}>
                    <dt>Behavior</dt>
                    <dd>{toneLabel} · {railsOn} {railsOn === 1 ? "guardrail" : "guardrails"} on</dd>
                  </div>
                </dl>
              </div>
            )}
          </motion.section>
        </AnimatePresence>
      </div>

      <footer className={styles.footer}>
        <span className={styles.footerMeta} data-tone={step === 2 && goError ? "danger" : undefined}>
          <Swap id={`${step}-${goError ? "error" : test.status === "done" ? "done" : "base"}`} reduced={reduced} className={styles.footerMetaInner}>
            {step === 2 && goError ? <CircleAlert size={14} strokeWidth={2.25} aria-hidden="true" /> : null}<span className={styles.truncate}>{footerMeta}</span>
          </Swap>
        </span>
        <div className={styles.actions}>
          <Button variant="ghost" className={styles.back} data-hidden={step === 0 || step === 3 || undefined} disabled={step === 0 || step === 3 || going} onClick={() => goTo(step - 1)}>Back</Button>
          <Button variant={step === 3 ? "secondary" : "primary"} disabled={!canContinue} loading={going} onClick={onPrimary}>{going ? "Going live" : primaryLabel}</Button>
        </div>
      </footer>

      <p className={styles.srOnly} role="status" aria-live="polite">{notice}</p>
    </div>
  );
}

export default AiSetupWizard;
