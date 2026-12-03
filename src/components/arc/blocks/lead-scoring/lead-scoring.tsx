"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import type { Transition } from "motion/react";
import { BriefcaseBusiness, CalendarCheck, Check, ChevronDown, CircleAlert, CodeXml, Eye, FileText, KeyRound, Mail, RotateCcw, Star, Users } from "lucide-react";
import { Button } from "../../button/button";
import SegmentedControl from "../../segmented-control/segmented-control";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { Tooltip } from "../../tooltip/tooltip";
import { motionTokens } from "../../lib/motion-tokens";
import { leadScore, leadScoringSamples } from "./lead-scoring-data";
import type { Lead, LeadCrmId, LeadSignalKind } from "./lead-scoring-data";
import { ClaudeMark, companyMarks, crmMarks, crmNames } from "./lead-scoring-marks";
import styles from "./lead-scoring.module.css";

export type { Lead, LeadCompanyMarkId, LeadCrmId, LeadScoreFactor, LeadSignal, LeadSignalKind } from "./lead-scoring-data";
export { leadScore, leadScoringSamples } from "./lead-scoring-data";

export type LeadSort = "score" | "newest";
export type LeadPushState = "idle" | "pushing" | "done" | "error";

export interface LeadScoringProps {
  /** Leads to show, newest first. Defaults to six sample inbound leads that score themselves on first view. */
  leads?: Lead[];
  title?: string;
  /** Line under the title. Defaults to the scoring model and the lead count. */
  description?: ReactNode;
  /** Controlled sort. */
  sort?: LeadSort;
  /** Starting sort when uncontrolled. Defaults to "newest" for the self-playing demo and "score" otherwise. */
  defaultSort?: LeadSort;
  onSortChange?: (sort: LeadSort) => void;
  /** CRMs a lead can be pushed to, in order. The first is the default destination. */
  crms?: LeadCrmId[];
  /**
   * Sends a lead to a CRM. Resolve when the record exists, reject to show the error state. The signal aborts when the
   * component unmounts. Without it, pushes are simulated and announced as such.
   */
  onPush?: (lead: Lead, crm: LeadCrmId, signal: AbortSignal) => Promise<void>;
  /** Shows a rescore button. Mark leads `scoring` while you rescore them. The sample demo rescores on its own. */
  onRescore?: () => void;
  /** Plays the intro once when the card scrolls into view: scores land, the list sorts by score, the top lead opens and is pushed. Defaults to true for the sample data. */
  autoPlay?: boolean;
  /** Lead open on first render. */
  defaultExpandedId?: string | null;
  className?: string;
}

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const SIMULATED_PUSH = 900;

const signalIcons: Record<LeadSignalKind, typeof Eye> = {
  pricing: Eye, team: Users, hiring: BriefcaseBusiness, email: Mail, demo: CalendarCheck, stack: CodeXml, docs: FileText, repo: Star, security: KeyRound,
};

/* One bounce-free spring for every move and resize, and one short tween for every fade. */
const move: Transition = { ...motionTokens.spring.smooth };
const fade: Transition = { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.standard] };
const fadeOut: Transition = { duration: motionTokens.duration.instant, ease: [...motionTokens.ease.standard] };

const band = (score: number) => score >= 80 ? "strong" : score >= 60 ? "good" : "low";
const bandLabel = { strong: "Strong fit", good: "Possible fit", low: "Weak fit" } as const;

/** A single crossfade between two states that share one grid cell, so the swap never changes the slot's size. */
function Swap({ id, children, className, reduced }: { id: string; children: ReactNode; className?: string; reduced: boolean }) {
  return <motion.span key={id} className={cx(styles.swap, className)}
    initial={{ opacity: 0, y: reduced ? 0 : 2 }} animate={{ opacity: 1, y: 0, transition: fade }} exit={{ opacity: 0, transition: fadeOut }}>
    {children}
  </motion.span>;
}

