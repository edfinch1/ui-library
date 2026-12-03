import { avatar, people } from "../../lib/media";

/** The four kinds of memory. Each one is a filter and, in the All view, a group. */
export type MemoryGroupId = "about" | "preferences" | "projects" | "people";

export interface MemoryGroup {
  id: MemoryGroupId;
  label: string;
  /** Shown when the filter for this group has nothing to list. */
  empty: string;
}

/** Where a memory came from: a chat the assistant picked it up in, or something you added yourself. */
export interface MemorySource {
  kind: "chat" | "manual";
  /** ISO date, such as "2026-10-14". */
  date: string;
  /** Link to the chat. With it, "From a chat" becomes a link. */
  href?: string;
}

export interface MemoryItem {
  id: string;
  /** One plain sentence, without a closing period. */
  text: string;
  group: MemoryGroupId;
  source: MemorySource;
  /** For memories about a person: a name and an optional portrait. */
  person?: { name: string; src?: string };
}

/** Something the assistant just noted in the current chat, offered as a "Memory updated" pill until it is filed. */
export interface CapturedMemory {
  /** What the pill says, in the assistant's voice, such as "Noted: you prefer pnpm over npm". */
  note: string;
  memory: Omit<MemoryItem, "source"> & { source?: Partial<MemorySource> };
}

export type MemorySetting = "savedMemories" | "chatHistory";

export const memoryGroups: MemoryGroup[] = [
  { id: "about", label: "About you", empty: "Nothing about you yet. Details like your role or where you live land here." },
  { id: "preferences", label: "Preferences", empty: "No preferences yet. Say how you like answers and they land here." },
  { id: "projects", label: "Projects", empty: "No projects yet. Work you mention more than once lands here." },
  { id: "people", label: "People", empty: "No people yet. Colleagues you mention by name land here." },
];

const portrait = (id: (typeof people)[number]["id"]) => {
  const entry = people.find(person => person.id === id)!;
  return { name: entry.name, src: avatar(id) };
};

export const sampleMemories: MemoryItem[] = [
  { id: "m-role", group: "about", text: "Works as a staff product engineer on the billing team at Northwind", source: { kind: "chat", date: "2026-09-08" } },
  { id: "m-zurich", group: "about", text: "Lives in Zurich and works on Central European Time", source: { kind: "chat", date: "2026-09-08" } },
  { id: "m-portuguese", group: "about", text: "Is learning Portuguese, about 20 minutes a day", source: { kind: "chat", date: "2026-10-02" } },
  { id: "m-short", group: "preferences", text: "Wants the short answer first, with details after", source: { kind: "manual", date: "2026-09-12" } },
  { id: "m-diffs", group: "preferences", text: "Likes diffs instead of whole files when reviewing code", source: { kind: "chat", date: "2026-10-14" } },
  { id: "m-units", group: "preferences", text: "Prefers metric units and 24 hour times", source: { kind: "chat", date: "2026-09-21" } },
  { id: "m-next", group: "projects", text: "Is moving the billing dashboard to Next.js 16 before the Q4 freeze", source: { kind: "chat", date: "2026-10-14" } },
  { id: "m-pricing", group: "projects", text: "Is writing a design doc on usage based pricing, due Oct 31", source: { kind: "chat", date: "2026-10-17" } },
  { id: "m-daniel", group: "people", person: portrait("daniel-kim"), text: "Daniel Kim owns the billing API and reviews every schema change", source: { kind: "chat", date: "2026-10-09" } },
  { id: "m-sofia", group: "people", person: portrait("sofia-ramirez"), text: "Reports to Sofia Ramirez, with 1:1s on Thursday mornings", source: { kind: "chat", date: "2026-10-01" } },
  { id: "m-chloe", group: "people", person: portrait("chloe-nguyen"), text: "Chloe Nguyen runs the pricing analysis for the design doc", source: { kind: "manual", date: "2026-10-17" } },
];

export const sampleCaptured: CapturedMemory[] = [
  { note: "Noted: you prefer pnpm over npm", memory: { id: "m-pnpm", group: "preferences", text: "Prefers pnpm over npm in install commands" } },
];

/** Characters in use. The sample's capacity is set so the demo starts 62% full. */
export const memoryUsage = (memories: readonly MemoryItem[]) => memories.reduce((sum, memory) => sum + memory.text.length, 0);
export const sampleCapacity = Math.round(memoryUsage(sampleMemories) / 0.62);

const keywords: Record<Exclude<MemoryGroupId, "about">, RegExp> = {
  people: /\b(manager|boss|colleague|coworker|teammate|partner|wife|husband|friend|sister|brother|mom|dad|mother|father|reports to|my (?:lead|team lead|designer|pm))\b/i,
  preferences: /\b(prefer|prefers|like|likes|love|loves|hate|hates|always|never|don't|do not|please|style|tone|format|units|shorter|longer|examples?|answers?|replies|reply|use|uses)\b/i,
  projects: /\b(project|building|build|migrat\w*|working on|launch\w*|deadline|due|doc|repo|app|dashboard|release|roadmap|shipping|ship|side project|prototype)\b/i,
};

/** A full name followed by what that person does, such as "Emma Collins reviews". */
const namedPerson = /\b[A-Z][a-z]+ [A-Z][a-z]+ (?:is|owns|leads|runs|reviews|works|manages|handles|knows|helps|joined|approves)\b/;

/**
 * The preview's stand-in for a model that sorts a memory: a few keyword rules, checked people first.
 * Pass `classify` to the block to call a real model instead.
 */
export function guessGroup(text: string): MemoryGroupId {
  if (findPerson(text) || namedPerson.test(text) || keywords.people.test(text)) return "people";
  if (keywords.preferences.test(text)) return "preferences";
  if (keywords.projects.test(text)) return "projects";
  return "about";
}

/** Matches a typed full name to a portrait from the shared media set, so a person you add gets their face. */
export function findPerson(text: string): MemoryItem["person"] {
  const match = people.find(person => text.toLowerCase().includes(person.name.toLowerCase()));
  return match ? { name: match.name, src: avatar(match.id) } : undefined;
}

/** Trims, drops a closing period and capitalizes the first letter, so typed memories read like the rest. */
export function tidy(text: string) {
  const trimmed = text.trim().replace(/\s+/g, " ").replace(/[.\s]+$/, "");
  return trimmed ? trimmed[0].toUpperCase() + trimmed.slice(1) : "";
}

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const formatDate = (iso: string) => dateFormat.format(new Date(`${iso}T12:00:00Z`));

/** The demo's notion of today. */
export const today = "2026-10-20";
