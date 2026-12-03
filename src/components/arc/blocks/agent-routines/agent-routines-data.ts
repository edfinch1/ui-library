/**
 * Types, schedule helpers, the simulated sentence parser and sample data for Agent routines.
 * Times are wall-clock values built with local Date constructors, so the server and the browser render the same text.
 */

export type RoutineFrequency = "hourly" | "daily" | "weekdays" | "weekly";

export interface RoutineSchedule {
  frequency: RoutineFrequency;
  /** 24 hour "HH:MM". Hourly routines use only the minutes. */
  time: string;
  /** Weekly routines only: 0 is Sunday, 6 is Saturday. */
  day?: number;
}

export type ConnectorId = "linear" | "slack" | "github" | "sentry" | "google-calendar" | "notion";
export type RoutineModelId = "claude-opus-5-5" | "claude-sonnet-5-5" | "claude-haiku-5-5" | "gpt-6-luna" | "gemini-3-8-flash";
export type RunStatus = "success" | "failed" | "skipped";

export interface RoutineRun {
  id: string;
  status: RunStatus;
  /** When the run started: a timestamp, a Date or a date string. */
  at: number | string | Date;
  durationMs?: number;
  /** One line, shown in the row and the run tooltip. */
  summary: string;
}

export interface Routine {
  id: string;
  name: string;
  /** The instruction prompt the agent runs with. */
  instruction: string;
  schedule: RoutineSchedule;
  /** Connectors the agent reads from. */
  sources: ConnectorId[];
  /** Where the result is posted: a Slack channel such as "#eng", or "Direct message". */
  destination: string;
  model: RoutineModelId;
  enabled: boolean;
  /** Past runs, oldest first. The strip shows the last 14. */
  history: RoutineRun[];
  /**
   * The latest run's output as short plain text. The first line is the title, lines starting with "- " are list items,
   * other lines are paragraphs. Issue keys (ENG-2141), pull requests (#1842) and channels (#eng) are set apart.
   */
  report?: string;
  /** Step labels shown while a run is in progress. */
  steps?: string[];
  /** Which categorical series color (1 to 4) marks this routine's runs in progress. Defaults to one derived from the id. */
  accent?: 1 | 2 | 3 | 4;
}