/** Fit ring: one motion value drives the arc and the number, so they always agree. Scoring shows a slow spinning arc. */
function ScoreRing({ score, scoring, reduced }: { score: number; scoring: boolean; reduced: boolean }) {
  const value = useMotionValue(scoring ? 0 : score);
  const length = useTransform(value, v => Math.max(0, Math.min(1, v / 100)));
  const visible = useTransform(value, v => v > .5 ? 1 : 0);
  const rounded = useTransform(value, v => Math.round(v));
  useEffect(() => {
    if (scoring) { value.jump(0); return; }
    if (reduced) { value.jump(score); return; }
    // motion: the score counting up and the ring filling are a data reveal, not interface timing.
    const controls = animate(value, score, { duration: .64, ease: [...motionTokens.ease.enter] });
    return () => controls.stop();
  }, [scoring, score, reduced, value]);
  return <span className={styles.ring} data-band={band(score)} data-scoring={scoring || undefined} aria-hidden="true">
    <svg viewBox="0 0 36 36" className={styles.ringSvg}>
      <circle cx="18" cy="18" r="15" className={styles.ringTrack} />
      <motion.circle cx="18" cy="18" r="15" className={styles.ringArc} style={{ pathLength: length, opacity: visible }} />
      <g className={styles.ringSpin}><circle cx="18" cy="18" r="15" className={styles.ringSpinner} /></g>
    </svg>
    <motion.span className={styles.ringValue}>{rounded}</motion.span>
  </span>;
}

function CompanyMark({ lead }: { lead: Lead }) {
  const mark = lead.mark;
  if (typeof mark === "string" && mark in companyMarks) {
    const Mark = companyMarks[mark as keyof typeof companyMarks];
    return <Mark width={20} height={20} />;
  }
  if (mark != null && typeof mark !== "string") return <>{mark}</>;
  return <span className={styles.monogram}>{lead.company.slice(0, 1)}</span>;
}

/** Destination picker: two mark-only radios. Arrow keys move between them, like any radio group. */
function CrmPicker({ crms, value, onChange }: { crms: LeadCrmId[]; value: LeadCrmId; onChange: (crm: LeadCrmId) => void }) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const step = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 1;
    const next = crms[(crms.indexOf(value) + step + crms.length) % crms.length];
    onChange(next);
    (event.currentTarget.querySelector(`[data-crm="${next}"]`) as HTMLButtonElement | null)?.focus();
  };
  return <div className={styles.picker} role="radiogroup" aria-label="Destination" onKeyDown={onKeyDown}>
    {crms.map(crm => {
      const Mark = crmMarks[crm];
      const checked = crm === value;
      return <Tooltip key={crm} content={crmNames[crm]}>
        <button type="button" role="radio" aria-checked={checked} aria-label={crmNames[crm]} tabIndex={checked ? 0 : -1} data-crm={crm}
          className={styles.pickerOption} onClick={() => onChange(crm)}>
          <Mark width={16} height={16} />
        </button>
      </Tooltip>;
    })}
  </div>;
}

type RowProps = {
  lead: Lead;
  scoring: boolean;
  expanded: boolean;
  onToggle: () => void;
  crms: LeadCrmId[];
  crm: LeadCrmId;
  onCrmChange: (crm: LeadCrmId) => void;
  pushState: (crm: LeadCrmId) => LeadPushState;
  onPush: () => void;
  reduced: boolean;
};

