"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Transition } from "motion/react";
import {
  ArrowLeft, ArrowUpDown, Bug, Check, ChevronDown, ChevronUp, CircleAlert, CircleCheck, CircleDashed, CircleUserRound, Clock3, Copy, CreditCard, GraduationCap, Inbox,
  KeyRound, Keyboard, Lightbulb, LogOut, Mail, MessageCircle, Plus, Send, StickyNote, Tag, UserRoundCheck, Users, X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { ScreenShell, ScreenShellButton, ScreenShellMark } from "../../screen-shell/screen-shell";
import type { ScreenShellIcon, ScreenShellSection } from "../../screen-shell/screen-shell";
import { Avatar } from "../../avatar/avatar";
import { Badge } from "../../badge/badge";
import type { BadgeColor } from "../../badge/badge";
import { Button } from "../../button/button";
import { Checkbox } from "../../checkbox/checkbox";
import { DropdownMenu } from "../../dropdown-menu/dropdown-menu";
import { Kbd } from "../../kbd/kbd";
import { SearchField } from "../../search-field/search-field";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Switch } from "../../switch/switch";
import { Tooltip } from "../../tooltip/tooltip";
import { snoozeOptions, triageAgents, triageConversations, triageCustomers, triageMacros, triageTags } from "./inbox-triage-data";
import type { TriageAgent, TriageChannel, TriageConversation, TriageCustomer, TriageMessage, TriagePriority, TriageTag, TriageTone } from "./inbox-triage-data";
import styles from "./inbox-triage.module.css";

/**
 * A support inbox screen inside the Arc screen shell. The sidebar holds the queues and the team's live load; the page splits
 * into a conversation list and the open conversation, with the customer, billing and linked issue in the shell's right panel.
 *
 * Triage happens from the list or the conversation: assign, snooze, resolve, tag, set priority, refund a duplicate charge,
 * or reply and leave internal notes. Every move can be undone from the toast. J and K walk the list, E resolves, H snoozes,
 * A assigns to you, X selects for bulk actions, R replies, and ? lists every shortcut.
 */

export type { TriageAgent, TriageChannel, TriageConversation, TriageCustomer, TriageIssue, TriageMessage, TriagePriority, TriageStatus, TriageTag, TriageTone } from "./inbox-triage-data";

export interface InboxTriageProps {
  /** Starting conversations. Defaults to the Fieldnote support sample. */
  defaultConversations?: TriageConversation[];
  customers?: TriageCustomer[];
  agents?: TriageAgent[];
  tags?: TriageTag[];
  /** Agent id of the person using the inbox. Defaults to the first agent. */
  currentAgent?: string;
  /** Workspace name in the sidebar and the trail. */
  workspace?: string;
  /** Called with the full list after every triage action, reply, note or undo. */
  onConversationsChange?: (conversations: TriageConversation[]) => void;
  className?: string;
}

type Filter = "all" | "unread" | "risk";
type Sort = "newest" | "oldest" | "sla";
type Toast = { id: number; text: string; snapshot: TriageConversation[]; select: string | null };

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const instant: Transition = { duration: 0 };
const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && !!target.closest("input, textarea, select, [contenteditable=true]");

/** Open conversations one agent can hold before the team list reads them as full. */
const CAPACITY = 6;

const sortLabels: Record<Sort, string> = { newest: "Newest", oldest: "Waiting longest", sla: "Reply due first" };
const priorityLabels: Record<TriagePriority, string> = { urgent: "Urgent", high: "High", normal: "Normal", low: "Low" };
const channelLabels: Record<TriageChannel, string> = { email: "Email", chat: "Live chat", x: "X", github: "GitHub" };

/* ------------------------------------------------------------------------------------------------
 * Marks and small parts
 * ---------------------------------------------------------------------------------------------- */

// Brand marks from Simple Icons (CC0), drawn in currentColor so they sit with the other channel icons.
const XIcon: ScreenShellIcon = ({ size = 16, className }) => <svg viewBox="-2.5 -2.5 29 29" width={size} height={size} className={className} fill="currentColor" aria-hidden="true"><path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" /></svg>;
const GitHubIcon: ScreenShellIcon = ({ size = 16, className }) => <svg viewBox="-1.5 -1.5 27 27" width={size} height={size} className={className} fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" /></svg>;
function StripeMark({ size = 14 }: { size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} className={styles.stripe} aria-hidden="true"><path fill="currentColor" d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z" /></svg>;
}

const channelIcons: Record<TriageChannel, ScreenShellIcon> = { email: Mail, chat: MessageCircle, x: XIcon, github: GitHubIcon };

function ChannelIcon({ channel, size = 14 }: { channel: TriageChannel; size?: number }) {
  const Icon = channelIcons[channel];
  return <Icon size={size} strokeWidth={1.75} className={styles.channelIcon} />;
}

/** Priority as tier bars, with urgent as a filled alert square: a glyph that reads without colour. */
function PriorityIcon({ priority }: { priority: TriagePriority }) {
  if (priority === "urgent") return <svg viewBox="0 0 16 16" width="14" height="14" className={styles.urgent} aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="3.5" fill="currentColor" /><path d="M8 4.6v4.2" stroke="var(--it-bg)" strokeWidth="1.8" strokeLinecap="round" /><circle cx="8" cy="11.3" r="1" fill="var(--it-bg)" /></svg>;
  const filled = priority === "high" ? 3 : priority === "normal" ? 2 : 1;
  return <svg viewBox="0 0 16 16" width="14" height="14" className={styles.bars} aria-hidden="true">
    {[0, 1, 2].map(index => <rect key={index} x={2.5 + index * 4.25} y={10 - index * 3} width="2.6" height={4.5 + index * 3} rx="1" fill="currentColor" opacity={index < filled ? 1 : .28} />)}
  </svg>;
}

/** Each tag keeps a meaningful icon in its tone instead of a coloured dot. Unknown tags fall back to a plain tag glyph. */
const tagIcons: Record<string, LucideIcon> = { bug: Bug, billing: CreditCard, feature: Lightbulb, onboarding: GraduationCap, account: KeyRound };
const badgeColor = (tone: TriageTone): BadgeColor => tone === "green" ? "teal" : tone;

function TagIcon({ tag, size = 14 }: { tag: TriageTag; size?: number }) {
  const Icon = tagIcons[tag.id] ?? Tag;
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
}

function TagBadge({ tag }: { tag: TriageTag }) {
  return <Badge size="sm" color={badgeColor(tag.tone)} icon={<TagIcon tag={tag} size={12} />}>{tag.label}</Badge>;
}

/** Arc's Avatar drawn small for owners and menu rows, where the 28px size would crowd the line. */
function MiniFace({ agent }: { agent: TriageAgent }) {
  return <Avatar name={agent.name} src={agent.avatar} size="sm" className={styles.miniFace} aria-hidden="true" />;
}

