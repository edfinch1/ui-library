import { people } from "../../lib/media";

export type FeatureStatus = "review" | "planned" | "progress" | "shipped";
export type FeatureSort = "top" | "new" | "trending";
export type FeatureMarkId = "linear" | "slack" | "github" | "notion" | "okta" | "figma";

export interface FeatureVoter {
  name: string;
  /** Portrait URL. Without one the avatar shows initials. */
  src?: string;
}

export interface FeatureRequest {
  id: string;
  title: string;
  /** Roadmap stage. Leave it out for a request nobody has triaged yet. */
  status?: FeatureStatus;
  votes: number;
  comments: number;
  /** ISO date, used by the New sort. */
  createdAt: string;
  /** Votes in the last 7 days, used by the Trending sort. */
  trend?: number;
  /** Area or integration, shown after the status. A mark draws that product's logo. */
  tag?: { label: string; mark?: FeatureMarkId };
  /** Most recent voters first. The hover card shows up to four. */
  voters?: FeatureVoter[];
  /** Whether the current user has voted. */
  voted?: boolean;
}

export interface FeatureDraft {
  title: string;
  details: string;
}

const face = (id: (typeof people)[number]["id"]): FeatureVoter => {
  const person = people.find(entry => entry.id === id)!;
  return { name: person.name, src: person.src };
};

/** Everyone who can drop in a simulated live vote in the demo. */
export const featureVoterPool: FeatureVoter[] = people.map(person => ({ name: person.name, src: person.src }));

export const featureVotingDefaultUser: FeatureVoter = face("nathan-cole");

/** Sample board for a B2B product, late October 2026. Votes and dates are samples. */
export const featureVotingSamples: FeatureRequest[] = [
  {
    id: "linear-sync",
    title: "Two-way sync with Linear issues",
    status: "planned",
    votes: 412,
    comments: 38,
    createdAt: "2026-10-03",
    trend: 46,
    tag: { label: "Linear", mark: "linear" },
    voters: [face("emma-collins"), face("daniel-kim"), face("olivia-bennett"), face("marcus-johnson")],
  },
  {
    id: "okta-sso",
    title: "SAML single sign-on with Okta",
    status: "progress",
    votes: 351,
    comments: 44,
    createdAt: "2026-08-28",
    trend: 31,
    tag: { label: "Okta", mark: "okta" },
    voters: [face("diane-foster"), face("andre-williams"), face("sofia-ramirez"), face("tyler-hayes")],
  },
  {
    id: "slack-ship-alerts",
    title: "Post to Slack when a request ships",
    status: "shipped",
    votes: 286,
    comments: 21,
    createdAt: "2026-09-12",
    trend: 9,
    tag: { label: "Slack", mark: "slack" },
    voters: [face("hannah-walsh"), face("jordan-reyes"), face("ava-mitchell"), face("ryan-sullivan")],
  },
  {
    id: "notion-embed",
    title: "Embed the public roadmap in Notion",
    status: "planned",
    votes: 158,
    comments: 17,
    createdAt: "2026-10-15",
    trend: 40,
    tag: { label: "Notion", mark: "notion" },
    voters: [face("jasmine-brooks"), face("chloe-nguyen"), face("emma-collins"), face("mateo-alvarez")],
  },
  {
    id: "github-discussions",
    title: "Import ideas from GitHub Discussions",
    status: "review",
    votes: 97,
    comments: 12,
    createdAt: "2026-10-22",
    trend: 58,
    tag: { label: "GitHub", mark: "github" },
    voters: [face("marcus-johnson"), face("daniel-kim"), face("mateo-alvarez"), face("olivia-bennett")],
  },
];

/* Duplicate detection: shared words, prefixes and a few common synonyms, so "okta login" finds the SSO request. */
const STOP = new Set(["a", "an", "the", "to", "for", "with", "in", "on", "of", "and", "or", "when", "is", "be", "from", "into", "my", "our", "your", "it", "as", "at", "by", "add", "support", "please", "feature", "ability", "allow", "can", "i", "we", "new", "option", "way"]);
const ALIASES: Record<string, string[]> = {
  sso: ["saml", "okta", "single", "sign"], login: ["sso", "saml", "sign"], saml: ["sso"], auth: ["sso", "saml", "okta"],
  alert: ["notif", "notify", "post", "slack"], notif: ["alert", "slack"], notify: ["alert"], message: ["slack"],
  sync: ["import", "integration"], import: ["sync"], integration: ["sync"], jira: ["linear", "issue"], ticket: ["issue"],
  embed: ["iframe", "widget"], widget: ["embed"], idea: ["request"],
};

const stem = (word: string) => word.replace(/(ications|ication|ings|ing|ed|es|s)$/, "") || word;
const tokens = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length > 1 && !STOP.has(word)).map(word => word.length > 4 ? stem(word) : word);

function related(query: string, word: string) {
  if (query === word) return true;
  if (query.length >= 3 && word.startsWith(query)) return true;
  if (word.length >= 3 && query.startsWith(word)) return true;
  return (ALIASES[query] ?? []).some(alias => word.startsWith(alias));
}

/** Default duplicate finder: ranks requests by how many of the typed words they share. */
export function findSimilarRequests(query: string, requests: FeatureRequest[], limit = 3): FeatureRequest[] {
  const asked = tokens(query);
  if (!asked.length || query.trim().length < 3) return [];
  return requests
    .map(request => {
      const words = tokens(`${request.title} ${request.tag?.label ?? ""}`);
      const hits = asked.filter(word => words.some(candidate => related(word, candidate))).length;
      return { request, score: hits / asked.length, hits };
    })
    .filter(entry => entry.hits > 0 && entry.score >= 0.34)
    .sort((a, b) => b.score - a.score || b.request.votes - a.request.votes)
    .slice(0, limit)
    .map(entry => entry.request);
}

export function sortRequests(requests: FeatureRequest[], sort: FeatureSort): string[] {
  const list = [...requests];
  if (sort === "top") list.sort((a, b) => b.votes - a.votes);
  else if (sort === "new") list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  else list.sort((a, b) => (b.trend ?? 0) - (a.trend ?? 0) || b.votes - a.votes);
  return list.map(request => request.id);
}
