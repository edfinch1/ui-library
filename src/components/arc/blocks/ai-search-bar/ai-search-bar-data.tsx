import type { ReactNode } from "react";
import { FileText } from "lucide-react";
import { ClaudeMark, FigmaMark, LinearMark, NotionMark, RaycastMark, ShopifyMark, SupabaseMark, VercelMark } from "./ai-search-bar-marks";

export type AiSearchIssueStatus = "backlog" | "todo" | "progress" | "review" | "done";

/** One search hit. `group` picks the section it is listed under. */
export interface AiSearchResult {
  id: string;
  group: string;
  title: string;
  /** Muted text after the title: a section, an issue key, a plan and owner. Truncates first. */
  description?: string;
  /** Right aligned meta, in tabular numerals. Issues with a `status` show the status label instead. */
  meta?: string;
  /** 16px icon or mark. Falls back to the group icon. */
  icon?: ReactNode;
  /** Draws an issue status icon and label. */
  status?: AiSearchIssueStatus;
  href?: string;
  /** Extra words the demo search matches on. Ignored when you pass `search`. */
  keywords?: string[];
}

export interface AiSearchGroup {
  id: string;
  label: string;
  /** Default 16px icon for results in this group without their own. */
  icon?: ReactNode;
  /** Where the group comes from, shown on the right of its heading, for example Linear. */
  source?: { name: string; mark?: ReactNode };
}

export interface AiSearchModel {
  name: string;
  mark?: ReactNode;
}

/** Events from `answer`: send the cited result ids first, then the text in any number of pieces. [n] cites ids[n - 1]. */
export type AiSearchAnswerEvent = { type: "sources"; ids: string[] } | { type: "text"; text: string };

export interface AiSearchAnswerRequest {
  query: string;
  /** The results on screen, in order, so the model can cite them. */
  results: AiSearchResult[];
  signal: AbortSignal;
}

export const statusLabel: Record<AiSearchIssueStatus, string> = { backlog: "Backlog", todo: "Todo", progress: "In progress", review: "In review", done: "Done" };

export const defaultModel: AiSearchModel = { name: "Claude Sonnet 5.5", mark: <ClaudeMark /> };

export const defaultGroups: AiSearchGroup[] = [
  { id: "docs", label: "Docs", icon: <FileText size={16} strokeWidth={1.75} aria-hidden="true" /> },
  { id: "customers", label: "Customers" },
  { id: "issues", label: "Issues", source: { name: "Linear", mark: <LinearMark width={12} height={12} /> } },
];

export const defaultRecent = ["webhook retries", "Figma", "AUTH-912"];

export const defaultSuggestions = ["How do I set up SAML SSO?", "How do I rotate an API key safely?", "Why do webhook retries stop early?"];

