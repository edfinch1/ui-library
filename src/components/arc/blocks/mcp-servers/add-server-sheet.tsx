"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { Variants } from "motion/react";
import { ArrowLeft, ArrowLeftRight, Check, ChevronRight, CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { Avatar } from "../../avatar/avatar";
import { Button } from "../../button/button";
import { Input } from "../../input/input";
import { SearchField } from "../../search-field/search-field";
import { Switch } from "../../switch/switch";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { formatTokens, genericTools, nameFromUrl, parseServerUrl, scopesFor, slug } from "./mcp-servers-data";
import type { McpBrand, McpConnectRequest, McpDirectoryEntry, McpPermission, McpServer, McpTool, McpTransport } from "./mcp-servers-data";
import { AccessTag, Count, ServerMark, Swap, TokenCount, easeOut } from "./mcp-servers-parts";
import styles from "./mcp-servers.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export type SheetMode = { kind: "add" } | { kind: "reconnect"; server: McpServer };
export interface McpAccount { name: string; email: string; avatar?: string }
type FoundTool = Omit<McpTool, "enabled"> & { enabled?: boolean };

interface Target {
  kind: McpConnectRequest["kind"];
  id: string;
  name: string;
  brand?: McpBrand;
  transport: McpTransport;
  endpoint?: string;
  auth: "oauth" | "none";
  scopes: string[];
  tools: FoundTool[];
  permission?: McpPermission;
}

type Step = { name: "directory" } | { name: "authorize"; target: Target } | { name: "discover"; target: Target };

export interface AddServerSheetProps {
  mode: SheetMode;
  directory: McpDirectoryEntry[];
  connectedIds: string[];
  clientName: string;
  /** Drawn opposite the server's mark on the sign in step. */
  clientMark: ReactNode;
  account: McpAccount;
  reduced: boolean;
  /** Resolves with the tools the server reported. The parent decides between the developer's onConnect and the simulation. */
  connect: (request: McpConnectRequest, fallback: FoundTool[]) => Promise<FoundTool[]>;
  onClose: () => void;
  onDone: (server: McpServer, kind: McpConnectRequest["kind"]) => void;
  announce: (text: string) => void;
}

/** Steps travel a little in the direction of the flow; reduced motion keeps only the fade. */
const stepMotion = (reduced: boolean): Variants => ({
  enter: (direction: number) => ({ opacity: 0, x: reduced ? 0 : direction * 18 }),
  center: { opacity: 1, x: 0, transition: { duration: reduced ? 0 : .22, ease: easeOut } },
  exit: (direction: number) => ({ opacity: 0, x: reduced ? 0 : direction * -18, transition: { duration: reduced ? 0 : .12, ease: easeOut } }),
});

/** Time between discovered tools in the simulation: the list fills like a server answering, quick enough to never feel slow. */
const REVEAL_MS = 95;
const AUTHORIZE_MS = 620;

const fromEntry = (entry: McpDirectoryEntry): Target => ({
  kind: "directory", id: entry.id, name: entry.name, brand: entry.brand, transport: entry.transport, endpoint: entry.endpoint, auth: entry.auth,
  scopes: entry.scopes ?? scopesFor(entry.tools, entry.name), tools: entry.tools,
});
const fromServer = (server: McpServer): Target => ({
  kind: "reconnect", id: server.id, name: server.name, brand: server.brand, transport: server.transport, endpoint: server.endpoint, auth: "oauth",
  scopes: server.scopes ?? scopesFor(server.tools, server.name), tools: server.tools, permission: server.permission,
});

export function AddServerSheet({ mode, directory, connectedIds, clientName, clientMark, account, reduced, connect, onClose, onDone, announce }: AddServerSheetProps) {
  const uid = useId();
  const titleId = `${uid}-title`;
  const reconnecting = mode.kind === "reconnect";
  const [step, setStep] = useState<Step>(() => mode.kind === "reconnect" ? { name: "authorize", target: fromServer(mode.server) } : { name: "directory" });
  const [direction, setDirection] = useState(1);
  const [query, setQuery] = useState("");
  const [url, setUrl] = useState("");
  const [urlError, setUrlError] = useState<string | undefined>();
  const [authorizing, setAuthorizing] = useState(false);
  const [phase, setPhase] = useState<"working" | "done" | "error">("working");
  const [found, setFound] = useState<FoundTool[]>([]);
  const [picks, setPicks] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  const sheet = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const run = useRef(0);
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const pending = timers.current;
    const tickets = run;
    return () => { tickets.current++; pending.forEach(window.clearTimeout); pending.clear(); };
  }, []);
  const later = useCallback((task: () => void, ms: number) => {
    const timer = window.setTimeout(() => { timers.current.delete(timer); task(); }, ms);
    timers.current.add(timer);
  }, []);

  const go = useCallback((next: Step, towards: number) => { setDirection(towards); setStep(next); }, []);

  const discover = useCallback((target: Target) => {
    const ticket = ++run.current;
    go({ name: "discover", target }, 1);
    setPhase("working");
    setFound([]);
    setPicks({});
    setError(null);
    announce(`Discovering tools on ${target.name}.`);
    const request: McpConnectRequest = { kind: target.kind, serverId: target.id, name: target.name, transport: target.transport, endpoint: target.endpoint };
    connect(request, target.tools).then(tools => {
      if (run.current !== ticket) return;
      const known = new Map(target.tools.map(item => [item.id, item]));
      tools.forEach((item, index) => later(() => {
        if (run.current !== ticket) return;
        const before = known.get(item.id);
        const enabled = item.enabled ?? before?.enabled ?? item.access === "read";
        setFound(current => [...current, item]);
        setPicks(current => ({ ...current, [item.id]: enabled }));
      }, 40 + index * REVEAL_MS));
      later(() => {
        if (run.current !== ticket) return;
        setPhase("done");
        announce(tools.length ? `Found ${tools.length} ${tools.length === 1 ? "tool" : "tools"} on ${target.name}. Reads are on, writes are off.` : `${target.name} reported no tools.`);
      }, 120 + tools.length * REVEAL_MS);
    }).catch((reason: unknown) => {
      if (run.current !== ticket) return;
      const text = reason instanceof Error && reason.message ? reason.message : `${target.name} did not answer.`;
      setPhase("error");
      setError(text);
      announce(`Discovery failed. ${text}`);
    });
  }, [announce, connect, go, later]);

  const choose = useCallback((entry: McpDirectoryEntry) => {
    const target = fromEntry(entry);
    if (target.auth === "oauth") go({ name: "authorize", target }, 1);
    else discover(target);
  }, [discover, go]);

  const authorize = (target: Target) => {
    if (authorizing) return;
    setAuthorizing(true);
    announce(`Authorizing ${target.name}. Simulated, no account is contacted.`);
    later(() => { setAuthorizing(false); discover(target); }, reduced ? 200 : AUTHORIZE_MS);
  };

  const back = () => {
    run.current++;
    setAuthorizing(false);
    go({ name: "directory" }, -1);
  };

  const submitUrl = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseServerUrl(url);
    if (!parsed) { setUrlError("Enter a server URL, like https://mcp.example.com/mcp"); return; }
    setUrlError(undefined);
    const name = nameFromUrl(parsed);
    discover({ kind: "url", id: `url-${slug(parsed.host + parsed.pathname)}`, name, transport: "remote", endpoint: parsed.href, auth: "none", scopes: [], tools: genericTools });
  };

  const finish = () => {
    if (step.name !== "discover" || phase !== "done") return;
    const { target } = step;
    const server: McpServer = {
      id: target.id, name: target.name, brand: target.brand, transport: target.transport, endpoint: target.endpoint, status: "connected",
      permission: target.permission ?? "ask", scopes: target.auth === "oauth" ? target.scopes : undefined,
      tools: found.map(item => ({ id: item.id, name: item.name, access: item.access, tokens: item.tokens, enabled: !!picks[item.id] })),
    };
    onDone(server, target.kind);
  };

  // Focus follows the step: the search field, the Authorize button, or the step heading while tools load.
  const stepKey = step.name === "directory" ? "directory" : `${step.name}-${step.target.id}`;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (step.name === "directory") search.current?.focus();
      else if (step.name === "authorize") primary.current?.focus();
      else heading.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
    // Only a new step moves focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepKey]);

  // When discovery settles while focus waits on the heading, hand it to the primary action.
  useEffect(() => {
    if (phase !== "done" || step.name !== "discover") return;
    if (document.activeElement === heading.current) primary.current?.focus();
  }, [phase, step.name]);

  const filtered = useMemo(() => {
    const words = query.trim().toLowerCase();
    if (!words) return directory;
    return directory.filter(entry => `${entry.name} ${entry.description}`.toLowerCase().includes(words));
  }, [directory, query]);

  const onSheetKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") { event.stopPropagation(); onClose(); return; }
    if (event.key !== "Tab" || !sheet.current) return;
    const focusable = [...sheet.current.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex='-1'])")].filter(node => node.offsetParent !== null && !node.closest("[data-leaving]"));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };

  /** Arrow keys walk the directory from the search field down and back up. */
  const onListKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const entries = [...(sheet.current?.querySelectorAll<HTMLButtonElement>("[data-entry]:not([disabled])") ?? [])];
    if (!entries.length) return;
    const index = entries.indexOf(document.activeElement as HTMLButtonElement);
    event.preventDefault();
    if (event.key === "ArrowDown") entries[index < 0 ? 0 : Math.min(entries.length - 1, index + 1)]?.focus();
    else if (index <= 0) search.current?.focus();
    else entries[index - 1]?.focus();
  };

  const title = step.name === "directory" ? "Add a server" : step.name === "authorize" ? `Sign in to ${step.target.name}` : step.target.name;
  const canGoBack = step.name !== "directory" && step.target.kind !== "reconnect" && step.target.kind !== "retry";
  const onTools = found.filter(item => picks[item.id]);
  const onTokens = onTools.reduce((sum, item) => sum + item.tokens, 0);

  return <motion.div
    ref={sheet}
    className={styles.sheet}
    role="dialog"
    aria-modal="true"
    aria-labelledby={titleId}
    onKeyDown={onSheetKey}
    initial={reduced ? { opacity: 0 } : { y: "100%" }}
    animate={reduced ? { opacity: 1 } : { y: 0 }}
    exit={reduced ? { opacity: 0, transition: { duration: motionTokens.duration.instant } } : { y: "100%", transition: { ...motionTokens.spring.snappy } }}
    transition={reduced ? { duration: motionTokens.duration.instant } : { ...motionTokens.spring.smooth }}
  >
    <div className={styles.sheetHead}>
      <span className={styles.sheetSide}>
        <AnimatePresence initial={false}>
          {canGoBack ? <motion.span key="back" className={styles.sheetSideItem} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .14 }}>
            <Button variant="ghost" size="sm" className={styles.iconButton} onClick={back} aria-label="Back to the directory"><ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
          </motion.span> : null}
        </AnimatePresence>
      </span>
      <h3 id={titleId} className={styles.sheetTitle}><Swap id={title} reduced={reduced}>{title}</Swap></h3>
      <span className={styles.sheetSide} data-end="">
        <Button variant="ghost" size="sm" className={styles.iconButton} onClick={onClose} aria-label="Close"><X size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
      </span>
    </div>

    <div className={styles.sheetBody}>
      <AnimatePresence initial={false} custom={direction}>
        <motion.div key={stepKey} className={styles.step} custom={direction} variants={stepMotion(reduced)} initial="enter" animate="center" exit="exit">
          {step.name === "directory" ? <>
            <div className={styles.stepScroll} onKeyDown={onListKey}>
              <div className={styles.searchWrap}>
                <SearchField ref={search} label="Search servers" placeholder="Search servers" value={query} onValueChange={setQuery} autoComplete="off" />
              </div>
              {filtered.length
                ? <ul className={styles.directory} aria-label="Servers">
                  {filtered.map(entry => {
                    const added = connectedIds.includes(entry.id);
                    return <li key={entry.id}>
                      <button type="button" data-entry="" className={styles.entry} disabled={added} onClick={() => choose(entry)} aria-label={`${entry.name}, ${entry.description}${added ? ", already added" : ""}`}>
                        <ServerMark brand={entry.brand} className={styles.entryMark} />
                        <span className={styles.entryText}>
                          <span className={styles.entryName}>{entry.name}</span>
                          <span className={styles.entryDesc}>{entry.description}</span>
                        </span>
                        <span className={styles.entryMeta}>
                          {added ? <><Check size={14} strokeWidth={1.75} aria-hidden="true" />Added</> : <>{entry.transport === "local" ? "Local" : "Remote"}<ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" /></>}
                        </span>
                      </button>
                    </li>;
                  })}
                </ul>
                : <div className={styles.noResults} role="status">
                  <p className={styles.noResultsTitle}>No servers match “{query.trim()}”</p>
                  <p>Paste the server&apos;s URL below to connect it directly.</p>
                </div>}
            </div>
            <form className={styles.urlForm} onSubmit={submitUrl} noValidate>
              <p className={styles.urlTitle} id={`${uid}-url`}>Or connect by URL</p>
              <div className={styles.urlRow}>
                <Input label="Server URL" placeholder="https://mcp.example.com/mcp" value={url} onChange={event => { setUrl(event.target.value); if (urlError) setUrlError(undefined); }} error={urlError} inputMode="url" autoComplete="off" spellCheck={false} aria-describedby={`${uid}-url`} />
                <Button type="submit" variant="secondary" className={styles.urlButton}>Connect</Button>
              </div>
            </form>
          </> : null}

          {step.name === "authorize" ? <>
            <div className={styles.stepScroll}>
              <div className={styles.auth}>
                <p className={styles.simTag}><Info size={14} strokeWidth={1.75} aria-hidden="true" />Simulated sign in</p>
                <div className={styles.handshake} aria-hidden="true">
                  <ServerMark brand={step.target.brand} className={styles.handshakeMark} />
                  <span className={styles.handshakeLine}><ArrowLeftRight size={14} strokeWidth={1.75} /></span>
                  <span className={styles.handshakeClient}>{clientMark}</span>
                </div>
                <p className={styles.authTitle}>{clientName} wants to use your {step.target.name} account</p>
                <div className={styles.account}>
                  <Avatar name={account.name} src={account.avatar} size="sm" className={styles.accountAvatar} aria-hidden="true" />
                  <span className={styles.accountName}>{account.name}</span>
                  <span className={styles.accountEmail}>{account.email}</span>
                </div>
                <div className={styles.scopes}>
                  <p className={styles.scopesTitle}>This lets the agent</p>
                  <ul>
                    {step.target.scopes.map(scope => <li key={scope}><Check size={15} strokeWidth={1.75} aria-hidden="true" />{scope}</li>)}
                  </ul>
                </div>
              </div>
            </div>
            <div className={styles.stepFoot}>
              <p className={styles.footNote}>No {step.target.name} account is contacted.</p>
              <div className={styles.footActions}>
                <Button variant="ghost" onClick={reconnecting ? onClose : back}>Cancel</Button>
                <Button ref={primary} className={styles.accentButton} loading={authorizing} onClick={() => authorize(step.target)}>Authorize</Button>
              </div>
            </div>
          </> : null}

          {step.name === "discover" ? <>
            <div className={styles.stepScroll}>
              <div className={styles.discoverHead}>
                <ServerMark brand={step.target.brand} className={styles.discoverMark} />
                <div className={styles.discoverText}>
                  <h4 ref={heading} tabIndex={-1} className={styles.discoverTitle}>
                    <Swap id={phase} reduced={reduced}>
                      {phase === "working"
                        ? <TextShimmer>Discovering tools</TextShimmer>
                        : phase === "done"
                          ? <span className={styles.phaseDone}><CircleCheck size={16} strokeWidth={1.75} aria-hidden="true" />Found {found.length} {found.length === 1 ? "tool" : "tools"}</span>
                          : <span className={styles.phaseError}><CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" />Discovery failed</span>}
                    </Swap>
                  </h4>
                  <p className={styles.discoverSub}>{step.target.endpoint ?? (step.target.transport === "local" ? "Local server" : "Remote server")}</p>
                </div>
              </div>
              {phase === "error"
                ? <div className={styles.discoverError} role="alert">
                  <p>{error}</p>
                  <Button variant="secondary" size="sm" onClick={() => discover(step.target)}>Try again</Button>
                </div>
                : <ul className={styles.found} aria-label={`${step.target.name} tools`} aria-busy={phase === "working"}>
                  <AnimatePresence initial={false}>
                    {found.map(item => {
                      const id = `${uid}-found-${item.id}`;
                      return <motion.li key={item.id} className={styles.tool} data-off={!picks[item.id] || undefined}
                        initial={{ opacity: 0, y: reduced ? 0 : 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduced ? 0 : .18, ease: easeOut }}>
                        <label htmlFor={id} className={styles.toolName}>{item.name}</label>
                        <AccessTag access={item.access} />
                        <span className={styles.toolTokens}>{formatTokens(item.tokens)}</span>
                        <Switch id={id} className={styles.toolSwitch} checked={!!picks[item.id]} onCheckedChange={next => setPicks(current => ({ ...current, [item.id]: next }))} aria-label={`${item.name}, ${item.access} tool, ${item.tokens} tokens`} />
                      </motion.li>;
                    })}
                  </AnimatePresence>
                  {phase === "working" && !reduced ? <li className={styles.foundPending} aria-hidden="true"><span /><span /></li> : null}
                </ul>}
            </div>
            <div className={styles.stepFoot}>
              <p className={styles.footNote}>
                {phase === "error" ? "Nothing was added." : <><span className={styles.footValue}><Count value={onTools.length} /></span>&nbsp;on<span aria-hidden="true">&nbsp;·&nbsp;</span><span className={styles.footValue}><TokenCount value={onTokens} /></span>&nbsp;tokens</>}
              </p>
              <div className={styles.footActions}>
                <Button ref={primary} className={styles.accentButton} disabled={phase !== "done"} onClick={finish}>
                  {step.target.kind === "reconnect" ? "Done" : "Add server"}
                </Button>
              </div>
            </div>
          </> : null}
        </motion.div>
      </AnimatePresence>
    </div>
  </motion.div>;
}