function LeadRow({ lead, scoring, expanded, onToggle, crms, crm, onCrmChange, pushState, onPush, reduced }: RowProps) {
  const panelId = useId();
  const score = leadScore(lead);
  const state = pushState(crm);
  const syncedIn = crms.find(id => pushState(id) === "done") ?? lead.pushedTo?.[0];
  const SyncedMark = syncedIn ? crmMarks[syncedIn] : null;
  const crmName = crmNames[crm];
  const label = scoring ? `${lead.name}, ${lead.title} at ${lead.company}, scoring` : `${lead.name}, ${lead.title} at ${lead.company}, score ${score}, ${bandLabel[band(score)].toLowerCase()}. ${lead.reason}`;

  return <motion.li layout="position" transition={{ layout: reduced ? { duration: 0 } : move }} className={styles.item} data-expanded={expanded || undefined}>
    <button type="button" className={styles.row} data-row="" aria-expanded={expanded} aria-controls={panelId} aria-label={label} onClick={onToggle}>
      <span className={styles.mark}><CompanyMark lead={lead} /></span>
      <span className={styles.text}>
        <span className={styles.line}>
          <span className={styles.name}>{lead.name}</span>
          <span className={styles.role}><span className={styles.jobTitle}>{lead.title}, </span>{lead.company}</span>
          <span className={styles.when}>
            <AnimatePresence initial={false}>
              {SyncedMark && syncedIn
                ? <Swap id={`synced-${syncedIn}`} reduced={reduced} className={styles.synced}><SyncedMark width={14} height={14} />Synced</Swap>
                : <Swap id="time" reduced={reduced}>{lead.received}</Swap>}
            </AnimatePresence>
          </span>
        </span>
        <span className={styles.reason}>
          <AnimatePresence initial={false}>
            {scoring
              ? <Swap id="scoring" reduced={reduced}><TextShimmer>Scoring fit and intent</TextShimmer></Swap>
              : <Swap id="reason" reduced={reduced}>{lead.reason}</Swap>}
          </AnimatePresence>
        </span>
      </span>
      <ScoreRing score={score} scoring={scoring} reduced={reduced} />
      <ChevronDown className={styles.chevron} size={16} aria-hidden="true" />
    </button>

    <AnimatePresence initial={false}>
      {expanded && <motion.div key="panel" id={panelId} role="region" aria-label={`${lead.name} score details`} className={styles.panel}
        initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
        transition={reduced ? { duration: 0 } : { height: move, opacity: fade }}>
        <div className={styles.panelInner}>
          {lead.signals?.length ? <ul className={styles.signals} aria-label="Signals">
            {lead.signals.map(signal => {
              const Icon = signalIcons[signal.kind] ?? Eye;
              return <li key={signal.label} className={styles.chip}><Icon size={14} aria-hidden="true" />{signal.label}</li>;
            })}
          </ul> : null}

          {lead.breakdown?.length ? <ul className={styles.factors} aria-label={`Score breakdown, ${score} of 100`}>
            {lead.breakdown.map((factor, index) => <li key={factor.id} className={styles.factor}>
              <span className={styles.factorLabel}>{factor.label}</span>
              <span className={styles.bar} aria-hidden="true">
                <motion.span className={styles.barFill} data-band={band(factor.value)}
                  initial={{ scaleX: 0 }} animate={{ scaleX: scoring ? 0 : factor.value / 100 }}
                  // motion: breakdown bars draw in like a chart, so they keep a longer fill.
                  transition={reduced ? { duration: 0 } : { duration: .48, delay: .06 + index * motionTokens.stagger.item, ease: [...motionTokens.ease.enter] }} />
              </span>
              <span className={styles.factorValue}>{scoring ? "" : factor.value}</span>
            </li>)}
          </ul> : null}

          <div className={styles.footer}>
            <p className={styles.status}>
              <AnimatePresence initial={false}>
                {state === "pushing" ? <Swap id="pushing" reduced={reduced}><TextShimmer>{`Creating contact and deal in ${crmName}`}</TextShimmer></Swap>
                  : state === "done" ? <Swap id={`done-${crm}`} reduced={reduced} className={styles.statusDone}><Check size={14} aria-hidden="true" />Contact and deal created in {crmName}</Swap>
                  : state === "error" ? <Swap id={`error-${crm}`} reduced={reduced} className={styles.statusError}><CircleAlert size={14} aria-hidden="true" />{crmName} did not respond</Swap>
                  : <Swap id={`idle-${crm}`} reduced={reduced}>Creates a contact and an open deal</Swap>}
              </AnimatePresence>
            </p>
            <div className={styles.actions}>
              {crms.length > 1 && <CrmPicker crms={crms} value={crm} onChange={onCrmChange} />}
              <Button size="sm" variant={state === "done" ? "secondary" : "primary"} loading={state === "pushing"} disabled={scoring}
                aria-disabled={state === "done" || undefined} onClick={() => { if (state !== "done" && state !== "pushing") onPush(); }}>
                {state === "done" ? <><Check size={14} aria-hidden="true" />{`In ${crmName}`}</>
                  : state === "error" ? <><RotateCcw size={14} aria-hidden="true" />Try again</>
                  : state === "pushing" ? "Pushing" : `Push to ${crmName}`}
              </Button>
            </div>
          </div>
        </div>
      </motion.div>}
    </AnimatePresence>
  </motion.li>;
}

