import type { ReactNode } from "react";
import {
  ClaudeMark, DatadogMark, GeminiColorMark, GithubMark, GmailMark, GooglecalendarMark, GooglesheetsMark, HubspotMark, IntercomMark,
  LinearMark, NorthwindMark, NotionMark, OktaMark, OpenaiMark, PostgresqlMark, SentryMark, SlackMark, StripeMark, WebflowMark, ZendeskMark,
} from "./agent-gallery-marks";

/** An app the agent connects to, with the access it asks for during install. */
export interface AgentApp {
  id: string;
  name: string;
  mark: ReactNode;
  /** What the agent may do in this app, shown on the grant access step ("Post in channels you pick"). */
  scope: string;
}

/** The model the agent runs on. */
export interface AgentModel {
  name: string;
  mark: ReactNode;
}

/** One line of the sample run shown by Preview. */
export interface AgentPreviewStep {
  /** The app or model doing this step, read out to screen readers. */
  source: string;
  mark: ReactNode;
  text: string;
}

export interface AgentTemplate {
  id: string;
  name: string;
  /** One line: what the agent does for you. */
  job: string;
  category: string;
  apps: AgentApp[];
  model: AgentModel;
  /** Average rating out of 5. */
  rating: number;
  installs: number;
  /** A short sample run for Preview, usually trigger, decision, action. */
  preview?: AgentPreviewStep[];
}

export interface AgentWorkspace {
  id: string;
  name: string;
  /** Muted detail after the name, such as plan or seat count. */
  detail?: string;
  /** The workspace logo, drawn at 20px. Falls back to a monogram. */
  mark?: ReactNode;
}

const app = (id: string, name: string, mark: ReactNode, scope: string): AgentApp => ({ id, name, mark, scope });
const apps = {
  hubspot: app("hubspot", "HubSpot", <HubspotMark />, "Read and update contacts and deals"),
  slack: app("slack", "Slack", <SlackMark />, "Post in the channels you pick"),
  gmail: app("gmail", "Gmail", <GmailMark />, "Draft email for your review"),
  calendar: app("google-calendar", "Google Calendar", <GooglecalendarMark />, "Read your calendar events"),
  sheets: app("google-sheets", "Google Sheets", <GooglesheetsMark />, "Edit the sheets you choose"),
  notion: app("notion", "Notion", <NotionMark />, "Read and edit pages you share"),
  zendesk: app("zendesk", "Zendesk", <ZendeskMark />, "Read, tag and assign tickets"),
  intercom: app("intercom", "Intercom", <IntercomMark />, "Read conversations and draft replies"),
  stripe: app("stripe", "Stripe", <StripeMark />, "Read customers, invoices and refunds"),
  github: app("github", "GitHub", <GithubMark />, "Read code and comment on pull requests"),
  linear: app("linear", "Linear", <LinearMark />, "Create and update issues"),
  sentry: app("sentry", "Sentry", <SentryMark />, "Read issues and events"),
  datadog: app("datadog", "Datadog", <DatadogMark />, "Read monitors and metrics"),
  webflow: app("webflow", "Webflow", <WebflowMark />, "Create CMS drafts, never publish"),
  postgres: app("postgresql", "PostgreSQL", <PostgresqlMark />, "Read only access to one database"),
  okta: app("okta", "Okta", <OktaMark />, "Read users, groups and app access"),
};

const model = (name: string, mark: ReactNode): AgentModel => ({ name, mark });
const models = {
  opus: model("Claude Opus 5.5", <ClaudeMark />),
  sonnet: model("Claude Sonnet 5.5", <ClaudeMark />),
  haiku: model("Claude Haiku 5.5", <ClaudeMark />),
  sol: model("GPT-6.1 Sol", <OpenaiMark />),
  luna: model("GPT-6 Luna", <OpenaiMark />),
  argon: model("Gemini 4 Argon", <GeminiColorMark />),
  flash: model("Gemini 3.8 Flash", <GeminiColorMark />),
};

const step = (from: AgentApp | AgentModel, text: string): AgentPreviewStep => ({ source: from.name, mark: from.mark, text });

export const defaultCategories = ["Sales", "Support", "Engineering", "Marketing", "Ops"];

export const defaultWorkspaces: AgentWorkspace[] = [
  { id: "northwind", name: "Northwind", detail: "Business · 48 seats", mark: <NorthwindMark aria-hidden="true" /> },
  { id: "northwind-sandbox", name: "Northwind sandbox", detail: "Test data", mark: <NorthwindMark aria-hidden="true" /> },
];

