import { avatar } from "../../lib/media";

/** Sample data for the support conversation screen: Kitewing, a booking app for clinics, on Thursday 12 November 2026. */

export type SupportChannel = "chat" | "email";
export type SupportTeam = "scheduling" | "billing" | "messaging";
export type SupportStatus = "open" | "snoozed" | "closed";
export type SupportTone = "teal" | "sky" | "orchid" | "violet" | "rose" | "amber" | "green";

export interface SupportAgent { id: string; name: string; avatar: string }

export interface SupportArticle { id: string; title: string; minutes: number; collection: string }

export interface SupportAttachment { name: string; size: string }

export type SupportItem =
  | { id: string; kind: "divider"; text: string }
  | { id: string; kind: "event"; text: string; time: string }
  | { id: string; kind: "note"; author: string; text: string; time: string }
  | {
    id: string; kind: "message"; from: "customer" | "agent"; author?: string; text: string; time: string;
    /** A screenshot the customer shared, drawn in the thread. */
    image?: { name: string; size: string };
    article?: string;
    attachments?: SupportAttachment[];
    /** Delivery state of an agent message. */
    status?: "sent" | "seen" | "emailed";
  };

export interface SupportActivity { id: string; kind: "page" | "app" | "payment" | "team" | "conversation" | "clock"; text: string; when: string; group: "Today" | "Earlier" }

export interface SupportPastConversation { id: string; subject: string; date: string; summary: string }

export interface SupportCustomer {
  id: string;
  name: string;
  email: string;
  avatar: string;
  company: string;
  role: string;
  city: string;
  localTime: string;
  online: boolean;
  phone: string;
  plan: string;
  price: string;
  seats: string;
  since: string;
  browser: string;
  lastPage: string;
  tags: string[];
  note: string;
  calendar?: { name: string; synced: string };
  stripe?: { id: string; lastPayment: string };
  issue?: { key: string; title: string; state: string; owner: string };
  past: SupportPastConversation[];
  activity: SupportActivity[];
}

export interface SupportConversationRecord {
  id: string;
  number: number;
  customerId: string;
  subject: string;
  channel: SupportChannel;
  team: SupportTeam;
  status: SupportStatus;
  assignee: string | null;
  priority: boolean;
  unread: boolean;
  /** A teammate mentioned you in a note. */
  mention: boolean;
  waiting: string;
  snoozedUntil?: string;
  items: SupportItem[];
  /** What the customer says next when an agent replies on live chat, in order. */
  replies?: string[];
}

export const supportAgents: SupportAgent[] = [
  { id: "jordan", name: "Jordan Reyes", avatar: avatar("jordan-reyes") },
  { id: "hannah", name: "Hannah Walsh", avatar: avatar("hannah-walsh") },
  { id: "mateo", name: "Mateo Alvarez", avatar: avatar("mateo-alvarez") },
];

export const supportTeams: { id: SupportTeam; label: string; tone: SupportTone }[] = [
  { id: "scheduling", label: "Scheduling", tone: "sky" },
  { id: "billing", label: "Billing", tone: "violet" },
  { id: "messaging", label: "Messaging", tone: "teal" },
];

export const supportArticles: SupportArticle[] = [
  { id: "resync", title: "Resync a Google Calendar connection", minutes: 3, collection: "Calendar sync" },
  { id: "dst", title: "Clock changes and recurring appointments", minutes: 4, collection: "Calendar sync" },
  { id: "billing-email", title: "Change who receives invoices", minutes: 2, collection: "Billing" },
  { id: "export", title: "Export appointments to CSV", minutes: 2, collection: "Reports" },
  { id: "sms", title: "SMS reminder delivery by country", minutes: 5, collection: "Messaging" },
];

