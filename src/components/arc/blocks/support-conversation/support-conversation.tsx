"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent as ReactDragEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AtSign, BookOpen, CalendarClock, Check, ChevronDown, ChevronUp, CircleCheck, CircleDashed, Clock3, CreditCard, FileText, Flag, Inbox, Keyboard, Lock, Mail,
  MessageCircle, MessageSquareText, MessagesSquare, Moon, Paperclip, RotateCcw, Sun, Timer, X, Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { Button } from "../../button/button";
import { Kbd } from "../../kbd/kbd";
import { SearchField } from "../../search-field/search-field";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Tooltip } from "../../tooltip/tooltip";
import { ScreenShell, ScreenShellButton, ScreenShellMark, useScreenShell } from "../../screen-shell/screen-shell";
import type { ScreenShellNavItem, ScreenShellSection } from "../../screen-shell/screen-shell";
import { supportAgents, supportArticles, supportConversations, supportCustomers, supportTeams, savedReplies } from "./support-conversation-data";
import type { SupportAgent, SupportAttachment, SupportChannel, SupportConversationRecord, SupportCustomer, SupportItem, SupportStatus, SupportTeam } from "./support-conversation-data";
import { CalendarShot, Face, MenuPanel, cx, useEdgeFade } from "./support-conversation-parts";
import { CustomerPanel } from "./support-conversation-panel";
import styles from "./support-conversation.module.css";

/**
 * A helpdesk conversation screen inside the Arc screen shell. Inbox views, the customers waiting on you (with the time
 * left to reply) and teams sit in the sidebar, the page is one
 * live conversation with a reply and internal note composer, and the shell's right panel holds the customer: profile,
 * apps, linked issue, past conversations, a note and an activity timeline.
 *
 * Replies on live chat are seen and answered by the sample customer. Saved replies (also on "/"), help articles and files
 * (pick or drop them on the page) go into the composer. Assign, snooze, close and reopen from the header. J and K walk
 * the queue, R and N focus the composer, E closes or reopens, Cmd+Enter sends, and ? lists every shortcut.
 */

export type { SupportAgent, SupportArticle, SupportAttachment, SupportChannel, SupportConversationRecord, SupportCustomer, SupportItem, SupportStatus, SupportTeam } from "./support-conversation-data";

export interface SupportConversationProps {
  /** Called with the text of each reply you send. */
  onSend?: (message: string) => void;
  /** Called when the open conversation is closed (true) or reopened (false). */
  onResolve?: (resolved: boolean) => void;
  /** Starting conversations. Defaults to the Kitewing support sample. */
  defaultConversations?: SupportConversationRecord[];
  customers?: SupportCustomer[];
  /** Teammates for the assign menu. The first one is you unless currentAgent is set. */
  agents?: SupportAgent[];
  currentAgent?: string;
  /** The conversation open on first render. Defaults to the first one. */
  defaultConversationId?: string;
  /** Workspace name in the sidebar and the trail. */
  workspace?: string;
  className?: string;
}

type ViewId = "inbox" | "mentions" | "unassigned" | "all" | "snoozed" | "closed" | `team-${SupportTeam}`;
type Draft = { text: string; files: SupportAttachment[]; article?: string };
type MenuKind = "assign" | "snooze" | "saved" | "article";

const emptyDraft: Draft = { text: "", files: [] };
const snoozeOptions = ["In 1 hour", "Tomorrow at 9:00", "Monday at 9:00", "Until they reply"];
const viewLabels: Record<string, string> = { inbox: "Your inbox", mentions: "Mentions", unassigned: "Unassigned", all: "All open", snoozed: "Snoozed", closed: "Closed" };
const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && !!target.closest("input, textarea, select, [contenteditable=true]");
const teamIcons: Record<SupportTeam, LucideIcon> = { scheduling: CalendarClock, billing: CreditCard, messaging: MessageSquareText };
const shortcutList: [string, string][] = [["j", "Next conversation"], ["k", "Previous conversation"], ["r", "Reply"], ["n", "Internal note"], ["/", "Saved replies, in a reply"], ["mod+enter", "Send"], ["mod+shift+enter", "Send and close"], ["e", "Close or reopen"], ["s", "Snooze"], ["a", "Assign"], ["mod+k", "Search the sidebar"]];

/** First reply targets: live chat within 15 minutes, email within 4 hours. */
const replyTarget: Record<SupportChannel, number> = { chat: 15, email: 240 };
function waitedMinutes(waiting: string) {
  const match = waiting.match(/^(\d+)([mhd])$/);
  return match ? Number(match[1]) * (match[2] === "d" ? 1440 : match[2] === "h" ? 60 : 1) : 0;
}
const span = (minutes: number) => minutes < 60 ? `${minutes}m` : `${Math.round(minutes / 60)}h`;
/** Time left to reply, or how late the reply is, against the channel's target. */
function replyDue(conversation: SupportConversationRecord) {
  const target = replyTarget[conversation.channel];
  const left = target - waitedMinutes(conversation.waiting);
  return { left, text: left > 0 ? `${span(left)} left` : left === 0 ? "Due now" : `${span(-left)} late`, state: left <= 0 ? "late" : left <= target / 4 ? "soon" : "ok" } as const;
}

interface WaitingRow { conversation: SupportConversationRecord; customer: SupportCustomer; due: ReturnType<typeof replyDue> }

