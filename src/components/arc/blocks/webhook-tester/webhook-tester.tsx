"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronDown, CircleAlert, CircleCheck, CircleX, Clock3, Eye, EyeOff, FlaskConical, LoaderCircle, RotateCcw } from "lucide-react";
import { Button } from "../../button/button";
import { CopyButton } from "../../copy-button/copy-button";
import { Kbd } from "../../kbd/kbd";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import {
  BASE_TS, SAMPLE_ENDPOINT, SAMPLE_SECRET, formatMs, newDeliveryId, nowTime, reason, requestHeaders, signPayload, simulateDelivery, toJson,
  webhookTesterDeliveries, webhookTesterEvents,
} from "./webhook-tester-data";
import type { WebhookDelivery, WebhookEventType, WebhookTestRequest, WebhookTestResponse } from "./webhook-tester-data";
import { JsonEditor, checkJson, highlightJson } from "./webhook-tester-json";
import { StripeMark } from "./webhook-tester-marks";
import styles from "./webhook-tester.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export type { WebhookDelivery, WebhookEventType, WebhookTestRequest, WebhookTestResponse } from "./webhook-tester-data";
export { webhookTesterDeliveries, webhookTesterEvents } from "./webhook-tester-data";

export interface WebhookTesterProps {
  /** Endpoint the test events go to. */
  defaultEndpoint?: string;
  onEndpointChange?: (url: string) => void;
  /** Event types in the select, each with its default payload. */
  events?: WebhookEventType[];
  /** Event selected on first render. Defaults to the first event. */
  defaultEvent?: string;
  /** The endpoint's signing secret. Payloads are signed with real HMAC SHA-256 in the browser. */
  secret?: string;
  /** Deliveries shown on first render, newest first. */
  defaultDeliveries?: WebhookDelivery[];
  /** Sends a signed test event. Resolve with the response, or status 0 and an error when nothing came back. Without it the tester simulates the endpoint. */
  onSend?: (request: WebhookTestRequest, signal: AbortSignal) => Promise<WebhookTestResponse>;
  /** Re-sends a failed delivery. Defaults to onSend with the same body, re-signed. */
  onRetry?: (delivery: WebhookDelivery, signal: AbortSignal) => Promise<WebhookTestResponse>;
  /** Who sends the events: a name and a 16px mark. Defaults to Stripe. */
  source?: { name: string; mark: ReactNode };
  /** Header that carries `t=…,v1=…`. Defaults to stripe-signature. */
  signatureHeader?: string;
  /** Sends one sample event when the card first scrolls into view. Defaults to true without onSend. */
  autoPlay?: boolean;
  className?: string;
}

type Tab = "body" | "headers" | "request";
type NodeState = "idle" | "active" | "done" | "error" | "warn";
type Hint = { key: string; tone: "muted" | "danger" | "busy"; text: string };

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const tabs: { id: Tab; label: string }[] = [{ id: "body", label: "Body" }, { id: "headers", label: "Headers" }, { id: "request", label: "Request" }];
const fadeIn = { duration: motionTokens.duration.fast, ease: [0.22, 1, 0.36, 1] } as const;
const fadeOut = { duration: motionTokens.duration.instant, ease: [0.22, 1, 0.36, 1] } as const;
const row = { ...motionTokens.spring.snappy } as const;
const delay = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
});

function validUrl(value: string) {
  try {
    const url = new URL(value.trim());
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    return url.protocol === "https:" || (local && url.protocol === "http:");
  } catch { return false; }
}

const hostOf = (value: string) => { try { return new URL(value).host; } catch { return value; } };
const pathOf = (value: string) => { try { const url = new URL(value); return url.pathname + url.search; } catch { return "/"; } };
const isOk = (response?: WebhookTestResponse) => !!response && response.status >= 200 && response.status < 300;
const chipLabel = (response?: WebhookTestResponse) => !response ? "Sending" : response.status ? String(response.status) : response.timedOut ? "Timeout" : "Failed";

/** The response, header and request text for the well, also what the copy button copies. */
function wellText(delivery: WebhookDelivery, tab: Tab) {
  const { request, response } = delivery;
  if (tab === "request") return [`POST ${pathOf(request.url)} HTTP/1.1`, `host: ${hostOf(request.url)}`, ...Object.entries(request.headers).map(([k, v]) => `${k}: ${v}`), "", request.body].join("\n");
  if (!response) return "";
  if (tab === "headers") return response.status ? [`HTTP/1.1 ${response.status} ${reason(response.status)}`, ...Object.entries(response.headers ?? {}).map(([k, v]) => `${k}: ${v}`)].join("\n") : "";
  return response.body ?? response.error ?? "";
}