export const savedReplies: { id: string; title: string; text: string }[] = [
  { id: "past", title: "Past duplicates", text: "Past weeks keep their duplicates until Monday's fix ships, and it removes them for you. If the front desk needs a clean view today, it is safe to delete the copies by hand: the originals keep their reminders." },
  { id: "resync", title: "Resync steps", text: "Open Settings, then Calendar sync, choose Resync and turn on Replace existing events. It takes about a minute for a busy calendar." },
  { id: "march", title: "Next clock change", text: "Good question. The fix covers every clock change, so March 29 will sync cleanly. I'll keep an eye on your calendar that week too." },
  { id: "looking", title: "Looking into it", text: "Thanks {first}, I'm looking into this now and will get back to you within the hour." },
  { id: "close", title: "Thanks and close", text: "Glad that's sorted, {first}. I'll close this conversation, but reply any time and it reopens with me." },
];

export const supportCustomers: SupportCustomer[] = [
  {
    id: "sofia", name: "Sofia Ramirez", email: "sofia@fernandfield.pt", avatar: avatar("sofia-ramirez"), company: "Fern & Field Physio", role: "Owner",
    city: "Lisbon", localTime: "16:42", online: true, phone: "+351 912 448 106", plan: "Clinic, monthly", price: "€189 a month", seats: "4 of 5 therapists",
    since: "March 2024", browser: "Chrome 131 on macOS", lastPage: "Calendar settings", tags: ["Calendar sync", "Clock change"],
    note: "Runs two treatment rooms. Prefers chat over email, usually online in the afternoon.",
    calendar: { name: "Fern & Field front desk", synced: "13 min ago" },
    stripe: { id: "cus_R4xK2mQ8", lastPayment: "€189.00 paid Nov 1" },
    issue: { key: "KIT-2291", title: "Duplicate events after a clock change", state: "Fix ships Monday", owner: "Mateo Alvarez" },
    past: [
      { id: "p1", subject: "Add a therapist mid-month", date: "Oct 28", summary: "Added Inês Costa as the fourth therapist. Prorated €31.40 on the next invoice." },
      { id: "p2", subject: "Reminder texts in Portuguese", date: "Aug 14", summary: "Switched reminder language to Portuguese and shared the template editor." },
      { id: "p3", subject: "Move from Starter to Clinic", date: "Mar 9", summary: "Upgraded to Clinic for the second room and Google Calendar sync." },
    ],
    activity: [
      { id: "a1", kind: "page", text: "Viewed Calendar settings", when: "16:40", group: "Today" },
      { id: "a2", kind: "app", text: "Resynced Google Calendar", when: "16:29", group: "Today" },
      { id: "a3", kind: "conversation", text: "Started a conversation", when: "16:02", group: "Today" },
      { id: "a4", kind: "payment", text: "Payment of €189.00 succeeded", when: "Nov 1", group: "Earlier" },
      { id: "a5", kind: "team", text: "Added therapist Inês Costa", when: "Oct 28", group: "Earlier" },
      { id: "a6", kind: "clock", text: "Clocks went back in Lisbon", when: "Oct 25", group: "Earlier" },
      { id: "a7", kind: "payment", text: "Payment of €189.00 succeeded", when: "Oct 1", group: "Earlier" },
    ],
  },
  {
    id: "daniel", name: "Daniel Kim", email: "daniel@brightline.dental", avatar: avatar("daniel-kim"), company: "Brightline Dental", role: "Practice manager",
    city: "Toronto", localTime: "11:42", online: false, phone: "+1 416 555 0182", plan: "Clinic, annual", price: "$2,268 a year", seats: "9 of 10 dentists",
    since: "June 2023", browser: "Safari 18 on macOS", lastPage: "Billing", tags: ["Billing"], note: "Annual plan renews in June.",
    stripe: { id: "cus_P9dL0sWe", lastPayment: "$2,268.00 paid Jun 3" },
    past: [{ id: "p1", subject: "VAT number on invoices", date: "Jul 2", summary: "Added the HST number to every invoice from July." }],
    activity: [
      { id: "a1", kind: "page", text: "Viewed Billing", when: "09:10", group: "Today" },
      { id: "a2", kind: "conversation", text: "Emailed support", when: "09:12", group: "Today" },
      { id: "a3", kind: "payment", text: "Payment of $2,268.00 succeeded", when: "Jun 3", group: "Earlier" },
    ],
  },
  {
    id: "chloe", name: "Chloe Nguyen", email: "chloe@kumoyoga.au", avatar: avatar("chloe-nguyen"), company: "Kumo Yoga", role: "Studio lead",
    city: "Melbourne", localTime: "02:42", online: false, phone: "+61 3 9555 0144", plan: "Studio, monthly", price: "A$79 a month", seats: "3 of 3 teachers",
    since: "January 2025", browser: "Kitewing for iPhone", lastPage: "Reminders", tags: ["SMS"], note: "",
    past: [],
    activity: [
      { id: "a1", kind: "conversation", text: "Started a conversation", when: "16:01", group: "Today" },
      { id: "a2", kind: "page", text: "Viewed Reminders", when: "15:58", group: "Today" },
    ],
  },
  {
    id: "ryan", name: "Ryan Sullivan", email: "ryan@praiapilates.pt", avatar: avatar("ryan-sullivan"), company: "Praia Pilates", role: "Co-founder",
    city: "Porto", localTime: "16:42", online: false, phone: "+351 220 118 930", plan: "Studio, monthly", price: "€149 a month", seats: "2 of 3 teachers",
    since: "September 2025", browser: "Firefox 133 on Windows", lastPage: "Invoices", tags: ["Refund"], note: "",
    stripe: { id: "cus_S1aQ7nVb", lastPayment: "€149.00 paid twice Nov 1" },
    past: [],
    activity: [
      { id: "a1", kind: "conversation", text: "Emailed support", when: "15:38", group: "Today" },
      { id: "a2", kind: "payment", text: "Payment of €149.00 succeeded", when: "Nov 1", group: "Earlier" },
      { id: "a3", kind: "payment", text: "Payment of €149.00 succeeded", when: "Nov 1", group: "Earlier" },
    ],
  },
  {
    id: "olivia", name: "Olivia Bennett", email: "olivia@northsidecounselling.ie", avatar: avatar("olivia-bennett"), company: "Northside Counselling", role: "Clinic coordinator",
    city: "Dublin", localTime: "15:42", online: true, phone: "+353 1 555 0199", plan: "Clinic, monthly", price: "€189 a month", seats: "5 of 5 counsellors",
    since: "April 2024", browser: "Edge 131 on Windows", lastPage: "Reports", tags: [], note: "Reports to a funder every quarter.",
    past: [{ id: "p1", subject: "Session notes export", date: "Jul 8", summary: "Explained that notes stay out of exports for privacy." }],
    activity: [
      { id: "a1", kind: "page", text: "Viewed Reports", when: "16:28", group: "Today" },
      { id: "a2", kind: "conversation", text: "Started a conversation", when: "16:30", group: "Today" },
    ],
  },
  {
    id: "tyler", name: "Tyler Hayes", email: "tyler@hayesosteo.co.uk", avatar: avatar("tyler-hayes"), company: "Hayes Osteopathy", role: "Owner",
    city: "Bristol", localTime: "15:42", online: false, phone: "+44 117 555 0123", plan: "Clinic, monthly", price: "£159 a month", seats: "3 of 5 practitioners",
    since: "November 2024", browser: "Chrome 131 on Windows", lastPage: "Locations", tags: ["Upgrade"], note: "",
    past: [],
    activity: [{ id: "a1", kind: "conversation", text: "Emailed support", when: "13:05", group: "Today" }],
  },
  {
    id: "diane", name: "Diane Foster", email: "diane@ateliersante.fr", avatar: avatar("diane-foster"), company: "Atelier Santé", role: "Director",
    city: "Lyon", localTime: "17:42", online: false, phone: "+33 4 72 55 01 88", plan: "Clinic, annual", price: "€1,890 a year", seats: "6 of 8 practitioners",
    since: "February 2024", browser: "Safari 18 on iPad", lastPage: "Booking page", tags: ["Booking page"], note: "",
    past: [],
    activity: [{ id: "a1", kind: "conversation", text: "Started a conversation", when: "Nov 10", group: "Earlier" }],
  },
  {
    id: "andre", name: "Andre Williams", email: "andre@williamschiro.com", avatar: avatar("andre-williams"), company: "Williams Chiropractic", role: "Owner",
    city: "Austin", localTime: "09:42", online: false, phone: "+1 512 555 0177", plan: "Clinic, monthly", price: "$199 a month", seats: "2 of 5 chiropractors",
    since: "May 2025", browser: "Kitewing for iPhone", lastPage: "Intake forms", tags: ["Forms"], note: "",
    past: [],
    activity: [{ id: "a1", kind: "conversation", text: "Conversation closed", when: "Nov 11", group: "Earlier" }],
  },
];

