"use client";

import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import { ArrowDown, BookmarkPlus, Check, PauseCircle, SearchX } from "lucide-react";
import { Switch } from "../../switch/switch";
import { findPerson, guessGroup, memoryGroups, memoryUsage, sampleCapacity, sampleCaptured, sampleMemories, tidy, today, type CapturedMemory, type MemoryGroup, type MemoryGroupId, type MemoryItem, type MemorySetting } from "./agent-memory-data";
import { MemoryAdd } from "./memory-add";
import { AutoHeight, Fade, StorageMeter, cx, easeOut, glide } from "./memory-parts";
import { MemoryRow, RowFace, presence, type UndoState } from "./memory-row";
import { MemoryToolbar, type MemoryView } from "./memory-toolbar";
import styles from "./agent-memory.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export type { CapturedMemory, MemoryGroup, MemoryGroupId, MemoryItem, MemorySetting, MemorySource } from "./agent-memory-data";
export type { MemoryView } from "./memory-toolbar";
export { guessGroup, memoryGroups, sampleCaptured, sampleMemories } from "./agent-memory-data";

/** What changed, passed to onChange with the full list after the change. */
export type MemoryChange =
  | { type: "capture"; memory: MemoryItem }
  | { type: "add"; memory: MemoryItem }
  | { type: "edit"; memory: MemoryItem; previous: string }
  | { type: "forget"; memory: MemoryItem };

export interface AgentMemoryProps {
  /** The saved memories. Defaults to a sample set. A new array replaces what the card shows. */
  memories?: MemoryItem[];
  /** Memories the assistant just noted in the current chat. The first one shows as a "Memory updated" pill; pressing it files it. Pass null to hide the pill. */
  captured?: CapturedMemory[] | null;
  /** The groups in filter order, with their empty state copy. */
  groups?: MemoryGroup[];
  /** Starting values for the two switches. Both default to on. */
  settings?: Partial<Record<MemorySetting, boolean>>;
  /** Characters of memory the assistant can hold; the meter shows the share in use. */
  capacity?: number;
  /** The assistant's name, used in the copy. */
  assistantName?: string;
  /** Sorts a typed memory into a group, for example with a model call. Defaults to a keyword guess. */
  classify?: (text: string) => MemoryGroupId | Promise<MemoryGroupId>;
  /** Called after every change with the new list. Reject from an add or an edit to show the message and keep the old state. Forgets are reported once their undo window closes. */
  onChange?: (memories: MemoryItem[], change: MemoryChange) => void | Promise<void>;
  /** Called when a switch changes. */
  onToggle?: (setting: MemorySetting, on: boolean) => void;
  /** Seconds a forgotten memory can be restored. */
  undoSeconds?: number;
  className?: string;
}

type Point = { x: number; y: number };
type Flight = { memory: MemoryItem; n: number; from: Point | null; to: (Point & { w: number }) | null };

/** Rows open and close in about this long, so a filter change settles before a memory flies into it. */
const SETTLE_MS = 340;
/** The flight's spring settles visually in 0.4s; the row takes over a frame or two later. */
const FLIGHT_MS = Math.round(glide.visualDuration * 1000) + 40;
/** How long "Saved to …" stays on the pill after the memory lands. */
const PILL_HOLD_MS = 1400;
const wait = (ms: number) => new Promise(resolve => window.setTimeout(resolve, ms));
/** Wall clock time for undo deadlines and new ids. */
const clock = () => Date.now();
const matchesQuery = (memory: MemoryItem, needle: string) => !needle || memory.text.toLowerCase().includes(needle) || !!memory.person?.name.toLowerCase().includes(needle);
const without = <T extends object>(record: T, key: keyof T) => { const next = { ...record }; delete next[key]; return next; };