function StatusIcon({ state }: { state: NodeState }) {
  const reduced = !!useReducedMotion();
  const icon = state === "active" ? <LoaderCircle size={16} strokeWidth={1.75} className={styles.spin} />
    : state === "done" ? <CircleCheck size={16} strokeWidth={1.75} />
      : state === "error" ? <CircleX size={16} strokeWidth={1.75} />
        : state === "warn" ? <Clock3 size={16} strokeWidth={1.75} />
          : <span className={styles.idleDot} />;
  return (
    <span className={cx(styles.nodeIcon, styles[`node_${state}`])}>
      <AnimatePresence initial={false}>
        <motion.span key={state} className={styles.nodeGlyph} initial={reduced ? { opacity: 0 } : { opacity: 0, scale: .8 }} animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, transition: reduced ? { duration: 0 } : fadeOut }} transition={reduced ? { duration: 0 } : fadeIn}>{icon}</motion.span>
      </AnimatePresence>
    </span>
  );
}

/** One crossfading line of text in a fixed slot: old out in 100ms, new in over 160ms with a 2px rise. */
function Swap({ children, id, className }: { children: ReactNode; id: string; className?: string }) {
  const reduced = !!useReducedMotion();
  return (
    <span className={cx(styles.swap, className)}>
      <AnimatePresence initial={false}>
        <motion.span key={id} className={styles.swapItem} initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: reduced ? { duration: 0 } : fadeOut }} transition={reduced ? { duration: 0 } : fadeIn}>{children}</motion.span>
      </AnimatePresence>
    </span>
  );
}

function Connector({ filled, traveling, loop }: { filled: boolean; traveling: boolean; loop: boolean }) {
  const reduced = !!useReducedMotion();
  return (
    <span className={styles.connector} aria-hidden="true">
      <motion.span className={styles.connectorFill} initial={false} animate={{ scaleX: filled ? 1 : 0 }}
        transition={reduced || !filled ? { duration: 0 } : { duration: loop ? .5 : .28, ease: [0.65, 0, 0.35, 1] }} />
      {traveling && !reduced && (
        <motion.span className={styles.dotTrack} initial={{ x: "0%", opacity: 0 }} animate={{ x: "100%", opacity: [0, 1, 1, 0] }}
          transition={{ duration: loop ? .7 : .28, ease: [0.65, 0, 0.35, 1], repeat: loop ? Infinity : 0, times: [0, .15, .85, 1] }}>
          <span className={styles.dot} />
        </motion.span>
      )}
    </span>
  );
}

function Timeline({ delivery, stage }: { delivery?: WebhookDelivery; stage: number | null }) {
  const response = delivery?.response;
  const inFlight = !!delivery && !response;
  const s = !delivery ? -1 : inFlight ? stage ?? 0 : 3;
  const resultState: NodeState = s < 2 ? "idle" : s === 2 ? "active" : isOk(response) ? "done" : response?.timedOut ? "warn" : "error";
  const resultLabel = s < 3 || !response ? "Response" : response.status ? `${response.status} ${reason(response.status)}` : response.timedOut ? "Timed out" : "Unreachable";
  const resultMeta = s === 2 ? "Waiting" : s < 3 || !response ? "Not sent yet" : formatMs(response.durationMs);
  const nodes: { label: string; meta: string; state: NodeState }[] = [
    { label: s >= 1 ? "Signed" : "Sign", meta: "HMAC SHA-256", state: s < 0 ? "idle" : s === 0 ? "active" : "done" },
    { label: s >= 2 ? "Sent" : "Send", meta: "POST", state: s < 1 ? "idle" : s === 1 ? "active" : "done" },
    { label: resultLabel, meta: resultMeta, state: resultState },
  ];
  return (
    <ol className={styles.timeline} aria-label="Request timeline">
      {nodes.map((node, i) => (
        <li key={i} className={styles.node}>
          <span className={styles.nodeTrack}>
            <StatusIcon state={node.state} />
            {i < 2 && <Connector filled={s > i} traveling={inFlight && s === i + 1} loop={i === 1} />}
          </span>
          <Swap id={node.label} className={styles.nodeLabel}>{node.label}</Swap>
          <Swap id={node.meta} className={styles.nodeMeta}>{node.meta}</Swap>
        </li>
      ))}
    </ol>
  );
}

