import { avatar } from "../../lib/media";

/** Sample data for the inbox triage screen: a support desk for Fieldnote, a research notes app, on Thursday Nov 12 2026. */

export type TriageChannel = "email" | "chat" | "x" | "github";
export type TriageStatus = "open" | "snoozed" | "resolved";
export type TriagePriority = "urgent" | "high" | "normal" | "low";
export type TriageTone = "teal" | "sky" | "orchid" | "violet" | "rose" | "amber" | "green";

export interface TriageAgent {
  id: string;
  name: string;
  role: string;
  avatar: string;
  /** Set while the teammate is away, such as "Back at 2 PM". The team list in the sidebar shows it instead of their load. */
  away?: string;
}
export interface TriageTag { id: string; label: string; tone: TriageTone }

export interface TriageCustomer {
  id: string;
  name: string;
  email: string;
  avatar: string;
  company: string;
  plan: string;
  seats: number;
  /** Monthly recurring revenue in dollars. */
  mrr: number;
  since: string;
  location: string;
  localTime: string;
  lastInvoice: string;
  nextInvoice: string;
  /** A duplicate charge the agent can refund from the panel, in dollars. */
  duplicateCharge?: number;
  /** Older conversations shown in the panel as plain history. */
  history?: { subject: string; date: string }[];
}

export interface TriageMessage {
  id: string;
  kind: "customer" | "agent" | "note" | "event";
  /** An agent id for agent replies and notes. Customer messages use the conversation's customer. */
  author?: string;
  body: string;
  time: string;
}

export interface TriageIssue { repo: string; number: number; title: string; state: "open" | "closed" }

export interface TriageConversation {
  id: string;
  customer: string;
  subject: string;
  channel: TriageChannel;
  status: TriageStatus;
  priority: TriagePriority;
  tags: string[];
  /** Agent id, or null when unassigned. */
  assignee: string | null;
  unread: boolean;
  /** Minutes since the last customer message, for sorting. */
  age: number;
  /** Short time label for the list, such as "4m" or "Nov 10". */
  time: string;
  /** Minutes until the first reply breaches its target; negative when overdue. Undefined once replied. */
  sla?: number;
  snoozedUntil?: string;
  resolvedAt?: string;
  refunded?: boolean;
  issue?: TriageIssue;
  messages: TriageMessage[];
}

export const triageAgents: TriageAgent[] = [
  { id: "hannah", name: "Hannah Walsh", role: "Support lead", avatar: avatar("hannah-walsh") },
  { id: "jordan", name: "Jordan Reyes", role: "Support specialist", avatar: avatar("jordan-reyes") },
  { id: "mateo", name: "Mateo Alvarez", role: "Support engineer", avatar: avatar("mateo-alvarez") },
  { id: "sofia", name: "Sofia Ramirez", role: "Billing operations", avatar: avatar("sofia-ramirez"), away: "Back at 2 PM" },
];

export const triageTags: TriageTag[] = [
  { id: "bug", label: "Bug", tone: "rose" },
  { id: "billing", label: "Billing", tone: "amber" },
  { id: "feature", label: "Feature request", tone: "violet" },
  { id: "onboarding", label: "Onboarding", tone: "teal" },
  { id: "account", label: "Account", tone: "sky" },
];