/** The sidebar's queue: customers waiting on you or on nobody, most urgent first, with the time left to reply. */
function WaitingList({ rows, selectedId, onOpen }: { rows: WaitingRow[]; selectedId: string; onOpen: (id: string) => void }) {
  const shell = useScreenShell();
  /* On a phone or a compact frame the sidebar is a sheet: opening a conversation closes it, like the nav does. */
  const open = (id: string) => { onOpen(id); if (shell.compact) shell.closeSidebar(); };
  if (!rows.length) return <p className={styles.waitingEmpty}>Nobody is waiting on a reply</p>;
  return <ul className={styles.waiting}>
    {rows.map(({ conversation, customer, due }) => <li key={conversation.id}>
      <button type="button" className={styles.waitingRow} aria-current={conversation.id === selectedId ? "true" : undefined} onClick={() => open(conversation.id)}
        aria-label={`${customer.name}, ${conversation.subject}, ${due.text}${conversation.unread ? ", unread" : ""}`}>
        <Face name={customer.name} src={customer.avatar} size={20} />
        <span className={styles.waitingText}>
          <span className={styles.waitingName} data-unread={conversation.unread ? "" : undefined}>{customer.name}</span>
          <span className={styles.waitingSubject}>{conversation.subject}</span>
        </span>
        <span className={styles.waitingDue} data-state={due.state}>{due.text}</span>
      </button>
    </li>)}
  </ul>;
}

function inView(conversation: SupportConversationRecord, view: ViewId, me: string) {
  if (view === "inbox") return conversation.status === "open" && conversation.assignee === me;
  if (view === "mentions") return conversation.mention && conversation.status !== "closed";
  if (view === "unassigned") return conversation.status === "open" && !conversation.assignee;
  if (view === "all") return conversation.status === "open";
  if (view === "snoozed" || view === "closed") return conversation.status === view;
  return conversation.status === "open" && `team-${conversation.team}` === view;
}

/** Renders "@Name" mentions in notes with emphasis. */
function withMentions(text: string) {
  return text.split(/(@[A-Z][a-z]+)/).map((part, index) => part.startsWith("@") ? <span key={index} className={styles.mention}>{part}</span> : part);
}

