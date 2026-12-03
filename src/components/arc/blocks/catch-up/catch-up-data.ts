/** Types and the sample digest for the catch up block. Sample "now" is Monday 27 October 2026, 09:12. */

export type CatchUpSource = "slack" | "linear" | "github" | "gmail";
export type CatchUpSectionId = "needs-you" | "decisions" | "shipped" | "fyi";

export interface CatchUpPerson {
  name: string;
  /** Portrait URL. Initials show when it is left out. */
  avatar?: string;
}

export interface CatchUpItem {
  id: string;
  section: CatchUpSectionId;
  source: CatchUpSource;
  /** One sentence. It streams in a few words at a time. */
  text: string;
  /** Where it happened: a channel, issue, pull request or thread ("#launch-q4", "ENG-2814"). */
  context?: string;
  /** A short time label ("Sun 13:10", "07:48"). */
  when?: string;
  people?: CatchUpPerson[];
  /** Jump link. Opens in a new tab unless onOpen is passed. */
  href?: string;
}

export interface CatchUpRange {
  value: string;
  /** Segment label, also used in the button ("Catch up on 3 days"). */
  label: string;
  /** Start of the window, for the summary line ("Fri 24 Oct"). */
  since: string;
}

export type CatchUpCounts = Partial<Record<CatchUpSource, number>>;

export const sourceOrder: CatchUpSource[] = ["slack", "linear", "github", "gmail"];
export const sourceNames: Record<CatchUpSource, string> = { slack: "Slack", linear: "Linear", github: "GitHub", gmail: "Gmail" };
export const sourceUnits: Record<CatchUpSource, [string, string]> = {
  slack: ["message", "messages"],
  linear: ["issue", "issues"],
  github: ["PR", "PRs"],
  gmail: ["thread", "threads"],
};

export const sectionOrder: CatchUpSectionId[] = ["needs-you", "decisions", "shipped", "fyi"];
export const sectionNames: Record<CatchUpSectionId, string> = { "needs-you": "Needs you", decisions: "Decisions made", shipped: "Shipped", fyi: "FYI" };

export const demoRanges: CatchUpRange[] = [
  { value: "1d", label: "1 day", since: "Sun 26 Oct" },
  { value: "3d", label: "3 days", since: "Fri 24 Oct" },
  { value: "1w", label: "1 week", since: "Mon 20 Oct" },
];

export const demoCounts: Record<string, CatchUpCounts> = {
  "1d": { slack: 31, linear: 9, github: 6, gmail: 4 },
  "3d": { slack: 86, linear: 31, github: 18, gmail: 7 },
  "1w": { slack: 214, linear: 77, github: 46, gmail: 19 },
};

const p = (name: string, id: string): CatchUpPerson => ({ name, avatar: `/media/people/${id}.svg` });
const nathan = p("Nathan Cole", "nathan-cole"), diane = p("Diane Foster", "diane-foster"), ava = p("Ava Mitchell", "ava-mitchell");
const jasmine = p("Jasmine Brooks", "jasmine-brooks"), emma = p("Emma Collins", "emma-collins"), marcus = p("Marcus Johnson", "marcus-johnson");
const olivia = p("Olivia Bennett", "olivia-bennett"), daniel = p("Daniel Kim", "daniel-kim"), chloe = p("Chloe Nguyen", "chloe-nguyen");
const andre = p("Andre Williams", "andre-williams"), ryan = p("Ryan Sullivan", "ryan-sullivan"), tyler = p("Tyler Hayes", "tyler-hayes");
const hannah = p("Hannah Walsh", "hannah-walsh"), jordan = p("Jordan Reyes", "jordan-reyes");

/** Every sample item, with its age in hours so each range can filter the same set. */
const demoItems: (CatchUpItem & { age: number })[] = [
  { id: "eng-2814", age: 1.4, section: "needs-you", source: "linear", text: "Nathan wants a fix plan for the checkout timeout before Tuesday's release cut.", context: "ENG-2814", when: "07:48", people: [nathan] },
  { id: "pricing-copy", age: 20, section: "needs-you", source: "slack", text: "Diane needs your sign-off on the Q4 pricing page copy by noon today.", context: "#launch-q4", when: "Sun 13:10", people: [diane, ava] },
  { id: "stripe-tax", age: 94, section: "needs-you", source: "gmail", text: "Stripe needs an updated tax ID by 31 Oct to keep payouts running.", context: "Stripe billing", when: "Thu 11:05", people: [andre] },
  { id: "dark-mode", age: 41, section: "decisions", source: "slack", text: "Dark mode ships behind a flag first, and the beta waitlist is dropped.", context: "#design-system", when: "Sat 16:40", people: [jasmine, emma, marcus] },
  { id: "infra-412", age: 60, section: "decisions", source: "linear", text: "The Postgres 17 upgrade moves to November so the release keeps its date.", context: "INFRA-412", when: "Fri 21:05", people: [olivia, daniel] },
  { id: "northwind-dpa", age: 90, section: "decisions", source: "gmail", text: "Legal approved the revised Northwind DPA, so the contract goes out this week.", context: "Re: Northwind DPA", when: "Thu 15:20", people: [andre, ryan] },
  { id: "pr-1482", age: 3, section: "shipped", source: "github", text: "The new onboarding flow is merged and preview deploys are green.", context: "web #1482", when: "06:02", people: [marcus] },
  { id: "api-2-14", age: 45, section: "shipped", source: "github", text: "API v2.14 is live with rate limit headers and 38% faster search.", context: "api v2.14.0", when: "Sat 12:10", people: [daniel, chloe] },
  { id: "acme-renewal", age: 22, section: "fyi", source: "gmail", text: "Acme renewed for two years at $84k ARR, with Ryan running the kickoff.", context: "Acme renewal", when: "Sun 11:10", people: [ryan, tyler] },
  { id: "support-volume", age: 66, section: "fyi", source: "slack", text: "Support tickets are up 18% since the pricing email, mostly about seat limits.", context: "#support", when: "Fri 15:20", people: [hannah, jordan] },
];

const rangeHours: Record<string, number> = { "1d": 24, "3d": 72, "1w": 168 };

/** The sample digest for a range: items inside the window, without the age field. */
export function demoDigest(range: string): CatchUpItem[] {
  const hours = rangeHours[range] ?? 72;
  return demoItems.filter(item => item.age <= hours).map(item => {
    const { age, ...rest } = item;
    void age;
    return rest;
  });
}