export function AgentMemory({
  memories,
  captured = sampleCaptured,
  groups = memoryGroups,
  settings: initialSettings,
  capacity = sampleCapacity,
  assistantName = "Claude",
  classify,
  onChange,
  onToggle,
  undoSeconds = 5,
  className,
}: AgentMemoryProps) {
  const reduced = useReducedMotion() ?? false;
  const uid = useId();
  const undoMs = undoSeconds * 1000;
  const [items, setItems] = useState<MemoryItem[]>(() => memories ?? sampleMemories);
  const [source, setSource] = useState(memories);
  if (memories !== source) { setSource(memories); setItems(memories ?? sampleMemories); }
  const [settings, setSettings] = useState<Record<MemorySetting, boolean>>(() => ({ savedMemories: true, chatHistory: true, ...initialSettings }));
  const [view, setView] = useState<MemoryView>("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [forgetting, setForgetting] = useState<Record<string, UndoState>>({});
  const [now, setNow] = useState(0);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [flashes, setFlashes] = useState<Record<string, number>>({});
  const [pills, setPills] = useState<Record<string, "saved" | "gone">>({});
  const [announcement, setAnnouncement] = useState("");
  const counter = useRef(0);
  const cardRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const scrolling = useRef<ReturnType<typeof animate> | null>(null);
  // The latest filter and search, for work that resumes after an await.
  const latest = useRef({ view, query });
  useLayoutEffect(() => { latest.current = { view, query }; });

  const live = items.filter(memory => !forgetting[memory.id]);
  const share = memoryUsage(live) / capacity;
  const labelOf = (group: MemoryGroupId) => groups.find(entry => entry.id === group)?.label ?? group;
  const announce = (message: string) => setAnnouncement(message);
  const flash = (id: string) => setFlashes(current => ({ ...current, [id]: ++counter.current }));

  /* ---------------------------------------------------------------------------------------------------------------
   * Undo windows: one clock ticks while anything can still be restored, and commits what ran out.
   * ------------------------------------------------------------------------------------------------------------- */

  const pending = Object.keys(forgetting).length > 0;
  const sweep = useEffectEvent(() => {
    const time = clock();
    setNow(time);
    const expired = new Set(Object.entries(forgetting).filter(([, entry]) => entry.deadline <= time).map(([id]) => id));
    if (!expired.size) return;
    const removed = items.filter(memory => expired.has(memory.id));
    const next = items.filter(memory => !expired.has(memory.id));
    // An Undo button that disappears hands focus to the filter rather than dropping it on the page.
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.dataset.focus === "undo" && cardRef.current?.contains(active)) {
      cardRef.current.querySelector<HTMLElement>(searchOpen ? "input[type='search']" : "[aria-pressed='true']")?.focus({ preventScroll: true });
    }
    setItems(next);
    setForgetting(current => Object.fromEntries(Object.entries(current).filter(([id]) => !expired.has(id))));
    for (const memory of removed) void onChange?.(next, { type: "forget", memory });
    if (removed.length) announce(removed.length === 1 ? "Memory forgotten" : `${removed.length} memories forgotten`);
  });
  useEffect(() => {
    if (!pending) return;
    const id = window.setInterval(sweep, 200);
    return () => window.clearInterval(id);
  }, [pending]);

  // The list fades at an edge only while there is more to scroll to on that side.
  useEffect(() => {
    const list = listRef.current;
    const content = contentRef.current;
    if (!list || !content || typeof ResizeObserver === "undefined") return;
    const edges = () => {
      list.toggleAttribute("data-fade-top", list.scrollTop > 1);
      list.toggleAttribute("data-fade-bottom", list.scrollTop + list.clientHeight < list.scrollHeight - 1);
    };
    edges();
    const observer = new ResizeObserver(edges);
    observer.observe(list);
    observer.observe(content);
    list.addEventListener("scroll", edges, { passive: true });
    return () => { observer.disconnect(); list.removeEventListener("scroll", edges); };
  }, []);

  /* ---------------------------------------------------------------------------------------------------------------
   * The flight: a copy of the new row lifts off the pill or the field and glides to the row's place in its group,
   * where the row's own text takes over under a soft highlight that fades.
   * ------------------------------------------------------------------------------------------------------------- */

  function scrollList(top: number, smooth: boolean) {
    const list = listRef.current;
    if (!list) return;
    scrolling.current?.stop();
    if (!smooth) { list.scrollTop = top; return; }
    scrolling.current = animate(list.scrollTop, top, { ...glide, onUpdate: value => { list.scrollTop = value; } });
  }

  /** Puts the memory in the list (switching the filter or clearing the search first if it would be hidden) and flies it in. */
  function file(memory: MemoryItem, from: HTMLElement | null): Promise<void> {
    const { view: currentView, query: currentQuery } = latest.current;
    const hidden = currentView !== "all" && currentView !== memory.group;
    if (hidden) setView(memory.group);
    if (currentQuery || searchOpen) closeSearch(false);
    return new Promise(resolve => {
      const go = () => {
        let start: Point | null = null;
        const card = cardRef.current;
        if (from && card && !reduced) {
          const base = card.getBoundingClientRect();
          const rect = from.getBoundingClientRect();
          start = { x: rect.left - base.left - 10, y: rect.top - base.top + rect.height / 2 - 27 };
        }
        setForgetting(current => without(current, memory.id));
        setItems(current => current.some(entry => entry.id === memory.id) ? current.map(entry => entry.id === memory.id ? memory : entry) : [memory, ...current]);
        setFlight({ memory, n: ++counter.current, from: start, to: null });
        resolve();
      };
      if ((hidden || currentQuery.trim()) && !reduced) window.setTimeout(go, SETTLE_MS); else go();
    });
  }

  const land = useEffectEvent((done: Flight) => {
    setFlight(current => current?.n === done.n ? null : current);
    flash(done.memory.id);
  });

  useEffect(() => {
    if (!flight?.to) return;
    const id = window.setTimeout(() => land(flight), FLIGHT_MS);
    return () => window.clearTimeout(id);
  }, [flight]);

  // Once the row is in the list (still closed), measure where it will settle, bring it into view, and send the copy there.
  useLayoutEffect(() => {
    if (!flight || flight.to) return;
    const card = cardRef.current;
    const list = listRef.current;
    const row = card?.querySelector<HTMLElement>(`[data-memory-id="${CSS.escape(flight.memory.id)}"]`);
    if (!card || !list || !row) { const frame = requestAnimationFrame(() => land(flight)); return () => cancelAnimationFrame(frame); }
    const height = row.querySelector<HTMLElement>(`.${styles.autoHeightInner}`)?.offsetHeight ?? row.offsetHeight;
    const rect = row.getBoundingClientRect();
    const box = list.getBoundingClientRect();
    const top = rect.top - box.top + list.scrollTop;
    const room = 8;
    let target = list.scrollTop;
    if (top - room < list.scrollTop) target = top - room;
    else if (top + height + room > list.scrollTop + list.clientHeight) target = top + height + room - list.clientHeight;
    target = Math.max(0, target);
    const shift = target - list.scrollTop;
    if (shift) scrollList(target, !!flight.from);
    if (!flight.from) { const frame = requestAnimationFrame(() => land(flight)); return () => cancelAnimationFrame(frame); }
    const base = card.getBoundingClientRect();
    setFlight({ ...flight, to: { x: rect.left - base.left, y: rect.top - base.top - shift, w: rect.width } });
  }, [flight]);

  /* ---------------------------------------------------------------------------------------------------------------
   * Changes
   * ------------------------------------------------------------------------------------------------------------- */

  const pill = captured?.find(entry => pills[entry.memory.id] !== "gone");
  const pillSaved = pill ? pills[pill.memory.id] === "saved" : false;

  function capture(entry: CapturedMemory) {
    if (pills[entry.memory.id]) return;
    const memory: MemoryItem = { ...entry.memory, source: { kind: "chat", date: today, ...entry.memory.source } };
    const next = [memory, ...items.filter(item => item.id !== memory.id)];
    setPills(current => ({ ...current, [memory.id]: "saved" }));
    announce(`Saved to ${labelOf(memory.group)}: ${memory.text}`);
    const settle = latest.current.query.trim() || (latest.current.view !== "all" && latest.current.view !== memory.group) ? SETTLE_MS : 0;
    void file(memory, pillRef.current).then(() => onChange?.(next, { type: "capture", memory }));
    window.setTimeout(() => {
      // If the pill held keyboard focus, hand it to the new row's Edit button before the pill folds away.
      if (document.activeElement === pillRef.current && pillRef.current?.matches(":focus-visible")) cardRef.current?.querySelector<HTMLElement>(`[data-memory-id="${CSS.escape(memory.id)}"] [data-focus="edit"]`)?.focus({ preventScroll: true });
      setPills(current => ({ ...current, [memory.id]: "gone" }));
    }, (reduced ? 0 : settle + FLIGHT_MS) + PILL_HOLD_MS);
  }

  async function add(text: string, field: HTMLElement) {
    const clean = tidy(text);
    const duplicate = live.find(entry => entry.text.toLowerCase() === clean.toLowerCase());
    if (duplicate) throw new Error(`Already in ${labelOf(duplicate.group)}`);
    if (memoryUsage(live) + clean.length > capacity) throw new Error("Memory is full");
    const [group] = await Promise.all([classify ? classify(clean) : guessGroup(clean), classify ? null : wait(reduced ? 200 : 650)]);
    const person = group === "people" ? findPerson(clean) : undefined;
    const memory: MemoryItem = { id: `m-${clock().toString(36)}`, text: clean, group, source: { kind: "manual", date: today }, ...(person ? { person } : {}) };
    await onChange?.([memory, ...items], { type: "add", memory });
    await file(memory, field);
    announce(`Added to ${labelOf(group)}. ${classify ? "" : "In this preview, a keyword guess picked the group."}`);
    return labelOf(group);
  }

  async function saveEdit(id: string, text: string) {
    const current = items.find(entry => entry.id === id);
    if (!current) return;
    const memory = { ...current, text: tidy(text) };
    if (onChange) await onChange(items.map(entry => entry.id === id ? memory : entry), { type: "edit", memory, previous: current.text });
    else await wait(reduced ? 0 : 380);
    setItems(list => list.map(entry => entry.id === id ? memory : entry));
    setEditing(null);
    flash(id);
    announce("Memory updated");
  }

  function forget(memory: MemoryItem) {
    setEditing(current => current === memory.id ? null : current);
    const time = clock();
    setNow(time);
    setForgetting(current => ({ ...current, [memory.id]: { deadline: time + undoMs, total: undoMs } }));
    announce(`Forgot "${memory.text}". Undo within ${undoSeconds} seconds.`);
  }

  function restore(id: string) {
    setForgetting(current => without(current, id));
    announce("Memory restored");
  }

  function toggle(setting: MemorySetting, on: boolean) {
    setSettings(current => ({ ...current, [setting]: on }));
    onToggle?.(setting, on);
    announce(setting === "savedMemories" ? (on ? "Saved memories on" : "Saved memories paused") : (on ? "Chat history on" : "Chat history off"));
  }

  function changeView(next: MemoryView) {
    if (next === view) return;
    setView(next);
    setEditing(null);
    if (listRef.current?.scrollTop) scrollList(0, !reduced);
  }

  function search(value: string) {
    setQuery(value);
    const needle = value.trim().toLowerCase();
    if (!needle) { announce(""); return; }
    const count = items.filter(memory => groups.some(group => group.id === memory.group) && matchesQuery(memory, needle)).length;
    announce(count ? `${count} ${count === 1 ? "memory matches" : "memories match"}` : "No memories match");
  }

  function openSearch() {
    setSearchOpen(true);
  }

  // The field can take focus only once it is visible, so focus follows the render that opens it.
  useEffect(() => {
    if (searchOpen) searchRef.current?.focus({ preventScroll: true });
  }, [searchOpen]);

  function closeSearch(refocus = true) {
    const inside = searchRef.current?.closest(`.${styles.search}`)?.contains(document.activeElement);
    setSearchOpen(false);
    setQuery("");
    if (refocus && inside) cardRef.current?.querySelector<HTMLElement>(`.${styles.searchToggle}`)?.focus({ preventScroll: true });
  }

  /* ---------------------------------------------------------------------------------------------------------------
   * View
   * ------------------------------------------------------------------------------------------------------------- */

  const needle = query.trim().toLowerCase();
  const searching = needle.length > 0;
  const shown = groups
    .map(group => ({ group, rows: items.filter(memory => memory.group === group.id && matchesQuery(memory, needle)) }))
    .filter(({ group, rows }) => searching || view === "all" ? rows.length > 0 : view === group.id);
  const headings = searching || view === "all";

  const paused = !settings.savedMemories;

  return <div className={cx(styles.root, className)}>
    <div ref={cardRef} className={styles.card}>
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <h2 className={styles.title}>Memory</h2>
          <p className={styles.subtitle}>What {assistantName} remembers across chats</p>
        </div>
        <StorageMeter share={share} reduced={reduced} />
      </header>

      <div className={styles.settings}>
        <SettingRow id={`${uid}-saved`} title="Reference saved memories" on={settings.savedMemories} reduced={reduced}
          description={settings.savedMemories ? "Uses and adds to the memories below" : "Paused. Nothing new is saved or used"} onChange={on => toggle("savedMemories", on)} />
        <SettingRow id={`${uid}-history`} title="Reference chat history" on={settings.chatHistory} reduced={reduced}
          description={settings.chatHistory ? "Searches past chats when they help" : "Each chat starts from a blank slate"} onChange={on => toggle("chatHistory", on)} />
      </div>

      {/* data-frame-keep: preview frames flatten wide bordered layers on phones; these are dividers and the flight, not a stage. */}
      <section className={styles.memories} aria-label="Saved memories" data-frame-keep="">
        <MemoryToolbar ref={searchRef} groups={groups} view={view} onViewChange={changeView} searchOpen={searchOpen} query={query} reduced={reduced}
          onOpenSearch={openSearch} onCloseSearch={() => closeSearch()} onQueryChange={search} />

        <AutoHeight reduced={reduced}>
          {paused ? <p className={styles.notice}><PauseCircle aria-hidden="true" />{assistantName} won&apos;t use or add to these while saved memories are off.</p>
            : pill ? <div className={styles.pillRow}>
              <button ref={pillRef} type="button" className={styles.pill} data-saved={pillSaved || undefined} aria-disabled={pillSaved || undefined}
                aria-label={pillSaved ? `Saved to ${labelOf(pill.memory.group)}` : `Memory updated. ${pill.note}. File it in ${labelOf(pill.memory.group)}`}
                onClick={() => capture(pill)}>
                <span className={styles.pillStack}>
                  <span className={styles.pillSizer} aria-hidden="true"><PillLabel note={pill.note} /></span>
                  <Fade id={pillSaved ? "saved" : "new"} reduced={reduced}>
                    {pillSaved ? <span className={styles.pillLabel}><Check aria-hidden="true" /><span className={styles.pillTitle}>Saved to {labelOf(pill.memory.group)}</span></span>
                      : <PillLabel note={pill.note} />}
                  </Fade>
                </span>
              </button>
            </div> : null}
        </AutoHeight>

        <div ref={listRef} className={styles.list} data-paused={paused || undefined} onPointerDown={() => scrolling.current?.stop()} onWheel={() => scrolling.current?.stop()}>
          <div ref={contentRef}>
            <AnimatePresence initial={false}>
              {shown.map(({ group, rows }) => {
                const count = rows.filter(memory => !forgetting[memory.id]).length;
                return <motion.div key={group.id} role="group" aria-label={group.label} className={styles.group} custom={reduced} variants={presence} initial="hidden" animate="shown" exit="gone">
                  <AnimatePresence initial={false}>
                    {headings ? <motion.div key="heading" className={styles.groupHeadingSlot} custom={reduced} variants={presence} initial="hidden" animate="shown" exit="gone">
                      <h3 className={styles.groupHeading}>{group.label}<span className={styles.groupCount}>{count}</span></h3>
                    </motion.div> : null}
                  </AnimatePresence>
                  <ul className={styles.rows}>
                    <AnimatePresence initial={false}>
                      {rows.map(memory => <MemoryRow key={memory.id} memory={memory} query={query} reduced={reduced}
                        editing={editing === memory.id} undo={forgetting[memory.id]} now={now}
                        landing={flight?.memory.id === memory.id} flash={flashes[memory.id]}
                        onEdit={() => setEditing(memory.id)} onCloseEdit={() => setEditing(current => current === memory.id ? null : current)}
                        onSave={text => saveEdit(memory.id, text)} onForget={() => forget(memory)} onUndo={() => restore(memory.id)} />)}
                    </AnimatePresence>
                  </ul>
                  <AnimatePresence initial={false}>
                    {!rows.length && !searching ? <motion.div key="empty" className={styles.slot} custom={reduced} variants={presence} initial="hidden" animate="shown" exit="gone">
                      <p className={styles.empty}>{group.empty}</p>
                    </motion.div> : null}
                  </AnimatePresence>
                </motion.div>;
              })}
              {searching && !shown.length ? <motion.div key="no-results" className={styles.slot} custom={reduced} variants={presence} initial="hidden" animate="shown" exit="gone">
                <div className={styles.noResults}>
                  <SearchX aria-hidden="true" />
                  <p className={styles.noResultsTitle}>No memories match &ldquo;{query.trim()}&rdquo;</p>
                  <button type="button" className={styles.textButton} onClick={() => { setQuery(""); searchRef.current?.focus({ preventScroll: true }); }}>Clear search</button>
                </div>
              </motion.div> : null}
              {!searching && view === "all" && !shown.length ? <motion.div key="nothing" className={styles.slot} custom={reduced} variants={presence} initial="hidden" animate="shown" exit="gone">
                <p className={styles.empty}>Nothing saved yet. Add a memory below, or {assistantName} will note things as you chat.</p>
              </motion.div> : null}
            </AnimatePresence>
          </div>
        </div>
      </section>

      <MemoryAdd reduced={reduced} onAdd={add} />

      {flight?.from && flight.to ? <motion.div key={flight.n} className={cx(styles.row, styles.flyer)} aria-hidden="true" data-frame-keep="" style={{ width: flight.to.w }}
        initial={{ x: flight.from.x, y: flight.from.y, opacity: 0 }}
        animate={{ x: flight.to.x, y: flight.to.y, opacity: 1 }}
        transition={{ x: glide, y: glide, opacity: { duration: motionTokens.duration.instant, ease: easeOut } }}>
        <RowFace memory={flight.memory} query="" />
        <span className={styles.rowActions} />
      </motion.div> : null}

      <p className={styles.srOnly} role="status" aria-live="polite">{announcement}</p>
    </div>
  </div>;
}

function PillLabel({ note }: { note: string }) {
  return <span className={styles.pillLabel}>
    <BookmarkPlus aria-hidden="true" />
    <span className={styles.pillTitle}>Memory updated</span>
    <span className={styles.pillNote}>{note}</span>
    <ArrowDown className={styles.pillArrow} aria-hidden="true" />
  </span>;
}

function SettingRow({ id, title, description, on, reduced, onChange }: { id: string; title: string; description: string; on: boolean; reduced: boolean; onChange: (on: boolean) => void }) {
  return <div className={styles.setting}>
    <div className={styles.settingText}>
      <label className={styles.settingLabel} htmlFor={id} id={`${id}-label`}>{title}</label>
      <p className={styles.settingDescription} id={`${id}-description`}><Fade id={description} reduced={reduced}>{description}</Fade></p>
    </div>
    <Switch id={id} checked={on} onCheckedChange={onChange} aria-labelledby={`${id}-label`} aria-describedby={`${id}-description`} />
  </div>;
}

export default AgentMemory;
