/**
 * Sample directory, calendars and the local stand-ins for the AI parser and the slot finder. Everything here is sample data
 * for the demo week of November 2 to 6, 2026. Swap in your own `parse` and `findSlots` to use real calendars.
 */

export type CalendarProvider = "google" | "outlook";

export interface SchedulerPerson {
  id: string;
  name: string;
  /** Square image URL. Falls back to initials. */
  avatar?: string;
  email?: string;
  /** Which calendar their availability comes from. Drives the mark beside their name. */
  calendar?: CalendarProvider;
}

/** A busy block on one day, in minutes from midnight. */
export interface BusyBlock {
  start: number;
  end: number;
  title: string;
  /** Tentative or optional events read as soft conflicts. */
  tentative?: boolean;
}

export interface SchedulerDay {
  /** ISO date, for example "2026-11-03". */
  id: string;
  /** Display label, for example "Tue, Nov 3". */
  label: string;
}

export interface TimeWindow {
  id: "morning" | "afternoon" | "any";
  label: string;
  /** Minutes from midnight. */
  start: number;
  end: number;
}

export interface ScheduleRequest {
  /** Minutes. */
  duration: number;
  /** Invitees, not including the organizer. */
  people: SchedulerPerson[];
  range: { label: string; detail: string; days: SchedulerDay[] };
  window: TimeWindow;
}

export interface SlotConflict {
  personId: string;
  title: string;
  tentative?: boolean;
}

export interface SlotSuggestion {
  id: string;
  day: SchedulerDay;
  /** Minutes from midnight. */
  start: number;
  end: number;
  /** Short reason shown under the time, for example "Everyone free, 15 min buffer". */
  reason: string;
  conflicts: SlotConflict[];
  /** Busy blocks for every attendee on that day, keyed by person id. Drawn in the availability strips. */
  busy: Record<string, BusyBlock[]>;
}

export interface InviteDraft {
  title: string;
  slot: SlotSuggestion;
  organizer: SchedulerPerson;
  people: SchedulerPerson[];
  meetLink: string;
  timeZone: string;
}

export const sampleOrganizer: SchedulerPerson = { id: "you", name: "Sofia Ramirez", avatar: "/media/people/sofia-ramirez.svg", email: "sofia@northwind.co", calendar: "google" };

export const sampleDirectory: SchedulerPerson[] = [
  { id: "maya", name: "Maya Chen", avatar: "/media/people/chloe-nguyen.svg", email: "maya@northwind.co", calendar: "google" },
  { id: "leo", name: "Leo Martins", avatar: "/media/people/mateo-alvarez.svg", email: "leo.martins@northwind.co", calendar: "outlook" },
  { id: "daniel", name: "Daniel Kim", avatar: "/media/people/daniel-kim.svg", email: "daniel.kim@northwind.co", calendar: "outlook" },
  { id: "hannah", name: "Hannah Walsh", avatar: "/media/people/hannah-walsh.svg", email: "hannah@northwind.co", calendar: "google" },
];

export const defaultQuery = "Find 30 min with Maya and Leo next week, mornings";

const t = (h: number, m = 0) => h * 60 + m;
const b = (start: number, end: number, title: string, tentative?: boolean): BusyBlock => ({ start, end, title, tentative });

