"use client";

import { useRef } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, CircleAlert, CircleCheck } from "lucide-react";
import { Button } from "../../button/button";
import type { WizardCitation, WizardModel, WizardSource } from "./ai-setup-wizard-data";
import styles from "./ai-setup-wizard.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export const ease = [0.22, 1, 0.36, 1] as [number, number, number, number];
export const glide = { ...motionTokens.spring.snappy } as const;
export const fmt = (value: number) => value.toLocaleString("en-US");

/** A single crossfade between two small pieces of content that share one slot. */
export function Swap({ id, children, className, reduced }: { id: string; children: ReactNode; className?: string; reduced: boolean }) {
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span key={id} className={className} initial={{ opacity: 0, y: reduced ? 0 : 2 }} animate={{ opacity: 1, y: 0, transition: { duration: motionTokens.duration.fast, ease } }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant, ease } }}>
        {children}
      </motion.span>
    </AnimatePresence>
  );
}

export interface StepDef { label: string; short: string }

export function Stepper({ steps, current, furthest, done, onSelect, reduced }: { steps: StepDef[]; current: number; furthest: number; done: boolean; onSelect: (index: number) => void; reduced: boolean }) {
  return (
    <ol className={styles.stepper} aria-label="Setup steps">
      {steps.map((step, index) => {
        const complete = done || index < current;
        const active = !done && index === current;
        const reachable = index <= furthest && !active;
        const state = complete ? "done" : active ? "current" : "upcoming";
        return (
          <li key={step.label} className={styles.stepItem}>
            <button type="button" className={styles.step} data-state={state} disabled={!reachable} aria-current={active ? "step" : undefined} onClick={() => onSelect(index)}>
              <span className={styles.bar} aria-hidden="true">
                <motion.span className={styles.barFill} initial={false} animate={{ scaleX: complete || active ? 1 : 0 }} transition={reduced ? { duration: 0 } : glide} />
              </span>
              <span className={styles.stepLabel}>
                <span className={styles.stepGlyph} aria-hidden="true">
                  <Swap id={complete ? "done" : "num"} reduced={reduced} className={styles.glyphInner}>
                    {complete ? <CircleCheck size={18} strokeWidth={1.75} /> : (
                      <span className={styles.stepNum}>
                        <svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.75}><circle cx="12" cy="12" r="10" /></svg>
                        <span className={styles.stepDigit}>{index + 1}</span>
                      </span>
                    )}
                  </Swap>
                </span>
                <span className={styles.stepText}><span className={styles.long}>{step.label}</span><span className={styles.short}>{step.short}</span></span>
                <span className={styles.srOnly}>{complete ? ", done" : active ? ", current" : ""}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export type SourcePhase = "idle" | "connecting" | "syncing" | "synced" | "error";
export interface SourceState { phase: SourcePhase; progress: number; error?: string }

export function SourceRow({ source, state, onConnect, reduced }: { source: WizardSource; state: SourceState; onConnect: () => void; reduced: boolean }) {
  const { phase, progress } = state;
  const synced = Math.round(progress * source.count);
  // While syncing, only the running count gets tabular figures, so its digits hold still as it climbs.
  const meta: ReactNode = phase === "connecting" ? `Connecting to ${source.name}` :
    phase === "syncing" ? <><span className={styles.num}>{fmt(synced)}</span> of {fmt(source.count)} {source.unit}</> :
    phase === "synced" ? `${fmt(source.count)} ${source.unit} synced` :
    phase === "error" ? `Couldn't connect. ${state.error ?? "Try again."}` :
    `${source.description} · ${fmt(source.count)} ${source.unit}`;
  const metaKey = phase === "syncing" ? "syncing" : phase;
  const slot = phase === "synced" ? "synced" : phase === "syncing" ? "syncing" : "button";
  return (
    <li className={styles.row}>
      <span className={styles.rowMark} aria-hidden="true">{source.mark}</span>
      <span className={styles.rowText}>
        <span className={styles.rowName}>{source.name}</span>
        <span className={styles.rowMetaSlot} data-tone={phase === "error" ? "danger" : undefined}>
          <Swap id={metaKey} reduced={reduced} className={styles.rowMeta}>
            {phase === "error" ? <CircleAlert size={12} strokeWidth={2.25} aria-hidden="true" /> : null}<span className={styles.truncate}>{meta}</span>
          </Swap>
        </span>
      </span>
      <span className={styles.rowAction}>
        <Swap id={slot} reduced={reduced} className={styles.rowActionInner}>
          {slot === "button" ? (
            <Button variant="secondary" size="sm" loading={phase === "connecting"} onClick={onConnect} aria-label={`${phase === "error" ? "Retry" : "Connect"} ${source.name}`}>
              {phase === "error" ? "Retry" : "Connect"}
            </Button>
          ) : slot === "syncing" ? (
            <span className={styles.percent} aria-hidden="true">{Math.round(progress * 100)}%</span>
          ) : (
            <span className={styles.syncedTag}><Check size={14} strokeWidth={2.25} aria-hidden="true" />Synced</span>
          )}
        </Swap>
      </span>
      <motion.span className={styles.progress} aria-hidden="true" initial={false}
        animate={{ scaleX: phase === "syncing" || phase === "synced" ? Math.max(progress, 0.02) : 0, opacity: phase === "syncing" ? 1 : 0 }}
        transition={reduced ? { duration: 0 } : { scaleX: { duration: motionTokens.duration.instant, ease: "linear" }, opacity: { duration: phase === "synced" ? motionTokens.duration.considered : motionTokens.duration.instant, delay: phase === "synced" ? motionTokens.duration.instant : 0 } }} />
    </li>
  );
}

export function ModelCards({ models, value, onChange }: { models: WizardModel[]; value: string; onChange: (id: string) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (event: KeyboardEvent, index: number) => {
    const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = (index + delta + models.length) % models.length;
    onChange(models[next].id);
    refs.current[next]?.focus();
  };
  return (
    <div className={styles.models} role="radiogroup" aria-label="Model">
      {models.map((model, index) => {
        const selected = model.id === value;
        return (
          <button key={model.id} ref={node => { refs.current[index] = node; }} type="button" role="radio" aria-checked={selected} aria-label={model.note ? `${model.name}, ${model.note}` : model.name}
            tabIndex={selected ? 0 : -1} className={styles.model} data-selected={selected || undefined} onClick={() => onChange(model.id)} onKeyDown={event => move(event, index)}>
            <span className={styles.modelMark} aria-hidden="true">{model.mark}</span>
            <motion.span className={styles.modelCheck} aria-hidden="true" initial={false} animate={{ opacity: selected ? 1 : 0, scale: selected ? 1 : 0.8 }} transition={{ duration: motionTokens.duration.fast, ease }}>
              <CircleCheck size={16} strokeWidth={2} />
            </motion.span>
            <span className={styles.modelName} title={model.name}>{model.shortName ?? model.name}</span>
            {model.note ? <span className={styles.modelNote}>{model.note}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

const chunkSizes = [4, 3, 5, 6, 3, 4, 5, 3, 6, 4];

/** Splits an answer into chunks of three to six words, the way a model streams. */
export function chunkAnswer(text: string) {
  const words = text.match(/\S+\s*/g) ?? [];
  const chunks: string[][] = [];
  let index = 0;
  while (index < words.length) {
    const size = chunkSizes[chunks.length % chunkSizes.length];
    chunks.push(words.slice(index, index + size));
    index += size;
  }
  return chunks;
}

export function AnswerText({ chunks, shown }: { chunks: string[][]; shown: number }) {
  return (
    <p className={styles.answerText}>
      {chunks.slice(0, shown).map((chunk, index) => (
        <span key={index} className={styles.chunk}>
          {chunk.map((word, wordIndex) => {
            const cite = /^\[(\d+)\](\s*)$/.exec(word);
            if (!cite) return word;
            return <span key={wordIndex}><span className={styles.cite} aria-label={`source ${cite[1]}`}>{cite[1]}</span>{cite[2]}</span>;
          })}
        </span>
      ))}
    </p>
  );
}

export function Citations({ citations, sources, visible, reduced }: { citations: WizardCitation[]; sources: WizardSource[]; visible: boolean; reduced: boolean }) {
  return (
    <ol className={styles.citations} aria-label="Sources">
      {visible ? citations.slice(0, 3).map((citation, index) => {
        const source = sources.find(item => item.id === citation.sourceId);
        return (
          <motion.li key={`${citation.sourceId}-${index}`} className={styles.citation} initial={{ opacity: 0, y: reduced ? 0 : 2 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: motionTokens.duration.fast, ease, delay: reduced ? 0 : index * 0.04 }}>
            <span className={styles.citeNum}>{index + 1}</span>
            <span className={styles.citeMark} aria-hidden="true">{source?.mark}</span>
            <span className={styles.citeTitle}>{citation.title}</span>
            <span className={styles.citeSource}>{source?.name}</span>
          </motion.li>
        );
      }) : null}
    </ol>
  );
}
