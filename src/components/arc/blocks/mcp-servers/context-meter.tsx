"use client";

import { AnimatePresence, motion } from "motion/react";
import { TriangleAlert } from "lucide-react";
import { formatTokens, liveTokens, liveTools } from "./mcp-servers-data";
import type { McpServer } from "./mcp-servers-data";
import { Count, Swap, TokenCount, glide } from "./mcp-servers-parts";
import styles from "./mcp-servers.module.css";
import { motionTokens } from "../../lib/motion-tokens";

/**
 * How much of the context window the enabled tool definitions take, as one line and a bar with a segment per server.
 * The bar spans the budget; past it, the bar rescales to the total and the part beyond the budget takes the warning color.
 */
export function ContextMeter({ servers, budget, hotId, reduced }: { servers: McpServer[]; budget: number; hotId: string | null; reduced: boolean }) {
  const segments = servers.map(server => ({ id: server.id, name: server.name, tokens: liveTokens(server) })).filter(segment => segment.tokens > 0);
  const total = segments.reduce((sum, segment) => sum + segment.tokens, 0);
  const tools = servers.reduce((sum, server) => sum + liveTools(server), 0);
  const scale = Math.max(budget, total, 1);
  const over = total - budget;
  const focused = !!hotId && segments.some(segment => segment.id === hotId);

  return <div className={styles.meter}>
    <div className={styles.meterLine}>
      <p className={styles.meterText}>
        <span className={styles.meterValue}><Count value={tools} /></span>
        <Swap id={tools === 1 ? "one" : "many"} reduced={reduced}>{tools === 1 ? "tool" : "tools"}</Swap>
        <span className={styles.meterDot} aria-hidden="true">·</span>
        <span className={styles.meterValue}><TokenCount value={total} /></span>
        <span>tokens of context</span>
      </p>
      <Swap id={over > 0 ? "over" : "under"} reduced={reduced} className={styles.budgetSlot}>
        {over > 0
          ? <span className={styles.budget} data-over=""><TriangleAlert size={14} strokeWidth={1.75} aria-hidden="true" />{formatTokens(over)} over the {formatTokens(budget)} budget</span>
          : <span className={styles.budget}>{formatTokens(budget)} budget</span>}
      </Swap>
    </div>
    <div
      className={styles.track}
      data-focus={focused || undefined}
      role="meter"
      aria-label="Context used by tool definitions"
      aria-valuemin={0}
      aria-valuemax={scale}
      aria-valuenow={total}
      aria-valuetext={`${total.toLocaleString("en-US")} of ${budget.toLocaleString("en-US")} budgeted tokens${over > 0 ? `, ${over.toLocaleString("en-US")} over` : ""}`}
    >
      <AnimatePresence initial={false}>
        {segments.map(segment => <motion.span
          key={segment.id}
          className={styles.segment}
          data-hot={hotId === segment.id || undefined}
          title={`${segment.name}: ${formatTokens(segment.tokens)} tokens`}
          initial={{ width: "0%" }}
          animate={{ width: `${(segment.tokens / scale) * 100}%` }}
          exit={{ width: "0%" }}
          transition={reduced ? { duration: 0 } : glide}
        ><span className={styles.segmentFill} /></motion.span>)}
      </AnimatePresence>
      {/* Past the budget the bar takes the warning color, so the overflow reads at a glance and not only in the label. */}
      <motion.span className={styles.overflow} aria-hidden="true" initial={false} animate={{ left: `${(budget / scale) * 100}%`, opacity: over > 0 ? 1 : 0 }} transition={reduced ? { duration: 0 } : { left: glide, opacity: { duration: motionTokens.duration.standard } }} />
    </div>
  </div>;
}
