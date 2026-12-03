/**
 * Types, sample catalog and the simulated test replies for the agent builder.
 * Everything here is sample content for the demo: a billing assistant for Lumen's support team, October 2026.
 */
import type { ReactNode } from "react";

export interface AgentModel {
  id: string;
  name: string;
  /** Short trait shown next to the name in the picker, such as "Balanced". */
  note?: string;
  mark?: ReactNode;
}

export interface AgentTool {
  id: string;
  name: string;
  /** What the agent may do with it, in one short line. */
  description: string;
  mark?: ReactNode;
}

export type KnowledgeStatus = "uploading" | "ready" | "error";

export interface KnowledgeFile {
  id: string;
  name: string;
  /** Size in bytes. */
  size: number;
  status: KnowledgeStatus;
  /** 0 to 1 while uploading. */
  progress?: number;
  /** Shown when status is error. */
  error?: string;
}

/** Avatar tint, one of the categorical series colors. */
export type AgentTint = 1 | 2 | 3 | 4;

export interface AgentConfig {
  name: string;
  tint: AgentTint;
  modelId: string;
  instructions: string;
  /** Ids of the tools that are turned on. */
  tools: string[];
  files: KnowledgeFile[];
}

export interface ToolCall {
  /** A tool id, or "knowledge" for a knowledge file lookup. */
  tool: string;
  /** What the agent did, such as "Searched customers". */
  label: string;
  /** The short result shown after the call, such as "2 charges on Oct 14". */
  result?: string;
}

export interface TestReply {
  text: string;
  calls?: ToolCall[];
}

export const defaultInstructions =
  "You are the billing assistant for Lumen's support team. Answer questions about invoices, refunds and plan changes in a friendly, concise tone. Always look up the customer in Stripe before quoting amounts. Refunds over $200 need a human: draft the reply and flag it in #support-escalations. Never promise dates for product fixes; file a Linear issue instead.";

export const suggestions = [
  "A customer says they were charged twice in October",
  "CSV export is broken for team workspaces",
  "Can we book a call about the Enterprise plan?",
] as const;

const has = (config: AgentConfig, id: string) => config.tools.includes(id);
const fileNamed = (config: AgentConfig, pattern: RegExp) => config.files.find(file => file.status === "ready" && pattern.test(file.name));

/** The built in replies used when no onSend is passed. They follow the configured tools, so turning one off changes the answer. */
export function simulateReply(message: string, config: AgentConfig): TestReply {
  const text = message.toLowerCase();
  if (/charge|refund|invoice|billed|payment/.test(text)) return billingReply(config);
  if (/bug|broken|error|fail|export|crash/.test(text)) return bugReply(config);
  if (/call|meeting|demo|book|schedule|enterprise/.test(text)) return callReply(config);
  const calls: ToolCall[] = has(config, "notion") ? [{ tool: "notion", label: "Searched help center", result: "3 articles" }] : [];
  return {
    calls,
    text: calls.length
      ? "I found three help center articles that cover this. The closest match is \"Changing your plan mid cycle\", which explains prorated credits. Want me to draft a reply that links it?"
      : "I can help with billing questions, refunds and plan changes. Turn on Notion in Configure so I can search the help center for an exact answer.",
  };
}

function billingReply(config: AgentConfig): TestReply {
  if (!has(config, "stripe")) {
    return { text: "I can't check charges because Stripe is turned off for this agent. Turn it on in Configure and I'll look up the account before answering." };
  }
  const calls: ToolCall[] = [{ tool: "stripe", label: "Searched customers", result: "2 charges on Oct 14" }];
  const policy = fileNamed(config, /refund/i);
  if (policy) calls.push({ tool: "knowledge", label: `Read ${policy.name}`, result: "Section 2.1" });
  const draft = has(config, "gmail");
  if (draft) calls.push({ tool: "gmail", label: "Drafted reply", result: "maya@northwind.studio" });
  const policyLine = policy ? " The refund policy allows a full refund for duplicates within 30 days." : "";
  const close = draft ? " I drafted a reply to Maya and can refund $49.00 once you approve." : " Want me to refund the duplicate $49.00?";
  return { calls, text: `Maya Chen at Northwind was charged $49.00 twice on Oct 14. The second charge is a duplicate from a retried payment.${policyLine}${close}` };
}

function bugReply(config: AgentConfig): TestReply {
  const calls: ToolCall[] = [];
  if (has(config, "linear")) calls.push({ tool: "linear", label: "Created issue", result: "ENG-2481" });
  if (has(config, "slack")) calls.push({ tool: "slack", label: "Posted message", result: "#support-escalations" });
  if (!calls.length) {
    return { text: "This looks like a product bug, but Linear and Slack are turned off, so I can't file or escalate it. Turn one on in Configure and I'll take it from there." };
  }
  const filed = has(config, "linear") ? "I filed ENG-2481, \"CSV export fails for team workspaces\", with the customer's steps" : "Linear is off, so I couldn't file an issue";
  const posted = has(config, "slack") ? " and flagged it in #support-escalations." : ".";
  return { calls, text: `${filed}${posted} I told the customer the team is on it, without promising a date. I'll follow up when the issue moves to In progress.` };
}

function callReply(config: AgentConfig): TestReply {
  if (!has(config, "calendar")) {
    const calls: ToolCall[] = has(config, "notion") ? [{ tool: "notion", label: "Searched help center", result: "Enterprise plan" }] : [];
    return { calls, text: "Google Calendar is turned off, so I can't book time directly. Turn it on in Configure, or I can share the sales team's booking link from the Enterprise plan page." };
  }
  const calls: ToolCall[] = [{ tool: "calendar", label: "Booked call", result: "Thu, Oct 29, 10:00" }];
  if (has(config, "gmail")) calls.push({ tool: "gmail", label: "Sent invite", result: "ryan@lumen.so" });
  return { calls, text: "I booked a 30 minute call with Ryan Sullivan, our account executive, for Thursday, Oct 29 at 10:00 CET. The invite includes the Enterprise plan overview so they can review it first." };
}

/** Splits a reply into chunks of three to six words, the way a model streams tokens. */
export function chunkWords(text: string): string[] {
  const words = text.split(/(?<=\s)/);
  const chunks: string[] = [];
  let index = 0;
  let size = 4;
  while (index < words.length) {
    chunks.push(words.slice(index, index + size).join(""));
    index += size;
    size = 3 + ((size * 7 + index) % 4);
  }
  return chunks;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function fileKind(name: string): string {
  const ext = name.split(".").pop()?.toUpperCase() ?? "";
  return ext.length > 0 && ext.length <= 4 ? ext : "File";
}