function HeaderLines({ first, headers }: { first: string; headers: Record<string, string> }) {
  return (
    <>
      <span className={styles.tStatus}>{first}</span>{"\n"}
      {Object.entries(headers).map(([k, v]) => <span key={k}><span className={styles.tHeader}>{k}:</span> {v}{"\n"}</span>)}
    </>
  );
}

function WellContent({ delivery, tab }: { delivery?: WebhookDelivery; tab: Tab }) {
  if (!delivery) return <div className={styles.empty}><span className={styles.emptyTitle}>No deliveries yet</span><span>Send a test event to see the response here.</span></div>;
  const { request, response } = delivery;
  if (tab === "request") {
    return <pre className={styles.pre}><HeaderLines first={`POST ${pathOf(request.url)} HTTP/1.1`} headers={{ host: hostOf(request.url), ...request.headers }} />{"\n"}{highlightJson(request.body)}</pre>;
  }
  if (!response) return <div className={styles.waiting}><TextShimmer>Waiting for response</TextShimmer></div>;
  if (!response.status) {
    if (tab === "headers") return <div className={styles.empty}><span>No response, so no headers.</span></div>;
    return <div className={styles.failure}>{response.timedOut ? <Clock3 size={14} strokeWidth={1.75} className={styles.warnIcon} /> : <CircleAlert size={14} strokeWidth={1.75} className={styles.dangerIcon} />}<span>{response.error ?? "No response"}</span></div>;
  }
  if (tab === "headers") return <pre className={styles.pre}><HeaderLines first={`HTTP/1.1 ${response.status} ${reason(response.status)}`} headers={response.headers ?? {}} /></pre>;
  return <pre className={styles.pre}>{response.body ? highlightJson(response.body) : <span className={styles.tPunct}>Empty body</span>}</pre>;
}

/**
 * A developer webhook tester: endpoint, event type, signing secret and a JSON payload editor on one side; a request
 * timeline, the response and recent deliveries on the other. Without onSend every delivery is simulated.
 */
