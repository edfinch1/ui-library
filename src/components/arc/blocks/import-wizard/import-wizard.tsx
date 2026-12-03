"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, ReactNode } from "react";
import { AnimatePresence, LayoutGroup, MotionConfig, animate, motion, useReducedMotion } from "motion/react";
import { AlertCircle, ArrowLeft, ArrowRight, Check, Download, FileSpreadsheet, RotateCcw, Upload, Wand2, X } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { Select } from "../../select/select";
import { existingEmails as sampleExisting, sampleCsv, sampleFileName, targets as sampleTargets } from "./import-wizard-data";
import type { ImportTarget, TargetId } from "./import-wizard-data";
import styles from "./import-wizard.module.css";

/**
 * A four step CSV import. Drop a file and it previews at once; columns map themselves with a confidence for every match;
 * invalid cells glow in the review table and every fix rolls the issue counts down, while fixed rows slide out of the
 * issues view. Import runs in batches and ends on a summary. The steps share one card that springs to each step's height.
 */

export type { ImportTarget, TargetId } from "./import-wizard-data";
export type ImportMapping = (TargetId | null)[];
export interface ImportRecord { values: Partial<Record<TargetId, string>>; update: boolean }
export interface ImportResult { created: number; updated: number; skipped: number }

export interface ImportWizardProps {
  /** Fields people can map columns to, with validators and safe fixes. */
  targets?: ImportTarget[];
  /** Emails that already exist; matching rows count as updates. */
  existingEmails?: Set<string>;
  /** Imports one batch. Defaults to a simulation. */
  onImportBatch?: (records: ImportRecord[]) => Promise<void> | void;
  /** Called once every batch is done. */
  onComplete?: (result: ImportResult) => void;
  /** Rows per batch. */
  batchSize?: number;
  /** Singular and plural record names used in copy. */
  noun?: [string, string];
  className?: string;
}

type Step = 0 | 1 | 2 | 3;
type Row = { id: number; values: string[] };
type Issue = { row: number; col: number; target: TargetId; message: string; fix?: string };
type Match = { target: TargetId | null; score: number };

const steps = ["Upload", "Map columns", "Review", "Import"];
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const cx = (...names: (string | false | undefined | null)[]) => names.filter(Boolean).join(" ");
const norm = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** A small CSV reader: quoted fields, escaped quotes, commas and newlines inside quotes. */
function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === "\"" && text[i + 1] === "\"") { field += "\""; i++; }
      else if (char === "\"") quoted = false;
      else field += char;
    } else if (char === "\"" && !field.trim()) { quoted = true; field = ""; }
    else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") { if (char === "\r" && text[i + 1] === "\n") i++; row.push(field); rows.push(row); row = []; field = ""; }
    else field += char;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const clean = rows.filter(entry => entry.some(cell => cell.trim()));
  const [headers = [], ...body] = clean;
  return { headers: headers.map(header => header.trim()), rows: body.slice(0, 5000).map((values, id) => ({ id, values: headers.map((_, col) => values[col] ?? "") })) };
}

function autoMap(headers: string[], rows: Row[], targets: ImportTarget[]) {
  const candidates: { col: number; target: TargetId; score: number }[] = [];
  headers.forEach((header, col) => {
    const h = norm(header);
    const values = rows.slice(0, 20).map(row => row.values[col]).filter(Boolean);
    for (const target of targets) {
      let score = target.exact.includes(h) ? .99 : target.synonyms.includes(h) ? .88 : h.length >= 3 && [...target.exact, ...target.synonyms].some(key => key.includes(h) || h.includes(key)) ? .64 : 0;
      const sniff = target.sniff?.(values) ?? 0;
      if (sniff > .7) score = score ? Math.min(.99, score + .07) : .72;
      if (score > .5) candidates.push({ col, target: target.id, score });
    }
  });
  const matches: Match[] = headers.map(() => ({ target: null, score: 0 }));
  const used = new Set<TargetId>();
  for (const candidate of candidates.sort((a, b) => b.score - a.score)) {
    if (used.has(candidate.target) || matches[candidate.col].target) continue;
    matches[candidate.col] = { target: candidate.target, score: candidate.score };
    used.add(candidate.target);
  }
  return matches;
}