/* Sample workspace: a developer platform's docs, its customers (ARR figures are samples) and its Linear issues. */
export const sampleResults: AiSearchResult[] = [
  { id: "doc-retries", group: "docs", title: "Webhook retries and backoff", description: "Webhooks", meta: "Guide", keywords: ["webhook", "retry", "retries", "backoff", "failed", "delivery"] },
  { id: "doc-replay", group: "docs", title: "Replaying failed events", description: "Webhooks", meta: "Guide", keywords: ["webhook", "replay", "resend", "retry", "event"] },
  { id: "doc-signatures", group: "docs", title: "Verifying webhook signatures", description: "Security", meta: "Guide", keywords: ["webhook", "signature", "hmac", "secret"] },
  { id: "doc-saml", group: "docs", title: "SAML single sign-on", description: "Security", meta: "Guide", keywords: ["sso", "saml", "okta", "entra", "login"] },
  { id: "doc-enforce", group: "docs", title: "Enforcing SSO for a workspace", description: "Admin", meta: "Guide", keywords: ["sso", "saml", "enforce", "owner", "login"] },
  { id: "doc-scim", group: "docs", title: "SCIM provisioning with Okta", description: "Security", meta: "Guide", keywords: ["scim", "okta", "provisioning", "sso"] },
  { id: "doc-keys", group: "docs", title: "Rotating API keys", description: "Security", meta: "Guide", keywords: ["api", "key", "keys", "rotate", "rotation", "revoke", "secret"] },
  { id: "doc-rate", group: "docs", title: "Rate limits", description: "API reference", meta: "API", keywords: ["rate", "limit", "429", "retry"] },
  { id: "doc-plans", group: "docs", title: "Plans and seat limits", description: "Billing", meta: "Guide", keywords: ["plan", "enterprise", "seats", "billing", "pricing"] },

  { id: "cus-vercel", group: "customers", title: "Vercel", description: "Enterprise · Maya Chen", meta: "$412k ARR", icon: <VercelMark />, keywords: ["webhook", "retries", "410", "enterprise"] },
  { id: "cus-notion", group: "customers", title: "Notion", description: "Enterprise · Daniel Okafor", meta: "$386k ARR", icon: <NotionMark />, keywords: ["sso", "saml", "okta", "enterprise"] },
  { id: "cus-shopify", group: "customers", title: "Shopify", description: "Enterprise · Sam Rivera", meta: "$520k ARR", icon: <ShopifyMark />, keywords: ["webhooks", "rate", "enterprise"] },
  { id: "cus-figma", group: "customers", title: "Figma", description: "Enterprise · Priya Raman", meta: "$298k ARR", icon: <FigmaMark />, keywords: ["scim", "sso", "enterprise"] },
  { id: "cus-supabase", group: "customers", title: "Supabase", description: "Scale · Jonas Weber", meta: "$96k ARR", icon: <SupabaseMark />, keywords: ["webhook", "replay", "rate"] },
  { id: "cus-raycast", group: "customers", title: "Raycast", description: "Scale · Lea Martin", meta: "$54k ARR", icon: <RaycastMark />, keywords: ["api", "key", "rotate", "rotation"] },

  { id: "API-2481", group: "issues", title: "Retries stop after a 410 response", description: "API-2481", status: "progress", keywords: ["webhook", "retries", "retry", "410", "vercel"] },
  { id: "API-2463", group: "issues", title: "Backoff ignores the Retry-After header", description: "API-2463", status: "done", keywords: ["webhook", "retries", "backoff"] },
  { id: "API-2390", group: "issues", title: "Show next retry time in delivery logs", description: "API-2390", status: "todo", keywords: ["webhook", "retries", "logs", "delivery"] },
  { id: "AUTH-912", group: "issues", title: "Okta login loops back to sign-in", description: "AUTH-912", status: "review", keywords: ["sso", "saml", "okta", "login"] },
  { id: "AUTH-874", group: "issues", title: "SCIM deprovisioning leaves sessions active", description: "AUTH-874", status: "progress", keywords: ["scim", "okta", "sessions", "sso"] },
  { id: "API-2502", group: "issues", title: "Revoked keys keep working for 24 hours", description: "API-2502", status: "backlog", keywords: ["api", "key", "keys", "rotate", "revoke"] },
  { id: "API-2477", group: "issues", title: "429s on the replay endpoint during bursts", description: "API-2477", status: "todo", keywords: ["replay", "rate", "429", "webhook"] },
  { id: "BILL-311", group: "issues", title: "Seat count off by one after a downgrade", description: "BILL-311", status: "todo", keywords: ["enterprise", "seats", "plan", "billing"] },
];

const stopWords = new Set(["a", "an", "and", "are", "can", "do", "does", "for", "how", "i", "in", "is", "it", "my", "of", "on", "or", "our", "set", "the", "to", "up", "we", "what", "when", "where", "which", "who", "why", "with", "you"]);

/** Lowercase search terms without stop words. Used for matching and for highlights. */
export function searchTerms(query: string) {
  return query.toLowerCase().split(/[^a-z0-9-]+/).filter(term => term.length > 1 && !stopWords.has(term));
}

const stem = (term: string) => term.endsWith("ies") ? `${term.slice(0, -3)}y` : term.length > 3 && term.endsWith("s") ? term.slice(0, -1) : term;
const hits = (text: string, term: string) => text.includes(term) || text.includes(stem(term));

