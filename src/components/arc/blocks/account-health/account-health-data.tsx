import type { ReactNode } from "react";
import { IntercomMark, LinearMark, OktaMark, PostHogMark, StripeMark, ZendeskMark } from "./account-health-marks";

/** good reads as Good, watch as Watch, risk as At risk. Each pairs an icon with its label, never color alone. */
export type AccountSignalStatus = "good" | "watch" | "risk";

export interface AccountHealthSignal {
  id: string;
  /** "Product usage", "Seat utilization", "Support tickets". */
  label: string;
  /** One short line of evidence under the label: "Analytics down 18%". */
  detail?: string;
  /** The headline value, right aligned in tabular numerals: "61%", "14 open", "Paid". */
  value: string;
  status: AccountSignalStatus;
  /** Points for the sparkline, oldest first. Keep the same count across periods so the line morphs instead of redrawing. */
  trend?: number[];
  /** The source's mark, 14px, such as the PostHog or Zendesk logo. */
  source?: ReactNode;
  /** Names the source for screen readers: "From Zendesk". */
  sourceLabel?: string;
}

export interface AccountHealthAction {
  /** What the button does: "Schedule QBR". */
  label: string;
  /** The recommendation as a sentence: "Schedule a QBR with Linear". */
  title: string;
  /** Why, in a few words: "Usage dropped 18% in Analytics". */
  reason: string;
  /** Shown under the title once the action has run: "Invite drafted for Tue, Nov 3, 10:00". */
  doneLabel?: string;
}

export interface AccountHealthPeriod {
  /** Stable key, such as "30d". */
  id: string;
  /** The segment label: "30d". */
  label: string;
  /** The period in words for the trend line: "30 days". Defaults to the label. */
  spanLabel?: string;
  /** Health score now, 0 to 100. */
  score: number;
  /** Score at the start of the period, for the trend line. */
  previousScore: number;
  signals: AccountHealthSignal[];
  /** The written risk summary for this period. Used when no summarize function is passed. */
  summary?: string;
  /** The recommended next step. */
  action?: AccountHealthAction;
}

export interface AccountHealthAccount {
  name: string;
  /** "Enterprise". */
  plan: string;
  /** Annual recurring revenue, formatted: "$184,000 ARR". */
  arr?: string;
  /** The customer's logo, about 24px. Mono marks inherit the foreground color. */
  logo?: ReactNode;
  /** Contract start and renewal, as Date or ISO date strings. */
  termStart?: Date | string;
  renewalDate: Date | string;
}

export const demoAccount: AccountHealthAccount = {
  name: "Linear",
  plan: "Enterprise",
  arr: "$184,000 ARR",
  logo: <LinearMark />,
  termStart: "2025-12-13",
  renewalDate: "2026-12-13",
};

/** The demo's "today", so the sample countdown always reads 47 days. */
export const demoAsOf = "2026-10-27";

const src = {
  posthog: { source: <PostHogMark />, sourceLabel: "From PostHog" },
  okta: { source: <OktaMark />, sourceLabel: "From Okta" },
  zendesk: { source: <ZendeskMark />, sourceLabel: "From Zendesk" },
  intercom: { source: <IntercomMark />, sourceLabel: "From Intercom" },
  stripe: { source: <StripeMark />, sourceLabel: "From Stripe" },
};

export const demoPeriods: AccountHealthPeriod[] = [
  {
    id: "30d",
    label: "30d",
    spanLabel: "30 days",
    score: 62,
    previousScore: 71,
    signals: [
      { id: "usage", label: "Product usage", detail: "Analytics down 18%", value: "61%", status: "risk", trend: [78, 77, 79, 76, 75, 74, 72, 70, 68, 66, 63, 61], ...src.posthog },
      { id: "seats", label: "Seat utilization", detail: "188 of 212 seats active", value: "89%", status: "good", trend: [84, 85, 85, 86, 87, 86, 88, 88, 89, 88, 89, 89], ...src.okta },
      { id: "support", label: "Support tickets", detail: "3 P1 on CSV exports", value: "14 open", status: "risk", trend: [5, 6, 5, 7, 6, 8, 9, 8, 10, 11, 13, 14], ...src.zendesk },
      { id: "nps", label: "NPS", detail: "Was +41 last quarter", value: "+32", status: "watch", trend: [44, 43, 41, 42, 40, 39, 38, 37, 36, 34, 33, 32], ...src.intercom },
      { id: "invoice", label: "Invoice status", detail: "Paid Oct 1, net 30", value: "Paid", status: "good", trend: [12, 11, 13, 12, 10, 11, 9, 10, 9, 8, 9, 8], ...src.stripe },
    ],
    summary: "Analytics usage fell 18% after their data team moved weekly reporting to Looker, and 3 P1 tickets about CSV export timeouts are still open. Seats and billing are healthy, so this reads as a product gap, not a budget cut.",
    action: { label: "Schedule QBR", title: "Schedule a QBR with Linear", reason: "Usage dropped 18% in Analytics", doneLabel: "Invite drafted for Tue, Nov 3, 10:00" },
  },
  {
    id: "90d",
    label: "90d",
    spanLabel: "90 days",
    score: 62,
    previousScore: 76,
    signals: [
      { id: "usage", label: "Product usage", detail: "Analytics down 31% since July", value: "61%", status: "risk", trend: [84, 85, 83, 82, 80, 79, 77, 75, 72, 68, 64, 61], ...src.posthog },
      { id: "seats", label: "Seat utilization", detail: "Up from 171 seats in July", value: "89%", status: "good", trend: [78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89], ...src.okta },
      { id: "support", label: "Support tickets", detail: "Tripled since July", value: "14 open", status: "risk", trend: [4, 4, 5, 4, 5, 6, 6, 7, 9, 10, 12, 14], ...src.zendesk },
      { id: "nps", label: "NPS", detail: "Was +48 in July", value: "+32", status: "watch", trend: [48, 48, 47, 46, 45, 43, 42, 40, 38, 36, 34, 32], ...src.intercom },
      { id: "invoice", label: "Invoice status", detail: "3 of 3 paid on time", value: "Paid", status: "good", trend: [10, 11, 10, 9, 10, 9, 9, 8, 9, 8, 8, 8], ...src.stripe },
    ],
    summary: "Health has slid for a full quarter. Analytics usage is down 31% since July while tickets tripled, mostly CSV export timeouts. Seat growth and on time payments show the budget is there, so fix exports before the December renewal.",
    action: { label: "Schedule QBR", title: "Schedule a QBR with Linear", reason: "Usage down 31% in Analytics since July", doneLabel: "Invite drafted for Tue, Nov 3, 10:00" },
  },
];
