import type { ReactNode } from "react";
import type { LeadCompanyMarkId, LeadCrmId } from "./lead-scoring-marks";

export type { LeadCompanyMarkId, LeadCrmId } from "./lead-scoring-marks";

/** The icon a signal chip shows. Pick the closest one; the label carries the meaning. */
export type LeadSignalKind = "pricing" | "team" | "hiring" | "email" | "demo" | "stack" | "docs" | "repo" | "security";

export type LeadSignal = { kind: LeadSignalKind; label: string };

/** One factor of the fit score. `value` is 0 to 100; `weight` is its share of the total (weights should add up to 1). */
export type LeadScoreFactor = { id: string; label: string; value: number; weight: number };

export type Lead = {
  id: string;
  name: string;
  title: string;
  company: string;
  /** A built-in company mark id, or your own 20px node (an img or svg). */
  mark?: LeadCompanyMarkId | ReactNode;
  /** When the lead arrived, already formatted ("4m ago"). The newest sort keeps array order, so pass leads newest first. */
  received: string;
  /** One line from the model on why this lead scored the way it did. */
  reason: string;
  signals?: LeadSignal[];
  breakdown?: LeadScoreFactor[];
  /** 0 to 100. Leave it out to derive it from the weighted breakdown. */
  score?: number;
  /** True while the model is still scoring this lead: the ring spins and the reason line shimmers. */
  scoring?: boolean;
  /** CRMs this lead already lives in. */
  pushedTo?: LeadCrmId[];
};

const factors = (fit: number, intent: number, engagement: number, timing: number): LeadScoreFactor[] => [
  { id: "fit", label: "Company fit", value: fit, weight: .35 },
  { id: "intent", label: "Buying intent", value: intent, weight: .3 },
  { id: "engagement", label: "Engagement", value: engagement, weight: .2 },
  { id: "timing", label: "Timing", value: timing, weight: .15 },
];

/** Weighted sum of the breakdown, rounded. Falls back to `score` when there is no breakdown. */
export function leadScore(lead: Lead) {
  if (typeof lead.score === "number") return Math.round(lead.score);
  if (!lead.breakdown?.length) return 0;
  const total = lead.breakdown.reduce((sum, factor) => sum + factor.weight, 0) || 1;
  return Math.round(lead.breakdown.reduce((sum, factor) => sum + factor.value * factor.weight, 0) / total);
}

/** Sample inbound leads for a B2B tool sold to engineering teams, newest first. Names and numbers are samples. */
export const leadScoringSamples: Lead[] = [
  {
    id: "figma-alex", name: "Alex Kim", title: "Product designer", company: "Figma", mark: "figma", received: "2m ago",
    reason: "Single seat, downloaded the free kit only",
    signals: [{ kind: "docs", label: "Read 2 docs pages" }, { kind: "team", label: "1 seat" }],
    breakdown: factors(54, 40, 52, 38),
  },
  {
    id: "retool-sofia", name: "Sofia Lindqvist", title: "Engineering manager", company: "Retool", mark: "retool", received: "6m ago",
    reason: "Series C, 40 engineers, visited pricing 3x",
    signals: [{ kind: "pricing", label: "Pricing page 3x" }, { kind: "hiring", label: "Hiring 4 frontend roles" }, { kind: "stack", label: "React, TypeScript" }],
    breakdown: factors(92, 90, 84, 80),
  },
  {
    id: "linear-tomas", name: "Tomás Herrera", title: "Design engineer", company: "Linear", mark: "linear", received: "14m ago",
    reason: "Starred the repo, opened 2 of 3 emails",
    signals: [{ kind: "repo", label: "Starred on GitHub" }, { kind: "email", label: "Opened 2 emails" }],
    breakdown: factors(72, 60, 64, 48),
  },
  {
    id: "ramp-maya", name: "Maya Chen", title: "VP of Engineering", company: "Ramp", mark: "ramp", received: "21m ago",
    reason: "Booked a demo, 120 engineers, contract ends Dec",
    signals: [{ kind: "demo", label: "Demo booked Oct 29" }, { kind: "pricing", label: "Compared plans" }, { kind: "team", label: "12 trial seats" }, { kind: "security", label: "Asked about SSO" }],
    breakdown: factors(96, 95, 92, 90),
  },
  {
    id: "notion-daniel", name: "Daniel Okafor", title: "Staff engineer", company: "Notion", mark: "notion", received: "38m ago",
    reason: "Read 6 docs pages, asked about SAML",
    signals: [{ kind: "docs", label: "Read 6 docs pages" }, { kind: "security", label: "Asked about SAML" }],
    breakdown: factors(84, 70, 62, 60),
  },
  {
    id: "vercel-priya", name: "Priya Nair", title: "Director of platform", company: "Vercel", mark: "vercel", received: "1h ago",
    reason: "Enterprise page twice, 3 teammates signed up",
    signals: [{ kind: "pricing", label: "Enterprise page 2x" }, { kind: "team", label: "3 teammates joined" }, { kind: "email", label: "Replied to intro" }],
    breakdown: factors(90, 80, 78, 74),
  },
];
