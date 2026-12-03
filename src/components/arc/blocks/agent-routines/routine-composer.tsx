"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Clock } from "lucide-react";
import { Button } from "../../button/button";
import { Input } from "../../input/input";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "../../popover/popover";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { ScheduleEditor } from "./routine-schedule";
import { AutoWidth, ConnectorMark, Fade } from "./routine-ui";
import { connectorOrder, connectors, describeSchedule, destinationOptions, parseRoutineSentence, sentenceExamples, type ConnectorId, type ParsedRoutine, type RoutineModelId, type RoutineSchedule } from "./agent-routines-data";
import styles from "./agent-routines.module.css";

export interface NewRoutineDraft {
  name: string;
  instruction: string;
  schedule: RoutineSchedule;
  sources: ConnectorId[];
  destination: string;
  model: RoutineModelId;
}

const defaultSchedule: RoutineSchedule = { frequency: "weekdays", time: "09:00" };
const sourceChoices = connectorOrder.filter(id => id !== "slack");

/** A chip that reads as part of the sentence and opens a small popover to change its value. Its width follows the value. */
function Chip({ label, value, empty, popoverLabel, reduced, children }: { label: ReactNode; value: string; empty?: boolean; popoverLabel: string; reduced: boolean; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger className={styles.chip} data-empty={empty || undefined} aria-label={`${popoverLabel}: ${value}`}>
        <AutoWidth reduced={reduced}>
          <Fade swapKey={value} reduced={reduced} className={styles.chipValue}>{label}</Fade>
        </AutoWidth>
        <ChevronDown size={12} strokeWidth={1.75} className={styles.chipChevron} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent className={styles.chipPopover} aria-label={popoverLabel}>{children}</PopoverContent>
    </Popover>
  );
}

/**
 * The inline New routine row: type a sentence and it is read into a schedule, sources and a destination, shown as chips
 * you can change before adding. Parsing is a simulation: a few local patterns read the sentence after a short pause in
 * typing, where a product would ask a model. Chips you change keep your value when the sentence changes.
 */