/** Sample catalog. Ratings and install counts are illustrative. */
export const defaultAgents: AgentTemplate[] = [
  { id: "lead-qualifier", name: "Lead qualifier", job: "Scores inbound demo requests and routes hot leads to the right rep.", category: "Sales",
    apps: [apps.hubspot, apps.slack, apps.gmail], model: models.sonnet, rating: 4.9, installs: 18200,
    preview: [step(apps.hubspot, "New demo request from Priya Shah, Lattice"), step(models.sonnet, "Scored 86: 240 seats, fits your ideal profile"), step(apps.slack, "Sent to #hot-leads and assigned to Dana Kim")] },
  { id: "meeting-prep", name: "Meeting prep", job: "Briefs the account owner 30 minutes before every customer call.", category: "Sales",
    apps: [apps.calendar, apps.hubspot, apps.notion], model: models.sol, rating: 4.8, installs: 11700,
    preview: [step(apps.calendar, "Renewal call with Ramp at 2:30 PM"), step(apps.hubspot, "Pulled 3 open deals and last 5 emails"), step(apps.notion, "Brief ready: risks, champions, asks")] },
  { id: "follow-up-writer", name: "Follow-up writer", job: "Drafts a recap with next steps as soon as each call ends.", category: "Sales",
    apps: [apps.gmail, apps.hubspot], model: models.haiku, rating: 4.7, installs: 9400,
    preview: [step(apps.hubspot, "Call with Vanta ended, notes attached"), step(models.haiku, "Found 3 next steps and 1 open question"), step(apps.gmail, "Recap drafted to Marcus Lee for review")] },
  { id: "renewal-watch", name: "Renewal watch", job: "Flags accounts with falling usage 60 days before renewal.", category: "Sales",
    apps: [apps.stripe, apps.hubspot, apps.slack], model: models.argon, rating: 4.6, installs: 5100,
    preview: [step(apps.stripe, "Brex renews Dec 24 at $86,400 a year"), step(models.argon, "Weekly active seats down 31% since Sept"), step(apps.slack, "Flagged in #renewals for Ana Ruiz")] },

  { id: "ticket-triage", name: "Ticket triage", job: "Tags, prioritizes and routes new tickets to the right queue.", category: "Support",
    apps: [apps.zendesk, apps.slack], model: models.haiku, rating: 4.9, installs: 24600,
    preview: [step(apps.zendesk, "Ticket #48213: SSO login loop after update"), step(models.haiku, "Tagged auth, priority high, queue Tier 2"), step(apps.slack, "Posted to #support-escalations")] },
  { id: "reply-drafter", name: "Reply drafter", job: "Writes first replies from your help center, ready for review.", category: "Support",
    apps: [apps.intercom, apps.notion], model: models.sonnet, rating: 4.8, installs: 16300,
    preview: [step(apps.intercom, "How do I export invoices as CSV?"), step(apps.notion, "Matched help article Billing exports"), step(models.sonnet, "Draft reply ready for your review")] },
  { id: "refund-handler", name: "Refund handler", job: "Checks the order and refunds anything under your policy limit.", category: "Support",
    apps: [apps.stripe, apps.zendesk], model: models.sol, rating: 4.7, installs: 6800,
    preview: [step(apps.zendesk, "Charged twice for the October invoice"), step(apps.stripe, "Found duplicate charge of $49.00"), step(models.sol, "Refund issued, under your $200 limit")] },
  { id: "bug-reporter", name: "Bug reporter", job: "Turns confirmed bug reports into Linear issues with repro steps.", category: "Support",
    apps: [apps.intercom, apps.linear], model: models.sonnet, rating: 4.8, installs: 8900,
    preview: [step(apps.intercom, "4 customers report blank PDF exports"), step(models.sonnet, "Wrote repro steps for Safari 19"), step(apps.linear, "Filed ENG-2417 and linked 4 chats")] },

  { id: "pr-reviewer", name: "PR reviewer", job: "Reviews every pull request and comments on risky changes.", category: "Engineering",
    apps: [apps.github, apps.slack], model: models.opus, rating: 4.9, installs: 31400,
    preview: [step(apps.github, "PR #1842 opened: Move billing to queues"), step(models.opus, "Found a missing retry on webhook failures"), step(apps.github, "Left 2 comments and requested changes")] },
  { id: "incident-responder", name: "Incident responder", job: "Summarizes error spikes and pages the on call engineer.", category: "Engineering",
    apps: [apps.sentry, apps.datadog, apps.slack], model: models.sonnet, rating: 4.8, installs: 12100,
    preview: [step(apps.sentry, "TypeError in checkout up 12x in 10 min"), step(apps.datadog, "p95 latency on api-payments at 2.4s"), step(apps.slack, "Paged Sam Ortiz with a summary")] },
  { id: "issue-groomer", name: "Issue groomer", job: "Dedupes, labels and sizes new issues every morning.", category: "Engineering",
    apps: [apps.linear, apps.github], model: models.flash, rating: 4.6, installs: 7300,
    preview: [step(apps.linear, "14 new issues since yesterday"), step(models.flash, "Merged 3 duplicates, sized the rest"), step(apps.linear, "Labeled and moved to Triage")] },
  { id: "release-notes", name: "Release notes", job: "Writes changelog entries from merged pull requests.", category: "Engineering",
    apps: [apps.github, apps.notion], model: models.luna, rating: 4.7, installs: 10200,
    preview: [step(apps.github, "Release v4.12.0 tagged with 23 PRs"), step(models.luna, "Grouped into 5 features and 9 fixes"), step(apps.notion, "Changelog draft added to Releases")] },

  { id: "blog-drafter", name: "Blog drafter", job: "Turns briefs into SEO ready drafts in your brand voice.", category: "Marketing",
    apps: [apps.notion, apps.webflow], model: models.sonnet, rating: 4.7, installs: 13500,
    preview: [step(apps.notion, "Brief: How we cut onboarding to 3 days"), step(models.sonnet, "Wrote 1,450 words with 4 sections"), step(apps.webflow, "Saved as a CMS draft, not published")] },
  { id: "campaign-reporter", name: "Campaign reporter", job: "Sends a weekly digest of spend, signups and CAC by channel.", category: "Marketing",
    apps: [apps.sheets, apps.hubspot, apps.slack], model: models.argon, rating: 4.6, installs: 6200,
    preview: [step(apps.sheets, "Read spend for Oct 20 to Oct 26"), step(apps.hubspot, "Matched 312 signups to 6 channels"), step(apps.slack, "Digest posted to #growth")] },
  { id: "launch-planner", name: "Launch planner", job: "Builds the launch checklist and chases owners until ship day.", category: "Marketing",
    apps: [apps.notion, apps.linear, apps.slack], model: models.sol, rating: 4.6, installs: 4400,
    preview: [step(apps.notion, "Launch brief: Workflows 2.0 on Nov 12"), step(apps.linear, "Created 18 tasks across 4 teams"), step(apps.slack, "Reminded 3 owners with tasks due")] },
  { id: "lead-nurture", name: "Lead nurture", job: "Writes and sends follow up sequences to new signups.", category: "Marketing",
    apps: [apps.hubspot, apps.gmail], model: models.haiku, rating: 4.7, installs: 8100,
    preview: [step(apps.hubspot, "41 trial signups this week"), step(models.haiku, "Picked a sequence by role and company size"), step(apps.gmail, "Queued 41 drafts for approval")] },

  { id: "invoice-chaser", name: "Invoice chaser", job: "Sends polite reminders for overdue invoices and logs replies.", category: "Ops",
    apps: [apps.stripe, apps.gmail, apps.sheets], model: models.haiku, rating: 4.8, installs: 9900,
    preview: [step(apps.stripe, "INV-2093 for $12,400 is 9 days overdue"), step(apps.gmail, "Reminder drafted to the billing contact"), step(apps.sheets, "Logged in AR tracker, row 214")] },
  { id: "onboarding-buddy", name: "Onboarding buddy", job: "Sets up tools and a first week plan for every new hire.", category: "Ops",
    apps: [apps.notion, apps.slack, apps.calendar], model: models.luna, rating: 4.7, installs: 7600,
    preview: [step(apps.notion, "Lena Fischer starts Monday in Design"), step(apps.calendar, "Booked 6 intro meetings in week one"), step(apps.slack, "Added to 5 channels with a welcome note")] },
  { id: "data-janitor", name: "Data janitor", job: "Finds duplicate and stale records in your database every night.", category: "Ops",
    apps: [apps.postgres, apps.slack], model: models.flash, rating: 4.5, installs: 3200,
    preview: [step(apps.postgres, "Scanned 1.2M rows in customers"), step(models.flash, "Found 318 likely duplicates"), step(apps.slack, "Review list posted to #data-quality")] },
  { id: "access-reviewer", name: "Access reviewer", job: "Audits who can reach which apps every quarter.", category: "Ops",
    apps: [apps.okta, apps.github, apps.slack], model: models.opus, rating: 4.8, installs: 5700,
    preview: [step(apps.okta, "Checked 212 users across 34 apps"), step(apps.github, "7 people who left still have access"), step(apps.slack, "Sent the Q4 review to #it-security")] },
];