export const triageCustomers: TriageCustomer[] = [
  { id: "emma", name: "Emma Collins", email: "emma@brightwave.studio", avatar: avatar("emma-collins"), company: "Brightwave Studio", plan: "Team, annual", seats: 34, mrr: 1240, since: "Mar 2024", location: "Lisbon", localTime: "4:42 PM", lastInvoice: "$14,880.00 paid Mar 1", nextInvoice: "Mar 1, 2027",
    history: [{ subject: "Bulk move notes between projects", date: "Sep 18" }, { subject: "Invoice with VAT number", date: "Mar 4" }] },
  { id: "marcus", name: "Marcus Johnson", email: "marcus.j@kestrelhealth.com", avatar: avatar("marcus-johnson"), company: "Kestrel Health", plan: "Business, monthly", seats: 40, mrr: 480, since: "Jan 2025", location: "Chicago", localTime: "10:42 AM", lastInvoice: "$480.00 paid Nov 1 (twice)", nextInvoice: "Dec 1", duplicateCharge: 480,
    history: [{ subject: "HIPAA agreement for the Business plan", date: "Jan 9" }] },
  { id: "olivia", name: "Olivia Bennett", email: "olivia@arclight.io", avatar: avatar("olivia-bennett"), company: "Arclight", plan: "Enterprise", seats: 220, mrr: 6600, since: "Jun 2023", location: "Toronto", localTime: "11:42 AM", lastInvoice: "$19,800.00 paid Oct 1", nextInvoice: "Jan 1, 2027",
    history: [{ subject: "Okta app catalog listing", date: "Aug 2" }, { subject: "Audit log export to S3", date: "May 27" }] },
  { id: "ryan", name: "Ryan Sullivan", email: "ryan@northpeak.co", avatar: avatar("ryan-sullivan"), company: "Northpeak", plan: "Team, monthly", seats: 18, mrr: 270, since: "Aug 2025", location: "Denver", localTime: "9:42 AM", lastInvoice: "$270.00 paid Nov 3", nextInvoice: "Dec 3" },
  { id: "chloe", name: "Chloe Nguyen", email: "chloe@tessellate.design", avatar: avatar("chloe-nguyen"), company: "Tessellate", plan: "Solo, annual", seats: 1, mrr: 12, since: "Feb 2026", location: "Melbourne", localTime: "3:42 AM", lastInvoice: "$144.00 paid Feb 14", nextInvoice: "Feb 14, 2027" },
  { id: "ava", name: "Ava Mitchell", email: "ava@marlowco.com", avatar: avatar("ava-mitchell"), company: "Marlow & Co", plan: "Team, annual", seats: 26, mrr: 390, since: "Nov 2024", location: "London", localTime: "4:42 PM", lastInvoice: "$4,680.00 paid Nov 2", nextInvoice: "Nov 2, 2027" },
  { id: "daniel", name: "Daniel Kim", email: "daniel@quantalabs.dev", avatar: avatar("daniel-kim"), company: "Quanta Labs", plan: "Business, annual", seats: 64, mrr: 1520, since: "Apr 2024", location: "Seoul", localTime: "1:42 AM", lastInvoice: "$18,240.00 paid Apr 1", nextInvoice: "Apr 1, 2027" },
  { id: "tyler", name: "Tyler Hayes", email: "tyler@halcyon.org", avatar: avatar("tyler-hayes"), company: "Halcyon Research", plan: "Business trial", seats: 12, mrr: 0, since: "Nov 2026", location: "Boston", localTime: "11:42 AM", lastInvoice: "Trial ends Nov 26", nextInvoice: "Nov 26" },
  { id: "andre", name: "Andre Williams", email: "andre.w@ledgerline.com", avatar: avatar("andre-williams"), company: "Ledgerline", plan: "Team, monthly", seats: 22, mrr: 330, since: "Jul 2025", location: "Atlanta", localTime: "11:42 AM", lastInvoice: "$330.00 paid Nov 7", nextInvoice: "Dec 7" },
  { id: "nathan", name: "Nathan Cole", email: "nathan@brightpath.edu", avatar: avatar("nathan-cole"), company: "Brightpath University", plan: "Education", seats: 140, mrr: 700, since: "Sep 2025", location: "Edinburgh", localTime: "4:42 PM", lastInvoice: "$8,400.00 paid Sep 1", nextInvoice: "Sep 1, 2027" },
  { id: "diane", name: "Diane Foster", email: "diane@orbitalfreight.com", avatar: avatar("diane-foster"), company: "Orbital Freight", plan: "Business, annual", seats: 40, mrr: 950, since: "Oct 2026", location: "Rotterdam", localTime: "5:42 PM", lastInvoice: "$11,400.00 paid Oct 28", nextInvoice: "Oct 28, 2027" },
  { id: "jasmine", name: "Jasmine Brooks", email: "jasmine@pinecrest.fm", avatar: avatar("jasmine-brooks"), company: "Pinecrest Audio", plan: "Team, monthly", seats: 8, mrr: 120, since: "May 2025", location: "Austin", localTime: "10:42 AM", lastInvoice: "$120.00 paid Nov 5", nextInvoice: "Dec 5" },
];