function Roll({ value, className }: { value: number; className?: string }) {
  const reduced = useReducedMotion();
  const chars = Array.from(value.toLocaleString("en-US"));
  return <span className={cx(styles.roll, className)}>
    {/* A place that arrives or leaves (999 to 1,000) opens or closes its column on the spring, so the words after the count never jump. */}
    <AnimatePresence initial={false}>
      {chars.map((char, index) => <motion.span key={`${chars.length - index}${/\d/.test(char) ? "" : char}`} className={/\d/.test(char) ? styles.rollDigit : styles.rollGlyph} aria-hidden="true"
        initial={reduced ? false : { width: 0, opacity: 0 }} animate={{ width: "auto", opacity: 1 }} exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { width: 0, opacity: 0 }}
        transition={reduced ? { duration: 0 } : motionTokens.spring.snappy}>
        {/\d/.test(char) ? <motion.span className={styles.rollStrip} initial={false} animate={{ y: `${Number(char) * -10}%` }} transition={reduced ? { duration: 0 } : motionTokens.spring.snappy}>
          {DIGITS.map(digit => <span key={digit}>{digit}</span>)}
        </motion.span> : char}
      </motion.span>)}
    </AnimatePresence>
    <span className={styles.srOnly}>{value}</span>
  </span>;
}

/** Counts from zero once mounted, for the summary. */
function CountUp({ value }: { value: number }) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (reduced) return;
    // motion: a count-up of imported rows, a number drawing in.
    const controls = animate(0, value, { duration: .9, ease: motionTokens.ease.enter, onUpdate: latest => setShown(Math.round(latest)) });
    return () => controls.stop();
  }, [reduced, value]);
  return <Roll value={reduced ? value : shown} />;
}

/** Radix select values cannot be empty, so skipping a column has its own value. */
const SKIP = "skip";

/** Notes inside a step only fade: the card's own height spring is the one spatial move, so nothing inside animates height against it. */
const reveal = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: motionTokens.duration.standard, ease: motionTokens.ease.standard } },
  exit: { opacity: 0, transition: { duration: motionTokens.duration.exit, ease: motionTokens.ease.standard } },
};

function confidenceLabel(score: number) { return score >= .95 ? "Exact" : score >= .8 ? "Likely" : "Check"; }

