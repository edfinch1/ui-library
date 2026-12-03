"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Plus, Undo2 } from "lucide-react";
import { Button } from "../../button/button";
import { avatar } from "../../lib/media";
import { AddServerSheet } from "./add-server-sheet";
import type { McpAccount, SheetMode } from "./add-server-sheet";
import { ContextMeter } from "./context-meter";
import { DEMO_FAIL_ONCE, demoDirectory, demoServers, formatTokens, liveTokens } from "./mcp-servers-data";
import type { McpConnectRequest, McpDirectoryEntry, McpPermission, McpServer, McpTool, PendingRemoval } from "./mcp-servers-data";
import { NorthwindMark } from "./mcp-servers-marks";
import { McpMark, ServerMark, cx, fadeIn, fadeOut, glide } from "./mcp-servers-parts";
import { ServerRow } from "./server-row";
import styles from "./mcp-servers.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export type { McpAccess, McpBrand, McpConnectRequest, McpDirectoryEntry, McpPermission, McpServer, McpStatus, McpTool, McpTransport } from "./mcp-servers-data";
export type { McpAccount } from "./add-server-sheet";

type DiscoveredTool = Omit<McpTool, "enabled"> & { enabled?: boolean };

export interface McpServersProps {
  /** Servers the agent already has. Leave unset for the simulated demo. A new array replaces the list. */
  servers?: McpServer[];
  /** What Add server offers. Defaults to a sample directory of popular servers. */
  directory?: McpDirectoryEntry[];
  /** Tokens of context you are willing to spend on tool definitions. The meter warns past it. */
  budget?: number;
  title?: string;
  /** Your agent's name on the sign in screen. */
  clientName?: string;
  /** Your agent's logo on the sign in screen, opposite the server's mark. Defaults to the sample Northwind mark. */
  clientMark?: ReactNode;
  /** The signed in person shown on the sign in screen. */
  account?: McpAccount;
  /** Called when a tool is switched on or off. */
  onToggleTool?: (serverId: string, toolId: string, enabled: boolean) => void;
  /**
   * Called when a server connects: from the directory or a URL (after Authorize for OAuth servers), on sign in, and on retry.
   * Resolve with the tools the server reports; a rejection shows the error with Try again. Without it, the connection is simulated.
   */
  onConnect?: (request: McpConnectRequest) => void | DiscoveredTool[] | Promise<void | DiscoveredTool[]>;
  /** Called once a removal's undo window closes. */
  onRemove?: (serverId: string) => void;
  /** Called when a server's default for tool calls changes. */
  onPermissionChange?: (serverId: string, permission: McpPermission) => void;
  className?: string;
}

const defaultAccount: McpAccount = { name: "Emma Collins", email: "emma@northwind.dev", avatar: avatar("emma-collins") };
/** Long enough to notice and press Undo; it pauses while the pointer or focus is on the bar. */
const UNDO_MS = 6000;
const FRESH_MS = 1700;
/** The card grows to at least this height while the sheet is open, so the directory always has room. */
const SHEET_MIN = 600;

