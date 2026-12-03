import type { ReactNode } from "react";

/** What a flagged moment is about. Each type has its own icon and label, so the marker never relies on color. */
export type CallMomentType = "pricing" | "competitor" | "objection";
export type CallRisk = "low" | "medium" | "high";

export interface CallSpeaker {
  id: string;
  name: string;
  /** Job title, shown next to the name on a quote. */
  title?: string;
  avatar?: string;
  /** "internal" is your team, "external" the prospect. Talk time is grouped by side. */
  side: "internal" | "external";
  /** Share of talk time. Any scale works, values are normalised to 100. */
  talk: number;
}

export interface CallMoment {
  id: string;
  type: CallMomentType;
  /** Seconds from the start of the call. */
  at: number;
  speakerId: string;
  quote: string;
  /** Clip length in seconds. */
  clip: number;
}

export interface CallNextStep {
  id: string;
  label: string;
  /** A speaker id. */
  ownerId: string;
  /** Short due date, for example "Oct 23". */
  due: string;
  done?: boolean;
  /** While open, this step keeps the deal at risk. Defaults to true. */
  risk?: boolean;
}

export interface CallDetails {
  title: string;
  company: string;
  /** Company logo, drawn at 20px in currentColor. */
  logo?: ReactNode;
  platform?: string;
  /** Meeting platform mark, drawn at 14px. */
  platformMark?: ReactNode;
  /** Display date, for example "Oct 22, 2026". */
  date: string;
  /** Call length in seconds. */
  duration: number;
}

export const callInsightsSpeakers: CallSpeaker[] = [
  { id: "ryan", name: "Ryan Sullivan", title: "Account executive", avatar: "/media/people/ryan-sullivan.svg", side: "internal", talk: 38 },
  { id: "hannah", name: "Hannah Walsh", title: "Solutions engineer", avatar: "/media/people/hannah-walsh.svg", side: "internal", talk: 14 },
  { id: "diane", name: "Diane Foster", title: "VP Finance, Ramp", avatar: "/media/people/diane-foster.svg", side: "external", talk: 31 },
  { id: "andre", name: "Andre Williams", title: "Data engineering lead, Ramp", avatar: "/media/people/andre-williams.svg", side: "external", talk: 17 },
];

export const callInsightsMoments: CallMoment[] = [
  { id: "m1", type: "pricing", at: 401, speakerId: "diane", quote: "If we roll this out to all 400 seats in Q1, what does the per-seat price look like?", clip: 6 },
  { id: "m2", type: "competitor", at: 725, speakerId: "andre", quote: "We already run Fivetran for the warehouse sync, so you have to beat it on cost per connector.", clip: 7 },
  { id: "m3", type: "objection", at: 1050, speakerId: "andre", quote: "Security won't sign off without a SOC 2 Type II report and SSO through Okta.", clip: 5 },
  { id: "m4", type: "pricing", at: 1432, speakerId: "diane", quote: "If we commit to two years, can you hold the per-seat price flat?", clip: 5 },
  { id: "m5", type: "objection", at: 1754, speakerId: "diane", quote: "Migration is the real cost for us. We can't have broken dashboards during the close.", clip: 6 },
];

export const callInsightsSummary = "Diane wants one pipeline in place before the Q1 close and asked for 400 seats on a two-year term at a flat per-seat price. Fivetran is the incumbent, so the deal turns on cost per connector and a migration that keeps dashboards live. Security needs SOC 2 Type II and Okta SSO before procurement starts.";

export const callInsightsNextSteps: CallNextStep[] = [
  { id: "s1", label: "Send SOC 2 Type II report and Okta SSO guide", ownerId: "hannah", due: "Oct 23" },
  { id: "s2", label: "Draft a two-year, 400-seat proposal", ownerId: "ryan", due: "Oct 26" },
  { id: "s3", label: "Book a migration scoping session", ownerId: "andre", due: "Oct 28" },
];