/** The demo search: every term scores where it appears, titles break ties, three results per group. */
export function demoSearch(query: string, items: AiSearchResult[] = sampleResults, perGroup = 3) {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  const needed = Math.max(1, Math.ceil(terms.length / 2));
  const scored = items.map((item, order) => {
    const hay = [item.title, item.description, ...(item.keywords ?? [])].join(" ").toLowerCase();
    const title = item.title.toLowerCase();
    const score = terms.filter(term => hits(hay, term)).length;
    const titleScore = terms.filter(term => hits(title, term)).length;
    return { item, order, score, titleScore };
  }).filter(entry => entry.score >= needed);
  scored.sort((a, b) => b.score - a.score || b.titleScore - a.titleScore || a.order - b.order);
  const counts = new Map<string, number>();
  return scored.filter(({ item }) => {
    const count = counts.get(item.group) ?? 0;
    counts.set(item.group, count + 1);
    return count < perGroup;
  }).map(entry => entry.item);
}

type Script = { match: (terms: string[]) => boolean; ids: string[]; text: string };

const scripts: Script[] = [
  {
    match: terms => terms.some(term => term.startsWith("retr")) || (terms.includes("webhook") && terms.length === 1),
    ids: ["doc-retries", "API-2481", "cus-vercel", "doc-replay"],
    text: "Failed deliveries are retried 8 times over about 3 days, with exponential backoff starting at 30 seconds [1]. Right now a 410 response stops retries early. The fix is in progress in API-2481 [2], first reported by Vercel on October 24 [3]. To resend sooner, replay the event from the delivery log or call `POST /v1/events/:id/replay` [4].",
  },
  {
    match: terms => terms.includes("sso") || terms.includes("saml"),
    ids: ["doc-saml", "doc-enforce", "AUTH-912", "cus-notion"],
    text: "Workspace admins turn on SAML in Settings, Security, then paste the metadata URL from Okta, Entra ID or Google Workspace [1]. Run one test login before you enforce SSO, and keep one owner on email login as a break glass account [2]. If Okta logins loop back to the sign-in page, that is AUTH-912, now in review [3]. Notion finished the same rollout on October 14 [4].",
  },
  {
    match: terms => terms.some(term => term.startsWith("key") || term.startsWith("rotat")),
    ids: ["doc-keys", "API-2502", "cus-raycast"],
    text: "Create a second key in Settings, API keys, deploy it everywhere, then revoke the old one; both keys work in the meantime [1]. Revoked keys currently keep working for up to 24 hours, tracked in API-2502, so revoke early if a key leaked [2]. Raycast rotates every 90 days with `POST /v1/keys/:id/roll` [3].",
  },
];

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) { reject(signal.reason); return; }
  const timer = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
});

/** The demo answer: scripted for the sample questions, a pointer to the closest results otherwise. Nothing is sent. */
export async function* demoAnswer({ query, results, signal }: AiSearchAnswerRequest): AsyncGenerator<AiSearchAnswerEvent> {
  const terms = searchTerms(query);
  const visible = new Set(results.map(result => result.id));
  const script = scripts.find(entry => entry.match(terms) && entry.ids.every(id => visible.has(id)));
  await wait(260, signal);
  if (script) {
    yield { type: "sources", ids: script.ids };
    await wait(520, signal);
    const words = script.text.split(" ");
    for (let index = 0; index < words.length; index += 14) {
      yield { type: "text", text: words.slice(index, index + 14).join(" ") + (index + 14 < words.length ? " " : "") };
      await wait(90, signal);
    }
    return;
  }
  await wait(520, signal);
  const top = results.slice(0, 3);
  if (!top.length) {
    yield { type: "text", text: `Nothing in your docs, customers or issues mentions “${query.trim()}”. Try a broader term, or ask in #support where the team can pick it up.` };
    return;
  }
  yield { type: "sources", ids: top.map(result => result.id) };
  const named = top.map((result, index) => `${result.title} [${index + 1}]`);
  const list = named.length > 1 ? `${named.slice(0, -1).join(", ")} and ${named[named.length - 1]}` : named[0];
  yield { type: "text", text: `There is no single answer to that yet. The closest matches are ${list}. Open one below, or ask a more specific question.` };
}