/** The MCP servers that give an agent its tools: what each costs in context, which tools are on, and a sheet to connect more. */
export function McpServers({
  servers: serversProp, directory = demoDirectory, budget = 8000, title = "MCP servers", clientName = "Northwind agent", clientMark = <NorthwindMark aria-hidden="true" />, account = defaultAccount,
  onToggleTool, onConnect, onRemove, onPermissionChange, className,
}: McpServersProps) {
  const demo = serversProp === undefined;
  const reduced = !!useReducedMotion();
  const uid = useId();
  const titleId = `${uid}-title`;

  const [servers, setServers] = useState<McpServer[]>(() => serversProp ?? demoServers);
  const [seen, setSeen] = useState(serversProp);
  if (serversProp !== seen) {
    setSeen(serversProp);
    if (serversProp) setServers(serversProp);
  }
  const [openId, setOpenId] = useState<string | null>(null);
  const [hotId, setHotId] = useState<string | null>(null);
  const [working, setWorking] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<PendingRemoval | null>(null);
  const [holdUndo, setHoldUndo] = useState(false);
  const [sheet, setSheet] = useState<SheetMode | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const root = useRef<HTMLElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<string | null>(null);
  const failedOnce = useRef(new Set<string>());
  const latest = useRef({ servers, pending, onConnect, onRemove });
  useLayoutEffect(() => { latest.current = { servers, pending, onConnect, onRemove }; });
  const timers = useRef(new Set<number>());
  useEffect(() => { const live = timers.current; return () => { live.forEach(window.clearTimeout); live.clear(); }; }, []);
  const later = useCallback((task: () => void, ms: number) => {
    const timer = window.setTimeout(() => { timers.current.delete(timer); task(); }, ms);
    timers.current.add(timer);
  }, []);
  const announce = useCallback((text: string) => setMessage(current => current === text ? `${text} ` : text), []);

  const focusHead = useCallback((id: string | null) => {
    requestAnimationFrame(() => {
      const node = id ? root.current?.querySelector<HTMLElement>(`[data-head="${CSS.escape(id)}"]`) : null;
      (node ?? addButton.current)?.focus();
    });
  }, []);

  const flash = useCallback((id: string) => {
    setFreshId(id);
    later(() => setFreshId(current => current === id ? null : current), FRESH_MS);
  }, [later]);

  /** The developer's onConnect when given, the simulation otherwise. Resolves with the tools the server reports. */
  const connect = useCallback((request: McpConnectRequest, fallback: DiscoveredTool[]) => {
    const handler = latest.current.onConnect;
    if (handler) return Promise.resolve().then(() => handler(request)).then(tools => Array.isArray(tools) ? tools : fallback);
    return new Promise<DiscoveredTool[]>((resolve, reject) => {
      later(() => {
        if (demo && DEMO_FAIL_ONCE.has(request.serverId) && !failedOnce.current.has(request.serverId)) {
          failedOnce.current.add(request.serverId);
          reject(new Error(`${request.name} closed the connection during tools/list. Simulated failure, try again.`));
        } else resolve(fallback);
      }, request.kind === "retry" ? 1100 : 760);
    });
  }, [demo, later]);

  const total = servers.reduce((sum, server) => sum + liveTokens(server), 0);

  const toggleTool = (serverId: string, toolId: string, enabled: boolean) => {
    const server = servers.find(item => item.id === serverId);
    const tool = server?.tools.find(item => item.id === toolId);
    if (!server || !tool || tool.enabled === enabled) return;
    setServers(current => current.map(item => item.id !== serverId ? item : { ...item, tools: item.tools.map(entry => entry.id === toolId ? { ...entry, enabled } : entry) }));
    onToggleTool?.(serverId, toolId, enabled);
    announce(`${tool.name} ${enabled ? "on" : "off"}. ${formatTokens(total + (enabled ? tool.tokens : -tool.tokens))} tokens of context.`);
  };

  const setPermission = (serverId: string, permission: McpPermission) => {
    const server = servers.find(item => item.id === serverId);
    if (!server || server.permission === permission) return;
    setServers(current => current.map(item => item.id === serverId ? { ...item, permission } : item));
    onPermissionChange?.(serverId, permission);
    announce(`${server.name}: ${permission === "ask" ? "ask before every tool call" : "read tools run without asking"}.`);
  };

  const commitRemoval = useCallback(() => {
    const current = latest.current.pending;
    if (!current) return;
    latest.current.onRemove?.(current.server.id);
    setPending(null);
    setHoldUndo(false);
  }, []);

  const remove = (serverId: string) => {
    const index = servers.findIndex(item => item.id === serverId);
    if (index < 0) return;
    const server = servers[index];
    commitRemoval();
    const neighbour = servers[index + 1] ?? servers[index - 1] ?? null;
    setServers(current => current.filter(item => item.id !== serverId));
    setOpenId(current => current === serverId ? null : current);
    setWorking(current => { const next = { ...current }; delete next[serverId]; return next; });
    setPending({ server, index, key: Date.now() });
    announce(`Removed ${server.name}. Undo is available for a few seconds.`);
    focusHead(neighbour?.id ?? null);
  };

  const undo = useCallback(() => {
    const current = latest.current.pending;
    if (!current) return;
    setPending(null);
    setHoldUndo(false);
    setServers(list => {
      if (list.some(item => item.id === current.server.id)) return list;
      const next = [...list];
      next.splice(Math.min(current.index, next.length), 0, current.server);
      return next;
    });
    flash(current.server.id);
    announce(`Restored ${current.server.name}.`);
    focusHead(current.server.id);
  }, [announce, flash, focusHead]);

  // The undo window closes on its own unless the pointer or focus is resting on the bar.
  useEffect(() => {
    if (!pending || holdUndo) return;
    const timer = window.setTimeout(commitRemoval, UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [pending, holdUndo, commitRemoval]);

  const retry = (serverId: string) => {
    const server = servers.find(item => item.id === serverId);
    if (!server || working[serverId]) return;
    focusHead(serverId);
    setWorking(current => ({ ...current, [serverId]: "Connecting" }));
    announce(`Reconnecting to ${server.name}.`);
    connect({ kind: "retry", serverId, name: server.name, transport: server.transport, endpoint: server.endpoint }, server.tools).then(tools => {
      const merged = mergeTools(server.tools, tools);
      setServers(current => current.map(item => item.id === serverId ? { ...item, status: "connected", error: undefined, tools: merged } : item));
      flash(serverId);
      announce(`${server.name} connected. ${merged.filter(item => item.enabled).length} tools on.`);
    }).catch((reason: unknown) => {
      const text = reason instanceof Error && reason.message ? reason.message : "The server did not answer.";
      setServers(current => current.map(item => item.id === serverId ? { ...item, status: "error", error: text } : item));
      announce(`${server.name} is still not answering. ${text}`);
    }).finally(() => {
      setWorking(current => { const next = { ...current }; delete next[serverId]; return next; });
    });
  };

  const openSheet = (mode: SheetMode, focusBack: string | null) => {
    returnFocus.current = focusBack;
    setHotId(null);
    setSheet(mode);
    // The sheet rises from the card's bottom edge; bring that edge into view when the card runs past the viewport.
    requestAnimationFrame(() => {
      const node = root.current;
      if (node && node.getBoundingClientRect().bottom > window.innerHeight) node.scrollIntoView({ block: "end", behavior: reduced ? "auto" : "smooth" });
    });
  };

  const closeSheet = () => {
    setSheet(null);
    focusHead(returnFocus.current);
  };

  const finishSheet = (server: McpServer, kind: McpConnectRequest["kind"]) => {
    setSheet(null);
    const on = server.tools.filter(item => item.enabled).length;
    if (kind === "reconnect") {
      setServers(current => current.map(item => item.id === server.id ? { ...item, status: "connected", error: undefined, tools: server.tools } : item));
      flash(server.id);
      announce(`${server.name} signed in. ${on} of ${server.tools.length} tools on.`);
      focusHead(server.id);
      return;
    }
    announce(`${server.name} added with ${on} of ${server.tools.length} tools on.${onConnect ? "" : " Simulated, nothing was connected."}`);
    // The sheet clears first, then the new server slides into the top of the list.
    later(() => {
      setServers(current => [server, ...current.filter(item => item.id !== server.id)]);
      flash(server.id);
      focusHead(server.id);
    }, reduced ? 0 : 180);
  };

  const onHeadKey = (event: ReactKeyboardEvent<HTMLButtonElement>, id: string) => {
    const heads = [...(root.current?.querySelectorAll<HTMLButtonElement>("[data-head]") ?? [])];
    const index = heads.findIndex(node => node.dataset.head === id);
    const target = event.key === "ArrowDown" ? heads[index + 1] : event.key === "ArrowUp" ? heads[index - 1] : event.key === "Home" ? heads[0] : event.key === "End" ? heads[heads.length - 1] : undefined;
    if (!target) return;
    event.preventDefault();
    target.focus();
  };

  const onRootKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!pending || sheet || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z" || event.shiftKey) return;
    const field = (event.target as HTMLElement).closest("input, textarea, [contenteditable='true']");
    if (field) return;
    event.preventDefault();
    undo();
  };

  return <motion.section
    ref={root}
    className={cx(styles.root, className)}
    aria-labelledby={titleId}
    onKeyDown={onRootKey}
    initial={false}
    animate={{ minHeight: sheet ? SHEET_MIN : 0 }}
    transition={reduced ? { duration: 0 } : glide}
  >
    <div className={styles.main} inert={!!sheet}>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h2 id={titleId} className={styles.title}><McpMark className={styles.titleMark} aria-hidden={true} />{title}</h2>
          <Button ref={addButton} variant="secondary" size="sm" className={styles.addButton} onClick={() => openSheet({ kind: "add" }, null)} aria-haspopup="dialog">
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />Add server
          </Button>
        </div>
        <ContextMeter servers={servers} budget={budget} hotId={hotId} reduced={reduced} />
      </header>

      <ul className={styles.list} aria-label="Connected servers">
        <AnimatePresence initial={false}>
          {servers.map(server => <motion.li
            key={server.id}
            className={styles.item}
            initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { height: 0, opacity: 0, transition: { height: glide, opacity: { duration: motionTokens.duration.fast } } }}
            transition={reduced ? { duration: 0 } : { height: glide, opacity: { ...fadeIn, delay: .04 } }}
          >
            <ServerRow
              server={server}
              open={openId === server.id}
              fresh={freshId === server.id}
              working={working[server.id] ?? null}
              reduced={reduced}
              onToggleOpen={id => setOpenId(current => current === id ? null : id)}
              onToggleTool={toggleTool}
              onPermission={setPermission}
              onSignIn={id => { const target = servers.find(item => item.id === id); if (target) openSheet({ kind: "reconnect", server: target }, id); }}
              onRetry={retry}
              onRemove={remove}
              onHot={setHotId}
              onHeadKey={onHeadKey}
            />
          </motion.li>)}
        </AnimatePresence>
      </ul>

      <AnimatePresence initial={false}>
        {servers.length === 0 ? <motion.div key="empty" className={styles.empty} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: reduced ? { duration: 0 } : { ...fadeIn, delay: .18 } }} exit={{ opacity: 0, transition: reduced ? { duration: 0 } : fadeOut }}>
          <McpMark className={styles.emptyMark} aria-hidden={true} />
          <p className={styles.emptyTitle}>No servers connected</p>
          <p className={styles.emptyText}>Connect a server to give the agent tools. Each tool you turn on adds its definition to the context.</p>
          <Button variant="secondary" size="sm" onClick={() => openSheet({ kind: "add" }, null)} aria-haspopup="dialog"><Plus size={16} strokeWidth={1.75} aria-hidden="true" />Add server</Button>
        </motion.div> : null}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {pending ? <motion.div
          key="undo"
          className={styles.undoClip}
          initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { height: 0, opacity: 0, transition: { height: glide, opacity: { duration: motionTokens.duration.instant } } }}
          transition={reduced ? { duration: 0 } : { height: glide, opacity: fadeIn }}
        >
          <div className={styles.undo} onPointerEnter={() => setHoldUndo(true)} onPointerLeave={() => setHoldUndo(false)} onFocus={() => setHoldUndo(true)} onBlur={() => setHoldUndo(false)}>
            <ServerMark brand={pending.server.brand} className={styles.undoMark} />
            <p className={styles.undoText}>Removed {pending.server.name}</p>
            <Button key={pending.key} variant="ghost" size="sm" className={styles.undoButton} onClick={undo}><Undo2 size={15} strokeWidth={1.75} aria-hidden="true" />Undo</Button>
          </div>
        </motion.div> : null}
      </AnimatePresence>
    </div>

    <AnimatePresence>
      {sheet ? <motion.div key="layer" className={styles.layer} initial={{ opacity: 1 }} exit={{ opacity: 1, transition: { duration: reduced ? .12 : .28 } }}>
        <motion.div className={styles.scrim} aria-hidden="true" onClick={closeSheet} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : .2, ease: [...fadeIn.ease] }} />
        <AddServerSheet
          key={sheet.kind === "reconnect" ? `reconnect-${sheet.server.id}` : "add"}
          mode={sheet}
          directory={directory}
          connectedIds={servers.map(item => item.id)}
          clientName={clientName}
          clientMark={clientMark}
          account={account}
          reduced={reduced}
          connect={connect}
          onClose={closeSheet}
          onDone={finishSheet}
          announce={announce}
        />
      </motion.div> : null}
    </AnimatePresence>

    <p className={styles.srOnly} role="status" aria-live="polite">{message}</p>
  </motion.section>;
}

/** Keeps the person's earlier on and off choices for tools the server still reports. */
function mergeTools(previous: McpTool[], found: DiscoveredTool[]): McpTool[] {
  const before = new Map(previous.map(item => [item.id, item]));
  return found.map(item => ({ ...item, enabled: item.enabled ?? before.get(item.id)?.enabled ?? item.access === "read" }));
}

export default McpServers;