/** Weekly busy pattern per person, Monday to Friday. */
const weekly: Record<string, BusyBlock[][]> = {
  you: [
    [b(t(9), t(10, 30), "Ops weekly"), b(t(11), t(12), "Vendor review"), b(t(14), t(15), "Hiring sync"), b(t(16), t(16, 30), "Budget check-in")],
    [b(t(9), t(9, 15), "Team standup"), b(t(11), t(11, 45), "Hiring sync"), b(t(13, 30), t(14, 30), "Northwind QBR"), b(t(16), t(17), "Focus time", true)],
    [b(t(9), t(9, 15), "Team standup"), b(t(11), t(12), "Q4 planning"), b(t(13), t(14), "Lunch with Diane"), b(t(15), t(16), "Vendor review")],
    [b(t(9), t(9, 15), "Team standup"), b(t(10, 30), t(11, 30), "Customer call"), b(t(14), t(15, 30), "Ops review")],
    [b(t(9), t(12), "Offsite prep"), b(t(14), t(14, 30), "Weekly wrap")],
  ],
  maya: [
    [b(t(10), t(12), "Design review"), b(t(13), t(14), "Research sync"), b(t(15, 30), t(16, 30), "Portfolio review")],
    [b(t(9), t(9, 45), "Design crit"), b(t(11, 30), t(12), "Lunch and learn"), b(t(14), t(15), "Figma office hours", true), b(t(16), t(16, 30), "1:1 with Jasmine")],
    [b(t(10, 30), t(12), "User interviews"), b(t(13, 30), t(15), "Workshop")],
    [b(t(9), t(10), "Roadmap review"), b(t(13), t(13, 30), "Design QA"), b(t(15), t(16), "User interviews")],
    [b(t(10), t(11), "Design crit"), b(t(13), t(17), "Focus time", true)],
  ],
  leo: [
    [b(t(9, 15), t(9, 45), "Platform standup"), b(t(10), t(11, 30), "Incident review"), b(t(13), t(14), "Architecture review"), b(t(15), t(16), "On-call handoff")],
    [b(t(9, 15), t(9, 45), "Platform standup"), b(t(10, 45), t(11, 30), "1:1 with Nathan"), b(t(14, 30), t(15, 30), "Hiring panel")],
    [b(t(9, 15), t(9, 45), "Platform standup"), b(t(10), t(10, 30), "Arch office hours", true), b(t(14), t(15), "Sprint planning")],
    [b(t(9, 15), t(9, 45), "Platform standup"), b(t(10), t(10, 30), "Security sync"), b(t(13, 30), t(14, 30), "Vendor demo", true), b(t(16), t(17), "Deploy window")],
    [b(t(9, 15), t(9, 45), "Platform standup"), b(t(11), t(12), "Demo day"), b(t(15), t(16), "Retro")],
  ],
  daniel: [
    [b(t(9, 30), t(10), "API review"), b(t(14), t(15), "Billing sync")],
    [b(t(10), t(11), "Pairing"), b(t(15), t(16), "Postmortem")],
    [b(t(9), t(10), "Backlog grooming"), b(t(11, 30), t(12), "1:1 with Nathan")],
    [b(t(10, 30), t(11, 30), "Load test"), b(t(14), t(14, 30), "Billing sync")],
    [b(t(9, 30), t(10, 30), "Demo prep"), b(t(13), t(14), "Retro")],
  ],
  hannah: [
    [b(t(9), t(9, 30), "Support triage"), b(t(13), t(14, 30), "Customer onboarding")],
    [b(t(10), t(10, 30), "Support triage"), b(t(14), t(15), "Renewal call")],
    [b(t(9), t(9, 30), "Support triage"), b(t(10, 30), t(11, 30), "Health check")],
    [b(t(11), t(12), "Customer onboarding"), b(t(15), t(16), "QBR prep")],
    [b(t(9), t(9, 30), "Support triage"), b(t(11), t(11, 30), "Team sync")],
  ],
};

const day = (id: string, label: string, weekday: number) => ({ id, label, weekday });
const nextWeek = [day("2026-11-02", "Mon, Nov 2", 0), day("2026-11-03", "Tue, Nov 3", 1), day("2026-11-04", "Wed, Nov 4", 2), day("2026-11-05", "Thu, Nov 5", 3), day("2026-11-06", "Fri, Nov 6", 4)];
const thisWeek = [day("2026-10-28", "Wed, Oct 28", 2), day("2026-10-29", "Thu, Oct 29", 3), day("2026-10-30", "Fri, Oct 30", 4)];
const weekdayOf = new Map([...nextWeek, ...thisWeek].map((d) => [d.id, d.weekday]));

export const windows: Record<TimeWindow["id"], TimeWindow> = {
  morning: { id: "morning", label: "Mornings", start: t(9), end: t(12) },
  afternoon: { id: "afternoon", label: "Afternoons", start: t(13), end: t(17) },
  any: { id: "any", label: "Any time", start: t(9), end: t(17) },
};