export function SupportConversation({
  onSend, onResolve, defaultConversations, customers: customersProp, agents = supportAgents, currentAgent, defaultConversationId, workspace = "Kitewing", className,
}: SupportConversationProps) {
  const reduce = useReducedMotion() ?? false;
  const uid = useId();
  const me = currentAgent ?? agents[0]?.id ?? "";
  const meAgent = agents.find(agent => agent.id === me);

  const [conversations, setConversations] = useState(() => defaultConversations ?? supportConversations);
  const [customers, setCustomers] = useState(() => customersProp ?? supportCustomers);
  const [view, setView] = useState<ViewId>("inbox");
  const [selectedId, setSelectedId] = useState(() => defaultConversationId ?? (defaultConversations ?? supportConversations)[0]?.id ?? "");
  const [glide, setGlide] = useState(true);
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [typingIn, setTypingIn] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string[]>([]);
  const [menu, setMenu] = useState<MenuKind | null>(null);
  const [slash, setSlash] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [dragging, setDragging] = useState(false);
  const [lightbox, setLightbox] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [away, setAway] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const scrollerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const savedRef = useRef<HTMLDivElement>(null);
  const slashRef = useRef(false);
  useEffect(() => { slashRef.current = slash; }, [slash]);
  const timers = useRef<number[]>([]);
  const replyIndex = useRef<Record<string, number>>({});
  const clock = useRef(42);
  const nextId = useRef(1);
  const dragDepth = useRef(0);
  const lightboxReturn = useRef<HTMLElement | null>(null);
  const selectedIdRef = useRef(selectedId);
  useEffect(() => { selectedIdRef.current = selectedId; }, [selectedId]);
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);

  const selected = conversations.find(item => item.id === selectedId);
  const customer = customers.find(item => item.id === selected?.customerId);
  const list = useMemo(() => conversations.filter(item => inView(item, view, me)), [conversations, view, me]);
  const position = list.findIndex(item => item.id === selectedId);
  const draft = drafts[selectedId] ?? emptyDraft;
  const firstName = customer?.name.split(" ")[0] ?? "";
  const agentById = useMemo(() => new Map(agents.map(agent => [agent.id, agent])), [agents]);

  const later = (fn: () => void, ms: number) => { const id = window.setTimeout(() => { timers.current = timers.current.filter(item => item !== id); fn(); }, ms); timers.current.push(id); };
  const now = () => { const minutes = clock.current++; return `${16 + Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`; };
  const newId = () => `n${nextId.current++}`;
  const update = useCallback((id: string, fn: (item: SupportConversationRecord) => SupportConversationRecord) => setConversations(items => items.map(item => item.id === id ? fn(item) : item)), []);
  const push = (id: string, items: SupportItem[], patch: Partial<SupportConversationRecord> = {}) => {
    update(id, item => ({ ...item, ...patch, items: [...item.items, ...items] }));
    setFresh(current => [...current.slice(-12), ...items.map(item => item.id)]);
  };
  const setDraft = (patch: Partial<Draft>) => setDrafts(current => ({ ...current, [selectedId]: { ...(current[selectedId] ?? emptyDraft), ...patch } }));

  /* ---------------------------------------------------------------- Selection */

  const select = useCallback((id: string, viaKeyboard = false) => {
    setSelectedId(current => { if (current !== id) setMode("reply"); return id; });
    setGlide(!viaKeyboard);
    setMenu(null);
    update(id, item => item.unread ? { ...item, unread: false } : item);
  }, [update]);

  const step = (delta: number) => {
    if (!list.length) return;
    const index = position === -1 ? (delta > 0 ? 0 : list.length - 1) : Math.min(list.length - 1, Math.max(0, position + delta));
    if (list[index] && list[index].id !== selectedId) select(list[index].id, true);
  };

  const navigate = (id: string) => {
    const next = id as ViewId;
    setView(next);
    const first = conversations.find(item => inView(item, next, me));
    if (first) select(first.id);
  };

  /* Open a conversation at its latest message; follow new messages smoothly. */
  useLayoutEffect(() => {
    const element = scrollerRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [selectedId]);
  const itemCount = selected?.items.length ?? 0;
  const lastCount = useRef(itemCount);
  useEffect(() => {
    const element = scrollerRef.current;
    const grew = itemCount > lastCount.current;
    lastCount.current = itemCount;
    if (!element || (!grew && typingIn !== selectedId)) return;
    element.scrollTo({ top: element.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  }, [itemCount, typingIn, selectedId, reduce]);
  useEdgeFade(scrollerRef, selectedId);

  /* ---------------------------------------------------------------- Actions */

  const scheduleCustomerReply = (conversation: SupportConversationRecord, sentId: string) => {
    const owner = customers.find(item => item.id === conversation.customerId);
    if (conversation.channel !== "chat" || !owner?.online) return;
    later(() => update(conversation.id, item => ({ ...item, items: item.items.map(entry => entry.id === sentId && entry.kind === "message" ? { ...entry, status: "seen" } : entry) })), 900);
    const index = replyIndex.current[conversation.id] ?? 0;
    const text = conversation.replies?.[index];
    if (!text) return;
    replyIndex.current[conversation.id] = index + 1;
    later(() => setTypingIn(conversation.id), 1500);
    later(() => {
      setTypingIn(current => current === conversation.id ? null : current);
      const id = newId();
      setConversations(items => items.map(item => item.id === conversation.id ? { ...item, unread: item.id !== selectedIdRef.current, waiting: "now", items: [...item.items, { id, kind: "message", from: "customer", text, time: now() }] } : item));
      setFresh(current => [...current.slice(-12), id]);
      setAnnouncement(`${owner.name.split(" ")[0]} replied: ${text}`);
    }, 3600);
  };
  const setStatus = (status: SupportStatus, snoozedUntil?: string) => {
    if (!selected) return;
    const text = status === "closed" ? "Closed by you" : status === "snoozed" ? `Snoozed until ${snoozedUntil === "Until they reply" ? "they reply" : snoozedUntil}` : "Reopened by you";
    push(selected.id, [{ id: newId(), kind: "event", text, time: now() }], { status, snoozedUntil });
    if (status === "closed") onResolve?.(true);
    if (selected.status === "closed" && status === "open") onResolve?.(false);
    setAnnouncement(`${text}.`);
    setMenu(null);
  };
  const toggleClosed = () => setStatus(selected?.status === "open" ? "closed" : "open");

  const assign = (agentId: string | null) => {
    if (!selected || selected.assignee === agentId) { setMenu(null); return; }
    const agent = agentId ? agentById.get(agentId) : undefined;
    const text = agentId === me ? "You assigned this to yourself" : agent ? `Assigned to ${agent.name} by you` : "Unassigned by you";
    push(selected.id, [{ id: newId(), kind: "event", text, time: now() }], { assignee: agentId });
    setAnnouncement(`${text}.`);
    setMenu(null);
  };

  const send = (closeAfter = false) => {
    if (!selected || selected.status === "closed") return;
    const text = draft.text.trim();
    if (!text && !draft.files.length && !draft.article) return;
    const id = newId();
    if (mode === "note") {
      push(selected.id, [{ id, kind: "note", author: me, text: text || "Shared files with the team.", time: now() }]);
      setAnnouncement("Note added.");
    } else {
      const item: SupportItem = { id, kind: "message", from: "agent", author: me, text, time: now(), article: draft.article, attachments: draft.files.length ? draft.files : undefined, status: selected.channel === "email" ? "emailed" : "sent" };
      push(selected.id, [item], { waiting: "", unread: false, status: selected.status === "snoozed" ? "open" : selected.status });
      onSend?.(text || draft.files[0]?.name || "Article shared");
      setAnnouncement(selected.channel === "email" ? `Reply emailed to ${firstName}.` : `Reply sent to ${firstName}.`);
      if (!closeAfter) scheduleCustomerReply(selected, id);
    }
    setDrafts(current => ({ ...current, [selected.id]: emptyDraft }));
    if (closeAfter) later(() => setStatus("closed"), 0);
  };

  const insertSaved = (text: string) => {
    const filled = text.replaceAll("{first}", firstName);
    const base = slash ? draft.text.replace(/\/[^\s]*$/, "") : draft.text;
    setDraft({ text: base ? `${base.trimEnd()} ${filled}` : filled });
    setMenu(null); setSlash(false); setPickerQuery("");
    requestAnimationFrame(() => { const area = textareaRef.current; if (area) { area.focus(); area.setSelectionRange(area.value.length, area.value.length); } });
  };

  const addFiles = (files: FileList | File[]) => {
    const added = [...files].slice(0, 6).map(file => ({ name: file.name, size: file.size > 1048576 ? `${(file.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB` }));
    if (!added.length) return;
    setDraft({ files: [...draft.files, ...added].slice(0, 6) });
    setAnnouncement(`${added.length === 1 ? added[0].name : `${added.length} files`} attached.`);
  };
  const onFile = (event: ChangeEvent<HTMLInputElement>) => { if (event.target.files) addFiles(event.target.files); event.target.value = ""; };
  const hasFiles = (event: ReactDragEvent) => [...event.dataTransfer.types].includes("Files");
  const dropProps = selected?.status === "closed" ? {} : {
    onDragEnter: (event: ReactDragEvent) => { if (!hasFiles(event)) return; event.preventDefault(); dragDepth.current += 1; setDragging(true); },
    onDragOver: (event: ReactDragEvent) => { if (hasFiles(event)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; } },
    onDragLeave: () => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false); },
    onDrop: (event: ReactDragEvent) => { event.preventDefault(); dragDepth.current = 0; setDragging(false); addFiles(event.dataTransfer.files); },
  };

  const focusComposer = (next: "reply" | "note") => {
    setMode(next);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };
  const closeMenu = useCallback(() => { setMenu(null); setSlash(false); setPickerQuery(""); }, []);
  const toggleMenu = (kind: MenuKind) => { setPickerQuery(""); setSlash(false); setMenu(current => current === kind ? null : kind); };
  const menuProps = (kind: MenuKind) => ({ open: menu === kind, onOpenChange: (open: boolean) => { if (open) toggleMenu(kind); else if (menu === kind) closeMenu(); } });
  /* Saved replies opened by "/" hand focus back to the field they were typed in. */
  const backToField = (event: Event) => { if (slashRef.current) { event.preventDefault(); textareaRef.current?.focus(); } };

  const openLightbox = (trigger: HTMLElement) => { lightboxReturn.current = trigger; setLightbox(true); };
  const closeLightbox = () => { setLightbox(false); requestAnimationFrame(() => lightboxReturn.current?.focus()); };

  /* Auto height for the composer field, up to a cap; the thread above gives way. */
  const fitField = useCallback(() => {
    const area = textareaRef.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${Math.min(area.scrollHeight, 168)}px`;
  }, []);
  useLayoutEffect(fitField, [draft.text, selectedId, mode, fitField]);
  const composerOpen = selected?.status !== "closed";
  useEffect(() => {
    const area = textareaRef.current;
    if (!area || !composerOpen) return;
    let width = area.clientWidth;
    const observer = new ResizeObserver(() => { if (area.clientWidth !== width) { width = area.clientWidth; fitField(); } });
    observer.observe(area);
    return () => observer.disconnect();
  }, [composerOpen, selectedId, fitField]);

  /* ---------------------------------------------------------------- Keyboard */

  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keyHandler.current = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (lightbox || shortcuts) { if (event.key === "Escape") { event.preventDefault(); if (lightbox) closeLightbox(); else setShortcuts(false); } return; }
      if (menu || isTyping(event.target)) return;
      const key = event.key.toLowerCase();
      if (key === "j") { event.preventDefault(); step(1); }
      else if (key === "k") { event.preventDefault(); step(-1); }
      else if (key === "r" && selected?.status !== "closed") { event.preventDefault(); focusComposer("reply"); }
      else if (key === "n" && selected?.status !== "closed") { event.preventDefault(); focusComposer("note"); }
      else if (key === "e") { event.preventDefault(); toggleClosed(); }
      else if (key === "s" && selected?.status === "open") { event.preventDefault(); toggleMenu("snooze"); }
      else if (key === "a") { event.preventDefault(); toggleMenu("assign"); }
      else if (event.key === "?") { event.preventDefault(); setShortcuts(true); }
    };
  });
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as Node | null;
      if (target && target !== document.body && !rootRef.current?.contains(target)) return;
      keyHandler.current(event);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* ---------------------------------------------------------------- Shell config */

  const count = (id: ViewId) => conversations.filter(item => inView(item, id, me)).length;
  const nav: ScreenShellNavItem[] = [
    { id: "inbox", label: "Your inbox", icon: Inbox, count: count("inbox") },
    { id: "mentions", label: "Mentions", icon: AtSign, count: count("mentions") || undefined },
    { id: "unassigned", label: "Unassigned", icon: CircleDashed, count: count("unassigned") || undefined },
    { id: "all", label: "All open", icon: MessagesSquare, count: count("all") },
    { id: "snoozed", label: "Snoozed", icon: Clock3, count: count("snoozed") || undefined },
    { id: "closed", label: "Closed", icon: CircleCheck },
  ];
  const waiting: WaitingRow[] = conversations
    .filter(item => item.status === "open" && item.waiting && (!item.assignee || item.assignee === me))
    .flatMap(item => { const who = customers.find(entry => entry.id === item.customerId); return who ? [{ conversation: item, customer: who, due: replyDue(item) }] : []; })
    .sort((a, b) => a.due.left - b.due.left);
  const openWaiting = (id: string) => {
    const target = conversations.find(item => item.id === id);
    if (target && !inView(target, view, me)) setView(target.assignee === me ? "inbox" : "unassigned");
    select(id);
  };
  const sections: ScreenShellSection[] = [
    { id: "waiting", label: "Waiting on you", icon: Timer, items: [], content: <WaitingList rows={waiting} selectedId={selectedId} onOpen={openWaiting} /> },
    { id: "teams", label: "Teams", items: supportTeams.map(team => ({ id: `team-${team.id}`, label: team.label, icon: teamIcons[team.id], tone: team.tone, count: count(`team-${team.id}`) || undefined })) },
  ];
  const viewLabel = viewLabels[view] ?? supportTeams.find(team => `team-${team.id}` === view)?.label ?? "Inbox";
  const owner = selected?.assignee ? agentById.get(selected.assignee) : undefined;
  const filteredReplies = savedReplies.filter(item => `${item.title} ${item.text}`.toLowerCase().includes(pickerQuery.trim().toLowerCase()));
  const filteredArticles = supportArticles.filter(item => `${item.title} ${item.collection}`.toLowerCase().includes(pickerQuery.trim().toLowerCase()));

  const headerActions = selected && <div className={styles.actions}>
    <div className={styles.stepper}>
      <Tooltip content="Previous conversation · K" side="bottom">
        <ScreenShellButton variant="ghost" iconOnly icon={ChevronUp} className={styles.stepButton} aria-label="Previous conversation" aria-keyshortcuts="K" disabled={position <= 0} onClick={() => step(-1)} />
      </Tooltip>
      <Tooltip content="Next conversation · J" side="bottom">
        <ScreenShellButton variant="ghost" iconOnly icon={ChevronDown} className={styles.stepButton} aria-label="Next conversation" aria-keyshortcuts="J" disabled={position === list.length - 1 || !list.length} onClick={() => step(1)} />
      </Tooltip>
    </div>
    <MenuPanel {...menuProps("assign")} label="Assign"
      trigger={<ScreenShellButton variant="ghost" className={styles.trigger} aria-haspopup="menu" aria-label={`Assignee: ${owner ? owner.id === me ? "you" : owner.name : "nobody"}`} aria-keyshortcuts="A">
        {owner ? <Face name={owner.name} src={owner.avatar} size={18} /> : <CircleDashed size={16} strokeWidth={1.75} aria-hidden="true" />}
        <span className={cx(styles.label, styles.assignLabel)}>{owner ? owner.id === me ? "You" : owner.name.split(" ")[0] : "Assign"}</span>
        <ChevronDown size={14} strokeWidth={1.75} className={cx(styles.chevron, styles.label)} aria-hidden="true" />
      </ScreenShellButton>}>
      {agents.map(agent => <button key={agent.id} type="button" role="menuitemradio" aria-checked={selected.assignee === agent.id} className={styles.menuItem} onClick={() => assign(agent.id)}>
        <Face name={agent.name} src={agent.avatar} size={20} /><span className={styles.menuLabel}>{agent.id === me ? `${agent.name} (you)` : agent.name}</span>{selected.assignee === agent.id && <Check size={16} strokeWidth={1.75} className={styles.menuCheck} aria-hidden="true" />}
      </button>)}
      <button type="button" role="menuitemradio" aria-checked={!selected.assignee} className={cx(styles.menuItem, styles.menuSeparated)} onClick={() => assign(null)}>
        <CircleDashed size={16} strokeWidth={1.75} className={styles.menuIcon} aria-hidden="true" /><span className={styles.menuLabel}>Unassigned</span>{!selected.assignee && <Check size={16} strokeWidth={1.75} className={styles.menuCheck} aria-hidden="true" />}
      </button>
    </MenuPanel>
    <MenuPanel {...menuProps("snooze")} label="Snooze until"
      trigger={<ScreenShellButton variant="ghost" icon={Clock3} className={styles.trigger} aria-haspopup="menu" aria-label="Snooze" aria-keyshortcuts="S" disabled={selected.status !== "open"}><span className={styles.label}>Snooze</span></ScreenShellButton>}>
      {snoozeOptions.map(option => <button key={option} type="button" role="menuitem" className={styles.menuItem} onClick={() => setStatus("snoozed", option)}><span className={styles.menuLabel}>{option}</span></button>)}
    </MenuPanel>
    {selected.status === "closed"
      ? <ScreenShellButton variant="secondary" icon={RotateCcw} className={styles.closeButton} onClick={toggleClosed} aria-label="Reopen" aria-keyshortcuts="E"><span className={styles.label}>Reopen</span></ScreenShellButton>
      : <ScreenShellButton variant="primary" icon={Check} className={styles.closeButton} onClick={toggleClosed} aria-label="Close conversation" aria-keyshortcuts="E"><span className={styles.label}>Close</span></ScreenShellButton>}
  </div>;

  /* ---------------------------------------------------------------- Thread */

  const renderItem = (item: SupportItem, index: number, items: SupportItem[]) => {
    const enter = fresh.includes(item.id) && !reduce ? { opacity: 0, y: 6 } : false;
    const motionProps = { initial: enter, animate: { opacity: 1, y: 0 }, transition: motionTokens.spring.smooth };
    if (item.kind === "divider") return <li key={item.id} className={styles.divider}><span>{item.text}</span></li>;
    if (item.kind === "event") return <motion.li key={item.id} className={styles.event} {...motionProps}><span>{item.text}</span><span className={styles.eventTime}>{item.time}</span></motion.li>;
    if (item.kind === "note") {
      const author = agentById.get(item.author);
      return <motion.li key={item.id} className={styles.noteRow} {...motionProps}>
        {author && <Face name={author.name} src={author.avatar} size={28} className={styles.rowFace} />}
        <div className={styles.noteCard}>
          <div className={styles.noteMeta}><span className={styles.author}>{author?.id === me ? "You" : author?.name}</span><span className={styles.noteLabel}><Lock size={11} strokeWidth={2} aria-hidden="true" />Internal note</span><span className={styles.time}>{item.time}</span></div>
          <p className={styles.noteText}>{withMentions(item.text)}</p>
        </div>
      </motion.li>;
    }
    const previous = items[index - 1];
    const following = items[index + 1];
    const grouped = previous?.kind === "message" && previous.from === item.from && previous.author === item.author;
    const lastOfGroup = !(following?.kind === "message" && following.from === item.from && following.author === item.author);
    const isAgent = item.from === "agent";
    const author = isAgent && item.author ? agentById.get(item.author) : undefined;
    const article = item.article ? supportArticles.find(entry => entry.id === item.article) : undefined;
    const lastAgent = isAgent && !items.slice(index + 1).some(entry => entry.kind === "message" && entry.from === "agent");
    return <motion.li key={item.id} className={cx(styles.messageRow, isAgent && styles.agentRow, grouped && styles.grouped)} {...motionProps}>
      {!isAgent && (grouped ? <span className={styles.facePad} /> : customer && <Face name={customer.name} src={customer.avatar} size={28} className={styles.rowFace} />)}
      <div className={styles.messageBody}>
        {!grouped && <div className={styles.messageMeta}><span className={styles.author}>{isAgent ? author?.id === me ? "You" : author?.name : customer?.name}</span><span className={styles.time}>{item.time}</span></div>}
        {item.text && <p className={styles.bubble}>{item.text}</p>}
        {item.image && <button type="button" className={styles.imageCard} onClick={event => openLightbox(event.currentTarget)} aria-label={`Open ${item.image.name}`}>
          <CalendarShot />
          <span className={styles.imageMeta}><span className={styles.truncate}>{item.image.name}</span><span>{item.image.size}</span></span>
        </button>}
        {article && <div className={styles.articleCard}>
          <BookOpen size={15} strokeWidth={1.75} aria-hidden="true" className={styles.articleIcon} />
          <span className={styles.articleText}><span className={styles.articleTitle}>{article.title}</span><span className={styles.articleMeta}>Help center · {article.minutes} min read</span></span>
        </div>}
        {item.attachments?.map(file => <div key={file.name} className={styles.fileCard}><FileText size={15} strokeWidth={1.75} aria-hidden="true" /><span className={styles.truncate}>{file.name}</span><span className={styles.fileSize}>{file.size}</span></div>)}
        {isAgent && lastAgent && lastOfGroup && item.status && <span className={styles.delivery}>{item.status === "seen" ? `Seen by ${firstName}` : item.status === "emailed" ? "Sent by email" : "Sent"}</span>}
      </div>
    </motion.li>;
  };

  const channelLabel = selected?.channel === "email" ? "Email" : "Live chat";
  const team = supportTeams.find(entry => entry.id === selected?.team);
  const TeamIcon = team ? teamIcons[team.id] : undefined;

  const composer = selected && customer && (selected.status === "closed"
    ? <motion.div key="closed" className={styles.notice} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: motionTokens.duration.fast }}>
      <CircleCheck size={16} strokeWidth={1.75} className={styles.noticeIcon} aria-hidden="true" />
      <span className={styles.noticeText}>This conversation is closed. {firstName} can reply to reopen it.</span>
      {list.length > 0 && position !== 0 && <Button variant="ghost" size="sm" onClick={() => select(list[0].id)}>Next conversation</Button>}
      <Button variant="secondary" size="sm" onClick={toggleClosed}>Reopen</Button>
    </motion.div>
    : <motion.div key="composer" className={styles.composer} data-mode={mode} data-dragging={dragging ? "" : undefined} initial={false} animate={{ opacity: 1 }}>
      {selected.status === "snoozed" && <p className={styles.snoozedLine}><Clock3 size={13} strokeWidth={1.75} aria-hidden="true" />Snoozed until {selected.snoozedUntil === "Until they reply" ? "they reply" : selected.snoozedUntil}. Replying wakes it up.<Button variant="ghost" size="sm" className={styles.linkButton} onClick={() => setStatus("open")}>Unsnooze</Button></p>}
      <div className={styles.composerTop}>
        <SegmentedControl label="Composer mode" className={styles.modes} value={mode} onValueChange={value => setMode(value === "note" ? "note" : "reply")}
          options={[{ value: "reply", label: "Reply" }, { value: "note", label: "Note" }]} />
        <span className={styles.to}>
          {mode === "note" ? <><Lock size={12} strokeWidth={1.75} aria-hidden="true" />Only your team sees notes</> : selected.channel === "email" ? <><Mail size={12} strokeWidth={1.75} aria-hidden="true" /><span className={styles.truncate}>To {customer.email}</span></> : <><MessageCircle size={12} strokeWidth={1.75} aria-hidden="true" /><span className={styles.truncate}>To {firstName} in the messenger</span></>}
        </span>
      </div>
      <label className={styles.srOnly} htmlFor={`${uid}-field`}>{mode === "note" ? "Internal note" : `Reply to ${firstName}`}</label>
      <textarea ref={textareaRef} id={`${uid}-field`} className={styles.field} rows={2} value={draft.text}
        placeholder={mode === "note" ? "Write a note for your team" : `Reply to ${firstName}, or type / for saved replies`}
        onChange={event => {
          const value = event.target.value;
          setDraft({ text: value });
          if (mode === "reply" && /(^|\s)\/$/.test(value)) { setSlash(true); setPickerQuery(""); setMenu("saved"); }
          else if (slash && menu === "saved") { const match = value.match(/\/([^\s]*)$/); if (match) setPickerQuery(match[1]); else closeMenu(); }
        }}
        onKeyDown={event => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); send(event.shiftKey); }
          if (event.key === "Escape") { event.preventDefault(); if (menu) closeMenu(); else event.currentTarget.blur(); }
          if (slash && menu === "saved" && (event.key === "ArrowDown" || event.key === "ArrowUp")) { event.preventDefault(); const items = savedRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]"); (event.key === "ArrowDown" ? items?.[0] : items?.[items.length - 1])?.focus(); }
          if (slash && menu === "saved" && event.key === "Enter" && !event.shiftKey && filteredReplies[0]) { event.preventDefault(); insertSaved(filteredReplies[0].text); }
        }} />
      {(draft.files.length > 0 || draft.article) && <div className={styles.chips}>
        {draft.article && <span className={styles.chip}><BookOpen size={13} strokeWidth={1.75} aria-hidden="true" /><span className={styles.truncate}>{supportArticles.find(item => item.id === draft.article)?.title}</span><button type="button" className={styles.chipRemove} aria-label="Remove article" onClick={() => setDraft({ article: undefined })}><X size={11} strokeWidth={2} aria-hidden="true" /></button></span>}
        {draft.files.map((file, index) => <span key={`${file.name}-${index}`} className={styles.chip}><Paperclip size={13} strokeWidth={1.75} aria-hidden="true" /><span className={styles.truncate}>{file.name}</span><span className={styles.chipSize}>{file.size}</span><button type="button" className={styles.chipRemove} aria-label={`Remove ${file.name}`} onClick={() => setDraft({ files: draft.files.filter((_, at) => at !== index) })}><X size={11} strokeWidth={2} aria-hidden="true" /></button></span>)}
      </div>}
      <div className={styles.composerBar}>
        <MenuPanel {...menuProps("saved")} label="Saved replies" side="top" align="start" passive={slash} onCloseAutoFocus={backToField} panelRef={savedRef} className={styles.picker}
          trigger={<Button variant="ghost" size="sm" className={styles.tool} aria-haspopup="menu"><Zap size={16} strokeWidth={1.75} aria-hidden="true" /><span className={styles.toolLabel}>Saved replies</span></Button>}>
          {!slash && <div className={styles.pickerSearch}><SearchField label="Search saved replies" placeholder="Search saved replies" value={pickerQuery} onValueChange={setPickerQuery} /></div>}
          {filteredReplies.length ? filteredReplies.map(item => <button key={item.id} type="button" role="menuitem" className={styles.pickerItem} tabIndex={slash ? -1 : undefined} onClick={() => insertSaved(item.text)}>
            <span className={styles.pickerTitle}>{item.title}</span><span className={styles.pickerDetail}>{item.text.replaceAll("{first}", firstName)}</span>
          </button>) : <p className={styles.menuEmpty}>No saved reply matches</p>}
        </MenuPanel>
        <MenuPanel {...menuProps("article")} label="Insert a help article" side="top" align="start" className={styles.picker}
          trigger={<Button variant="ghost" size="sm" className={styles.tool} aria-haspopup="menu" disabled={mode === "note"}><BookOpen size={16} strokeWidth={1.75} aria-hidden="true" /><span className={styles.toolLabel}>Article</span></Button>}>
          <div className={styles.pickerSearch}><SearchField label="Search the help center" placeholder="Search the help center" value={pickerQuery} onValueChange={setPickerQuery} /></div>
          {filteredArticles.length ? filteredArticles.map(item => <button key={item.id} type="button" role="menuitem" className={styles.pickerItem} onClick={() => { setDraft({ article: item.id }); closeMenu(); requestAnimationFrame(() => textareaRef.current?.focus()); }}>
            <span className={styles.pickerTitle}>{item.title}</span><span className={styles.pickerDetail}>{item.collection} · {item.minutes} min read</span>
          </button>) : <p className={styles.menuEmpty}>No article matches</p>}
        </MenuPanel>
        <Tooltip content="Attach files">
          <Button variant="ghost" size="sm" className={styles.toolIcon} aria-label="Attach files" onClick={() => fileRef.current?.click()}><Paperclip size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
        </Tooltip>
        <input ref={fileRef} type="file" multiple className={styles.srOnly} tabIndex={-1} aria-hidden="true" onChange={onFile} />
        <Kbd keys="mod+enter" size="sm" className={styles.hint} aria-hidden="true" />
        <ScreenShellButton variant="primary" className={styles.send} disabled={!draft.text.trim() && !draft.files.length && !draft.article} onClick={() => send()} aria-keyshortcuts="Meta+Enter Control+Enter">{mode === "note" ? "Add note" : "Send"}</ScreenShellButton>
      </div>
      <div className={styles.dropHint} aria-hidden="true"><Paperclip size={15} strokeWidth={1.75} />Drop to attach to your {mode === "note" ? "note" : "reply"}</div>
    </motion.div>);

  const page = selected && customer ? <div className={styles.page} {...dropProps}>
    <div ref={scrollerRef} className={styles.scroller}>
      <motion.div key={selected.id} className={styles.column} initial={glide && !reduce ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: motionTokens.duration.fast }}>
        <header className={styles.intro}>
          <h2 className={styles.subject}>{selected.subject}</h2>
          <div className={styles.introMeta}>
            <span className={styles.tabular}>#{selected.number}</span>
            <span className={styles.metaItem}>{selected.channel === "email" ? <Mail size={13} strokeWidth={1.75} aria-hidden="true" /> : <MessageCircle size={13} strokeWidth={1.75} aria-hidden="true" />}{channelLabel}</span>
            {TeamIcon && team && <span className={styles.metaItem}><TeamIcon size={14} strokeWidth={1.75} style={{ color: `var(--tone-${team.tone})` }} aria-hidden="true" />{team.label}</span>}
            <span className={styles.metaItem} data-status={selected.status}>{selected.status === "open" ? <CircleDashed size={13} strokeWidth={1.75} aria-hidden="true" /> : selected.status === "snoozed" ? <Clock3 size={13} strokeWidth={1.75} aria-hidden="true" /> : <CircleCheck size={13} strokeWidth={1.75} aria-hidden="true" />}{selected.status === "open" ? selected.waiting && selected.waiting !== "now" ? `Waiting ${selected.waiting}` : "Open" : selected.status === "snoozed" ? "Snoozed" : "Closed"}</span>
            <button type="button" className={styles.flag} aria-pressed={selected.priority} onClick={() => update(selected.id, item => ({ ...item, priority: !item.priority }))}>
              <Flag size={13} strokeWidth={1.75} aria-hidden="true" />{selected.priority ? "Priority" : "Mark priority"}
            </button>
          </div>
        </header>
        <ol className={styles.thread} aria-label="Messages">
          {selected.items.map((item, index, items) => renderItem(item, index, items))}
          <AnimatePresence>
            {typingIn === selected.id && <motion.li key="typing" className={styles.messageRow} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0 } }} transition={motionTokens.spring.smooth}>
              <Face name={customer.name} src={customer.avatar} size={28} className={styles.rowFace} />
              <div className={styles.messageBody}><div className={styles.typing} role="status" aria-label={`${firstName} is typing`}><span /><span /><span /></div></div>
            </motion.li>}
          </AnimatePresence>
        </ol>
      </motion.div>
    </div>
    <div className={styles.composerSlot}>
      <AnimatePresence initial={false} mode="popLayout">{composer}</AnimatePresence>
    </div>
  </div> : <div className={styles.page}><div className={styles.empty}><CircleCheck size={20} strokeWidth={1.75} aria-hidden="true" /><p>No conversation open</p></div></div>;

  const viewEmpty = list.length === 0 && selected && !inView(selected, view, me);

  return <div ref={rootRef} className={cx(styles.root, className)}>
    <ScreenShell
      workspace={{ name: workspace, options: [
        { id: "support", name: workspace, detail: "Support · 14 teammates", mark: <ScreenShellMark name={workspace} variant="drop" tone="teal" size={24} /> },
        { id: "success", name: `${workspace} success`, detail: "Onboarding · 5 teammates", mark: <ScreenShellMark name={`${workspace} success`} variant="split" tone="amber" size={24} /> },
      ] }}
      nav={nav}
      sections={sections}
      activeId={view}
      onNavigate={navigate}
      account={meAgent ? {
        name: meAgent.name, detail: away ? "Away" : "Available", avatar: meAgent.avatar, menu: [
          { id: "status", label: away ? "Set yourself available" : "Set yourself away", icon: away ? Sun : Moon, onSelect: () => setAway(value => !value) },
          { id: "keys", label: "Keyboard shortcuts", icon: Keyboard, shortcut: "?", onSelect: () => setShortcuts(true) },
        ],
      } : undefined}
      header={{ title: customer?.name ?? "Conversation", meta: customer?.company, actions: headerActions }}
      rightPanel={customer ? { label: "Customer", defaultWidth: 336, minWidth: 288, maxWidth: 460, content: <CustomerPanel key={customer.id} customer={customer} reduce={reduce}
        onChange={patch => setCustomers(items => items.map(item => item.id === customer.id ? { ...item, ...patch } : item))}
        onResync={() => {
          setCustomers(items => items.map(item => item.id === customer.id && item.calendar ? { ...item, calendar: { ...item.calendar, synced: "just now" }, activity: [{ id: newId(), kind: "app", text: "Google Calendar resynced by support", when: now(), group: "Today" }, ...item.activity] } : item));
          if (selected) push(selected.id, [{ id: newId(), kind: "event", text: `You resynced Google Calendar for ${firstName}`, time: now() }]);
          setAnnouncement("Google Calendar resynced.");
        }} /> } : undefined}
      scroll={false}
      padding="none"
      aria-label={`${workspace} support`}
    >
      {page}
      {viewEmpty && <p className={styles.srOnly} role="status">Nothing left in {viewLabel.toLowerCase()}.</p>}
    </ScreenShell>

    <AnimatePresence>
      {lightbox && <motion.div key="lightbox" className={styles.overlay} role="dialog" aria-modal="true" aria-label="front-desk-week-46.png" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0 : motionTokens.duration.fast }} onClick={closeLightbox}>
        <motion.figure className={styles.lightbox} initial={reduce ? false : { scale: .97 }} animate={{ scale: 1 }} transition={motionTokens.spring.smooth} onClick={event => event.stopPropagation()}>
          <CalendarShot large />
          <figcaption className={styles.lightboxBar}><span className={styles.truncate}>front-desk-week-46.png</span><span className={styles.fileSize}>312 KB · shared by {firstName} at 16:03</span>
            <ScreenShellButton variant="ghost" iconOnly icon={X} aria-label="Close preview" autoFocus onClick={closeLightbox} />
          </figcaption>
        </motion.figure>
      </motion.div>}
      {shortcuts && <motion.div key="shortcuts" className={styles.overlay} role="dialog" aria-modal="true" aria-labelledby={`${uid}-keys`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0 : motionTokens.duration.fast }} onClick={() => setShortcuts(false)}>
        <motion.div className={styles.dialog} initial={reduce ? false : { scale: .97 }} animate={{ scale: 1 }} transition={motionTokens.spring.smooth} onClick={event => event.stopPropagation()}>
          <div className={styles.dialogHead}><h2 id={`${uid}-keys`}>Keyboard shortcuts</h2><ScreenShellButton variant="ghost" iconOnly icon={X} aria-label="Close shortcuts" autoFocus onClick={() => setShortcuts(false)} /></div>
          <dl className={styles.keys}>
            {shortcutList.map(([keys, label]) => <div key={label}><dt>{label}</dt><dd><Kbd keys={keys} size="sm" /></dd></div>)}
          </dl>
        </motion.div>
      </motion.div>}
    </AnimatePresence>

    <span className={styles.srOnly} role="status" aria-live="polite">{announcement}</span>
  </div>;
}

export default SupportConversation;