export function WebhookTester({
  defaultEndpoint = SAMPLE_ENDPOINT, onEndpointChange, events = webhookTesterEvents, defaultEvent, secret = SAMPLE_SECRET,
  defaultDeliveries = webhookTesterDeliveries, onSend, onRetry, source = { name: "Stripe", mark: <StripeMark /> },
  signatureHeader = "stripe-signature", autoPlay, className,
}: WebhookTesterProps) {
  const uid = useId();
  const reduced = !!useReducedMotion();
  const simulated = !onSend;
  const [url, setUrl] = useState(defaultEndpoint);
  const [eventType, setEventType] = useState(defaultEvent ?? events[0]?.type ?? "");
  const [payload, setPayload] = useState(() => toJson(events.find(e => e.type === (defaultEvent ?? events[0]?.type))?.payload ?? {}));
  const [revealed, setRevealed] = useState(false);
  const [deliveries, setDeliveries] = useState(defaultDeliveries);
  const [selectedId, setSelectedId] = useState<string | undefined>(defaultDeliveries[0]?.id);
  const [tab, setTab] = useState<Tab>("body");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [stage, setStage] = useState<number | null>(null);
  const [status, setStatus] = useState("");
  const rootRef = useRef<HTMLElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const touched = useRef(false);
  const mountedAt = useRef(0);
  useEffect(() => { mountedAt.current = Date.now(); }, []);
  /* With the sample deliveries the clock continues from their story (27 Oct, 14:32) so new rows read in order; with real data it is the local time. */
  const sampleClock = defaultDeliveries === webhookTesterDeliveries;
  const stamp = useCallback(() => {
    if (!sampleClock) return nowTime();
    const local = new Date(BASE_TS * 1000 + (Date.now() - mountedAt.current));
    return [local.getUTCHours(), local.getUTCMinutes(), local.getUTCSeconds()].map(n => String(n).padStart(2, "0")).join(":");
  }, [sampleClock]);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ body: null, headers: null, request: null });

  useEffect(() => () => abortRef.current?.abort(), []);

  const json = useMemo(() => checkJson(payload), [payload]);
  const urlOk = validUrl(url);
  const busy = busyId !== null;
  const selected = deliveries.find(d => d.id === selectedId);
  const formatted = json.ok && (() => { try { return JSON.stringify(JSON.parse(payload), null, 2) === payload; } catch { return true; } })();

  const run = useCallback(async (id: string, build: (signal: AbortSignal) => Promise<WebhookTestRequest>, deliver: (request: WebhookTestRequest, signal: AbortSignal) => Promise<WebhookTestResponse>, isNew: boolean) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;
    setBusyId(id);
    try {
      const request = await build(signal);
      if (signal.aborted) return;
      const placeholder: WebhookDelivery = { id, event: request.event, time: stamp(), request };
      setDeliveries(list => isNew ? [placeholder, ...list].slice(0, 20) : list.map(d => d.id === id ? placeholder : d));
      setStage(0); setSelectedId(id); setTab("body");
      setStatus(`Sending ${request.event} to ${hostOf(request.url)}.${simulated ? " Simulated, nothing was sent." : ""}`);
      await delay(reduced ? 0 : 160, signal);
      setStage(1);
      const pending = deliver(request, signal).catch((error: unknown): WebhookTestResponse => {
        if (signal.aborted) throw error;
        return { status: 0, durationMs: 0, error: error instanceof Error ? error.message : "The request failed" };
      });
      await delay(reduced ? 0 : 300, signal);
      setStage(2);
      const response = await pending;
      if (signal.aborted) return;
      setDeliveries(list => list.map(d => d.id === id ? { ...d, response } : d));
      setStage(3);
      const outcome = response.status ? `${response.status} ${reason(response.status)} in ${formatMs(response.durationMs)}` : response.timedOut ? "Timed out" : `Failed: ${response.error ?? "no response"}`;
      setStatus(`${request.event}: ${outcome}.${simulated ? " Simulated, nothing was sent." : ""}`);
    } catch {
      /* Aborted on unmount or by a newer send. */
    } finally {
      if (abortRef.current === controller) { setBusyId(null); setStage(null); abortRef.current = null; }
    }
  }, [reduced, simulated, stamp]);

  const sign = useCallback(async (event: string, body: string, target: string): Promise<WebhookTestRequest> => {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = await signPayload(secret, timestamp, body);
    const headers = requestHeaders(timestamp, signature, body);
    const named: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) named[k === "stripe-signature" ? signatureHeader : k] = v;
    return { url: target.trim(), event, body, headers: named, timestamp, signature };
  }, [secret, signatureHeader]);

  const send = useCallback(() => {
    if (busy || !urlOk || !json.ok) return;
    void run(newDeliveryId(), () => sign(eventType, payload, url), onSend ?? simulateDelivery, true);
  }, [busy, urlOk, json.ok, run, sign, eventType, payload, url, onSend]);

  const retry = (delivery: WebhookDelivery) => {
    if (busy) return;
    touched.current = true;
    void run(delivery.id, () => sign(delivery.event, delivery.request.body, delivery.request.url), (request, signal) => onRetry
      ? onRetry({ ...delivery, request }, signal)
      : (onSend ?? simulateDelivery)(request, signal), false);
  };

  /* The sample sends one event when it first scrolls into view, unless someone already started using it. */
  const shouldAutoPlay = autoPlay ?? simulated;
  const sendRef = useRef(send);
  useEffect(() => { sendRef.current = send; }, [send]);
  useEffect(() => {
    const node = rootRef.current;
    if (!shouldAutoPlay || !node || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) { clearTimeout(timer); return; }
      timer = setTimeout(() => { if (!touched.current) { touched.current = true; sendRef.current(); } observer.disconnect(); }, 900);
    }, { threshold: .5 });
    observer.observe(node);
    return () => { observer.disconnect(); clearTimeout(timer); };
  }, [shouldAutoPlay]);

  const touch = () => { touched.current = true; };

  const chooseEvent = (type: string) => {
    touch();
    setEventType(type);
    setPayload(toJson(events.find(e => e.type === type)?.payload ?? {}));
  };

  const format = () => { touch(); try { setPayload(JSON.stringify(JSON.parse(payload), null, 2)); } catch { /* invalid */ } };

  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = tabs.findIndex(t => t.id === tab);
    const next = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
      : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    setTab(tabs[next].id);
    tabRefs.current[tabs[next].id]?.focus();
  };

  const onFieldKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey || event.currentTarget.tagName === "INPUT")) { event.preventDefault(); send(); }
  };

  const hint: Hint = busy ? { key: "busy", tone: "busy", text: `Sending to ${hostOf(url)}` }
    : !urlOk ? { key: "url", tone: "danger", text: "Enter a valid https URL" }
      : !json.ok ? { key: "json", tone: "danger", text: json.line ? `Fix the payload on line ${json.line}` : "Fix the payload to send" }
        : { key: "ready", tone: "muted", text: "to send" };

  const masked = secret.slice(0, 6) + "•".repeat(Math.max(0, secret.length - 6));
  const copyText = selected ? wellText(selected, tab) : "";
  const panelId = `${uid}-panel`;

  return (
    <section ref={rootRef} className={cx(styles.root, className)} aria-label="Webhook tester" onPointerDownCapture={touch} onKeyDownCapture={touch}>
      <header className={styles.header}>
        <span className={styles.mark} aria-hidden="true">{source.mark}</span>
        <div className={styles.headings}>
          <h2 className={styles.title}>Webhook tester</h2>
          <p className={styles.subtitle}>Signed test events from {source.name}</p>
        </div>
        <span className={styles.modeChip}><FlaskConical size={14} strokeWidth={1.75} aria-hidden="true" />Test mode</span>
      </header>

      <div className={styles.body}>
        <div className={styles.request}>
          <div className={styles.fields}>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Endpoint</span>
              <span className={styles.fieldValue}>
                <span className={styles.method}>POST</span>
                <input className={cx(styles.input, !urlOk && styles.inputBad)} value={url} spellCheck={false} inputMode="url" autoComplete="off" aria-invalid={!urlOk || undefined}
                  onChange={event => { setUrl(event.target.value); onEndpointChange?.(event.target.value); }} onKeyDown={onFieldKey} />
              </span>
            </label>
            <label className={styles.field}>
              <span className={styles.fieldLabel}>Event</span>
              <span className={styles.fieldValue}>
                <select className={styles.select} value={eventType} onChange={event => chooseEvent(event.target.value)}>
                  {events.map(e => <option key={e.type} value={e.type}>{e.type}</option>)}
                </select>
                <ChevronDown size={14} strokeWidth={1.75} className={styles.chevron} aria-hidden="true" />
              </span>
            </label>
            <div className={styles.field}>
              <span className={styles.fieldLabel}>Secret</span>
              <span className={styles.fieldValue}>
                <span className={styles.secret}>
                  <span className={cx(styles.secretText, revealed && styles.secretHidden)} aria-hidden="true">{masked}</span>
                  <span className={cx(styles.secretText, !revealed && styles.secretHidden)} aria-hidden={!revealed}>{secret}</span>
                  {!revealed && <span className={styles.srOnly}>Hidden</span>}
                </span>
                <button type="button" className={styles.iconButton} aria-pressed={revealed} aria-label={revealed ? "Hide signing secret" : "Reveal signing secret"} onClick={() => setRevealed(v => !v)}>
                  <Swap id={revealed ? "off" : "on"} className={styles.iconSwap}>{revealed ? <EyeOff size={16} strokeWidth={1.75} /> : <Eye size={16} strokeWidth={1.75} />}</Swap>
                </button>
                <CopyButton value={secret} label="Copy signing secret" iconOnly variant="plain" className={styles.copy} />
              </span>
            </div>
          </div>

          <div className={styles.editorWrap}>
            <JsonEditor value={payload} onChange={value => { touch(); setPayload(value); }} onSubmit={send} label={`Payload for ${eventType}`} resetKey={eventType}
              invalidLine={json.ok ? undefined : json.line} />
            <div className={styles.editorFooter}>
              <Swap id={json.ok ? "ok" : `bad-${json.line ?? 0}`} className={styles.editorStatus}>
                {json.ok
                  ? <><CircleCheck size={14} strokeWidth={1.75} className={styles.okIcon} aria-hidden="true" />Valid JSON<span className={styles.sep}>·</span><span className={styles.num}>{json.bytes.toLocaleString("en-US")} bytes</span></>
                  : <><CircleAlert size={14} strokeWidth={1.75} className={styles.dangerIcon} aria-hidden="true" />{json.line ? `Invalid JSON on line ${json.line}` : "Invalid JSON"}</>}
              </Swap>
              <button type="button" className={styles.textButton} onClick={format} disabled={!json.ok || formatted}>Format</button>
            </div>
          </div>

          <div className={styles.sendRow}>
            <Swap id={hint.key} className={cx(styles.hint, hint.tone === "danger" && styles.hintDanger)}>
              {hint.tone === "busy" ? <TextShimmer>{hint.text}</TextShimmer>
                : hint.tone === "danger" ? <><CircleAlert size={14} strokeWidth={1.75} aria-hidden="true" />{hint.text}</>
                  : <><Kbd keys={["mod", "enter"]} size="sm" />{hint.text}</>}
            </Swap>
            <Button size="sm" onClick={() => { touch(); send(); }} loading={busy} disabled={!busy && (!urlOk || !json.ok)} className={styles.sendButton}>Send test event</Button>
          </div>
        </div>

        <div className={styles.response}>
          <Timeline delivery={selected} stage={selected && selected.id === busyId ? stage : null} />

          <div className={styles.well}>
            <div className={styles.tabsBar}>
              <div role="tablist" aria-label="Response" className={styles.tabs}>
                {tabs.map(t => (
                  <button key={t.id} ref={node => { tabRefs.current[t.id] = node; }} type="button" role="tab" id={`${uid}-tab-${t.id}`} aria-selected={tab === t.id} aria-controls={panelId}
                    tabIndex={tab === t.id ? 0 : -1} className={cx(styles.tab, tab === t.id && styles.tabOn)} onClick={() => setTab(t.id)} onKeyDown={onTabKey}>
                    {t.label}
                    {tab === t.id && <motion.span layoutId={`${uid}-tab-line`} className={styles.tabLine} transition={reduced ? { duration: 0 } : row} />}
                  </button>
                ))}
              </div>
              <CopyButton value={copyText} label={`Copy ${tab}`} iconOnly variant="plain" disabled={!copyText} className={styles.copy} />
            </div>
            <div className={styles.wellBody} role="tabpanel" id={panelId} aria-labelledby={`${uid}-tab-${tab}`} tabIndex={0}>
              <AnimatePresence initial={false}>
                <motion.div key={`${selected?.id ?? "none"}-${tab}-${selected?.response ? "r" : "p"}`} className={styles.wellLayer}
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: reduced ? { duration: 0 } : fadeOut }} transition={reduced ? { duration: 0 } : fadeIn}>
                  <WellContent delivery={selected} tab={tab} />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>

          <div className={styles.deliveries}>
            <div className={styles.deliveriesHead}>
              <h3 className={styles.sectionTitle}>Recent deliveries</h3>
              <span className={styles.meta}>{deliveries.filter(d => d.response && !isOk(d.response)).length} failed</span>
            </div>
            {deliveries.length === 0 ? (
              <div className={styles.listEmpty}>Deliveries show up here after the first test event.</div>
            ) : (
              <ul className={styles.list}>
                <AnimatePresence initial={false}>
                  {deliveries.map(d => {
                    const response = d.response;
                    const ok = isOk(response);
                    const failed = !!response && !ok;
                    const tone = !response ? "pending" : ok ? "ok" : response.timedOut ? "warn" : "bad";
                    return (
                      <motion.li key={d.id} layout={reduced ? false : "position"} className={cx(styles.row, d.id === selectedId && styles.rowOn)}
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: fadeOut }}
                        transition={reduced ? { duration: 0 } : { layout: row, opacity: fadeIn }}>
                        <button type="button" className={cx(styles.rowMain, !failed && styles.rowWide)} aria-current={d.id === selectedId || undefined} onClick={() => setSelectedId(d.id)}
                          aria-label={`${d.event}, ${!response ? "sending" : response.status ? `${response.status} ${reason(response.status)}` : chipLabel(response)}, ${d.time}`}>
                          <span className={cx(styles.chip, styles[`chip_${tone}`])}>
                            <Swap id={tone} className={styles.chipIcon}>
                              {tone === "pending" ? <LoaderCircle size={14} strokeWidth={1.75} className={styles.spin} /> : tone === "ok" ? <CircleCheck size={14} strokeWidth={1.75} /> : tone === "warn" ? <Clock3 size={14} strokeWidth={1.75} /> : <CircleX size={14} strokeWidth={1.75} />}
                            </Swap>
                            <Swap id={chipLabel(response)} className={styles.chipText}>{chipLabel(response)}</Swap>
                          </span>
                          <span className={styles.rowEvent} title={d.event}>{d.event}</span>
                          <span className={styles.rowTime}>{d.time}</span>
                          {!failed && <span className={styles.rowDuration}>{response ? formatMs(response.durationMs) : ""}</span>}
                        </button>
                        {failed && (
                          <button type="button" className={styles.retry} onClick={() => retry(d)} disabled={busy} aria-label={`Retry ${d.event} delivery`}>
                            <RotateCcw size={14} strokeWidth={1.75} aria-hidden="true" />Retry
                          </button>
                        )}
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ul>
            )}
          </div>
        </div>
      </div>
      <span className={styles.srOnly} role="status" aria-live="polite">{status}</span>
    </section>
  );
}

export default WebhookTester;
