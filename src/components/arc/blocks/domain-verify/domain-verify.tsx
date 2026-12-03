"use client";

import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { CircleAlert, CircleCheck, CircleDashed, Globe, LoaderCircle, Lock, X } from "lucide-react";
import { Button } from "../../button/button";
import { CopyButton } from "../../copy-button/copy-button";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { motionTokens } from "../../lib/motion-tokens";
import { CloudflareMark, NorthwindMark } from "./domain-verify-marks";
import { DEFAULT_DOMAIN, buildRecords, isValidDomain, normalizeDomain, simulatedCertificate, simulatedRecords, simulatedVerify, wait } from "./domain-verify-sim";
import type { Certificate, DnsRecord, RecordCheck, VerifyContext, VerifyResult } from "./domain-verify-sim";
import styles from "./domain-verify.module.css";

export type { Certificate, DnsRecord, DnsRecordType, RecordCheck, VerifyContext, VerifyResult } from "./domain-verify-sim";

export type DomainVerifyPhase = "enter" | "adding" | "records" | "checking" | "invalid" | "verified";
type RowStatus = "pending" | "checking" | RecordCheck["status"];
interface RowState { status: RowStatus; check?: RecordCheck }

export interface DomainVerifyProvider {
  /** Shown as "DNS hosted at {name}". */
  name: string;
  /** A 14px mark. */
  mark?: ReactNode;
}

export interface DomainVerifyProps {
  /** Prefilled domain. Defaults to "app.acme.com". */
  defaultDomain?: string;
  /** Card title. */
  title?: string;
  /** One muted line under the title. */
  description?: string;
  /** Detected DNS host for the domain. Pass null to hide the line. Defaults to Cloudflare. */
  provider?: DomainVerifyProvider | null;
  /** Returns the records the customer must create. Defaults to a CNAME (or A on an apex), an ownership TXT and a CAA. */
  getRecords?: (domain: string, signal: AbortSignal) => Promise<DnsRecord[]>;
  /** One DNS check. Called repeatedly every `pollInterval` while any record is still missing; stops on all valid or any invalid. */
  verify?: (domain: string, records: DnsRecord[], context: VerifyContext) => Promise<VerifyResult>;
  /** Issues the SSL certificate once every record is valid. */
  issueCertificate?: (domain: string, signal: AbortSignal) => Promise<Certificate>;
  /** Milliseconds between checks. Defaults to 800 for the simulation and 5000 when `verify` is passed. */
  pollInterval?: number;
  /** Plays the flow by itself until someone interacts. Defaults to true when no handlers are passed. */
  autoPlay?: boolean;
  onPhaseChange?: (phase: DomainVerifyPhase) => void;
  onVerified?: (domain: string, certificate: Certificate) => void;
  onRemove?: (domain: string) => void;
  className?: string;
}

const ease = [...motionTokens.ease.standard] as [number, number, number, number];
const show = { duration: motionTokens.duration.fast, ease } as const;
const hide = { duration: motionTokens.duration.instant, ease } as const;
const resize = { ...motionTokens.spring.snappy } as const;
const instant = { duration: 0 } as const;

/** One crossfade per swap: the old content fades out fast, the new one fades in with a 2px rise. Both share one grid cell, so nothing reflows. */
function Swap({ id, children, className, reduced }: { id: string; children: ReactNode; className?: string; reduced: boolean }) {
  return <span className={[styles.swap, className].filter(Boolean).join(" ")}>
    <AnimatePresence initial={false}>
      <motion.span key={id} className={styles.swapItem} initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 0, transition: reduced ? instant : hide }} transition={reduced ? instant : show}>{children}</motion.span>
    </AnimatePresence>
  </span>;
}

function Spinner() {
  return <LoaderCircle size={16} strokeWidth={1.75} className={styles.spin} aria-hidden="true" />;
}