/**
 * Lead scoring: inbound leads ranked by an AI fit score. Each row shows the company, the person, a score ring and the
 * model's one-line reason; opening a row shows the signals and the weighted breakdown, with a push to HubSpot or
 * Salesforce. With no props it plays a short intro on first view and every push is simulated.
 */
export function LeadScoring({
  leads: leadsProp, title = "Inbound leads", description, sort: sortProp, defaultSort, onSortChange,
  crms = ["hubspot", "salesforce"], onPush, onRescore, autoPlay, defaultExpandedId = null, className,
}: LeadScoringProps) {
  const reduced = useReducedMotion() ?? false;
  const demo = leadsProp === undefined;
  const playing = autoPlay ?? demo;
  const sourceLeads = leadsProp ?? leadScoringSamples;

  const [sortState, setSortState] = useState<LeadSort>(defaultSort ?? (playing ? "newest" : "score"));
  const sort = sortProp ?? sortState;
  const [expandedId, setExpandedId] = useState<string | null>(defaultExpandedId);
  const [crm, setCrm] = useState<LeadCrmId>(crms[0] ?? "hubspot");
  const [pushes, setPushes] = useState<Record<string, LeadPushState>>({});
  const [scoringIds, setScoringIds] = useState<Set<string>>(() => demo && playing ? new Set(sourceLeads.map(lead => lead.id)) : new Set());
  const [offscreen, setOffscreen] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const story = useRef<number[]>([]);
  const reveals = useRef<number[]>([]);
  const controllers = useRef(new Map<string, AbortController>());
  const started = useRef(false);

  const isScoring = useCallback((lead: Lead) => demo ? scoringIds.has(lead.id) : !!lead.scoring, [demo, scoringIds]);

  const leads = useMemo(() => {
    if (sort === "newest") return sourceLeads;
    return [...sourceLeads].sort((a, b) => leadScore(b) - leadScore(a));
  }, [sourceLeads, sort]);

  const changeSort = useCallback((next: LeadSort) => {
    if (sortProp === undefined) setSortState(next);
    onSortChange?.(next);
  }, [sortProp, onSortChange]);

  const pushState = useCallback((lead: Lead, target: LeadCrmId): LeadPushState =>
    pushes[`${lead.id}:${target}`] ?? (lead.pushedTo?.includes(target) ? "done" : "idle"), [pushes]);

  const push = useCallback(async (lead: Lead, target: LeadCrmId) => {
    const key = `${lead.id}:${target}`;
    controllers.current.get(key)?.abort();
    const controller = new AbortController();
    controllers.current.set(key, controller);
    const name = crmNames[target];
    setPushes(current => ({ ...current, [key]: "pushing" }));
    setAnnouncement(`Pushing ${lead.name} to ${name}`);
    try {
      if (onPush) await onPush(lead, target, controller.signal);
      else await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(resolve, SIMULATED_PUSH);
        controller.signal.addEventListener("abort", () => { window.clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
      });
      if (controller.signal.aborted) return;
      setPushes(current => ({ ...current, [key]: "done" }));
      setAnnouncement(`${lead.name} added to ${name} with an open deal.${onPush ? "" : " Simulated, nothing was sent."}`);
    } catch {
      if (controller.signal.aborted) return;
      setPushes(current => ({ ...current, [key]: "error" }));
      setAnnouncement(`${name} did not respond. ${lead.name} was not pushed.`);
    } finally {
      if (controllers.current.get(key) === controller) controllers.current.delete(key);
    }
  }, [onPush]);

  useEffect(() => {
    const map = controllers.current;
    return () => { map.forEach(controller => controller.abort()); map.clear(); story.current.forEach(clearTimeout); reveals.current.forEach(clearTimeout); };
  }, []);

  /* Scores land one by one, newest first, after a short think. Always finishes, even if the person takes over. */
  const revealScores = useCallback((order: Lead[], delay: number) => {
    reveals.current.forEach(clearTimeout);
    reveals.current = order.map((lead, index) => window.setTimeout(() => {
      setScoringIds(current => { const next = new Set(current); next.delete(lead.id); return next; });
    }, delay + index * 35));
  }, []);

  const stopStory = useCallback(() => { story.current.forEach(clearTimeout); story.current = []; }, []);

  const rescore = useCallback(() => {
    if (onRescore) onRescore();
    if (!demo) return;
    setScoringIds(new Set(sourceLeads.map(lead => lead.id)));
    setAnnouncement("Rescoring leads");
    revealScores(leads, 700);
    reveals.current.push(window.setTimeout(() => setAnnouncement("Leads rescored. Simulated with sample data."), 700 + leads.length * 35 + 640));
  }, [demo, leads, onRescore, revealScores, sourceLeads]);

  /* The intro runs once, when the card first comes into view; the spinner pauses whenever it is off screen. */
  useEffect(() => {
    const node = root.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      setOffscreen(!entry.isIntersecting);
      if (!entry.isIntersecting || started.current || !playing) return;
      started.current = true;
      if (demo) revealScores(sourceLeads, 650);
      const top = [...sourceLeads].sort((a, b) => leadScore(b) - leadScore(a))[0];
      const at = (ms: number, run: () => void) => story.current.push(window.setTimeout(run, ms));
      at(1750, () => changeSort("score"));
      if (top) {
        at(2550, () => setExpandedId(top.id));
        if (crms[0]) at(3650, () => { void push(top, crms[0]); });
      }
    }, { threshold: .35 });
    observer.observe(node);
    return () => observer.disconnect();
    // The intro reads the props it starts with; later changes do not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onListKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
    const rows = Array.from(list.current?.querySelectorAll<HTMLButtonElement>("[data-row]") ?? []);
    const index = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
    rows[next]?.focus();
  };

  const scoringCount = sourceLeads.filter(isScoring).length;
  const meta = description ?? <>
    <ClaudeMark width={14} height={14} className={styles.metaMark} />
    <span className={styles.metaText}>
      <AnimatePresence initial={false}>
        {scoringCount
          ? <Swap id="scoring" reduced={reduced}>{`Scoring ${sourceLeads.length} leads with Claude Sonnet 5.5`}</Swap>
          : <Swap id="scored" reduced={reduced}>{`${sourceLeads.length} new today, scored by Claude Sonnet 5.5`}</Swap>}
      </AnimatePresence>
    </span>
  </>;

  return <section ref={root} className={cx(styles.root, className)} aria-label={title} data-offscreen={offscreen || undefined}
    onPointerDownCapture={stopStory} onKeyDownCapture={stopStory}>
    <header className={styles.head}>
      <div className={styles.headText}>
        <h3 className={styles.title}>{title}</h3>
        <p className={styles.meta}>{meta}</p>
      </div>
      <div className={styles.headActions}>
        <SegmentedControl label="Sort leads" value={sort} onValueChange={value => changeSort(value as LeadSort)}
          options={[{ value: "score", label: "Score" }, { value: "newest", label: "Newest" }]} />
        {(demo || onRescore) && <Tooltip content="Rescore">
          <Button variant="ghost" size="sm" aria-label="Rescore leads" className={styles.iconButton} onClick={rescore} disabled={scoringCount > 0}>
            <RotateCcw size={16} aria-hidden="true" />
          </Button>
        </Tooltip>}
      </div>
    </header>

    {leads.length ? <ul ref={list} className={styles.list} onKeyDown={onListKeyDown}>
      {leads.map(lead => <LeadRow key={lead.id} lead={lead} scoring={isScoring(lead)} expanded={expandedId === lead.id}
        onToggle={() => setExpandedId(current => current === lead.id ? null : lead.id)}
        crms={crms} crm={crm} onCrmChange={setCrm} pushState={target => pushState(lead, target)} onPush={() => { void push(lead, crm); }} reduced={reduced} />)}
    </ul> : <div className={styles.empty}>
      <p className={styles.emptyTitle}>No new leads</p>
      <p className={styles.emptyText}>Inbound leads are scored here as they arrive.</p>
    </div>}

    <p className={styles.srOnly} aria-live="polite">{announcement}</p>
  </section>;
}

export default LeadScoring;