export function RoutineComposer({ reduced, onCreate, onCancel }: { reduced: boolean; onCreate: (draft: NewRoutineDraft) => void; onCancel: () => void }) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [sentence, setSentence] = useState("");
  const [parsed, setParsed] = useState<{ sentence: string; result: ParsedRoutine } | null>(null);
  const [overrides, setOverrides] = useState<{ schedule?: RoutineSchedule; sources?: ConnectorId[]; destination?: string }>({});

  useEffect(() => { inputRef.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (!sentence.trim()) return;
    const timer = window.setTimeout(() => setParsed({ sentence, result: parseRoutineSentence(sentence) }), 380);
    return () => window.clearTimeout(timer);
  }, [sentence]);

  const hasText = sentence.trim().length > 0;
  const parsing = hasText && parsed?.sentence !== sentence;
  const result = hasText ? parsed?.result ?? null : null;
  const schedule = overrides.schedule ?? result?.schedule ?? defaultSchedule;
  const sources = overrides.sources ?? result?.sources ?? [];
  const destination = overrides.destination ?? result?.destination ?? "#eng";
  const name = result?.name ?? "New routine";
  const destinations = destinationOptions.includes(destination) ? destinationOptions : [destination, ...destinationOptions];
  const scheduleKnown = Boolean(overrides.schedule || result);

  const create = () => {
    if (!hasText) { inputRef.current?.focus(); return; }
    // Enter right after typing reads the sentence at once instead of waiting for the pause.
    const fresh = parsed?.sentence === sentence ? parsed.result : parseRoutineSentence(sentence);
    const nextSources = overrides.sources ?? fresh.sources;
    if (!nextSources.length) return;
    onCreate({
      name: fresh.name,
      instruction: sentence.trim(),
      schedule: overrides.schedule ?? fresh.schedule,
      sources: nextSources,
      destination: overrides.destination ?? fresh.destination,
      model: "claude-sonnet-5-5",
    });
  };

  const sourceLabel = sources.length
    ? <>{sources.map(source => <ConnectorMark key={source} id={source} size={12} />)}<span>{sources.length > 2 ? `${sources.length} sources` : sources.map(source => connectors[source].name).join(", ")}</span></>
    : <span>Choose sources</span>;
  const note = parsing ? "parsing" : hasText && !sources.length && !parsing ? "no-sources" : hasText ? "parsed" : "idle";

  return (
    <form className={styles.composer} onSubmit={event => { event.preventDefault(); create(); }}>
      <Input ref={inputRef} id={`${id}-sentence`} label="Describe the routine in a sentence" value={sentence} placeholder={sentenceExamples[0]} autoComplete="off"
        onChange={event => setSentence(event.target.value)}
        onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onCancel(); } }} />

      <div className={styles.parsed}>
        <p className={styles.parsedName}>
          <Fade swapKey={name} reduced={reduced} className={styles.parsedNameText}>{name}</Fade>
        </p>
        <div className={styles.chips}>
          <span className={styles.chipWord}>Runs</span>
          <Chip reduced={reduced} popoverLabel="Schedule" value={scheduleKnown ? describeSchedule(schedule) : "When"} empty={!scheduleKnown}
            label={<><Clock size={12} strokeWidth={1.75} aria-hidden="true" /><span>{scheduleKnown ? describeSchedule(schedule) : "When"}</span></>}>
            <ScheduleEditor idPrefix={`${id}-schedule`} value={schedule} onChange={next => setOverrides(current => ({ ...current, schedule: next }))} />
          </Chip>
          <span className={styles.chipWord}>reads</span>
          <Chip reduced={reduced} popoverLabel="Sources" value={sources.map(source => connectors[source].name).join(", ") || "Choose sources"} empty={!sources.length} label={sourceLabel}>
            <div className={styles.optionList} role="group" aria-label="Sources">
              {sourceChoices.map(source => {
                const on = sources.includes(source);
                return (
                  <button key={source} type="button" className={styles.option} aria-pressed={on}
                    onClick={() => setOverrides(current => ({ ...current, sources: on ? sources.filter(item => item !== source) : sourceChoices.filter(item => item === source || sources.includes(item)) }))}>
                    <ConnectorMark id={source} />
                    <span className={styles.optionText}>{connectors[source].name}</span>
                    <Check size={14} strokeWidth={2} className={styles.optionCheck} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </Chip>
          <span className={styles.chipWord}>posts to</span>
          <Chip reduced={reduced} popoverLabel="Destination" value={destination}
            label={<><ConnectorMark id="slack" size={12} /><span>{destination === "Direct message" ? "Direct message" : destination}</span></>}>
            <div className={styles.optionList} role="group" aria-label="Destination">
              {destinations.map(option => (
                <PopoverClose asChild key={option}>
                  <button type="button" className={styles.option} aria-pressed={option === destination}
                    onClick={() => setOverrides(current => ({ ...current, destination: option }))}>
                    <ConnectorMark id="slack" />
                    <span className={styles.optionText}>{option}</span>
                    <Check size={14} strokeWidth={2} className={styles.optionCheck} aria-hidden="true" />
                  </button>
                </PopoverClose>
              ))}
            </div>
          </Chip>
        </div>
      </div>

      <div className={styles.composerFoot}>
        <p className={styles.composerNote} aria-live="polite">
          <Fade swapKey={note} reduced={reduced} className={styles.composerNoteText}>
            {note === "parsing" ? <TextShimmer>Reading your sentence</TextShimmer>
              : note === "no-sources" ? "Pick at least one source to read from."
                : note === "parsed" ? "Read on this device as a simulation. Click a chip to change it."
                  : <>Say when it runs, what it reads and where it posts. <button type="button" className={styles.linkButton} onClick={() => { setSentence(sentenceExamples[0]); inputRef.current?.focus(); }}>Use the example</button></>}
          </Fade>
        </p>
        <div className={styles.composerActions}>
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button type="submit" size="sm" className={styles.accentButton} disabled={!hasText || (!parsing && !sources.length)}>Add routine</Button>
        </div>
      </div>
    </form>
  );
}