export function ImportWizard({
  targets = sampleTargets,
  existingEmails = sampleExisting,
  onImportBatch,
  onComplete,
  batchSize = 5,
  noun = ["contact", "contacts"],
  className,
}: ImportWizardProps) {
  const uid = useId();
  const reduced = useReducedMotion() ?? false;
  const fileInput = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");
  const [step, setStep] = useState<Step>(0);
  const [direction, setDirection] = useState(1);
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [mapping, setMapping] = useState<ImportMapping>([]);
  const [revealed, setRevealed] = useState(0);
  const [excluded, setExcluded] = useState<number[]>([]);
  const [onlyIssues, setOnlyIssues] = useState(true);
  const [editing, setEditing] = useState<{ row: number; col: number } | null>(null);
  const [draft, setDraft] = useState("");
  const [fixed, setFixed] = useState<string[]>([]);
  const [fixing, setFixing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [saved, setSaved] = useState(false);
  const cancelled = useRef(false);
  // Preview rows stagger in once, when a file has just been read, not every time the upload step is revisited.
  const [fresh, setFresh] = useState(false);
  const fieldOptions = useMemo(() => [{ value: SKIP, label: "Do not import" }, ...targets.map(target => ({ value: target.id, label: target.required ? `${target.label} (required)` : target.label }))], [targets]);

  // The card springs to each step's height instead of jumping.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const observer = new ResizeObserver(() => setHeight(body.offsetHeight));
    observer.observe(body);
    return () => observer.disconnect();
  }, []);

  const go = (next: Step) => { setDirection(next > step ? 1 : -1); setStep(next); setEditing(null); setFresh(false); };

  const load = async (name: string, size: number, text: string) => {
    setFileError("");
    setReading(true);
    setFile({ name, size });
    await wait(reduced ? 0 : 420);
    const parsed = parseCsv(text);
    setReading(false);
    if (parsed.headers.length < 2 || !parsed.rows.length) { setFile(null); setFileError("That file has no header row or no data. Export it as CSV with column names in the first row."); return; }
    const auto = autoMap(parsed.headers, parsed.rows, targets);
    setHeaders(parsed.headers); setRows(parsed.rows); setMatches(auto); setMapping(auto.map(match => match.target));
    setRevealed(0); setExcluded([]); setFixed([]); setResult(null); setProgress(0); setSaved(false); setFresh(true);
  };
  const pick = (list: FileList | null) => {
    const picked = list?.[0];
    if (!picked) return;
    if (!/\.csv$|\.txt$/i.test(picked.name) && picked.type !== "text/csv") { setFileError(`${picked.name} is not a CSV file.`); return; }
    const reader = new FileReader();
    reader.onload = () => void load(picked.name, picked.size, String(reader.result ?? ""));
    reader.onerror = () => setFileError("We could not read that file.");
    reader.readAsText(picked);
  };
  const clearFile = () => { setFile(null); setHeaders([]); setRows([]); setMapping([]); setMatches([]); if (fileInput.current) fileInput.current.value = ""; };

  // Mapping reveals one column at a time the first time the step opens, so the match reads as work being done.
  useEffect(() => {
    if (step !== 1 || revealed >= headers.length) return;
    const id = window.setTimeout(() => setRevealed(count => count + 1), reduced ? 0 : revealed === 0 ? 260 : 110);
    return () => window.clearTimeout(id);
  }, [step, revealed, headers.length, reduced]);

  const targetById = useMemo(() => new Map(targets.map(target => [target.id, target])), [targets]);
  const active = rows.filter(row => !excluded.includes(row.id));
  const issues = useMemo(() => {
    const list: Issue[] = [];
    for (const row of rows) {
      if (excluded.includes(row.id)) continue;
      mapping.forEach((id, col) => {
        if (!id) return;
        const target = targetById.get(id)!;
        const message = target.validate(row.values[col]);
        if (message) list.push({ row: row.id, col, target: id, message, fix: target.fix?.(row.values[col]) });
      });
    }
    return list;
  }, [rows, mapping, excluded, targetById]);
  const issueRows = new Set(issues.map(issue => issue.row));
  const fixable = issues.filter(issue => issue.fix !== undefined);
  const missingRequired = targets.filter(target => target.required && !mapping.includes(target.id));
  const duplicates = new Set(mapping.filter((id, index) => id && mapping.indexOf(id) !== index));
  const mappedCount = mapping.filter(Boolean).length;
  const validCount = active.filter(row => !issueRows.has(row.id)).length;
  const columns = mapping.map((id, col) => ({ id, col })).filter((entry): entry is { id: TargetId; col: number } => Boolean(entry.id));
  const tableRows = onlyIssues ? active.filter(row => issueRows.has(row.id) || fixed.includes(`r${row.id}`)) : active;

  const setCell = (rowId: number, col: number, value: string) => setRows(list => list.map(row => row.id === rowId ? { ...row, values: row.values.map((cell, index) => index === col ? value : cell) } : row));

  const commitEdit = () => {
    if (!editing) return;
    const { row, col } = editing;
    setCell(row, col, draft);
    setEditing(null);
    const target = targetById.get(mapping[col]!);
    if (target && !target.validate(draft)) flashFixed(row, col);
  };
  // A fixed cell glows green briefly; a row that is now clean lingers a moment in the issues view before sliding out.
  const flashFixed = (row: number, col: number) => {
    const cellKey = `${row}:${col}`, rowKey = `r${row}`;
    setFixed(list => [...list, cellKey, rowKey]);
    window.setTimeout(() => setFixed(list => list.filter(key => key !== cellKey && key !== rowKey)), reduced ? 400 : 900);
  };

  const autoFix = async () => {
    if (fixing) return;
    setFixing(true);
    for (const issue of fixable) {
      setCell(issue.row, issue.col, issue.fix!);
      flashFixed(issue.row, issue.col);
      if (!reduced) await wait(90);
    }
    setFixing(false);
  };

  const runImport = async () => {
    go(3);
    cancelled.current = false;
    setProgress(0); setResult(null); setSaved(false);
    const records: ImportRecord[] = active.filter(row => !issueRows.has(row.id)).map(row => {
      const values = Object.fromEntries(columns.map(({ id, col }) => [id, row.values[col].trim()])) as Partial<Record<TargetId, string>>;
      return { values, update: existingEmails.has((values.email ?? "").toLowerCase()) };
    });
    for (let start = 0; start < records.length; start += batchSize) {
      if (cancelled.current) return;
      const batch = records.slice(start, start + batchSize);
      if (onImportBatch) await onImportBatch(batch); else await wait(reduced ? 60 : 380 + (start * 53) % 260);
      if (cancelled.current) return;
      setProgress(Math.min(records.length, start + batch.length));
    }
    const summary = { created: records.filter(record => !record.update).length, updated: records.filter(record => record.update).length, skipped: rows.length - records.length };
    await wait(reduced ? 0 : 260);
    setResult(summary);
    onComplete?.(summary);
  };
  const toImport = validCount;

  const restart = () => { clearFile(); setResult(null); go(0); };

  /* Steps ---------------------------------------------------------------------------------------------------------- */

  const uploadStep = <div className={styles.step}>
    <div className={styles.stepHead}><h2>Upload a file</h2><p>A CSV with a header row. Up to 5,000 rows.</p></div>
    <AnimatePresence initial={false} mode="popLayout">
      {!file ? <motion.label key="drop" htmlFor={`${uid}-file`} className={styles.drop} data-dragging={dragging || undefined}
        initial={{ opacity: 0, scale: .98 }} animate={{ opacity: 1, scale: dragging ? 1.01 : 1 }} exit={{ opacity: 0, scale: .98 }} transition={motionTokens.spring.snappy}
        onDragOver={(event: DragEvent) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event: DragEvent) => { event.preventDefault(); setDragging(false); pick(event.dataTransfer.files); }}>
        <motion.span className={styles.dropIcon} animate={{ y: dragging ? -4 : 0 }} transition={motionTokens.spring.snappy}><Upload size={20} aria-hidden="true" /></motion.span>
        <span className={styles.dropTitle}>{dragging ? "Drop to upload" : "Drop a CSV file here"}</span>
        <span className={styles.dropText}>or <span className={styles.link}>choose a file</span></span>
        <input ref={fileInput} id={`${uid}-file`} type="file" accept=".csv,text/csv" className={styles.srOnly} onChange={(event: ChangeEvent<HTMLInputElement>) => pick(event.target.files)} />
      </motion.label> : <motion.div key="file" className={styles.fileCard} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={motionTokens.spring.smooth}>
        <div className={styles.fileRow}>
          <FileSpreadsheet size={20} aria-hidden="true" className={styles.fileIcon} />
          <div className={styles.fileText}><span>{file.name}</span><small>{reading ? "Reading" : `${rows.length} rows · ${headers.length} columns · ${(file.size / 1024).toFixed(1)} KB`}</small></div>
          <button type="button" className={styles.icon} aria-label="Remove file" onClick={clearFile}><X size={16} /></button>
        </div>
        {reading ? <div className={styles.reading} aria-hidden="true"><motion.span initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: .42, ease: motionTokens.ease.standard }} /* motion: a reading progress sweep, paced to the simulated read, not interface timing. */ /></div> : null}
        <AnimatePresence initial={false}>
          {!reading && rows.length ? <motion.div key="preview" className={styles.previewWrap} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: motionTokens.duration.standard, ease: motionTokens.ease.standard }}>
            <div className={styles.tableScroll} tabIndex={0} role="region" aria-label="File preview">
              <table className={styles.table}>
                <thead><tr>{headers.map(header => <th key={header} scope="col">{header}</th>)}</tr></thead>
                <tbody>{rows.slice(0, 5).map((row, index) => <motion.tr key={row.id} initial={fresh ? { opacity: 0, y: 6 } : false} animate={{ opacity: 1, y: 0 }} transition={{ ...motionTokens.spring.smooth, delay: reduced ? 0 : index * .04 }}>{row.values.map((cell, col) => <td key={col}>{cell || <span className={styles.empty}>Empty</span>}</td>)}</motion.tr>)}</tbody>
              </table>
            </div>
            <p className={styles.more}>Showing 5 of {rows.length} rows</p>
          </motion.div> : null}
        </AnimatePresence>
      </motion.div>}
    </AnimatePresence>
    <AnimatePresence initial={false}>{fileError ? <motion.p key={fileError} className={styles.error} role="alert" {...reveal}>{fileError}</motion.p> : null}</AnimatePresence>
    <div className={styles.foot}>
      {!file ? <button type="button" className={styles.ghost} onClick={() => void load(sampleFileName, new Blob([sampleCsv]).size, sampleCsv)}><FileSpreadsheet size={15} /> Use sample file</button> : <span />}
      <button type="button" className={styles.primary} disabled={!file || reading || !rows.length} onClick={() => go(1)}>Map columns <ArrowRight size={15} /></button>
    </div>
  </div>;

  const mapStep = <div className={styles.step}>
    <div className={styles.stepHead}><h2>Map columns</h2><p><Roll value={Math.min(revealed, mappedCount)} /> of {headers.length} columns matched</p></div>
    <ul className={styles.mapList}>
      {headers.map((header, col) => {
        const shown = col < revealed;
        const id = mapping[col];
        const match = matches[col];
        const auto = id && id === match?.target;
        const score = auto ? match.score : id ? 1 : 0;
        const dup = id && duplicates.has(id);
        const samples = rows.slice(0, 3).map(row => row.values[col]).filter(value => value.trim()).slice(0, 2);
        return <li key={header + col} className={styles.mapRow} data-skip={!id || undefined}>
          <div className={styles.source}><span className={styles.sourceName}>{header}</span><small>{samples.join(", ") || "Empty"}</small></div>
          <ArrowRight size={15} className={styles.mapArrow} aria-hidden="true" />
          <div className={styles.targetCell}>
            <div className={styles.selectWrap}>
              <Select label={`Field for ${header}`} className={styles.mapSelect} value={id ?? SKIP} options={fieldOptions}
                onValueChange={value => setMapping(list => list.map((current, index) => index === col ? (value === SKIP ? null : value as TargetId) : current))} />
            </div>
            <div className={styles.confidence}>
              <AnimatePresence initial={false} mode="popLayout">
                {!shown ? <motion.span key="wait" className={styles.matching} exit={{ opacity: 0 }}>Matching</motion.span>
                  : dup ? <motion.span key="dup" className={styles.warn} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>Used twice</motion.span>
                  : id ? <motion.span key={`s${id}`} className={styles.score} data-level={confidenceLabel(score)} initial={{ opacity: 0, filter: "blur(3px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} transition={motionTokens.spring.snappy}>
                    <span className={styles.meter} aria-hidden="true"><motion.span initial={{ scaleX: 0 }} animate={{ scaleX: score }} transition={motionTokens.spring.smooth} /></span>
                    {auto ? <><Roll value={Math.round(score * 100)} />%</> : "Manual"}
                  </motion.span>
                  : <motion.span key="skip" className={styles.skipLabel} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>Skipped</motion.span>}
              </AnimatePresence>
            </div>
          </div>
        </li>;
      })}
    </ul>
    <AnimatePresence initial={false}>
      {revealed >= headers.length && missingRequired.length ? <motion.p key="req" className={styles.error} role="alert" {...reveal}>Map {missingRequired.map(target => target.label.toLowerCase()).join(" and ")} to continue.</motion.p> : null}
    </AnimatePresence>
    <div className={styles.foot}>
      <button type="button" className={styles.ghost} onClick={() => go(0)}><ArrowLeft size={15} /> Back</button>
      <button type="button" className={styles.primary} disabled={revealed < headers.length || missingRequired.length > 0 || duplicates.size > 0} onClick={() => go(2)}>Review rows <ArrowRight size={15} /></button>
    </div>
  </div>;

  const reviewStep = <div className={styles.step}>
    <div className={styles.stepHead}>
      <h2>Review</h2>
      <p aria-live="polite">{issueRows.size ? <><Roll value={issueRows.size} /> {issueRows.size === 1 ? "row needs" : "rows need"} attention · <Roll value={validCount} /> ready</> : <><Check size={14} className={styles.okIcon} aria-hidden="true" /> All <Roll value={validCount} /> rows are ready</>}</p>
    </div>
    <div className={styles.reviewBar}>
      <div className={styles.filter} role="radiogroup" aria-label="Rows">
        <LayoutGroup id={`${uid}-filter`}>
          {[true, false].map(value => <button key={String(value)} type="button" role="radio" aria-checked={onlyIssues === value} className={styles.filterOption} onClick={() => setOnlyIssues(value)}>
            {onlyIssues === value ? <motion.span layoutId="pill" className={styles.filterPill} transition={motionTokens.spring.morph} /> : null}
            <span className={styles.filterLabel}>{value ? <>Issues <Roll value={issues.length} /></> : <>All rows <Roll value={active.length} /></>}</span>
          </button>)}
        </LayoutGroup>
      </div>
      <AnimatePresence initial={false}>
        {fixable.length ? <motion.button key="fix" type="button" className={styles.fixButton} disabled={fixing} onClick={() => void autoFix()} initial={{ opacity: 0, scale: .96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: .96, filter: "blur(3px)" }} transition={motionTokens.spring.snappy}>
          <Wand2 size={14} aria-hidden="true" /> Fix <Roll value={fixable.length} /> formatting {fixable.length === 1 ? "issue" : "issues"}
        </motion.button> : null}
      </AnimatePresence>
    </div>
    <div className={styles.tableScroll} role="region" aria-label="Rows to review" tabIndex={0}>
      <table className={cx(styles.table, styles.reviewTable)}>
        <thead><tr><th scope="col" className={styles.rowNum}>Row</th>{columns.map(({ id, col }) => <th key={col} scope="col">{targetById.get(id)!.label}</th>)}<th scope="col"><span className={styles.srOnly}>Actions</span></th></tr></thead>
        <tbody>
          <AnimatePresence initial={false}>
            {tableRows.map(row => <motion.tr key={row.id} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, x: 24, transition: { duration: motionTokens.duration.standard } }} transition={motionTokens.spring.smooth} data-clean={!issueRows.has(row.id) || undefined}>
              <td className={styles.rowNum}>{row.id + 2}</td>
              {columns.map(({ id, col }) => {
                const issue = issues.find(entry => entry.row === row.id && entry.col === col);
                const isEditing = editing?.row === row.id && editing.col === col;
                const wasFixed = fixed.includes(`${row.id}:${col}`);
                return <td key={col} className={styles.cell} data-issue={issue ? "" : undefined} data-fixed={wasFixed || undefined}>
                  {isEditing ? <input autoFocus className={styles.cellInput} value={draft} aria-label={`${targetById.get(id)!.label}, row ${row.id + 2}`} onChange={event => setDraft(event.target.value)} onBlur={commitEdit} onKeyDown={event => { if (event.key === "Enter") commitEdit(); if (event.key === "Escape") setEditing(null); }} />
                    : <button type="button" className={styles.cellButton} onClick={() => { setEditing({ row: row.id, col }); setDraft(row.values[col]); }} aria-label={`Edit ${targetById.get(id)!.label}, row ${row.id + 2}${issue ? `, ${issue.message}` : ""}`}>
                      {issue ? <AlertCircle size={13} className={styles.cellIcon} aria-hidden="true" /> : wasFixed ? <Check size={13} className={styles.cellOk} aria-hidden="true" /> : null}
                      <span className={styles.cellValue}>{row.values[col] || <span className={styles.empty}>Empty</span>}</span>
                      {issue ? <span className={styles.cellMessage}>{issue.message}</span> : null}
                    </button>}
                </td>;
              })}
              <td className={styles.rowActions}><button type="button" className={styles.icon} aria-label={`Skip row ${row.id + 2}`} title="Skip row" onClick={() => setExcluded(list => [...list, row.id])}><X size={14} /></button></td>
            </motion.tr>)}
          </AnimatePresence>
        </tbody>
      </table>
      <AnimatePresence initial={false}>
        {!tableRows.length ? <motion.p key="clean" className={styles.clean} {...reveal}><Check size={15} aria-hidden="true" /> Nothing left to fix</motion.p> : null}
      </AnimatePresence>
    </div>
    <div className={styles.foot}>
      <button type="button" className={styles.ghost} onClick={() => go(1)}><ArrowLeft size={15} /> Back</button>
      <button type="button" className={styles.primary} disabled={!toImport} onClick={() => void runImport()}><span className={styles.buttonText}>Import <Roll value={toImport} /> {toImport === 1 ? noun[0] : noun[1]}{issueRows.size ? <span className={styles.skipNote}> · skip <Roll value={issueRows.size} /></span> : null}</span></button>
    </div>
  </div>;

  const total = toImport;
  const importStep = <div className={styles.step}>
    <AnimatePresence initial={false} mode="popLayout">
      {!result ? <motion.div key="progress" className={styles.progressView} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: .98, filter: "blur(4px)" }} transition={motionTokens.spring.smooth}>
        <p className={styles.bigCount} aria-live="polite"><Roll value={progress} /><span className={styles.of}> of {total}</span></p>
        <p className={styles.progressText}>Importing {noun[1]}</p>
        <div className={styles.bar} role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={progress} aria-label="Import progress"><motion.span initial={false} animate={{ scaleX: total ? progress / total : 0 }} transition={motionTokens.spring.smooth} /></div>
        <p className={styles.batch}>Batch {Math.min(Math.ceil(total / batchSize), Math.floor(progress / batchSize) + 1)} of {Math.max(1, Math.ceil(total / batchSize))}</p>
        <button type="button" className={styles.ghost} onClick={() => { cancelled.current = true; go(2); }}>Cancel</button>
      </motion.div> : <motion.div key="done" className={styles.doneView} initial={{ opacity: 0, y: 12, filter: "blur(6px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={motionTokens.spring.smooth}>
        <span className={styles.doneMark} aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24"><motion.path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: motionTokens.duration.considered, delay: .15, ease: motionTokens.ease.enter }} /></svg></span>
        <h2 className={styles.doneTitle}><CountUp value={result.created + result.updated} /> {noun[1]} imported</h2>
        <dl className={styles.summary}>
          <div><dt>Created</dt><dd><CountUp value={result.created} /></dd></div>
          <div><dt>Updated</dt><dd><CountUp value={result.updated} /></dd></div>
          <div><dt>Skipped</dt><dd><CountUp value={result.skipped} /></dd></div>
        </dl>
        <div className={styles.doneActions}>
          {result.skipped ? <button type="button" className={styles.ghost} onClick={() => setSaved(true)}>
            <AnimatePresence initial={false} mode="popLayout"><motion.span key={saved ? "s" : "d"} className={styles.inline} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={motionTokens.spring.snappy}>{saved ? <><Check size={15} /> Saved skipped rows</> : <><Download size={15} /> Skipped rows CSV</>}</motion.span></AnimatePresence>
          </button> : null}
          <button type="button" className={styles.primary} onClick={restart}><RotateCcw size={15} /> Import another file</button>
        </div>
      </motion.div>}
    </AnimatePresence>
  </div>;

  const views: ReactNode[] = [uploadStep, mapStep, reviewStep, importStep];
  const enter = reduced ? 0 : 28;

  return <MotionConfig reducedMotion="user">
    <div className={cx(styles.frame, className)}>
      <div className={styles.progress}>
        <p className={styles.stepCount} aria-hidden="true">Step <Roll value={step + 1} /> of {steps.length}</p>
        <ol className={styles.stepper} aria-label="Import steps">
          <LayoutGroup id={`${uid}-steps`}>
            {steps.map((label, index) => {
              const state = index < step || (index === 3 && result) ? "done" : index === step ? "current" : "todo";
              const reachable = index < step && step < 3;
              return <li key={label} className={styles.stepItem} data-state={state}>
                {index > 0 ? <span className={styles.connector} aria-hidden="true">
                  <motion.span initial={false} animate={{ scaleX: index <= step ? 1 : 0 }} transition={motionTokens.spring.smooth} />
                </span> : null}
                <button type="button" className={styles.stepButton} disabled={!reachable} aria-current={state === "current" ? "step" : undefined} aria-label={`${label}, step ${index + 1} of ${steps.length}${state === "done" ? ", done" : ""}`} onClick={() => reachable && go(index as Step)}>
                  <span className={styles.stepMark} aria-hidden="true">
                    {state === "current" ? <motion.span layoutId="current" className={styles.stepFill} transition={motionTokens.spring.morph} /> : null}
                    <AnimatePresence initial={false} mode="popLayout">
                      {state === "done" ? <motion.span key="done" className={styles.stepGlyph} initial={{ scale: .5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: .5, opacity: 0 }} transition={motionTokens.spring.snappy}><Check size={13} strokeWidth={2.4} /></motion.span>
                        : <motion.span key="n" className={styles.stepGlyph} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>{index + 1}</motion.span>}
                    </AnimatePresence>
                  </span>
                  <span className={styles.stepLabel} aria-hidden="true">{label}</span>
                </button>
              </li>;
            })}
          </LayoutGroup>
        </ol>
      </div>
      <motion.div className={styles.viewport} animate={{ height }} initial={false} transition={reduced ? { duration: 0 } : motionTokens.spring.smooth}>
        <div ref={bodyRef} className={styles.body}>
          <AnimatePresence initial={false} mode="popLayout" custom={direction}>
            <motion.div
              key={step}
              custom={direction}
              variants={{ enter: (d: number) => ({ opacity: 0, x: d * enter, filter: `blur(${motionTokens.blur.soft}px)` }), center: { opacity: 1, x: 0, filter: "blur(0px)" }, exit: (d: number) => ({ opacity: 0, x: d * -enter, filter: `blur(${motionTokens.blur.soft}px)` }) }}
              initial="enter"
              animate="center"
              exit="exit"
              transition={motionTokens.spring.smooth}
            >
              {views[step]}
            </motion.div>
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  </MotionConfig>;
}

export default ImportWizard;