function slaText(minutes: number) {
  const abs = Math.abs(minutes);
  const span = abs < 60 ? `${abs}m` : `${Math.round(abs / 60)}h`;
  return minutes < 0 ? `Overdue ${span}` : `Reply in ${span}`;
}

function SlaBadge({ minutes }: { minutes: number }) {
  const tone = minutes < 0 ? "danger" : minutes < 30 ? "warning" : "neutral";
  return <Badge size="sm" tone={tone} icon={<Clock3 size={12} strokeWidth={1.75} />} className={styles.sla}>{slaText(minutes)}</Badge>;
}

/** Marks a scroller's cut edges with data-fade-top and data-fade-bottom so CSS can fade them. */
function useEdgeFade<T extends HTMLElement>(deps: unknown[] = []) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      element.toggleAttribute("data-fade-top", element.scrollTop > 1);
      element.toggleAttribute("data-fade-bottom", element.scrollTop + element.clientHeight < element.scrollHeight - 1);
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(element);
    const mutations = new MutationObserver(update);
    mutations.observe(element, { childList: true, subtree: true });
    return () => { element.removeEventListener("scroll", update); resize.disconnect(); mutations.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

/* ------------------------------------------------------------------------------------------------
 * Sidebar: the team's live load, and your own availability
 * ---------------------------------------------------------------------------------------------- */

function TeamLoad({ agents, counts, activeId, onOpen }: { agents: TriageAgent[]; counts: Map<string, number>; activeId: string; onOpen: (id: string) => void }) {
  return <ul className={styles.team}>
    {agents.map(agent => {
      const count = counts.get(agent.id) ?? 0;
      const active = activeId === `agent-${agent.id}`;
      return <li key={agent.id}>
        <button type="button" className={styles.teamRow} aria-current={active ? "true" : undefined} data-away={agent.away ? "" : undefined}
          aria-label={`${agent.name}, ${count} open${agent.away ? `, away, ${agent.away.toLowerCase()}` : ""}`} onClick={() => onOpen(agent.id)}>
          <Avatar name={agent.name} src={agent.avatar} size="sm" className={styles.teamFace} aria-hidden="true" />
          <span className={styles.teamName}>{agent.name.split(" ")[0]}</span>
          {agent.away
            ? <span className={styles.teamAway}>{agent.away}</span>
            : <span className={styles.load} aria-hidden="true"><span className={styles.loadFill} data-full={count >= CAPACITY ? "" : undefined} style={{ "--it-load": Math.min(1, count / CAPACITY) } as CSSProperties} /></span>}
          <span className={styles.teamCount}>{count}</span>
        </button>
      </li>;
    })}
  </ul>;
}

function Availability({ available, onChange, reduce }: { available: boolean; onChange: (next: boolean) => void; reduce: boolean }) {
  return <div className={styles.availability}>
    <span className={styles.availabilityText}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={available ? "on" : "off"} className={styles.availabilityLines} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : motionTokens.duration.instant } }} transition={{ duration: reduce ? 0 : motionTokens.duration.fast }}>
          <span className={styles.availabilityTitle}>{available ? "Available" : "Away"}</span>
          <span className={styles.availabilityDetail}>{available ? "New conversations reach you" : "Nothing new is assigned"}</span>
        </motion.span>
      </AnimatePresence>
    </span>
    <Switch checked={available} onCheckedChange={onChange} aria-label="Available for new conversations" />
  </div>;
}

/* ------------------------------------------------------------------------------------------------
 * InboxTriage
 * ---------------------------------------------------------------------------------------------- */

