import type { ReactNode } from "react";
import { ClaudeMark, ConfluenceMark, GeminiColorMark, GoogleDriveMark, NotionMark, OpenaiMark, ZendeskMark } from "./ai-setup-wizard-marks";

/** A place the AI reads from, such as a wiki, a drive or a help center. */
export interface WizardSource {
  id: string;
  name: string;
  /** What is synced, shown under the name ("Product wiki"). */
  description: string;
  /** How many items the sync brings in. */
  count: number;
  /** The plural noun for count ("pages", "files"). */
  unit: string;
  /** A 20px square mark. Mono marks should use currentColor. */
  mark?: ReactNode;
}

export interface WizardModel {
  id: string;
  /** Full model name, used for labels and the summary ("Claude Sonnet 5.5"). */
  name: string;
  /** Short name for the compact card ("Sonnet 5.5"). Defaults to name. */
  shortName?: string;
  /** Provider or one line note under the name ("Anthropic"). */
  note?: string;
  mark?: ReactNode;
}

export interface WizardOption { value: string; label: string }

export interface WizardGuardrail {
  id: string;
  label: string;
  /** Whether the toggle starts on. */
  defaultOn?: boolean;
}

/** Everything the wizard collects. Passed to onAsk and onGoLive. */
export interface WizardConfig {
  /** Ids of sources that finished syncing. */
  sources: string[];
  modelId: string;
  tone: string;
  guardrails: Record<string, boolean>;
}

export interface WizardCitation {
  /** Must match a WizardSource id so the citation gets the right mark. */
  sourceId: string;
  title: string;
}

/** A test answer. Write citations into text as [1], [2] in the order of the citations array. */
export interface WizardAnswer {
  text: string;
  citations: WizardCitation[];
}

export const defaultSources: WizardSource[] = [
  { id: "notion", name: "Notion", description: "Product wiki", count: 1284, unit: "pages", mark: <NotionMark /> },
  { id: "drive", name: "Google Drive", description: "Support shared drive", count: 1677, unit: "files", mark: <GoogleDriveMark /> },
  { id: "confluence", name: "Confluence", description: "Billing and ops space", count: 642, unit: "pages", mark: <ConfluenceMark /> },
  { id: "zendesk", name: "Zendesk", description: "Help center and macros", count: 309, unit: "articles", mark: <ZendeskMark /> },
];

export const defaultModels: WizardModel[] = [
  { id: "claude-sonnet-5.5", name: "Claude Sonnet 5.5", shortName: "Sonnet 5.5", note: "Anthropic", mark: <ClaudeMark /> },
  { id: "gpt-6.1-sol", name: "GPT-6.1 Sol", note: "OpenAI", mark: <OpenaiMark /> },
  { id: "gemini-4-argon", name: "Gemini 4 Argon", note: "Google", mark: <GeminiColorMark /> },
];

export const defaultTones: WizardOption[] = [
  { value: "concise", label: "Concise" },
  { value: "friendly", label: "Friendly" },
  { value: "formal", label: "Formal" },
];

export const defaultGuardrails: WizardGuardrail[] = [
  { id: "cite", label: "Cite a source in every answer", defaultOn: true },
  { id: "handoff", label: "Hand off to a person when unsure", defaultOn: true },
  { id: "pii", label: "Redact personal data", defaultOn: false },
];

export const defaultSuggestions = [
  "How do I issue a partial refund?",
  "What is our SLA for enterprise tickets?",
  "Can customers export their data?",
];

type Sentence = { sourceId: string; title: string; text: string };

/** One sentence per source, so the sample answer only cites what was connected. */
const sampleAnswers: Sentence[][] = [
  [
    { sourceId: "notion", title: "Refund policy", text: "Open the order in Stripe, choose Refund and enter the partial amount." },
    { sourceId: "confluence", title: "Billing approvals", text: "Anything over $500 needs a team lead's approval before you send it." },
    { sourceId: "zendesk", title: "Macro: Partial refund", text: "Reply with the Partial refund macro so the ticket is tagged and the customer gets the right email." },
    { sourceId: "drive", title: "Billing FAQ 2026.pdf", text: "The money reaches the original card in 5 to 10 business days." },
  ],
  [
    { sourceId: "notion", title: "Support SLAs", text: "Enterprise tickets get a first response within 1 hour, around the clock." },
    { sourceId: "drive", title: "Enterprise MSA 2026.pdf", text: "Urgent incidents have a 15 minute response target under the 2026 MSA." },
    { sourceId: "zendesk", title: "SLA policy: Enterprise", text: "The clock pauses while a ticket is pending on the customer." },
    { sourceId: "confluence", title: "Escalation runbook", text: "If a ticket is close to breaching, page the on call lead in #support-escalations." },
  ],
  [
    { sourceId: "notion", title: "Data export", text: "Yes. Admins can export all workspace data as CSV or JSON from Settings, then Data." },
    { sourceId: "drive", title: "Data export spec.pdf", text: "Exports include tickets, contacts and attachments in one zip file." },
    { sourceId: "confluence", title: "Export pipeline", text: "Exports over 10 GB run in the background and email a download link when ready." },
    { sourceId: "zendesk", title: "Article: Export your data", text: "Send customers the Export your data article and solve the ticket." },
  ],
];

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) return reject(signal.reason);
  const id = window.setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { window.clearTimeout(id); reject(signal.reason); }, { once: true });
});

/** The sample connect: a short handshake, then a sync that reports progress until every item is in. */
export async function simulateConnect(source: WizardSource, report: (progress: number) => void, signal: AbortSignal) {
  await wait(480, signal);
  const steps = 18 + Math.round(Math.min(source.count, 2000) / 160);
  for (let step = 1; step <= steps; step += 1) {
    await wait(70, signal);
    const t = step / steps;
    report(1 - Math.pow(1 - t, 1.6));
  }
}

const words = (value: string) => new Set(value.toLowerCase().match(/[a-z]+/g) ?? []);

/** The sample answer: picks the closest sample question and cites up to three connected sources. */
export async function simulateAsk(question: string, config: WizardConfig, signal: AbortSignal): Promise<WizardAnswer> {
  await wait(900, signal);
  const asked = words(question);
  let best = 0;
  let score = -1;
  defaultSuggestions.forEach((suggestion, index) => {
    const overlap = [...words(suggestion)].filter(word => word.length > 3 && asked.has(word)).length;
    if (overlap > score) { score = overlap; best = index; }
  });
  const connected = sampleAnswers[best].filter(sentence => config.sources.includes(sentence.sourceId)).slice(0, 3);
  const used = connected.length ? connected : sampleAnswers[best].slice(0, 1);
  return {
    text: used.map((sentence, index) => `${sentence.text} [${index + 1}]`).join(" "),
    citations: used.map(({ sourceId, title }) => ({ sourceId, title })),
  };
}

export async function simulateGoLive(_config: WizardConfig, signal: AbortSignal) {
  await wait(900, signal);
}