/** The routine's series color index: its own, or a stable one derived from the id. */
export function accentOf(routine: Pick<Routine, "id" | "accent">): 1 | 2 | 3 | 4 {
  if (routine.accent) return routine.accent;
  let hash = 0;
  for (const char of routine.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return ((hash % 4) + 1) as 1 | 2 | 3 | 4;
}

export interface RoutineRunResult {
  run: RoutineRun;
  report?: string;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Catalog: connectors and models
 * ------------------------------------------------------------------------------------------------------------- */

export const connectors: Record<ConnectorId, { name: string }> = {
  linear: { name: "Linear" },
  slack: { name: "Slack" },
  github: { name: "GitHub" },
  sentry: { name: "Sentry" },
  "google-calendar": { name: "Google Calendar" },
  notion: { name: "Notion" },
};
export const connectorOrder: ConnectorId[] = ["linear", "github", "sentry", "google-calendar", "notion", "slack"];

export const models: Record<RoutineModelId, { name: string; short: string; provider: "anthropic" | "openai" | "google" }> = {
  "claude-opus-5-5": { name: "Claude Opus 5.5", short: "Opus 5.5", provider: "anthropic" },
  "claude-sonnet-5-5": { name: "Claude Sonnet 5.5", short: "Sonnet 5.5", provider: "anthropic" },
  "claude-haiku-5-5": { name: "Claude Haiku 5.5", short: "Haiku 5.5", provider: "anthropic" },
  "gpt-6-luna": { name: "GPT-6 Luna", short: "GPT-6 Luna", provider: "openai" },
  "gemini-3-8-flash": { name: "Gemini 3.8 Flash", short: "Gemini 3.8 Flash", provider: "google" },
};
export const modelOrder: RoutineModelId[] = ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5", "gpt-6-luna", "gemini-3-8-flash"];

export const destinationOptions = ["#triage", "#eng", "#incidents", "#product", "#releases", "Direct message"];

/* ---------------------------------------------------------------------------------------------------------------
 * Schedule helpers
 * ------------------------------------------------------------------------------------------------------------- */

const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const dayShort = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const monthShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const weekDays = dayNames.map((name, index) => ({ value: String(index), label: name }));

export function splitTime(time: string) {
  const [h = "9", m = "0"] = time.split(":");
  const hours = Math.min(23, Math.max(0, Number.parseInt(h, 10) || 0));
  const minutes = Math.min(59, Math.max(0, Number.parseInt(m, 10) || 0));
  return { hours, minutes };
}
const pad = (value: number) => String(value).padStart(2, "0");
export const clockText = (hours: number, minutes: number) => `${hours}:${pad(minutes)}`;
export const timeValue = (hours: number, minutes: number) => `${pad(hours)}:${pad(minutes)}`;

/** The schedule in plain words: "Weekdays at 9:00", "Fridays at 16:00", "Every hour at :30". */
export function describeSchedule(schedule: RoutineSchedule) {
  const { hours, minutes } = splitTime(schedule.time);
  switch (schedule.frequency) {
    case "hourly": return `Every hour at :${pad(minutes)}`;
    case "daily": return `Daily at ${clockText(hours, minutes)}`;
    case "weekdays": return `Weekdays at ${clockText(hours, minutes)}`;
    case "weekly": return `${dayNames[schedule.day ?? 1]}s at ${clockText(hours, minutes)}`;
  }
}

export function cronFor(schedule: RoutineSchedule) {
  const { hours, minutes } = splitTime(schedule.time);
  switch (schedule.frequency) {
    case "hourly": return `${minutes} * * * *`;
    case "daily": return `${minutes} ${hours} * * *`;
    case "weekdays": return `${minutes} ${hours} * * 1-5`;
    case "weekly": return `${minutes} ${hours} * * ${schedule.day ?? 1}`;
  }
}

function matches(schedule: RoutineSchedule, date: Date) {
  const day = date.getDay();
  if (schedule.frequency === "weekdays") return day >= 1 && day <= 5;
  if (schedule.frequency === "weekly") return day === (schedule.day ?? 1);
  return true;
}

/** The first scheduled time strictly after `from`. */
export function nextRunAfter(schedule: RoutineSchedule, from: number) {
  const { hours, minutes } = splitTime(schedule.time);
  const start = new Date(from);
  if (schedule.frequency === "hourly") {
    const next = new Date(start.getFullYear(), start.getMonth(), start.getDate(), start.getHours(), minutes, 0, 0);
    if (next.getTime() <= from) next.setHours(next.getHours() + 1);
    return next.getTime();
  }
  for (let offset = 0; offset < 9; offset += 1) {
    const candidate = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset, hours, minutes, 0, 0);
    if (candidate.getTime() > from && matches(schedule, candidate)) return candidate.getTime();
  }
  return from + 86_400_000;
}

/** The last scheduled time at or before `from`. Used to lay out sample history. */
function previousRun(schedule: RoutineSchedule, from: number) {
  const { hours, minutes } = splitTime(schedule.time);
  const start = new Date(from);
  if (schedule.frequency === "hourly") {
    const previous = new Date(start.getFullYear(), start.getMonth(), start.getDate(), start.getHours(), minutes, 0, 0);
    if (previous.getTime() > from) previous.setHours(previous.getHours() - 1);
    return previous.getTime();
  }
  for (let offset = 0; offset < 9; offset += 1) {
    const candidate = new Date(start.getFullYear(), start.getMonth(), start.getDate() - offset, hours, minutes, 0, 0);
    if (candidate.getTime() <= from && matches(schedule, candidate)) return candidate.getTime();
  }
  return from - 86_400_000;
}

/** "Next run in 2 h 14 min", "14 min 05 s", "42 s". */
export function countdownText(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  if (minutes > 0) return `${minutes} min ${pad(seconds)} s`;
  return `${seconds} s`;
}

export const toTime = (value: number | string | Date) => value instanceof Date ? value.getTime() : typeof value === "number" ? value : new Date(value).getTime();

/** "Today 9:00", "Yesterday 16:00", "Fri 16 Oct, 16:00". */
export function runTimeText(at: number | string | Date, now: number) {
  const date = new Date(toTime(at));
  const today = new Date(now);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const time = clockText(date.getHours(), date.getMinutes());
  if (date.getTime() >= startOfToday) return `Today ${time}`;
  if (date.getTime() >= startOfToday - 86_400_000) return `Yesterday ${time}`;
  return `${dayShort[date.getDay()]} ${date.getDate()} ${monthShort[date.getMonth()]}, ${time}`;
}

export function durationText(ms?: number) {
  if (ms == null) return "";
  const seconds = Math.max(1, Math.round(ms / 1000));
  return seconds >= 60 ? `${Math.floor(seconds / 60)} min ${pad(seconds % 60)} s` : `${seconds} s`;
}

export const statusLabel: Record<RunStatus, string> = { success: "Succeeded", failed: "Failed", skipped: "Skipped" };

/* ---------------------------------------------------------------------------------------------------------------
 * Simulated sentence parsing. A product would send the sentence to a model; here a few patterns read it locally.
 * ------------------------------------------------------------------------------------------------------------- */

export interface ParsedRoutine {
  name: string;
  schedule: RoutineSchedule;
  sources: ConnectorId[];
  destination: string;
  /** The words each field was read from, or null when the field fell back to a default. */
  found: { name: string | null; schedule: string | null; sources: string | null; destination: string | null };
}

const sourceWords: [ConnectorId, RegExp][] = [
  ["github", /\b(github|pull requests?|prs?|commits?|repos?|releases?|merged)\b/i],
  ["linear", /\b(linear|issues?|tickets?|backlog|bugs?|sprint|cycle)\b/i],
  ["sentry", /\b(sentry|errors?|crash(?:es)?|exceptions?|incidents?|spikes?)\b/i],
  ["google-calendar", /\b(calendar|meetings?|events?|agenda|schedule for the day)\b/i],
  ["notion", /\b(notion|docs?|wiki|notes|specs?)\b/i],
];

const dayPattern = /\b(?:every|each|on)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/i;

function readTime(sentence: string): { hours: number; minutes: number; words: string } | null {
  const clock = sentence.match(/\b(?:at\s+)?(\d{1,2})[:.](\d{2})\s*(am|pm)?\b/i);
  if (clock) {
    let hours = Number(clock[1]);
    const meridiem = clock[3]?.toLowerCase();
    if (meridiem === "pm" && hours < 12) hours += 12;
    if (meridiem === "am" && hours === 12) hours = 0;
    if (hours <= 23) return { hours, minutes: Math.min(59, Number(clock[2])), words: clock[0].trim() };
  }
  const short = sentence.match(/\b(?:at\s+)?(\d{1,2})\s*(am|pm)\b/i);
  if (short) {
    let hours = Number(short[1]) % 12;
    if (short[2].toLowerCase() === "pm") hours += 12;
    return { hours, minutes: 0, words: short[0].trim() };
  }
  const word = sentence.match(/\b(noon|midnight|morning|evening|end of (?:the )?day)\b/i);
  if (word) {
    const key = word[1].toLowerCase();
    const hours = key === "noon" ? 12 : key === "midnight" ? 0 : key === "morning" ? 9 : key === "evening" ? 18 : 17;
    return { hours, minutes: 0, words: word[0] };
  }
  return null;
}

function nameFrom(sentence: string) {
  const action = sentence
    .replace(/^[^,]*\b(every|each|daily|hourly|weekdays?|on \w+days?)\b[^,]*,\s*/i, "")
    .replace(/\b(every|each)\s+(hour|day|morning|evening|weekday|workday|week|sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/gi, "")
    .replace(/\b(hourly|daily|nightly|on weekdays)\b/gi, "")
    .replace(/\bat\s+(\d{1,2}([:.]\d{2})?\s*(am|pm)?|noon|midnight)\b/gi, "")
    .replace(/\b(to|in|into|on)\s+(#[\w-]+|slack|a dm|my dms?)\b.*$/i, "")
    .replace(/\s*(and )?(post|send|share|drop)\s*(it|them|that)?\s*$/i, "")
    .replace(/[,.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const words = action.split(" ").filter(Boolean).slice(0, 5);
  if (!words.length) return null;
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function parseRoutineSentence(sentence: string): ParsedRoutine {
  const text = sentence.trim();
  const time = readTime(text);
  const day = text.match(dayPattern);
  let schedule: RoutineSchedule = { frequency: "weekdays", time: "09:00" };
  let scheduleWords: string | null = null;
  if (/\b(hourly|every hour|each hour)\b/i.test(text)) {
    const minute = text.match(/\b(?:at\s+)?:(\d{2})\b|\b(\d{1,2}) (?:minutes )?past\b/i);
    const minutes = minute ? Math.min(59, Number(minute[1] ?? minute[2])) : 0;
    schedule = { frequency: "hourly", time: timeValue(0, minutes) };
    scheduleWords = text.match(/\b(hourly|every hour|each hour)\b/i)?.[0] ?? null;
  } else if (/\b(weekdays?|every workday|workdays|monday to friday|mon-fri)\b/i.test(text)) {
    schedule = { frequency: "weekdays", time: time ? timeValue(time.hours, time.minutes) : "09:00" };
    scheduleWords = text.match(/\b(every weekday|weekdays?|every workday|workdays|monday to friday|mon-fri)\b/i)?.[0] ?? null;
  } else if (day) {
    schedule = { frequency: "weekly", day: dayNames.findIndex(name => name.toLowerCase() === day[1].toLowerCase()), time: time ? timeValue(time.hours, time.minutes) : "09:00" };
    scheduleWords = day[0].trim();
  } else if (/\b(daily|every day|each day|every morning|every evening|nightly|each morning)\b/i.test(text)) {
    schedule = { frequency: "daily", time: time ? timeValue(time.hours, time.minutes) : "09:00" };
    scheduleWords = text.match(/\b(daily|every day|each day|every morning|every evening|nightly|each morning)\b/i)?.[0] ?? null;
  } else if (/\b(every week|weekly)\b/i.test(text)) {
    schedule = { frequency: "weekly", day: 1, time: time ? timeValue(time.hours, time.minutes) : "09:00" };
    scheduleWords = text.match(/\b(every week|weekly)\b/i)?.[0] ?? null;
  } else if (time) {
    schedule = { frequency: "daily", time: timeValue(time.hours, time.minutes) };
  }
  if (time && schedule.frequency !== "hourly") scheduleWords = [scheduleWords, time.words].filter(Boolean).join(" ");

  const sources: ConnectorId[] = [];
  const sourceHits: string[] = [];
  for (const [id, pattern] of sourceWords) {
    const hit = text.match(pattern);
    if (hit) { sources.push(id); sourceHits.push(hit[0]); }
  }
  const channel = text.match(/#[\w-]+/);
  const direct = text.match(/\b(dm me|direct message|message me|send me|to me)\b/i);
  const destination = channel ? channel[0].toLowerCase() : direct ? "Direct message" : "#eng";
  const name = text ? nameFrom(text) : null;

  return {
    name: name ?? "New routine",
    schedule,
    sources,
    destination,
    found: { name, schedule: scheduleWords, sources: sourceHits.length ? sourceHits.join(", ") : null, destination: channel?.[0] ?? direct?.[0] ?? null },
  };
}

export const sentenceExamples = [
  "Every Friday at 16:00, summarize merged PRs to #eng",
  "Weekdays at 8:30, brief me on today's meetings and related tickets, DM me",
  "Every hour, check Sentry for new error spikes and post to #incidents",
];

/* ---------------------------------------------------------------------------------------------------------------
 * Sample data. The demo clock starts on Tuesday 20 October 2026 at 6:45:30.
 * ------------------------------------------------------------------------------------------------------------- */

export const demoNow = () => new Date(2026, 9, 20, 6, 45, 30).getTime();

type Pattern = { status: RunStatus; summary: string; durationMs: number };
function history(prefix: string, schedule: RoutineSchedule, entries: Pattern[], before: number): RoutineRun[] {
  const runs: RoutineRun[] = [];
  let at = previousRun(schedule, before);
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    runs.unshift({ id: `${prefix}-${at}`, status: entry.status, at, durationMs: entry.durationMs, summary: entry.summary });
    at = previousRun(schedule, at - 60_000);
  }
  return runs;
}
const ok = (summary: string, seconds: number): Pattern => ({ status: "success", summary, durationMs: seconds * 1000 });
const skip = (summary: string): Pattern => ({ status: "skipped", summary, durationMs: 4000 });
const fail = (summary: string, seconds: number): Pattern => ({ status: "failed", summary, durationMs: seconds * 1000 });

export function createSampleRoutines(now = demoNow()): Routine[] {
  const triage: RoutineSchedule = { frequency: "weekdays", time: "09:00" };
  const digest: RoutineSchedule = { frequency: "weekly", day: 5, time: "16:00" };
  const watch: RoutineSchedule = { frequency: "hourly", time: "00:00" };
  const prep: RoutineSchedule = { frequency: "weekdays", time: "08:30" };
  return [
    {
      id: "morning-triage",
      accent: 1,
      name: "Morning triage",
      instruction: "Read every Linear issue opened since the last run and match it to new Sentry errors. Rank them by customer impact, mark anything that blocks checkout as urgent, and post a short list with owners to #triage.",
      schedule: triage,
      sources: ["linear", "sentry"],
      destination: "#triage",
      model: "claude-sonnet-5-5",
      enabled: true,
      steps: ["Reading new Linear issues", "Matching Sentry errors", "Ranking by customer impact", "Posting to #triage"],
      history: history("triage", triage, [
        ok("Triaged 7 issues, 1 urgent", 38), ok("Triaged 11 issues, 2 urgent", 44), ok("Triaged 5 issues, none urgent", 31),
        ok("Triaged 8 issues, 1 urgent", 40), skip("No new issues since the last run"), ok("Triaged 14 issues, 3 urgent", 52),
        ok("Triaged 6 issues, none urgent", 35), ok("Triaged 9 issues, 1 urgent", 41), fail("Linear API returned 429, nothing posted", 12),
        ok("Triaged 12 issues, 2 urgent", 47), ok("Triaged 4 issues, none urgent", 29), ok("Triaged 10 issues, 1 urgent", 43),
        ok("Triaged 7 issues, none urgent", 36), ok("Triaged 9 issues, 2 urgent", 41),
      ], now),
      report: [
        "Triage for Monday 19 October",
        "- ENG-2141 Checkout button stays disabled after a coupon is removed. Urgent, 38 users hit it in Sentry, assigned to Priya Nair.",
        "- ENG-2138 Invoice PDF renders blank for EU locales. 12 users, assigned to Tomás Ortega.",
        "- ENG-2135 Search is slow on workspaces with more than 5,000 docs. No errors, moved to the backlog.",
        "9 issues reviewed, 2 urgent, 4 routed to owners, 3 left for Thursday's review.",
      ].join("\n"),
    },
    {
      id: "pr-digest",
      accent: 2,
      name: "Merged PR digest",
      instruction: "Every Friday, list the pull requests merged into arc-web and arc-api this week. Group them by area, call out anything that touched billing, and note reviews that waited more than two days. Post the digest to #eng.",
      schedule: digest,
      sources: ["github"],
      destination: "#eng",
      model: "claude-haiku-5-5",
      enabled: true,
      steps: ["Listing merged pull requests", "Grouping by area", "Writing the digest", "Posting to #eng"],
      history: history("digest", digest, [
        ok("19 pull requests from 8 people", 22), ok("26 pull requests from 10 people", 27), ok("14 pull requests from 6 people", 19),
        ok("21 pull requests from 9 people", 24), skip("No pull requests merged, company offsite"), ok("17 pull requests from 7 people", 21),
        ok("24 pull requests from 9 people", 25), ok("30 pull requests from 11 people", 31), ok("18 pull requests from 8 people", 22),
        ok("22 pull requests from 9 people", 24), ok("15 pull requests from 7 people", 20), ok("27 pull requests from 10 people", 28),
        ok("20 pull requests from 8 people", 23), ok("23 pull requests from 9 people", 26),
      ], now),
      report: [
        "Merged this week in arc-web and arc-api",
        "- 23 pull requests from 9 people, median time to first review 3 h 40 min.",
        "- Billing: #1842 prorated seat changes and #1851 invoice retries with backoff. Both touch the billing service.",
        "- Editor: #1838 paste tables from spreadsheets and #1845 a faster undo history.",
        "- Infra: #1849 preview deploys moved to the new region.",
        "Two pull requests waited more than two days for review: #1833 and #1836.",
      ].join("\n"),
    },
    {
      id: "incident-watch",
      accent: 3,
      name: "Incident watch",
      instruction: "Check Sentry for error spikes above 50 events in 15 minutes. If you find one, link the most recent production deploy from GitHub, suggest a next step, and post it to #incidents. Stay quiet when nothing crosses the threshold.",
      schedule: watch,
      sources: ["sentry", "github"],
      destination: "#incidents",
      model: "gpt-6-luna",
      enabled: true,
      steps: ["Checking Sentry for new spikes", "Linking recent deploys from GitHub", "Deciding whether to alert", "Posting to #incidents"],
      history: history("watch", watch, [
        skip("Nothing above the threshold"), skip("Nothing above the threshold"), ok("Posted 1 spike in billing-worker", 18),
        skip("Nothing above the threshold"), skip("Nothing above the threshold"), skip("Nothing above the threshold"),
        fail("Sentry API timed out after 30 s", 31), skip("Nothing above the threshold"), skip("Nothing above the threshold"),
        skip("Nothing above the threshold"), skip("Nothing above the threshold"), skip("Nothing above the threshold"),
        skip("Nothing above the threshold"), ok("Posted 1 spike in api-gateway", 21),
      ], now),
      report: [
        "Error spike in api-gateway at 6:00",
        "- TypeError in billing/usage.ts: cannot read plan of undefined. 214 events in 15 minutes, 61 users.",
        "- Started 4 minutes after #1849 reached production.",
        "Suggested next step: roll back #1849 or check the new region's config. Posted to #incidents, nobody paged.",
      ].join("\n"),
    },
    {
      id: "meeting-prep",
      accent: 4,
      name: "Meeting prep",
      instruction: "Before my first meeting, read today's Google Calendar. For each meeting, pull the related Linear issues and Notion docs and write a two line brief. Send it to me as a direct message.",
      schedule: prep,
      sources: ["google-calendar", "linear", "notion"],
      destination: "Direct message",
      model: "gemini-3-8-flash",
      enabled: false,
      steps: ["Reading today's calendar", "Pulling related issues and docs", "Writing the briefs", "Sending a direct message"],
      history: history("prep", prep, [
        ok("Briefed 4 meetings", 26), ok("Briefed 3 meetings", 22), ok("Briefed 5 meetings", 29), ok("Briefed 2 meetings", 17),
        skip("No meetings on the calendar"), ok("Briefed 4 meetings", 25), ok("Briefed 6 meetings", 33), ok("Briefed 3 meetings", 21),
        ok("Briefed 4 meetings", 24), ok("Briefed 5 meetings", 28), ok("Briefed 3 meetings", 20), ok("Briefed 4 meetings", 26),
        ok("Briefed 2 meetings", 16), ok("Briefed 4 meetings", 25),
      ], new Date(2026, 9, 15, 23, 0).getTime()),
      report: [
        "Your Thursday, 15 October",
        "- 10:00 Pricing review with Ana and Jonas. Open question in ENG-2102 on seat limits for trials. Notion: Pricing v4 draft.",
        "- 13:30 Design critique for editor tables. Three comments are still unresolved.",
        "- 16:00 One to one with Priya. She closed 7 issues this week; ask how the on-call rotation is going.",
      ].join("\n"),
    },
  ];
}

/* ---------------------------------------------------------------------------------------------------------------
 * Scripted results for the simulated Run now. Incident watch fails on its first manual run to show the error path.
 * ------------------------------------------------------------------------------------------------------------- */

export interface ScriptedRun { status: RunStatus; summary: string; report?: string; failAt?: number; error?: string }

export function scriptedRun(routine: Routine, attempt: number, now: number): ScriptedRun {
  const date = new Date(now);
  const today = `${dayNames[date.getDay()]} ${date.getDate()} ${monthShort[date.getMonth()] === "Oct" ? "October" : monthShort[date.getMonth()]}`;
  switch (routine.id) {
    case "morning-triage": return {
      status: "success",
      summary: "Triaged 6 issues, 1 urgent",
      report: [
        `Triage for ${today}`,
        "- ENG-2149 Team invites expire after 1 hour instead of 7 days. Urgent, 21 users in Sentry, assigned to Priya Nair.",
        "- ENG-2147 Dark mode chart labels are hard to read in exports. 3 users, assigned to Lena Fischer.",
        "- ENG-2144 Duplicate webhook deliveries for invoice.paid. No new errors since Friday, moved to the backlog.",
        "6 issues reviewed, 1 urgent, 3 routed to owners, 2 left for Thursday's review.",
      ].join("\n"),
    };
    case "pr-digest": return {
      status: "success",
      summary: "11 pull requests from 6 people",
      report: [
        "Merged so far this week in arc-web and arc-api",
        "- 11 pull requests from 6 people, median time to first review 2 h 55 min.",
        "- Billing: #1858 tax IDs on invoices. Touches the billing service.",
        "- Editor: #1855 comments on table cells and #1856 keyboard reordering for blocks.",
        "One pull request is waiting more than two days for review: #1847.",
      ].join("\n"),
    };
    case "incident-watch": return attempt === 0
      ? { status: "failed", summary: "Sentry returned 502, nothing posted", failAt: 0, error: "Sentry returned 502 Bad Gateway while listing issues. Nothing was posted to #incidents." }
      : { status: "skipped", summary: "Nothing above the threshold", report: "No spikes since the last run\nThe busiest issue had 12 events in 15 minutes, below the threshold of 50. Nothing was posted." };
    case "meeting-prep": return {
      status: "success",
      summary: "Briefed 3 meetings",
      report: [
        `Your ${today}`,
        "- 10:30 Roadmap sync with Ana. ENG-2141 is the only open blocker for the checkout release.",
        "- 14:00 Interview loop for the design engineer role. Notion: interview kit v2.",
        "- 17:00 Weekly metrics. Trial to paid is up 0.8 points since last week.",
      ].join("\n"),
    };
    default: {
      const sources = routine.sources.map(id => connectors[id].name);
      const list = sources.length > 1 ? `${sources.slice(0, -1).join(", ")} and ${sources.at(-1)}` : sources[0] ?? "your sources";
      return {
        status: "success",
        summary: `Posted a summary to ${routine.destination}`,
        report: [`${routine.name}, ${today}`, `- Read the latest activity in ${list}.`, `- Followed the instructions and wrote a short summary.`, `Posted to ${routine.destination}.`].join("\n"),
      };
    }
  }
}