export function InboxTriage({
  defaultConversations = triageConversations, customers = triageCustomers, agents = triageAgents, tags = triageTags,
  currentAgent, workspace = "Fieldnote", onConversationsChange, className,
}: InboxTriageProps = {}) {
  const uid = useId();
  const reduce = useReducedMotion() ?? false;
  const me = currentAgent ?? agents[0]?.id ?? "";
  const meAgent = agents.find(agent => agent.id === me);
  const customerById = useMemo(() => new Map(customers.map(customer => [customer.id, customer])), [customers]);
  const agentById = useMemo(() => new Map(agents.map(agent => [agent.id, agent])), [agents]);
  const tagById = useMemo(() => new Map(tags.map(tag => [tag.id, tag])), [tags]);

  const [conversations, setConversations] = useState(defaultConversations);
  const [view, setView] = useState("inbox");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("newest");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(defaultConversations.find(item => item.status === "open")?.id ?? null);
  const [checked, setChecked] = useState<string[]>([]);
  const [pane, setPane] = useState<"list" | "thread">("list");
  const [toast, setToast] = useState<Toast | null>(null);
  const [fromPointer, setFromPointer] = useState(false);
  const [rowMotion, setRowMotion] = useState(false);
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [shortcuts, setShortcuts] = useState(false);
  const [available, setAvailable] = useState(true);
  const [signedOut, setSignedOut] = useState(false);
  const [workspaceId, setWorkspaceId] = useState("support");
  const [copied, setCopied] = useState(false);

  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const focusRow = useRef(false);
  const [fresh, setFresh] = useState<string[]>([]);
  const seq = useRef(0);
  const nextId = (prefix: string) => { seq.current += 1; return `${prefix}-${seq.current}`; };
  const toastSeq = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const shortcutsReturn = useRef<HTMLElement | null>(null);

  /* ---------------------------------------------------------------- Derived lists */

  const inView = useCallback((item: TriageConversation, viewId: string) => {
    if (viewId === "snoozed") return item.status === "snoozed";
    if (viewId === "resolved") return item.status === "resolved";
    if (item.status !== "open") return false;
    if (viewId === "mine") return item.assignee === me;
    if (viewId === "unassigned") return item.assignee === null;
    if (viewId.startsWith("agent-")) return item.assignee === viewId.slice(6);
    return true;
  }, [me]);

  const computeVisible = useCallback((list: TriageConversation[]) => {
    const needle = query.trim().toLowerCase();
    const rows = list.filter(item => {
      if (!inView(item, view)) return false;
      if (filter === "unread" && !item.unread) return false;
      if (filter === "risk" && !(item.sla !== undefined && item.sla < 30)) return false;
      if (!needle) return true;
      const customer = customerById.get(item.customer);
      return [item.subject, item.id, customer?.name, customer?.company, ...item.messages.map(message => message.body)].some(text => text?.toLowerCase().includes(needle));
    });
    return rows.sort((a, b) => sort === "newest" ? a.age - b.age : sort === "oldest" ? b.age - a.age : (a.sla ?? 1e6) - (b.sla ?? 1e6));
  }, [query, inView, view, filter, sort, customerById]);

  const visible = useMemo(() => computeVisible(conversations), [computeVisible, conversations]);
  const inViewRows = useMemo(() => conversations.filter(item => inView(item, view)), [conversations, inView, view]);
  const selected = visible.find(item => item.id === selectedId) ?? visible[0] ?? null;
  const selectedIndex = selected ? visible.indexOf(selected) : -1;
  const customer = selected ? customerById.get(selected.customer) : undefined;
  const openCount = (test: (item: TriageConversation) => boolean) => conversations.filter(item => item.status === "open" && test(item)).length;

  /* ---------------------------------------------------------------- State changes */

  const apply = (next: TriageConversation[]) => { setConversations(next); onConversationsChange?.(next); };

  /** A triage move: changes the list, keeps the selection on a neighbour when the open row leaves, and offers undo. */
  const commit = (text: string, mutate: (list: TriageConversation[]) => TriageConversation[], undoable = true) => {
    const before = conversations;
    const next = mutate(before);
    const nextVisible = computeVisible(next);
    if (selected && !nextVisible.some(item => item.id === selected.id)) {
      const index = visible.indexOf(selected);
      const neighbour = [...visible.slice(index + 1), ...visible.slice(0, index).reverse()].find(item => nextVisible.some(row => row.id === item.id));
      setSelectedId(neighbour?.id ?? null);
    }
    // Keep keyboard triage going: when focus is in the list, it follows the selection to the next row.
    if ((document.activeElement as HTMLElement | null)?.closest("[data-it-list]")) focusRow.current = true;
    setRowMotion(true);
    setFromPointer(false);
    apply(next);
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, text, snapshot: undoable ? before : [], select: selected?.id ?? null });
  };

  const patch = (ids: string[], change: (item: TriageConversation) => Partial<TriageConversation>) => (list: TriageConversation[]) =>
    list.map(item => ids.includes(item.id) ? { ...item, ...change(item) } : item);

  const undo = () => {
    if (!toast || !toast.snapshot.length) return;
    setRowMotion(true);
    apply(toast.snapshot);
    if (toast.select) setSelectedId(toast.select);
    setToast(null);
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(current => current?.id === toast.id ? null : current), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const subjectOf = (ids: string[]) => ids.length === 1 ? `“${conversations.find(item => item.id === ids[0])?.subject}”` : `${ids.length} conversations`;
  const resolve = (ids: string[]) => commit(`Resolved ${subjectOf(ids)}`, patch(ids, () => ({ status: "resolved", resolvedAt: "Just now", unread: false, sla: undefined })));
  const reopen = (ids: string[]) => commit(`Reopened ${subjectOf(ids)}`, patch(ids, () => ({ status: "open", snoozedUntil: undefined, resolvedAt: undefined })));
  const snooze = (ids: string[], optionId = "tomorrow") => {
    const option = snoozeOptions.find(item => item.id === optionId) ?? snoozeOptions[1];
    const until = option.id === "reply" ? "they reply" : option.id === "later" ? "5:00 PM today" : option.detail;
    commit(`Snoozed ${subjectOf(ids)} until ${until}`, patch(ids, () => ({ status: "snoozed", snoozedUntil: option.id === "reply" ? "Reply" : option.detail, unread: false })));
  };
  const assign = (ids: string[], agentId: string | null) => {
    const name = agentId ? agentId === me ? "you" : agentById.get(agentId)?.name ?? "" : "nobody";
    const event = (item: TriageConversation): TriageMessage[] => [...item.messages, { id: nextId(`e-${item.id}`), kind: "event", time: "Just now", body: agentId ? `Assigned to ${agentById.get(agentId)?.name}` : "Unassigned" }];
    commit(agentId ? `Assigned ${subjectOf(ids)} to ${name}` : `Unassigned ${subjectOf(ids)}`, patch(ids, item => item.assignee === agentId ? {} : { assignee: agentId, messages: event(item) }));
  };

  const select = (id: string, how: "pointer" | "keyboard", open = true) => {
    setFromPointer(how === "pointer" && !reduce);
    setSelectedId(id);
    setCopied(false);
    if (open) setPane("thread");
    const item = conversations.find(row => row.id === id);
    if (item?.unread) apply(conversations.map(row => row.id === id ? { ...row, unread: false } : row));
  };

  const step = (direction: 1 | -1, moveFocus: boolean) => {
    if (!visible.length) return;
    const index = selected ? visible.indexOf(selected) : -1;
    const next = visible[Math.min(visible.length - 1, Math.max(0, index + direction))];
    if (!next || next.id === selected?.id) return;
    focusRow.current = moveFocus;
    select(next.id, "keyboard", false);
  };

  useLayoutEffect(() => {
    if (!focusRow.current || !selected) return;
    focusRow.current = false;
    const row = rowRefs.current.get(selected.id);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "nearest" });
  });

  const changeView = (id: string) => {
    setView(id);
    setChecked([]);
    setRowMotion(false);
    setFromPointer(false);
    setPane("list");
    setSelectedId(conversations.find(item => inView(item, id))?.id ?? null);
  };

  const toggleCheck = (id: string) => setChecked(list => list.includes(id) ? list.filter(item => item !== id) : [...list, id]);
  const visibleChecked = checked.filter(id => visible.some(item => item.id === id));

  /* ---------------------------------------------------------------- Composer */

  const draft = selected ? drafts[selected.id] ?? "" : "";
  const setDraft = (value: string) => { if (selected) setDrafts(current => ({ ...current, [selected.id]: value })); };
  const send = () => {
    if (!selected || !draft.trim()) return;
    const id = nextId("m");
    setFresh(list => [...list, id]);
    const message: TriageMessage = { id, kind: mode === "note" ? "note" : "agent", author: me, time: "Just now", body: draft.trim() };
    const first = customer?.name.split(" ")[0] ?? "the customer";
    commit(mode === "note" ? "Note added" : `Reply sent to ${first}`, patch([selected.id], item => ({
      messages: [...item.messages, message],
      ...(mode === "reply" ? { sla: undefined, unread: false, assignee: item.assignee ?? me, age: 0, time: "Now" } : {}),
    })));
    setDraft("");
  };

  const insertMacro = (macroId: string) => {
    const macro = triageMacros.find(item => item.id === macroId);
    if (!macro || !customer) return;
    setMode("reply");
    setDraft(macro.body(customer.name.split(" ")[0]));
    requestAnimationFrame(() => composerRef.current?.focus());
  };

  const focusComposer = (next: "reply" | "note") => {
    setMode(next);
    setPane("thread");
    requestAnimationFrame(() => composerRef.current?.focus());
  };

  /* ---------------------------------------------------------------- Thread scroll */

  const threadRef = useEdgeFade<HTMLDivElement>([selected?.id]);
  const listRef = useEdgeFade<HTMLDivElement>([view]);
  const messageCount = selected?.messages.length ?? 0;
  const lastSelected = useRef<string | null>(null);
  useLayoutEffect(() => {
    const element = threadRef.current;
    if (!element) return;
    const changed = lastSelected.current !== (selected?.id ?? null);
    lastSelected.current = selected?.id ?? null;
    element.scrollTo({ top: element.scrollHeight, behavior: changed || reduce ? "auto" : "smooth" });
  }, [selected?.id, messageCount, reduce, threadRef]);

  /* ---------------------------------------------------------------- Keyboard */

  const openShortcuts = () => { shortcutsReturn.current = document.activeElement as HTMLElement | null; setShortcuts(true); };

  const onPageKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || shortcuts) return;
    const target = event.target as HTMLElement;
    if (isTyping(target) || target.closest("[role=menu]")) return;
    const inList = !!target.closest("[data-it-list]");
    const key = event.key;
    const run = (fn: () => void) => { event.preventDefault(); fn(); };
    if (key === "ArrowDown" && inList) return run(() => step(1, true));
    if (key === "ArrowUp" && inList) return run(() => step(-1, true));
    if (key === "j") return run(() => step(1, inList));
    if (key === "k") return run(() => step(-1, inList));
    if (key === "/") return run(() => searchRef.current?.focus());
    if (key === "?") return run(openShortcuts);
    if (key === "Escape") {
      if (checked.length) return run(() => setChecked([]));
      if (pane === "thread") return run(() => { setPane("list"); focusRow.current = true; });
      return;
    }
    if (!selected) return;
    const targets = visibleChecked.length ? visibleChecked : [selected.id];
    if (key === "e") return run(() => selected.status === "open" || visibleChecked.length ? resolve(targets) : reopen(targets));
    if (key === "h" && selected.status === "open") return run(() => snooze(targets));
    if (key === "a") return run(() => assign(targets, me));
    if (key === "x") return run(() => toggleCheck(selected.id));
    if (key === "r") return run(() => focusComposer("reply"));
    if (key === "n") return run(() => focusComposer("note"));
  };

  /* ---------------------------------------------------------------- Sidebar config */

  const teammates = agents.filter(agent => agent.id !== me);
  const loadByAgent = new Map(agents.map(agent => [agent.id, openCount(item => item.assignee === agent.id)]));
  const sections: ScreenShellSection[] = teammates.length ? [
    { id: "team", label: "Team", icon: Users, items: [], content: <TeamLoad agents={teammates} counts={loadByAgent} activeId={view} onOpen={id => changeView(`agent-${id}`)} /> },
  ] : [];
  const navItems = [
    { id: "inbox", label: "Inbox", icon: Inbox, count: openCount(() => true) || undefined },
    { id: "mine", label: "Assigned to me", icon: CircleUserRound, count: openCount(item => item.assignee === me) || undefined },
    { id: "unassigned", label: "Unassigned", icon: CircleDashed, count: openCount(item => item.assignee === null) || undefined },
    { id: "snoozed", label: "Snoozed", icon: Clock3, count: conversations.filter(item => item.status === "snoozed").length || undefined },
    { id: "resolved", label: "Resolved", icon: CircleCheck },
  ];
  const viewAgent = view.startsWith("agent-") ? agentById.get(view.slice(6)) : undefined;
  const viewLabel = viewAgent ? viewAgent.name : navItems.find(item => item.id === view)?.label ?? "Inbox";
  const unreadCount = inViewRows.filter(item => item.unread).length;
  const riskCount = inViewRows.filter(item => item.sla !== undefined && item.sla < 30).length;

  /* ---------------------------------------------------------------- Page */

  const blocked = signedOut || workspaceId !== "support";
  const rowExit = { exit: (animate: boolean) => animate && !reduce ? { height: 0, opacity: 0, transition: { height: motionTokens.spring.smooth, opacity: { duration: motionTokens.duration.exit } } } : { height: 0, opacity: 0, transition: instant } };
  const allChecked = visibleChecked.length > 0 && visibleChecked.length === visible.length;

  const list = <section className={styles.list} aria-label="Conversations">
    <div className={styles.toolbar}>
      <AnimatePresence initial={false}>
        {visibleChecked.length
          ? <motion.div key="bulk" className={styles.toolbarLayer} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={reduce ? instant : { duration: motionTokens.duration.fast }}>
            <span className={styles.bulkCheck}>
              <Checkbox checked={allChecked ? true : "indeterminate"} aria-label={allChecked ? "Clear selection" : "Select all"}
                onCheckedChange={() => setChecked(allChecked ? [] : visible.map(item => item.id))} />
            </span>
            <span className={styles.bulkCount}>{visibleChecked.length} selected</span>
            <span className={styles.bulkActions}>
              <Tooltip content="Assign to me (A)"><Button variant="ghost" size="sm" className={styles.iconButton} aria-label="Assign to me" onClick={() => { assign(visibleChecked, me); setChecked([]); }}><UserRoundCheck size={16} strokeWidth={1.75} aria-hidden="true" /></Button></Tooltip>
              {view !== "snoozed" && view !== "resolved" && <Tooltip content="Snooze until tomorrow (H)"><Button variant="ghost" size="sm" className={styles.iconButton} aria-label="Snooze until tomorrow" onClick={() => { snooze(visibleChecked); setChecked([]); }}><Clock3 size={16} strokeWidth={1.75} aria-hidden="true" /></Button></Tooltip>}
              {view === "resolved"
                ? <Tooltip content="Reopen (E)"><Button variant="ghost" size="sm" className={styles.iconButton} aria-label="Reopen" onClick={() => { reopen(visibleChecked); setChecked([]); }}><Inbox size={16} strokeWidth={1.75} aria-hidden="true" /></Button></Tooltip>
                : <Tooltip content="Resolve (E)"><Button variant="ghost" size="sm" className={styles.iconButton} aria-label="Resolve" onClick={() => { resolve(visibleChecked); setChecked([]); }}><Check size={16} strokeWidth={1.75} aria-hidden="true" /></Button></Tooltip>}
              <Button variant="ghost" size="sm" className={styles.iconButton} aria-label="Clear selection" onClick={() => setChecked([])}><X size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
            </span>
          </motion.div>
          : <motion.div key="tools" className={styles.toolbarLayer} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={reduce ? instant : { duration: motionTokens.duration.fast }}>
            <div className={styles.search}>
              <SearchField ref={searchRef} label="Search conversations" placeholder="Search" value={query} autoComplete="off" spellCheck={false}
                onValueChange={value => { setRowMotion(false); setQuery(value); }}
                onKeyDown={event => {
                  if (event.key === "Escape") { event.preventDefault(); if (query) setQuery(""); else event.currentTarget.blur(); }
                  if (event.key === "ArrowDown" || event.key === "Enter") { event.preventDefault(); if (visible[0]) { focusRow.current = true; select(visible[0].id, "keyboard", false); } }
                }} />
            </div>
            <DropdownMenu label={sortLabels[sort]} icon={<ArrowUpDown size={16} strokeWidth={1.75} />}
              items={(Object.keys(sortLabels) as Sort[]).map(option => ({ label: sortLabels[option], icon: sort === option ? <Check size={16} strokeWidth={1.75} /> : undefined, onSelect: () => { setSort(option); setRowMotion(false); } }))} />
          </motion.div>}
      </AnimatePresence>
    </div>

    <div className={styles.filters}>
      <SegmentedControl fullWidth label="Filter conversations" value={filter} onValueChange={value => { setFilter(value as Filter); setRowMotion(false); }}
        options={([["all", "All", inViewRows.length], ["unread", "Unread", unreadCount], ["risk", "Due soon", riskCount]] as [Filter, string, number][])
          .map(([value, label, count]) => ({ value, label, accessory: <span className={styles.segmentCount}>{count}</span> }))} />
    </div>

    <div ref={listRef} className={styles.scroller} data-it-list="" data-selecting={visibleChecked.length ? "" : undefined}>
      <motion.ul key={`${view}|${filter}|${sort}`} className={styles.rows} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: motionTokens.duration.fast }}>
        <AnimatePresence initial={false} custom={rowMotion}>
          {visible.map(item => {
            const person = customerById.get(item.customer);
            const owner = item.assignee ? agentById.get(item.assignee) : undefined;
            const active = item.id === selected?.id;
            const isChecked = checked.includes(item.id);
            const last = [...item.messages].reverse().find(message => message.kind !== "event");
            return <motion.li key={item.id} className={styles.rowItem} custom={rowMotion} variants={rowExit}
              initial={rowMotion && !reduce ? { height: 0, opacity: 0 } : false} animate={{ height: "auto", opacity: 1, transition: rowMotion && !reduce ? { height: motionTokens.spring.smooth, opacity: { duration: motionTokens.duration.standard } } : instant }} exit="exit">
              <div className={styles.row} data-active={active ? "" : undefined} data-unread={item.unread ? "" : undefined} data-checked={isChecked ? "" : undefined}>
                <button ref={node => { if (node) rowRefs.current.set(item.id, node); else rowRefs.current.delete(item.id); }} type="button" className={styles.rowButton}
                  aria-current={active ? "true" : undefined} tabIndex={active || (!selected && item === visible[0]) ? 0 : -1}
                  aria-label={`${person?.name}, ${item.subject}${item.unread ? ", unread" : ""}, ${owner ? `assigned to ${owner.id === me ? "you" : owner.name}` : "unassigned"}`}
                  onClick={event => select(item.id, event.detail === 0 ? "keyboard" : "pointer")}>
                  <span className={styles.rowFace}>{person && <Avatar name={person.name} src={person.avatar} size="sm" aria-hidden="true" />}</span>
                  <span className={styles.rowMain}>
                    <span className={styles.rowTop}>
                      <span className={styles.rowName}>{person?.name}</span>
                      <span className={styles.rowCompany}>{person?.company}</span>
                      <span className={styles.rowTime}>{item.time}</span>
                    </span>
                    <span className={styles.rowSubject}>{item.subject}</span>
                    <span className={styles.rowPreview}>{last?.kind === "agent" ? `You: ${last.body}` : last?.kind === "note" ? `Note: ${last.body}` : last?.body}</span>
                    <span className={styles.rowMeta}>
                      <span className={styles.rowGlyph} title={priorityLabels[item.priority]}><PriorityIcon priority={item.priority} /></span>
                      <span className={styles.rowGlyph} title={channelLabels[item.channel]}><ChannelIcon channel={item.channel} size={14} /></span>
                      {item.status === "snoozed" ? <span className={styles.metaText}><Clock3 size={12} strokeWidth={1.75} aria-hidden="true" />{item.snoozedUntil === "Reply" ? "Until they reply" : `Until ${item.snoozedUntil}`}</span>
                        : item.status === "resolved" ? <span className={styles.metaText}><CircleCheck size={12} strokeWidth={1.75} aria-hidden="true" />Resolved {item.resolvedAt?.toLowerCase() === "just now" ? "just now" : item.resolvedAt}</span>
                        : item.sla !== undefined && <SlaBadge minutes={item.sla} />}
                      <span className={styles.rowOwner} title={owner ? owner.name : "Unassigned"}>{owner ? <MiniFace agent={owner} /> : <CircleDashed size={16} strokeWidth={1.75} className={styles.nobody} aria-hidden="true" />}</span>
                    </span>
                  </span>
                </button>
                <span className={styles.rowCheck}>
                  <Checkbox checked={isChecked} aria-label={`Select ${item.subject}`} tabIndex={-1} onCheckedChange={() => toggleCheck(item.id)} />
                </span>
              </div>
            </motion.li>;
          })}
        </AnimatePresence>
      </motion.ul>
      <AnimatePresence initial={false}>
        {!visible.length && <motion.div key="empty" className={styles.empty} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : motionTokens.duration.exit } }} transition={{ duration: reduce ? 0 : motionTokens.duration.standard }}>
          <CircleCheck size={20} strokeWidth={1.75} aria-hidden="true" />
          <p className={styles.emptyTitle}>{query ? `No matches for “${query.trim()}”` : view === "snoozed" ? "Nothing snoozed" : view === "resolved" ? "Nothing resolved yet" : filter !== "all" ? "Nothing here right now" : "You're all caught up"}</p>
          <p className={styles.emptyBody}>{query ? "Try a name, company or ticket number." : filter !== "all" ? "Switch back to all conversations." : "New conversations land here as they come in."}</p>
          {(query || filter !== "all") && <Button variant="secondary" size="sm" onClick={() => { setQuery(""); setFilter("all"); }}>Show all</Button>}
        </motion.div>}
      </AnimatePresence>
    </div>

    <div className={styles.toastSlot} role="status" aria-live="polite">
      <AnimatePresence>
        {toast && <motion.div key={toast.id} className={styles.toast} initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : motionTokens.duration.exit } }} transition={reduce ? instant : motionTokens.spring.snappy}>
          <span className={styles.toastText}>{toast.text}</span>
          {toast.snapshot.length > 0 && <button type="button" className={styles.toastUndo} onClick={undo}>Undo</button>}
        </motion.div>}
      </AnimatePresence>
    </div>
  </section>;

  const owner = selected?.assignee ? agentById.get(selected.assignee) : undefined;
  const snoozeLabel = (option: (typeof snoozeOptions)[number]) => option.id === "reply" ? option.label : `${option.label}, ${option.detail}`;

  const thread = <section className={styles.thread} aria-label="Conversation">
    {selected && customer ? <>
      <div className={styles.toolbar}>
        <div className={styles.toolbarLayer}>
          <Button variant="ghost" size="sm" className={cx(styles.iconButton, styles.back)} aria-label="Back to conversations" onClick={() => { setPane("list"); focusRow.current = true; }}><ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
          <span className={styles.stepper}>
            <Tooltip content="Previous (K)"><Button variant="ghost" size="sm" className={styles.iconButton} aria-label="Previous conversation" disabled={selectedIndex <= 0} onClick={() => step(-1, false)}><ChevronUp size={16} strokeWidth={1.75} aria-hidden="true" /></Button></Tooltip>
            <Tooltip content="Next (J)"><Button variant="ghost" size="sm" className={styles.iconButton} aria-label="Next conversation" disabled={selectedIndex >= visible.length - 1} onClick={() => step(1, false)}><ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" /></Button></Tooltip>
            <span className={styles.position}>{selectedIndex + 1} of {visible.length}</span>
          </span>
          <span className={styles.threadActions}>
            <DropdownMenu label={owner ? owner.id === me ? "You" : owner.name.split(" ")[0] : "Assign"}
              icon={owner ? <MiniFace agent={owner} /> : <CircleDashed size={16} strokeWidth={1.75} />}
              items={[
                ...agents.map(agent => ({ label: agent.id === me ? `${agent.name} (you)` : agent.name, icon: <MiniFace agent={agent} />, onSelect: () => assign([selected.id], agent.id) })),
                ...(selected.assignee ? [{ label: "Unassign", icon: <CircleDashed size={16} strokeWidth={1.75} />, separatorBefore: true, onSelect: () => assign([selected.id], null) }] : []),
              ]} />
            {selected.status === "open" && <span className={styles.snooze}>
              <DropdownMenu label="Snooze" icon={<Clock3 size={16} strokeWidth={1.75} />}
                items={snoozeOptions.map(option => ({ label: snoozeLabel(option), onSelect: () => snooze([selected.id], option.id) }))} />
            </span>}
            {selected.status === "open"
              ? <Button variant="primary" size="sm" className={styles.resolve} aria-label="Resolve" onClick={() => resolve([selected.id])}><Check size={16} strokeWidth={1.75} aria-hidden="true" /><span className={styles.buttonText}>Resolve</span></Button>
              : <Button variant="secondary" size="sm" className={styles.resolve} aria-label="Reopen" onClick={() => reopen([selected.id])}><Inbox size={16} strokeWidth={1.75} aria-hidden="true" /><span className={styles.buttonText}>Reopen</span></Button>}
          </span>
        </div>
      </div>

      <motion.div key={selected.id} className={styles.threadBody} initial={fromPointer ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: motionTokens.duration.fast }}>
        <div ref={threadRef} className={styles.threadScroll}>
          <header className={styles.subject}>
            <h2 className={styles.subjectTitle}>{selected.subject}</h2>
            <p className={styles.subjectMeta}>
              <span className={styles.ticket}>#{selected.id}</span>
              <span className={styles.metaItem}><ChannelIcon channel={selected.channel} size={14} />{channelLabels[selected.channel]}</span>
              <span className={styles.metaItem}><PriorityIcon priority={selected.priority} />{priorityLabels[selected.priority]}</span>
              {selected.status === "open" && selected.sla !== undefined && <SlaBadge minutes={selected.sla} />}
              {selected.status === "snoozed" && <span className={styles.metaItem}><Clock3 size={14} strokeWidth={1.75} aria-hidden="true" />Snoozed until {selected.snoozedUntil === "Reply" ? "they reply" : selected.snoozedUntil}</span>}
              {selected.status === "resolved" && <span className={styles.metaItem}><CircleCheck size={14} strokeWidth={1.75} aria-hidden="true" />Resolved</span>}
            </p>
          </header>
          <ol className={styles.messages}>
            {selected.messages.map(message => {
              const isNew = fresh.includes(message.id);
              const enter = isNew && !reduce ? { opacity: 0, y: 6 } : false;
              if (message.kind === "event") return <motion.li key={message.id} className={styles.event} initial={enter} animate={{ opacity: 1, y: 0 }} transition={motionTokens.spring.snappy}>
                <span className={styles.eventLine} aria-hidden="true" /><span>{message.body}</span><span className={styles.eventTime}>{message.time}</span><span className={styles.eventLine} aria-hidden="true" />
              </motion.li>;
              const agent = message.author ? agentById.get(message.author) : undefined;
              const name = message.kind === "customer" ? customer.name : agent?.name ?? "Agent";
              return <motion.li key={message.id} className={styles.message} data-kind={message.kind} initial={enter} animate={{ opacity: 1, y: 0 }} transition={motionTokens.spring.snappy}>
                <Avatar name={name} src={message.kind === "customer" ? customer.avatar : agent?.avatar} size="sm" aria-hidden="true" />
                <div className={styles.messageMain}>
                  <p className={styles.messageHead}>
                    <span className={styles.messageName}>{name}</span>
                    {message.kind === "note" ? <span className={styles.noteLabel}><StickyNote size={12} strokeWidth={1.75} aria-hidden="true" />Internal note</span>
                      : <span className={styles.messageVia}>{message.kind === "customer" ? customer.company : agent?.id === me ? "You" : agent?.role}</span>}
                    <span className={styles.messageTime}>{message.time}</span>
                  </p>
                  {message.body.split("\n\n").map((paragraph, index) => <p key={index} className={styles.messageBody}>{paragraph}</p>)}
                </div>
              </motion.li>;
            })}
          </ol>
        </div>
      </motion.div>

      <form className={styles.composer} data-mode={mode} onSubmit={event => { event.preventDefault(); send(); }}>
        <div className={styles.composerTop}>
          <SegmentedControl label="Message type" value={mode} onValueChange={value => setMode(value as "reply" | "note")}
            options={[{ value: "reply", label: "Reply" }, { value: "note", label: "Internal note" }]} />
          <span className={styles.recipient}>{mode === "note" ? "Only your team sees notes" : selected.channel === "email" ? `To ${customer.email}` : selected.channel === "x" ? "Reply on X as @fieldnote" : selected.channel === "github" ? "Reply in fieldnote/sdk discussions" : "Reply in live chat"}</span>
        </div>
        <textarea ref={composerRef} className={styles.textarea} rows={3} value={draft} aria-label={mode === "note" ? "Internal note" : `Reply to ${customer.name}`}
          placeholder={mode === "note" ? "Add a note for your team" : `Write a reply to ${customer.name.split(" ")[0]}`}
          onChange={event => setDraft(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); send(); }
            if (event.key === "Escape") { event.preventDefault(); event.currentTarget.blur(); }
          }} />
        <div className={styles.composerFoot}>
          <DropdownMenu label="Saved reply" icon={<Plus size={16} strokeWidth={1.75} />} items={triageMacros.map(macro => ({ label: macro.label, onSelect: () => insertMacro(macro.id) }))} />
          <span className={styles.hint}><Kbd keys="mod+enter" size="sm" /></span>
          <Button type="submit" variant="primary" size="sm" disabled={!draft.trim()} className={styles.send}>
            {mode === "note" ? <StickyNote size={16} strokeWidth={1.75} aria-hidden="true" /> : <Send size={16} strokeWidth={1.75} aria-hidden="true" />}{mode === "note" ? "Add note" : "Send"}
          </Button>
        </div>
      </form>
    </> : <div className={styles.noThread}>
      <Inbox size={20} strokeWidth={1.75} aria-hidden="true" />
      <p className={styles.emptyTitle}>No conversation open</p>
      <p className={styles.emptyBody}>Pick one from the list to read and reply.</p>
    </div>}
  </section>;

  /* ---------------------------------------------------------------- Customer panel */

  const panel = selected && customer ? <div className={styles.panel}>
    <div className={styles.profile}>
      <Avatar name={customer.name} src={customer.avatar} size="lg" aria-hidden="true" />
      <div className={styles.profileText}>
        <p className={styles.profileName}>{customer.name}</p>
        <p className={styles.profileEmail}>
          <span className={styles.truncate}>{customer.email}</span>
          <button type="button" className={styles.copy} aria-label={copied ? "Email copied" : "Copy email"} onClick={() => {
            try { void navigator.clipboard?.writeText(customer.email).catch(() => undefined); } catch { /* clipboard unavailable */ }
            setCopied(true);
          }}>
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span key={copied ? "done" : "copy"} className={styles.copyIcon} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0 : motionTokens.duration.fast }}>
                {copied ? <Check size={14} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={14} strokeWidth={1.75} aria-hidden="true" />}
              </motion.span>
            </AnimatePresence>
          </button>
        </p>
      </div>
    </div>

    <dl className={styles.facts}>
      <dt>Company</dt><dd>{customer.company}</dd>
      <dt>Plan</dt><dd>{customer.plan}, {customer.seats} {customer.seats === 1 ? "seat" : "seats"}</dd>
      <dt>Local time</dt><dd>{customer.localTime} in {customer.location}</dd>
      <dt>Customer since</dt><dd>{customer.since}</dd>
    </dl>

    <section className={styles.block} aria-labelledby={`${uid}-billing`}>
      <h3 id={`${uid}-billing`} className={styles.blockTitle}><StripeMark />Billing</h3>
      <dl className={styles.facts}>
        <dt>MRR</dt><dd className={styles.num}>{customer.mrr ? `$${customer.mrr.toLocaleString("en-US")}` : "Trial"}</dd>
        <dt>Last invoice</dt><dd>{customer.lastInvoice}</dd>
        <dt>Next invoice</dt><dd>{customer.nextInvoice}</dd>
      </dl>
      {customer.duplicateCharge && <div className={styles.callout} data-tone={selected.refunded ? "success" : "warning"}>
        <p className={styles.calloutText}>{selected.refunded ? <CircleCheck size={16} strokeWidth={1.75} className={styles.calloutIcon} aria-hidden="true" /> : <CircleAlert size={16} strokeWidth={1.75} className={styles.calloutIcon} aria-hidden="true" />}{selected.refunded ? `Refunded $${customer.duplicateCharge.toFixed(2)} to the card ending 4242. This preview does not reach Stripe.` : `Duplicate charge of $${customer.duplicateCharge.toFixed(2)} on Nov 1.`}</p>
        {!selected.refunded && <Button variant="secondary" size="sm" onClick={() => commit("Refund issued (simulated)", patch([selected.id], item => ({
          refunded: true, messages: [...item.messages, { id: nextId("e"), kind: "event", time: "Just now", body: `Refunded $${customer.duplicateCharge!.toFixed(2)} in Stripe` }],
        })))}>Refund ${customer.duplicateCharge.toFixed(2)}</Button>}
      </div>}
    </section>

    <section className={styles.block} aria-labelledby={`${uid}-priority`}>
      <h3 id={`${uid}-priority`} className={styles.blockTitle}>Priority</h3>
      <SegmentedControl fullWidth label="Priority" value={selected.priority}
        onValueChange={value => { const option = value as TriagePriority; if (selected.priority !== option) commit(`Priority set to ${priorityLabels[option].toLowerCase()}`, patch([selected.id], () => ({ priority: option }))); }}
        options={(Object.keys(priorityLabels) as TriagePriority[]).map(option => ({ value: option, label: priorityLabels[option] }))} />
    </section>

    <section className={styles.block} aria-labelledby={`${uid}-tags`}>
      <h3 id={`${uid}-tags`} className={styles.blockTitle}>Tags</h3>
      <div className={styles.tagList}>
        {selected.tags.map(id => tagById.get(id)).filter((tag): tag is TriageTag => !!tag).map(tag => <span key={tag.id} className={styles.tagEdit}>
          <TagBadge tag={tag} />
          <button type="button" className={styles.tagRemove} aria-label={`Remove ${tag.label}`} onClick={() => commit(`Removed ${tag.label}`, patch([selected.id], item => ({ tags: item.tags.filter(entry => entry !== tag.id) })))}><X size={12} strokeWidth={1.75} aria-hidden="true" /></button>
        </span>)}
        {tags.some(tag => !selected.tags.includes(tag.id)) && <DropdownMenu label="Add tag" icon={<Plus size={16} strokeWidth={1.75} />}
          items={tags.filter(tag => !selected.tags.includes(tag.id)).map(tag => ({
            label: tag.label, icon: <span className={styles.tagMenuIcon} style={{ "--it-tone": `var(--tone-${tag.tone})` } as CSSProperties}><TagIcon tag={tag} size={16} /></span>,
            onSelect: () => commit(`Tagged ${tag.label}`, patch([selected.id], item => ({ tags: [...item.tags, tag.id] }))),
          }))} />}
      </div>
    </section>

    <section className={styles.block} aria-labelledby={`${uid}-issue`}>
      <h3 id={`${uid}-issue`} className={styles.blockTitle}><GitHubIcon size={14} className={styles.blockIcon} />Linked issue</h3>
      {selected.issue ? <div className={styles.issue}>
        <p className={styles.issueTop}><span className={styles.issueRef}>{selected.issue.repo}#{selected.issue.number}</span><Badge size="sm" tone={selected.issue.state === "open" ? "success" : "neutral"}>{selected.issue.state === "open" ? "Open" : "Closed"}</Badge></p>
        <p className={styles.issueTitle}>{selected.issue.title}</p>
        <button type="button" className={styles.textButton} onClick={() => commit("Issue unlinked", patch([selected.id], () => ({ issue: undefined })))}>Unlink</button>
      </div> : <div className={styles.issueEmpty}>
        <p className={styles.emptyBody}>Track this with engineering.</p>
        <Button variant="secondary" size="sm" onClick={() => commit(`Created fieldnote/app#${2340 + Number(selected.id) % 60}`, patch([selected.id], item => ({
          issue: { repo: "fieldnote/app", number: 2340 + Number(item.id) % 60, title: item.subject, state: "open" },
          messages: [...item.messages, { id: nextId("e"), kind: "event", time: "Just now", body: `Linked fieldnote/app#${2340 + Number(item.id) % 60}` }],
        })))}><Plus size={16} strokeWidth={1.75} aria-hidden="true" />Create issue</Button>
      </div>}
    </section>

    <section className={styles.block} aria-labelledby={`${uid}-history`}>
      <h3 id={`${uid}-history`} className={styles.blockTitle}>Other conversations</h3>
      <ul className={styles.history}>
        {conversations.filter(item => item.customer === customer.id && item.id !== selected.id).map(item => <li key={item.id}>
          <button type="button" className={styles.historyRow} onClick={() => {
            const target = item.status === "open" ? "inbox" : item.status;
            setView(target); setFilter("all"); setQuery(""); setChecked([]); setRowMotion(false); select(item.id, "keyboard");
          }}>
            <span className={styles.historySubject}>{item.subject}</span>
            <span className={styles.historyMeta}>{item.status === "open" ? "Open" : item.status === "snoozed" ? "Snoozed" : "Resolved"}, {item.time}</span>
          </button>
        </li>)}
        {customer.history?.map(item => <li key={item.subject} className={styles.historyStatic}>
          <span className={styles.historySubject}>{item.subject}</span>
          <span className={styles.historyMeta}>Resolved, {item.date}</span>
        </li>)}
        {!customer.history?.length && !conversations.some(item => item.customer === customer.id && item.id !== selected.id) && <li className={styles.historyStatic}><span className={styles.historyMeta}>First conversation with {customer.name.split(" ")[0]}</span></li>}
      </ul>
    </section>
  </div> : <div className={styles.panel}><p className={styles.emptyBody}>Open a conversation to see the customer.</p></div>;

  /* ---------------------------------------------------------------- Shortcuts dialog */

  const dialogRef = useRef<HTMLDivElement>(null);
  const closeShortcuts = () => { setShortcuts(false); const back = shortcutsReturn.current; if (back?.isConnected) requestAnimationFrame(() => back.focus({ preventScroll: true })); };
  useEffect(() => { if (shortcuts) requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLElement>("button")?.focus()); }, [shortcuts]);
  const keys: [string, string][] = [
    ["j", "Next conversation"], ["k", "Previous conversation"], ["e", "Resolve or reopen"], ["h", "Snooze until tomorrow"], ["a", "Assign to me"],
    ["x", "Select for bulk actions"], ["r", "Reply"], ["n", "Internal note"], ["mod+enter", "Send"], ["/", "Search"], ["esc", "Clear or go back"],
  ];

  const notice = signedOut
    ? <div className={styles.notice}><p className={styles.emptyTitle}>You signed out of {workspace}</p><p className={styles.emptyBody}>This is a local preview, so nothing left this page.</p><Button variant="secondary" size="sm" onClick={() => setSignedOut(false)}>Sign back in</Button></div>
    : <div className={styles.notice}><p className={styles.emptyTitle}>No sales conversations yet</p><p className={styles.emptyBody}>Connect a sales inbox and new leads show up here.</p><Button variant="secondary" size="sm" onClick={() => setWorkspaceId("support")}>Back to support</Button></div>;

  return <div className={cx(styles.root, className)}>
    <ScreenShell
      aria-label={`${workspace} support`}
      workspace={{
        name: `${workspace} support`, activeId: workspaceId, onSelect: id => setWorkspaceId(id),
        mark: workspaceId === "sales" ? <ScreenShellMark name={workspace} variant="pocket" tone="amber" /> : <ScreenShellMark name={workspace} variant="frame" tone="rose" />,
        options: [
          { id: "support", name: `${workspace} support`, detail: `Business plan, ${agents.length} agents`, mark: <ScreenShellMark name={workspace} variant="frame" tone="rose" size={24} /> },
          { id: "sales", name: `${workspace} sales`, detail: "Starter plan, 2 agents", mark: <ScreenShellMark name={workspace} variant="pocket" tone="amber" size={24} /> },
        ],
      }}
      nav={navItems}
      sections={blocked ? [] : sections}
      activeId={view}
      onNavigate={id => changeView(id)}
      search={false}
      sidebarFooter={blocked ? undefined : <Availability available={available} onChange={setAvailable} reduce={reduce} />}
      account={meAgent ? {
        name: meAgent.name, detail: meAgent.role, avatar: meAgent.avatar,
        menu: [
          { id: "shortcuts", label: "Keyboard shortcuts", icon: Keyboard, shortcut: "?", onSelect: openShortcuts },
          { id: "out", label: "Sign out", icon: LogOut, danger: true, separatorBefore: true, onSelect: () => setSignedOut(true) },
        ],
      } : undefined}
      header={{
        breadcrumbs: [{ id: "ws", label: workspaceId === "sales" ? `${workspace} sales` : `${workspace} support`, onSelect: () => changeView("inbox") }],
        title: blocked ? "Inbox" : viewLabel,
        meta: blocked ? undefined : `${inViewRows.length} ${view === "snoozed" ? "snoozed" : view === "resolved" ? "resolved" : "open"}`,
        actions: blocked ? undefined : <ScreenShellButton variant="ghost" icon={Keyboard} iconOnly aria-label="Keyboard shortcuts" onClick={openShortcuts} />,
      }}
      rightPanel={blocked ? undefined : { label: "Customer", content: panel, defaultWidth: 320, minWidth: 288, maxWidth: 420 }}
      scroll={false}
      padding="none"
    >
      {blocked ? notice : <div className={styles.page} data-pane={pane} onKeyDown={onPageKey}>
        {list}
        {thread}
        <AnimatePresence>
          {shortcuts && <motion.div key="scrim" className={styles.scrim} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0 : motionTokens.duration.fast }} onClick={closeShortcuts}>
            <motion.div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={`${uid}-keys`} className={styles.dialog} onClick={event => event.stopPropagation()}
              onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeShortcuts(); } if (event.key === "Tab") event.preventDefault(); }}
              initial={reduce ? false : { opacity: 0, scale: .98, y: 4 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: reduce ? 1 : .98 }}
              transition={reduce ? instant : { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] }}>
              <div className={styles.dialogHead}>
                <h2 id={`${uid}-keys`} className={styles.dialogTitle}>Keyboard shortcuts</h2>
                <Button variant="ghost" size="sm" className={styles.iconButton} aria-label="Close" onClick={closeShortcuts}><X size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
              </div>
              <dl className={styles.keys}>
                {keys.map(([combo, label]) => <div key={label} className={styles.keyRow}><dt>{label}</dt><dd><Kbd keys={combo} size="sm" /></dd></div>)}
              </dl>
            </motion.div>
          </motion.div>}
        </AnimatePresence>
      </div>}
    </ScreenShell>
  </div>;
}

export default InboxTriage;
