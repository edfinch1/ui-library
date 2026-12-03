"use client";

import { useId } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, CircleAlert, KeyRound, Trash2 } from "lucide-react";
import { Button } from "../../button/button";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Switch } from "../../switch/switch";
import { formatTokens, liveTokens } from "./mcp-servers-data";
import type { McpPermission, McpServer } from "./mcp-servers-data";
import { AccessTag, Count, ServerMark, StatusTag, Swap, TokenCount, cx, fadeIn, fadeOut, glide, statusLabel } from "./mcp-servers-parts";
import styles from "./mcp-servers.module.css";
import { motionTokens } from "../../lib/motion-tokens";

const permissionOptions = [
  { value: "ask", label: "Ask every time" },
  { value: "allow-reads", label: "Always allow reads" },
];

export interface ServerRowProps {
  server: McpServer;
  open: boolean;
  fresh: boolean;
  /** A label while the row is signing in or retrying, for example "Connecting". */
  working: string | null;
  reduced: boolean;
  onToggleOpen: (id: string) => void;
  onToggleTool: (serverId: string, toolId: string, enabled: boolean) => void;
  onPermission: (serverId: string, permission: McpPermission) => void;
  onSignIn: (serverId: string) => void;
  onRetry: (serverId: string) => void;
  onRemove: (serverId: string) => void;
  onHot: (id: string | null) => void;
  onHeadKey: (event: ReactKeyboardEvent<HTMLButtonElement>, id: string) => void;
}

export function ServerRow({ server, open, fresh, working, reduced, onToggleOpen, onToggleTool, onPermission, onSignIn, onRetry, onRemove, onHot, onHeadKey }: ServerRowProps) {
  const uid = useId();
  const panelId = `${uid}-panel`;
  const connected = server.status === "connected" && !working;
  const on = server.tools.filter(item => item.enabled).length;
  const tokens = liveTokens(server);
  const transport = server.transport === "remote" ? "Remote" : "Local";
  const action = !working && server.status !== "connected" ? (server.status === "needs-auth" ? "Sign in" : "Retry") : null;

  return <div className={styles.row} data-open={open || undefined} data-fresh={fresh || undefined} onPointerEnter={() => onHot(server.id)} onPointerLeave={() => onHot(null)}>
    <div className={styles.head}>
      <button
        type="button"
        className={styles.headButton}
        data-head={server.id}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`${server.name}, ${working ?? statusLabel[server.status]}, ${transport}${connected ? `, ${on} of ${server.tools.length} tools on, ${formatTokens(tokens)} tokens` : ""}`}
        onClick={() => onToggleOpen(server.id)}
        onKeyDown={event => onHeadKey(event, server.id)}
        onFocus={() => onHot(server.id)}
        onBlur={() => onHot(null)}
      >
        <ServerMark brand={server.brand} className={styles.rowMark} />
        <span className={styles.headText}>
          <span className={styles.name}>{server.name}</span>
          <span className={styles.sub}>
            <StatusTag status={server.status} working={working} reduced={reduced} />
            <span className={styles.subDot} aria-hidden="true">·</span>
            <span className={styles.transport}>{transport}</span>
          </span>
        </span>
        <Swap id={connected ? "meta" : "spacer"} reduced={reduced} className={styles.metaSlot}>
          {connected
            ? <span className={styles.meta}>
              <span className={styles.toolCount}><Count value={on} /> of {server.tools.length}<span className={styles.wideOnly}>&nbsp;tools</span></span>
              <span className={styles.tokens}><TokenCount value={tokens} /><span className={styles.srOnly}> tokens</span></span>
            </span>
            : <span className={styles.actionSpacer} data-action={server.status} aria-hidden="true" />}
        </Swap>
        <ChevronDown className={styles.chevron} size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <AnimatePresence initial={false}>
        {action ? <motion.span key={action} className={styles.headAction} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: reduced ? { duration: 0 } : fadeIn }} exit={{ opacity: 0, transition: reduced ? { duration: 0 } : fadeOut }}>
          <Button size="sm" variant="secondary" className={styles.rowAction} onClick={() => (server.status === "needs-auth" ? onSignIn : onRetry)(server.id)} aria-label={`${action}: ${server.name}`}>
            {server.status === "needs-auth" ? <KeyRound size={15} strokeWidth={1.75} aria-hidden="true" /> : null}
            {action}
          </Button>
        </motion.span> : null}
      </AnimatePresence>
    </div>

    <AnimatePresence initial={false}>
      {open ? <motion.div
        key="panel"
        id={panelId}
        role="region"
        aria-label={`${server.name} settings`}
        className={styles.panelClip}
        initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
        animate={{ height: "auto", opacity: 1 }}
        exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { height: 0, opacity: 0, transition: { height: glide, opacity: { duration: motionTokens.duration.instant } } }}
        transition={reduced ? { duration: 0 } : { height: glide, opacity: fadeIn }}
      >
        <div className={styles.panel}>
          {server.status === "connected" && !working
            ? <ToolList server={server} onToggleTool={onToggleTool} />
            : <p className={styles.notice} data-tone={server.status === "error" ? "error" : "auth"}>
              {server.status === "error" ? <CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" /> : <KeyRound size={16} strokeWidth={1.75} aria-hidden="true" />}
              <span>
                {server.status === "error"
                  ? <><span className={styles.noticeTitle}>Could not load tools.</span> {server.error ?? "The server did not answer."}</>
                  : <><span className={styles.noticeTitle}>Signed out.</span> Sign in to {server.name} again to load its {server.tools.length || ""} tools.</>}
              </span>
            </p>}
          <div className={styles.setting}>
            <span className={styles.settingLabel} id={`${uid}-perm`}>Before a tool runs</span>
            <SegmentedControl label="Before a tool runs" options={permissionOptions} value={server.permission ?? "ask"} onValueChange={value => onPermission(server.id, value as McpPermission)} className={styles.segmented} />
          </div>
          <div className={styles.panelFoot}>
            {server.endpoint ? <code className={styles.endpoint} title={server.endpoint}>{server.endpoint}</code> : <span />}
            <Button size="sm" variant="ghost" className={styles.remove} onClick={() => onRemove(server.id)} aria-label={`Remove ${server.name}`}>
              <Trash2 size={15} strokeWidth={1.75} aria-hidden="true" />Remove
            </Button>
          </div>
        </div>
      </motion.div> : null}
    </AnimatePresence>
  </div>;
}

function ToolList({ server, onToggleTool }: { server: McpServer; onToggleTool: ServerRowProps["onToggleTool"] }) {
  const uid = useId();
  return <ul className={styles.tools} aria-label={`${server.name} tools`}>
    {server.tools.map(item => {
      const id = `${uid}-${item.id}`;
      return <li key={item.id} className={cx(styles.tool)} data-off={!item.enabled || undefined}>
        <label htmlFor={id} className={styles.toolName}>{item.name}</label>
        <AccessTag access={item.access} />
        <span className={styles.toolTokens}>{formatTokens(item.tokens)}</span>
        <Switch
          id={id}
          className={styles.toolSwitch}
          checked={item.enabled}
          onCheckedChange={next => onToggleTool(server.id, item.id, next)}
          aria-label={`${item.name}, ${item.access === "read" ? "read" : "write"} tool, ${item.tokens} tokens`}
        />
      </li>;
    })}
  </ul>;
}