const firstName = (person: SchedulerPerson) => person.name.split(" ")[0];
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Local stand-in for the AI parser: reads duration, people, range and time of day from plain language. */
export function parseScheduleRequest(query: string, directory: SchedulerPerson[]): ScheduleRequest {
  const text = query.toLowerCase();
  let duration = 30;
  const amount = text.match(/(\d+(?:\.\d+)?)\s*(minutes|minute|mins|min|m\b|hours|hour|hrs|hr|h\b)/);
  if (amount) duration = Math.round(Number(amount[1]) * (amount[2].startsWith("h") ? 60 : 1));
  else if (/half an hour/.test(text)) duration = 30;
  else if (/\ban hour\b/.test(text)) duration = 60;
  duration = Math.min(Math.max(duration, 15), 240);

  const people = directory.filter((person) => new RegExp(`\\b${escape(firstName(person).toLowerCase())}\\b`).test(text));
  if (!people.length) throw new Error("Add who should join, for example “with Maya”.");

  const range = /tomorrow/.test(text) ? { label: "Tomorrow", detail: "Oct 28", days: thisWeek.slice(0, 1) }
    : /this week/.test(text) ? { label: "This week", detail: "Oct 28–30", days: thisWeek }
    : { label: "Next week", detail: "Nov 2–6", days: nextWeek };
  const window = /morning/.test(text) ? windows.morning : /afternoon/.test(text) ? windows.afternoon : windows.any;
  return { duration, people, range: { ...range, days: range.days.map(({ id, label }) => ({ id, label })) }, window };
}

export function busyFor(personId: string, dayId: string): BusyBlock[] {
  const weekday = weekdayOf.get(dayId);
  if (weekday === undefined) return [];
  return weekly[personId]?.[weekday] ?? [];
}

/** Local stand-in for the slot finder: scores every 15 minute start in the window and keeps the best slot per day. */
export function findScheduleSlots(request: ScheduleRequest, organizer: SchedulerPerson): SlotSuggestion[] {
  const attendees = [organizer, ...request.people];
  const owner = (id: string) => id === organizer.id ? "your" : `${firstName(attendees.find((p) => p.id === id) ?? organizer)}’s`;
  const best: { score: number; slot: SlotSuggestion }[] = [];

  request.range.days.forEach((d, dayIndex) => {
    const busy = Object.fromEntries(attendees.map((p) => [p.id, busyFor(p.id, d.id)]));
    let top: { score: number; slot: SlotSuggestion } | undefined;
    for (let start = request.window.start; start + request.duration <= request.window.end; start += 15) {
      const end = start + request.duration;
      const conflicts: SlotConflict[] = [];
      let before: { id: string; block: BusyBlock } | undefined;
      let after: { id: string; block: BusyBlock } | undefined;
      for (const person of attendees) {
        for (const block of busy[person.id]) {
          if (block.start < end && block.end > start) conflicts.push({ personId: person.id, title: block.title, tentative: block.tentative });
          else if (block.end <= start && block.end > start - 15) before ??= { id: person.id, block };
          else if (block.start >= end && block.start < end + 15) after ??= { id: person.id, block };
        }
      }
      let score = 100 - dayIndex;
      for (const conflict of conflicts) score -= conflict.tentative ? 22 : 40;
      if (before) score -= 6;
      if (after) score -= 6;
      if (start % 30 !== 0) score -= 4;
      const first = conflicts[0];
      const reason = first
        ? first.tentative ? `${owner(first.personId)} ${first.title} is tentative`.replace(/^./, (c) => c.toUpperCase()) : `Conflicts with ${owner(first.personId)} ${first.title}`
        : before ? `Everyone free, right after ${owner(before.id)} ${before.block.title}`
        : after ? `Everyone free, right before ${owner(after.id)} ${after.block.title}` : "Everyone free, 15 min buffer";
      if (!top || score > top.score) top = { score, slot: { id: `${d.id}-${start}`, day: d, start, end, reason, conflicts, busy } };
    }
    if (top) best.push(top);
  });

  return best.sort((a, c) => c.score - a.score).slice(0, 3).filter((entry) => entry.score > 20).map((entry) => entry.slot);
}

export function inviteTitle(people: SchedulerPerson[]) {
  const names = people.map(firstName);
  return `Sync with ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]}`;
}

export function formatMinutes(minutes: number, withPeriod = true) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hour = ((h + 11) % 12) + 1;
  return `${hour}:${String(m).padStart(2, "0")}${withPeriod ? (h < 12 ? " AM" : " PM") : ""}`;
}

/** "10:00–10:30 AM", or "11:30 AM–12:00 PM" when the range crosses noon. */
export function formatRange(start: number, end: number) {
  const samePeriod = (start < 720) === (end < 720);
  return samePeriod ? `${formatMinutes(start, false)}–${formatMinutes(end)}` : `${formatMinutes(start)}–${formatMinutes(end)}`;
}

export function hourLabel(minutes: number) {
  const h = Math.floor(minutes / 60);
  return `${((h + 11) % 12) + 1} ${h < 12 ? "AM" : "PM"}`;
}
