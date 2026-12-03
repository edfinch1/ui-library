"use client";

import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CircleAlert, CircleCheck, KeyRound, PencilLine, Eye } from "lucide-react";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import { motionTokens } from "../../lib/motion-tokens";
import {
  AirtableMark, AsanaMark, AtlassianMark, CloudflareMark, DatadogMark, DockerMark, FigmaMark, GithubMark, GmailMark, GooglecalendarMark,
  GoogledriveMark, HubspotMark, IntercomMark, LinearMark, McpMark, NotionMark, PosthogMark, PostgresqlMark, SentryMark, SlackMark,
  StripeMark, SupabaseMark, VercelMark, ZendeskMark,
} from "./mcp-servers-marks";
import type { MarkProps } from "./mcp-servers-marks";
import { tokenCounter } from "./mcp-servers-data";
import type { McpAccess, McpBrand, McpStatus } from "./mcp-servers-data";
import styles from "./mcp-servers.module.css";

type Bezier = [number, number, number, number];
export const easeOut = [...motionTokens.ease.enter] as Bezier;
/** Heights, positions and widths: critically damped, so nothing that moves or resizes overshoots. */
export const glide = { ...motionTokens.spring.smooth } as const;
export const fadeIn = { duration: motionTokens.duration.fast, ease: easeOut };
export const fadeOut = { duration: motionTokens.duration.instant, ease: [...motionTokens.ease.standard] as Bezier };

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

const marks: Record<McpBrand, (props: MarkProps) => ReactNode> = {
  github: GithubMark, linear: LinearMark, notion: NotionMark, slack: SlackMark, sentry: SentryMark, stripe: StripeMark, postgresql: PostgresqlMark,
  figma: FigmaMark, vercel: VercelMark, supabase: SupabaseMark, cloudflare: CloudflareMark, googledrive: GoogledriveMark, atlassian: AtlassianMark,
  datadog: DatadogMark, hubspot: HubspotMark, asana: AsanaMark, posthog: PosthogMark, airtable: AirtableMark, docker: DockerMark, zendesk: ZendeskMark,
  intercom: IntercomMark, gmail: GmailMark, googlecalendar: GooglecalendarMark,
};

/** The server's real mark in its brand color where that reads in both themes; the generic MCP mark otherwise. */
export function ServerMark({ brand, className }: { brand?: McpBrand; className?: string }) {
  const Mark = brand ? marks[brand] : McpMark;
  return <Mark className={cx(styles.mark, className)} data-brand={brand} aria-hidden={true} />;
}

export { McpMark };

const statusIcon = { connected: CircleCheck, "needs-auth": KeyRound, error: CircleAlert } as const;
export const statusLabel = { connected: "Connected", "needs-auth": "Needs sign in", error: "Error" } as const;

/** Status is an icon in its semantic color plus a word, never color alone. Working states shimmer until they settle. */
export function StatusTag({ status, working, reduced }: { status: McpStatus; working?: string | null; reduced: boolean }) {
  const Icon = statusIcon[status];
  return <Swap id={working ? `working-${working}` : status} reduced={reduced}>
    {working
      ? <span className={styles.status} data-status="working"><TextShimmer>{working}</TextShimmer></span>
      : <span className={styles.status} data-status={status}><Icon size={14} strokeWidth={1.75} aria-hidden="true" />{statusLabel[status]}</span>}
  </Swap>;
}

/** Read or write, with an icon so the difference never rests on color. */
export function AccessTag({ access }: { access: McpAccess }) {
  const Icon = access === "read" ? Eye : PencilLine;
  return <span className={styles.access} data-access={access}><Icon size={13} strokeWidth={1.75} aria-hidden="true" /><span className={styles.accessText}>{access === "read" ? "Read" : "Write"}</span></span>;
}

/** A token amount that rolls with tabular digits: 640, then 1.2k. */
export function TokenCount({ value }: { value: number }) {
  const counter = tokenCounter(value);
  return <span className={styles.counter}><AnimatedCounter value={counter.value} decimals={counter.decimals} suffix={counter.suffix} /></span>;
}

export function Count({ value }: { value: number }) {
  return <span className={styles.counter}><AnimatedCounter value={value} /></span>;
}

/** One minimal crossfade for a label or icon that changes: the old one fades out fast while the new one fades in. */
export function Swap({ id, children, reduced, className }: { id: string; children: ReactNode; reduced: boolean; className?: string }) {
  return <span className={cx(styles.swap, className)}>
    <AnimatePresence initial={false} mode="popLayout">
      <motion.span key={id} className={styles.swapItem} initial={{ opacity: 0, y: reduced ? 0 : 2 }} animate={{ opacity: 1, y: 0, transition: reduced ? { duration: 0 } : fadeIn }} exit={{ opacity: 0, transition: reduced ? { duration: 0 } : fadeOut }}>
        {children}
      </motion.span>
    </AnimatePresence>
  </span>;
}