const ROW_STATUS: Record<RowStatus, { label: string; icon: ReactNode }> = {
  pending: { label: "Not checked", icon: <CircleDashed size={16} strokeWidth={1.75} aria-hidden="true" /> },
  checking: { label: "Checking", icon: <Spinner /> },
  valid: { label: "Valid", icon: <CircleCheck size={16} strokeWidth={1.75} aria-hidden="true" /> },
  missing: { label: "Not found", icon: <CircleDashed size={16} strokeWidth={1.75} aria-hidden="true" /> },
  invalid: { label: "Misconfigured", icon: <CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" /> },
};

const DOMAIN_STATUS: Record<Exclude<DomainVerifyPhase, "enter">, { key: string; label: string; icon: ReactNode }> = {
  adding: { key: "pending", label: "Pending", icon: <CircleDashed size={16} strokeWidth={1.75} aria-hidden="true" /> },
  records: { key: "pending", label: "Pending", icon: <CircleDashed size={16} strokeWidth={1.75} aria-hidden="true" /> },
  checking: { key: "checking", label: "Checking", icon: <Spinner /> },
  invalid: { key: "invalid", label: "Misconfigured", icon: <CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" /> },
  verified: { key: "valid", label: "Verified", icon: <CircleCheck size={16} strokeWidth={1.75} aria-hidden="true" /> },
};

const aborted = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

/**
 * Custom domain setup: enter a domain, copy the DNS records, then a live checker polls resolvers, marks each record valid,
 * not found or misconfigured with a one line fix, and finishes with the SSL certificate issued. With no props it plays a
 * simulated flow (a Cloudflare proxied CNAME that gets fixed) and no DNS is queried.
 */
export function DomainVerify({
  defaultDomain = DEFAULT_DOMAIN,
  title = "Custom domain",
  description = "Serve your workspace from a domain you own.",
  provider = { name: "Cloudflare", mark: <CloudflareMark /> },
  getRecords,
  verify,
  issueCertificate,
  pollInterval,
  autoPlay,
  onPhaseChange,
  onVerified,
  onRemove,
  className,
}: DomainVerifyProps) {
  const reduced = useReducedMotion() ?? false;
  const simulated = !verify;
  const playing = autoPlay ?? (!getRecords && !verify && !issueCertificate);
  const interval = pollInterval ?? (verify ? 5000 : 800);
  const inputId = useId();
  const rootRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inView = useInView(rootRef, { margin: "64px" });

  const [phase, setPhase] = useState<DomainVerifyPhase>("enter");
  const [input, setInput] = useState(defaultDomain);
  const [inputError, setInputError] = useState(false);
  const [domain, setDomain] = useState(normalizeDomain(defaultDomain));
  const [records, setRecords] = useState<DnsRecord[]>(() => buildRecords(isValidDomain(normalizeDomain(defaultDomain)) ? normalizeDomain(defaultDomain) : DEFAULT_DOMAIN));
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [regions, setRegions] = useState<{ propagated: number; total: number } | null>(null);
  const [certificate, setCertificate] = useState<Certificate | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [userTookOver, setUserTookOver] = useState(false);
  const runRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  const focusInputRef = useRef(false);

  const go = useCallback((next: DomainVerifyPhase) => { setPhase(next); onPhaseChange?.(next); }, [onPhaseChange]);
  const note = useCallback((message: string) => setAnnounce(simulated ? `${message} Simulated, no DNS was queried.` : message), [simulated]);
  const fresh = () => { controllerRef.current?.abort(); const controller = new AbortController(); controllerRef.current = controller; return controller; };
  useEffect(() => () => controllerRef.current?.abort(), []);

  async function add() {
    const next = normalizeDomain(input);
    if (!isValidDomain(next)) { setInputError(true); note("Enter a valid domain, like app.acme.com."); inputRef.current?.focus(); return; }
    const controller = fresh();
    setInputError(false); setFailure(null); setDomain(next); go("adding");
    try {
      const list = await (getRecords ?? simulatedRecords)(next, controller.signal);
      runRef.current = 0;
      setRecords(list); setRows(Object.fromEntries(list.map(record => [record.id, { status: "pending" }]))); setRegions(null); setCertificate(null);
      go("records"); note(`${next} added. Add ${list.length} DNS records, then verify.`);
    } catch (error) {
      if (aborted(error)) return;
      go("enter"); setFailure("Could not add the domain. Try again."); note("Could not add the domain.");
    }
  }

  async function check() {
    const controller = fresh();
    const run = runRef.current++;
    setFailure(null); go("checking"); note(`Checking DNS for ${domain}.`);
    setRows(current => Object.fromEntries(records.map(record => [record.id, current[record.id]?.status === "valid" ? current[record.id] : { ...current[record.id], status: "checking" }])));
    try {
      for (let attempt = 0; ; attempt++) {
        const result = await (verify ?? simulatedVerify)(domain, records, { signal: controller.signal, attempt, run });
        const byId = new Map(result.records.map(item => [item.id, item]));
        const done = records.every(record => byId.get(record.id)?.status === "valid");
        const broken = records.some(record => byId.get(record.id)?.status === "invalid");
        setRegions(result.regions);
        setRows(Object.fromEntries(records.map(record => {
          const item = byId.get(record.id);
          const status: RowStatus = !item ? "checking" : item.status === "missing" && !broken ? "checking" : item.status;
          return [record.id, { status, check: item }];
        })));
        if (broken) {
          const count = records.filter(record => byId.get(record.id)?.status === "invalid").length;
          go("invalid"); note(`${count === 1 ? "1 record needs" : `${count} records need`} a fix.`);
          return;
        }
        if (done) {
          go("verified"); note(`${domain} verified. Issuing the SSL certificate.`);
          const issued = await (issueCertificate ?? simulatedCertificate)(domain, controller.signal);
          setCertificate(issued); note(`SSL certificate issued by ${issued.issuer}. ${domain} is live.`);
          onVerified?.(domain, issued);
          return;
        }
        await wait(interval, controller.signal);
      }
    } catch (error) {
      if (aborted(error)) return;
      go("invalid"); setFailure("The check failed. Try again."); note("The DNS check failed.");
    }
  }

  function reset(clear: boolean) {
    controllerRef.current?.abort();
    if (phase !== "enter") onRemove?.(domain);
    setRows({}); setRegions(null); setCertificate(null); setFailure(null); setInputError(false);
    setInput(clear ? "" : defaultDomain);
    focusInputRef.current = clear;
    go("enter");
  }

  useEffect(() => {
    if (phase === "enter" && focusInputRef.current) { focusInputRef.current = false; inputRef.current?.focus(); }
  }, [phase]);

  // The self-playing demo: add, verify, wait out the fix, check again, hold on verified, then start over. Pauses off screen.
  const autoStep = useEffectEvent((current: typeof phase) => {
    if (current === "enter") void add();
    else if (current === "records" || current === "invalid") void check();
    else reset(false);
  });
  useEffect(() => {
    if (!playing || userTookOver || !inView) return;
    const delay = phase === "enter" ? 1100 : phase === "records" ? 1300 : phase === "invalid" ? 2600 : phase === "verified" && certificate ? 3400 : 0;
    if (!delay) return;
    const timer = setTimeout(() => autoStep(phase), delay);
    return () => clearTimeout(timer);
  }, [playing, userTookOver, inView, phase, certificate]);
  const takeOver = () => { if (playing && !userTookOver) setUserTookOver(true); };

  // The card eases to its measured height, so a wrapping fix hint never snaps the layout.
  const innerRef = useRef<HTMLDivElement>(null);
  // `first` stays true for the first measurement, so the card does not animate from auto on mount.
  const [size, setSize] = useState<{ height: number; first: boolean } | null>(null);
  useLayoutEffect(() => {
    const node = innerRef.current;
    if (!node) return;
    const read = () => {
      const next = node.offsetHeight;
      setSize(prev => prev && !prev.first && prev.height === next ? prev : { height: next, first: prev === null });
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const height = size?.height ?? null;
  const first = size?.first ?? true;

  const entering = phase === "enter" || phase === "adding";
  const total = regions?.total ?? 3;
  const propagated = regions?.propagated ?? 0;
  const invalidCount = records.filter(record => rows[record.id]?.status === "invalid").length;
  const footer = (() => {
    if (failure) return { key: "failure", primary: failure, secondary: phase === "enter" ? "Check the domain and try again" : "No changes were made" };
    if (phase === "enter" && inputError) return { key: "error", primary: "Enter a valid domain", secondary: "For example app.acme.com" };
    if (entering) return { key: "enter", primary: "Add a domain", secondary: "Use a domain or subdomain you own" };
    if (phase === "records") return { key: "records", primary: `Add ${records.length} records${provider ? ` at ${provider.name}` : ""}`, secondary: "Changes can take a few minutes" };
    if (phase === "checking") return { key: "checking", primary: "Checking DNS", secondary: regions ? `Propagated in ${propagated} of ${total} regions` : `Querying ${total} regions` };
    if (phase === "invalid") return { key: "invalid", primary: `${invalidCount === 1 ? "1 record needs" : `${invalidCount} records need`} a fix`, secondary: `Propagated in ${propagated} of ${total} regions` };
    return certificate ? { key: "live", primary: "Domain verified", secondary: `Live in ${total} of ${total} regions` } : { key: "issuing", primary: "Domain verified", secondary: "Issuing the SSL certificate" };
  })();
  const action = phase === "enter" || phase === "adding"
    ? { label: phase === "adding" ? "Adding" : "Add domain", run: () => void add(), loading: phase === "adding", disabled: !input.trim(), variant: "primary" as const }
    : phase === "records" ? { label: "Verify DNS", run: () => void check(), loading: false, disabled: false, variant: "primary" as const }
    : phase === "checking" ? { label: "Checking", run: () => {}, loading: true, disabled: false, variant: "primary" as const }
    : phase === "invalid" ? { label: "Check again", run: () => void check(), loading: false, disabled: false, variant: "primary" as const }
    : { label: "Add another", run: () => reset(true), loading: false, disabled: !certificate, variant: "secondary" as const };
  const domainStatus = entering ? null : DOMAIN_STATUS[phase];

  return <section ref={rootRef} className={[styles.root, className].filter(Boolean).join(" ")} aria-labelledby={`${inputId}-title`}
    onPointerDownCapture={takeOver} onKeyDownCapture={takeOver}>
    <motion.div className={styles.clip} initial={false} animate={height === null ? undefined : { height }} transition={reduced || first ? instant : resize}>
      <div ref={innerRef}>
        <div className={styles.body}>
          <header className={styles.header}>
            <h3 id={`${inputId}-title`} className={styles.title}>{title}</h3>
            <p className={styles.description}>{description}</p>
          </header>

          <div className={styles.domain} data-phase={phase} data-error={inputError || undefined}>
            <Globe size={16} strokeWidth={1.75} className={styles.globe} aria-hidden="true" />
            <AnimatePresence initial={false}>
              {entering ? <motion.div key="field" className={styles.domainSlot} initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: reduced ? instant : hide }} transition={reduced ? instant : show}>
                <label htmlFor={inputId} className={styles.srOnly}>Domain</label>
                <input ref={inputRef} id={inputId} className={styles.input} value={input} placeholder="app.acme.com" inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false}
                  disabled={phase === "adding"} aria-invalid={inputError || undefined} aria-describedby={`${inputId}-status`}
                  onChange={event => { setInput(event.target.value); if (inputError) setInputError(false); }}
                  onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void add(); } }} />
              </motion.div> : <motion.div key="domain" className={styles.domainSlot} initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: reduced ? instant : hide }} transition={reduced ? instant : show}>
                <span className={styles.domainText}>
                  <span className={styles.domainName} title={domain}>{domain}</span>
                  <Swap id={phase === "verified" ? certificate ? "ssl" : "issuing" : "dns"} className={styles.domainMeta} reduced={reduced}>
                    {phase === "verified" ? certificate
                      ? <span className={styles.metaLine}><Lock size={14} strokeWidth={1.75} className={styles.metaIcon} aria-hidden="true" /><span className={styles.ellipsis}>SSL by {certificate.issuer}<span className={styles.wide}>, renews {certificate.renews}</span></span></span>
                      : <span className={styles.metaLine}><Lock size={14} strokeWidth={1.75} className={styles.metaIcon} aria-hidden="true" /><TextShimmer className={styles.ellipsis}>Issuing SSL</TextShimmer></span>
                      : provider ? <span className={styles.metaLine}><span className={styles.metaIcon}>{provider.mark}</span><span className={styles.ellipsis}>DNS <span className={styles.wide}>hosted </span>at {provider.name}</span></span>
                      : <span className={styles.ellipsis}>Waiting for DNS records</span>}
                  </Swap>
                </span>
                <Swap id={domainStatus?.key ?? "none"} className={styles.status} reduced={reduced}>
                  {domainStatus && <span className={styles.statusInner} data-status={domainStatus.key}>{domainStatus.icon}<span>{domainStatus.label}</span></span>}
                </Swap>
                <Button variant="ghost" size="sm" className={styles.remove} aria-label={`Remove ${domain}`} onClick={() => reset(false)}><X size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
              </motion.div>}
            </AnimatePresence>
          </div>

          <div className={styles.table} data-empty={entering || undefined}>
            <div className={styles.head} aria-hidden="true"><span>Type</span><span>Name</span><span>Value</span><span className={styles.headStatus}>Status</span></div>
            <ul className={styles.rows} aria-label="DNS records" inert={entering || undefined}>
              {records.map((record, index) => {
                const state = rows[record.id] ?? { status: "pending" as const };
                const meta = state.status === "invalid" && state.check
                  ? { key: `invalid-${state.check.found}`, node: <>{state.check.found && <>Found <code className={styles.found}>{state.check.found}</code>. </>}{state.check.fix}</> }
                  : { key: state.check?.detail ?? `purpose-${state.status === "valid" ? "valid" : ""}`, node: state.check?.detail ?? (!getRecords && record.id === "route"
                    ? <>Routes traffic to <span className={styles.inlineMark}><NorthwindMark /></span>Northwind</>
                    : record.purpose ?? "") };
                return <motion.li key={record.id} className={styles.row} data-status={state.status}
                  initial={false} animate={{ opacity: entering ? 0 : 1 }} transition={reduced ? instant : { duration: motionTokens.duration.fast, ease, delay: entering ? 0 : index * .04 }}>
                  <span className={styles.type}>{record.type}</span>
                  <span className={styles.name} title={record.name}>{record.name}</span>
                  <span className={styles.value}><span className={styles.valueText} title={record.value}>{record.value}</span>
                    <CopyButton value={record.value} iconOnly variant="plain" label={`Copy ${record.type} value`} className={styles.copy} />
                  </span>
                  <Swap id={state.status} className={styles.status} reduced={reduced}>
                    <span className={styles.statusInner} data-status={state.status}>{ROW_STATUS[state.status].icon}<span>{ROW_STATUS[state.status].label}</span></span>
                  </Swap>
                  <Swap id={meta.key} className={styles.meta} reduced={reduced}><span className={state.status === "invalid" ? styles.hint : styles.ellipsis}>{meta.node}</span></Swap>
                </motion.li>;
              })}
            </ul>
            <AnimatePresence initial={false}>
              {entering && <motion.p key="empty" className={styles.empty} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: reduced ? instant : hide }} transition={reduced ? instant : show}>
                DNS records appear here after you add a domain
              </motion.p>}
            </AnimatePresence>
          </div>
        </div>

        <footer className={styles.footer}>
          <div className={styles.footerText} id={`${inputId}-status`}>
            <Swap id={footer.key + footer.primary} className={styles.footerPrimary} reduced={reduced}>
              {phase === "checking" && !failure ? <TextShimmer className={styles.ellipsis}>{footer.primary}</TextShimmer> : <span className={styles.ellipsis} data-tone={footer.key === "error" || footer.key === "failure" ? "danger" : undefined}>{footer.primary}</span>}
            </Swap>
            <Swap id={footer.secondary} className={styles.footerSecondary} reduced={reduced}><span className={styles.ellipsis}>{footer.secondary}</span></Swap>
          </div>
          <Button variant={action.variant} size="sm" loading={action.loading} disabled={action.disabled} onClick={action.run} className={styles.action}>{action.label}</Button>
        </footer>
      </div>
    </motion.div>
    <span className={styles.srOnly} role="status" aria-live="polite">{announce}</span>
  </section>;
}

export default DomainVerify;