export const triageConversations: TriageConversation[] = [
  {
    id: "4821", customer: "emma", subject: "CSV export times out on large projects", channel: "email", status: "open", priority: "urgent", tags: ["bug"], assignee: "hannah", unread: true, age: 4, time: "4m", sla: 14,
    issue: { repo: "fieldnote/app", number: 2318, title: "Export job exceeds 30s on projects over 50k rows", state: "open" },
    messages: [
      { id: "m1", kind: "customer", time: "9:14 AM", body: "Hi team, exporting our interview repository to CSV has failed three times this morning. The progress bar reaches about 80% and then the page shows \"Something went wrong\". The project has roughly 62,000 highlights.\n\nWe present findings to our client at 3 PM today, so anything that gets us a file before then would be a huge help." },
      { id: "m2", kind: "event", time: "9:16 AM", body: "Assigned to Hannah Walsh" },
      { id: "m3", kind: "note", author: "jordan", time: "9:31 AM", body: "Reproduced on a 60k row copy. The export worker hits the 30 second limit. Linked fieldnote/app#2318, Mateo says a fix ships Monday." },
      { id: "m4", kind: "customer", time: "11:38 AM", body: "Quick follow up: is there a way to split the export by tag in the meantime? Even two smaller files would work." },
    ],
  },
  {
    id: "4819", customer: "marcus", subject: "Charged twice for November", channel: "email", status: "open", priority: "high", tags: ["billing"], assignee: null, unread: true, age: 12, time: "12m", sla: 42,
    messages: [
      { id: "m1", kind: "customer", time: "11:30 AM", body: "Hello, our card statement shows two charges of $480.00 from Fieldnote on November 1. We only have one workspace. Could you refund the duplicate? Our finance team closes the month on Friday." },
    ],
  },
  {
    id: "4818", customer: "olivia", subject: "SAML login loops back to the sign in page", channel: "chat", status: "open", priority: "high", tags: ["bug", "account"], assignee: "jordan", unread: false, age: 26, time: "26m", sla: -6,
    messages: [
      { id: "m1", kind: "customer", time: "11:16 AM", body: "Since this morning, people who sign in through Okta land back on the sign in page. Password sign in still works for admins." },
      { id: "m2", kind: "agent", author: "jordan", time: "11:19 AM", body: "Thanks Olivia, I'm checking your SSO configuration now. Did anyone rotate the Okta signing certificate recently?" },
      { id: "m3", kind: "customer", time: "11:21 AM", body: "Possibly, our IT team did maintenance last night. I'll ask them." },
    ],
  },
  {
    id: "4816", customer: "ryan", subject: "Adding 12 seats mid-cycle", channel: "email", status: "open", priority: "normal", tags: ["billing"], assignee: "hannah", unread: false, age: 48, time: "48m",
    messages: [
      { id: "m1", kind: "customer", time: "10:54 AM", body: "We're bringing on a new research pod next week. If we add 12 seats now, do we pay for the full month or only the remaining days?" },
      { id: "m2", kind: "agent", author: "hannah", time: "11:02 AM", body: "Hi Ryan, new seats are prorated to the day, so you'd pay for 21 days on the December 3 invoice. Want me to add them for you?" },
      { id: "m3", kind: "customer", time: "11:20 AM", body: "Perfect, yes please. Add them from Monday the 16th if that's possible." },
    ],
  },
  {
    id: "4815", customer: "chloe", subject: "iOS app keeps signing me out", channel: "x", status: "open", priority: "normal", tags: ["bug"], assignee: null, unread: true, age: 64, time: "1h", sla: 26,
    messages: [
      { id: "m1", kind: "customer", time: "10:38 AM", body: "@fieldnote the iOS app signs me out every time I switch apps. On 4.12, iPhone 16. Lost a half written note twice today." },
    ],
  },
  {
    id: "4812", customer: "ava", subject: "Shared tag libraries across projects", channel: "chat", status: "open", priority: "low", tags: ["feature"], assignee: "mateo", unread: false, age: 95, time: "2h",
    messages: [
      { id: "m1", kind: "customer", time: "10:07 AM", body: "Is there a way to reuse one tag set across all our projects? We recreate the same 40 tags for every new study." },
      { id: "m2", kind: "agent", author: "mateo", time: "10:15 AM", body: "Not yet, but tag libraries are on the roadmap for early next year. I've added Marlow & Co to the request so you hear first." },
    ],
  },
  {
    id: "4810", customer: "daniel", subject: "Webhook signature mismatch after key rotation", channel: "github", status: "open", priority: "high", tags: ["bug"], assignee: "hannah", unread: false, age: 130, time: "2h", sla: 58,
    messages: [
      { id: "m1", kind: "customer", time: "9:32 AM", body: "After rotating our signing secret, every webhook fails verification with the new key. The old key still validates. Opened from fieldnote/sdk discussions." },
      { id: "m2", kind: "note", author: "hannah", time: "9:50 AM", body: "Likely the 24 hour overlap window. Asked Mateo to confirm both keys sign during rotation." },
    ],
  },
  {
    id: "4809", customer: "tyler", subject: "Onboarding call for our research team", channel: "email", status: "open", priority: "normal", tags: ["onboarding"], assignee: null, unread: false, age: 190, time: "3h", sla: 110,
    messages: [
      { id: "m1", kind: "customer", time: "8:32 AM", body: "We started a Business trial on Monday with 12 researchers. Could someone walk us through tagging and synthesis boards next week? Tuesday or Wednesday afternoon works." },
    ],
  },
  {
    id: "4807", customer: "andre", subject: "W-9 and updated invoice address", channel: "email", status: "open", priority: "low", tags: ["billing"], assignee: "sofia", unread: false, age: 260, time: "4h",
    messages: [
      { id: "m1", kind: "customer", time: "7:22 AM", body: "Our accounts payable team needs a current W-9, and invoices should go to 1200 Peachtree St NE, Suite 400 from December." },
      { id: "m2", kind: "agent", author: "sofia", time: "8:05 AM", body: "Hi Andre, the W-9 is attached and the billing address is updated for the December 7 invoice." },
    ],
  },
  {
    id: "4806", customer: "nathan", subject: "Search misses text inside PDFs", channel: "chat", status: "open", priority: "normal", tags: ["bug"], assignee: "jordan", unread: true, age: 330, time: "5h", sla: 85,
    messages: [
      { id: "m1", kind: "customer", time: "6:12 AM", body: "Searching for a phrase I can see in an uploaded PDF returns nothing. Scanned and exported PDFs both seem affected." },
    ],
  },
  {
    id: "4803", customer: "diane", subject: "Moving 40 people over from Notion", channel: "email", status: "open", priority: "normal", tags: ["onboarding"], assignee: "hannah", unread: false, age: 1260, time: "Yesterday",
    messages: [
      { id: "m1", kind: "customer", time: "Yesterday, 2:40 PM", body: "We're consolidating on Fieldnote. What's the best way to import about 1,800 pages from Notion and keep the links between them?" },
      { id: "m2", kind: "agent", author: "hannah", time: "Yesterday, 3:12 PM", body: "Great to have you, Diane. The Notion importer keeps page links and databases. Start with one teamspace so you can check the result before moving everything." },
    ],
  },
  {
    id: "4801", customer: "jasmine", subject: "Love the new highlights view", channel: "x", status: "open", priority: "low", tags: ["feature"], assignee: null, unread: false, age: 1500, time: "Yesterday",
    messages: [
      { id: "m1", kind: "customer", time: "Yesterday, 10:42 AM", body: "@fieldnote the new highlights view is so good. Any chance of a keyboard shortcut to jump between speakers?" },
    ],
  },
  {
    id: "4795", customer: "ryan", subject: "Quote for the annual plan", channel: "email", status: "snoozed", priority: "normal", tags: ["billing"], assignee: "sofia", unread: false, age: 2900, time: "Nov 10", snoozedUntil: "Mon, Nov 16",
    messages: [
      { id: "m1", kind: "customer", time: "Nov 10, 3:12 PM", body: "Could you send a quote for moving to annual billing with 30 seats? We'll review it with finance next week." },
      { id: "m2", kind: "agent", author: "sofia", time: "Nov 10, 4:01 PM", body: "Here's the quote for 30 seats on annual billing, valid until November 30. I'll check back on Monday." },
    ],
  },
  {
    id: "4790", customer: "olivia", subject: "SCIM provisioning beta", channel: "email", status: "snoozed", priority: "normal", tags: ["account"], assignee: "mateo", unread: false, age: 4300, time: "Nov 9", snoozedUntil: "Wed, Nov 18",
    messages: [
      { id: "m1", kind: "customer", time: "Nov 9, 1:20 PM", body: "We'd like to join the SCIM beta so Okta can deprovision leavers automatically." },
      { id: "m2", kind: "agent", author: "mateo", time: "Nov 9, 2:02 PM", body: "You're on the list for the next beta cohort starting November 18. I'll follow up then." },
    ],
  },
  {
    id: "4785", customer: "ava", subject: "Reset two-factor for a teammate", channel: "chat", status: "resolved", priority: "normal", tags: ["account"], assignee: "jordan", unread: false, age: 1700, time: "Yesterday", resolvedAt: "Yesterday",
    messages: [
      { id: "m1", kind: "customer", time: "Yesterday, 9:02 AM", body: "One of our researchers lost her phone. Can you reset two-factor on her account?" },
      { id: "m2", kind: "agent", author: "jordan", time: "Yesterday, 9:10 AM", body: "Done. She'll be asked to set up two-factor again on her next sign in." },
    ],
  },
  {
    id: "4780", customer: "daniel", subject: "API rate limits for bulk import", channel: "github", status: "resolved", priority: "low", tags: ["feature"], assignee: "mateo", unread: false, age: 3400, time: "Nov 10", resolvedAt: "Nov 10",
    messages: [
      { id: "m1", kind: "customer", time: "Nov 10, 8:40 AM", body: "We hit 429s importing 20k notes through the API. Is there a bulk endpoint?" },
      { id: "m2", kind: "agent", author: "mateo", time: "Nov 10, 9:22 AM", body: "Use POST /v2/notes/batch with up to 500 notes per request. It has its own limit of 60 requests a minute." },
    ],
  },
];

export const triageMacros = [
  { id: "looking", label: "Looking into it", body: (name: string) => `Hi ${name}, thanks for the detail. I'm looking into this now and will update you within the hour.` },
  { id: "escalated", label: "Escalated to engineering", body: (name: string) => `Hi ${name}, I've reproduced this and passed it to our engineering team with your example. I'll update you as soon as a fix is scheduled.` },
  { id: "refund", label: "Refund issued", body: (name: string) => `Hi ${name}, I've refunded the duplicate charge. It should appear on your statement within 5 to 10 business days.` },
  { id: "seats", label: "Seats updated", body: (name: string) => `Hi ${name}, the new seats are live. You'll see the prorated amount on your next invoice.` },
];

export const snoozeOptions = [
  { id: "later", label: "Later today", detail: "5:00 PM" },
  { id: "tomorrow", label: "Tomorrow", detail: "Fri 9:00 AM" },
  { id: "monday", label: "Next week", detail: "Mon, Nov 16" },
  { id: "reply", label: "Until they reply", detail: "Any time" },
];