export const supportConversations: SupportConversationRecord[] = [
  {
    id: "c4821", number: 4821, customerId: "sofia", subject: "Appointments show up twice in Google Calendar", channel: "chat", team: "scheduling",
    status: "open", assignee: "jordan", priority: true, unread: false, mention: true, waiting: "4m",
    items: [
      { id: "i1", kind: "divider", text: "Today" },
      { id: "i2", kind: "event", text: "Sofia started a conversation from Calendar settings", time: "16:02" },
      { id: "i3", kind: "message", from: "customer", text: "Hi! Since the clocks changed, every appointment we book in Kitewing shows up twice in Google Calendar. The front desk nearly double booked two patients this morning.", time: "16:02" },
      { id: "i4", kind: "message", from: "customer", text: "This is what we see for this week.", time: "16:03", image: { name: "front-desk-week-46.png", size: "312 KB" } },
      { id: "i5", kind: "event", text: "Assigned to you by round robin", time: "16:03" },
      { id: "i6", kind: "message", from: "agent", author: "jordan", text: "Thanks Sofia, the screenshot helps a lot. Which calendar do the appointments sync into: the shared front desk calendar, or each therapist's own?", time: "16:06", status: "seen" },
      { id: "i7", kind: "message", from: "customer", text: "The shared one, Fern & Field front desk. All four therapists write to it.", time: "16:09" },
      { id: "i8", kind: "note", author: "mateo", text: "@Jordan this is the clock change bug from Oct 25 (KIT-2291). A resync with Replace existing events fixes future weeks; the fix for past weeks ships Monday. Deleting past copies by hand is safe.", time: "16:14" },
      { id: "i9", kind: "message", from: "agent", author: "jordan", text: "That's a known issue from the clock change, and a fix is rolling out. Until then, a resync with Replace existing events cleans it up:", time: "16:18", article: "resync", status: "seen" },
      { id: "i10", kind: "event", text: "Sofia resynced Google Calendar", time: "16:29" },
      { id: "i11", kind: "message", from: "customer", text: "Done! Next week looks right now, but last week still shows every appointment twice. Do I need to delete those by hand?", time: "16:38" },
    ],
    replies: [
      "Okay, that's fine. We'll tidy up last week by hand. Will this happen again in March when the clocks go forward?",
      "Perfect, thank you Jordan. You saved our Friday.",
      "Thanks again!",
    ],
  },
  {
    id: "c4817", number: 4817, customerId: "daniel", subject: "Send invoices to our new accountant", channel: "email", team: "billing",
    status: "open", assignee: "jordan", priority: false, unread: true, mention: false, waiting: "7h",
    items: [
      { id: "i1", kind: "divider", text: "Today" },
      { id: "i2", kind: "message", from: "customer", text: "Hello, our accountant changed this month. Could invoices go to accounts@brightline.dental from December on? Please keep me in copy.\n\nThanks, Daniel", time: "09:12" },
      { id: "i3", kind: "event", text: "Assigned to you by Hannah Walsh", time: "09:40" },
    ],
  },
  {
    id: "c4815", number: 4815, customerId: "chloe", subject: "SMS reminders not reaching +61 numbers", channel: "chat", team: "messaging",
    status: "open", assignee: "jordan", priority: true, unread: true, mention: false, waiting: "26m",
    items: [
      { id: "i1", kind: "divider", text: "Today" },
      { id: "i2", kind: "message", from: "customer", text: "Reminders to clients with Australian numbers haven't gone out since yesterday. UK numbers work fine.", time: "16:01" },
      { id: "i3", kind: "message", from: "agent", author: "jordan", text: "Thanks Chloe, I'm checking with our SMS provider now.", time: "16:08", status: "seen" },
      { id: "i4", kind: "message", from: "customer", text: "Thank you. We have 23 classes booked tomorrow morning, so it would be great to know before then.", time: "16:16" },
    ],
  },
  {
    id: "c4809", number: 4809, customerId: "ryan", subject: "Charged twice for November", channel: "email", team: "billing",
    status: "open", assignee: "jordan", priority: false, unread: false, mention: false, waiting: "1h",
    items: [
      { id: "i1", kind: "divider", text: "Today" },
      { id: "i2", kind: "message", from: "customer", text: "Hi, we were charged €149 twice on November 1, invoices KW-20931 and KW-20932. Could you refund one of them?", time: "15:38", attachments: [{ name: "bank-statement-nov.pdf", size: "84 KB" }] },
    ],
  },
  {
    id: "c4806", number: 4806, customerId: "olivia", subject: "Export October appointments to CSV", channel: "chat", team: "scheduling",
    status: "open", assignee: null, priority: false, unread: true, mention: false, waiting: "12m",
    items: [
      { id: "i1", kind: "divider", text: "Today" },
      { id: "i2", kind: "message", from: "customer", text: "Hi, is there a way to export all of October's appointments to a spreadsheet? Our funder report is due Friday.", time: "16:30" },
    ],
    replies: ["Found it, the CSV is downloading now. Thanks!", "Have a good evening."],
  },
  {
    id: "c4802", number: 4802, customerId: "tyler", subject: "Add a second clinic location", channel: "email", team: "scheduling",
    status: "open", assignee: "hannah", priority: false, unread: false, mention: true, waiting: "3h",
    items: [
      { id: "i1", kind: "divider", text: "Today" },
      { id: "i2", kind: "message", from: "customer", text: "We're opening a second room in Clifton in January. Can we run both locations from one Kitewing account, with separate booking pages?", time: "13:05" },
      { id: "i3", kind: "note", author: "hannah", text: "@Jordan does the Clinic plan cover a second location, or is that the Group plan now?", time: "13:22" },
    ],
  },
  {
    id: "c4798", number: 4798, customerId: "diane", subject: "Booking page shows the wrong time zone", channel: "chat", team: "scheduling",
    status: "snoozed", assignee: "jordan", priority: false, unread: false, mention: false, waiting: "2d", snoozedUntil: "Monday at 9:00",
    items: [
      { id: "i1", kind: "divider", text: "Tuesday, Nov 10" },
      { id: "i2", kind: "message", from: "customer", text: "Our booking page shows London time for some visitors. We're in Lyon.", time: "10:14" },
      { id: "i3", kind: "message", from: "agent", author: "jordan", text: "The page follows each visitor's device. I've set a fixed clinic time zone for you; could you check it again on Monday?", time: "10:31", status: "seen" },
      { id: "i4", kind: "event", text: "Snoozed until Monday at 9:00", time: "10:32" },
    ],
  },
  {
    id: "c4790", number: 4790, customerId: "andre", subject: "Intake form uploads failing on iPhone", channel: "email", team: "messaging",
    status: "closed", assignee: "jordan", priority: false, unread: false, mention: false, waiting: "1d",
    items: [
      { id: "i1", kind: "divider", text: "Yesterday" },
      { id: "i2", kind: "message", from: "customer", text: "Patients can't upload insurance cards from iPhone on the intake form.", time: "08:50" },
      { id: "i3", kind: "message", from: "agent", author: "jordan", text: "Fixed in today's release: photos in the HEIC format now convert on upload. Thanks for flagging it!", time: "14:05", status: "emailed" },
      { id: "i4", kind: "event", text: "Closed by you", time: "14:06" },
    ],
  },
];
