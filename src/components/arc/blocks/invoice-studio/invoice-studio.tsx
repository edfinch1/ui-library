"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  BellRing, Check, ChevronLeft, CircleAlert, CircleCheck, Clock3, CopyPlus, Download, FilePen, Files, HandCoins, Link2, LogOut, Plus, Send, Settings, Trash2, Wallet, X,
} from "lucide-react";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import { SearchField } from "../../search-field/search-field";
import { Tooltip } from "../../tooltip/tooltip";
import { ScreenShell, ScreenShellButton, ScreenShellMark, useScreenShell } from "../../screen-shell/screen-shell";
import type { ScreenShellNavItem, ScreenShellSection } from "../../screen-shell/screen-shell";
import { motionTokens } from "../../lib/motion-tokens";
import {
  NOW_LABEL, TODAY, compactMoney, dueDay, dueText, formatDay, invoiceClients, money, stateNames, stateOf, studioInfo, studioInvoices, totalsOf, viewer,
} from "./invoice-studio-data";
import type { InvoiceClient, InvoiceItem, InvoiceState, InvoiceStudioInfo, StudioInvoice } from "./invoice-studio-data";
import { InvoicePaper } from "./invoice-studio-paper";
import { DetailsPanel, SendDialog } from "./invoice-studio-panel";
import { ClientMark, LiveText, StatusTag, cx, easeEnter, easeExit, instant, useEdgeFade } from "./invoice-studio-parts";
import styles from "./invoice-studio.module.css";

export type { InvoiceClient, InvoiceItem, InvoiceStudioInfo, StudioInvoice } from "./invoice-studio-data";
export { invoiceClients, studioInvoices } from "./invoice-studio-data";

/** A parsed line, passed to onSave. */
export type InvoiceLine = { description: string; quantity: number; rate: number };

export interface InvoiceStudioProps {
  /** Called with the selected draft's parsed lines when it autosaves and every line has a description. Awaited; a thrown error shows a save error. */
  onSave?: (lines: InvoiceLine[]) => void | Promise<void>;
  /** Every invoice in the studio. Defaults to the sample studio's twelve invoices. */
  invoices?: StudioInvoice[];
  /** Clients that invoices bill. Defaults to seven sample clients. */
  clients?: InvoiceClient[];
  /** The business that sends the invoices: name, address, bank line and billing email. */
  studio?: InvoiceStudioInfo;
  /** The invoice that opens first. Default "ns-1049", a draft. */
  defaultInvoiceId?: string;
  /** Called when an invoice is sent from the send dialog. Awaited; a thrown error keeps the dialog open with an error. Without it sending is simulated. */
  onSend?: (invoice: StudioInvoice, details: { to: string; message: string; attachPdf: boolean; copyMe: boolean }) => void | Promise<void>;
  /** Called when a payment is recorded on an open or overdue invoice. */
  onRecordPayment?: (invoice: StudioInvoice) => void;
  className?: string;
}

type View = "all" | "drafts" | "open" | "overdue" | "paid" | `client:${string}`;
type Notice = { id: number; text: string; undo?: () => void; tone?: "error" };
type SaveState = "saved" | "saving" | "invalid" | "error";

const groupOrder: InvoiceState[] = ["overdue", "open", "draft", "paid"];
const groupNames: Record<InvoiceState, string> = { overdue: "Overdue", open: "Open", draft: "Drafts", paid: "Paid" };
const viewStates: Partial<Record<View, InvoiceState>> = { drafts: "draft", open: "open", overdue: "overdue", paid: "paid" };

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
const numberOf = (invoice: StudioInvoice) => Number(invoice.number.replace(/\D/g, "")) || 0;

function sortInGroup(state: InvoiceState) {
  return (a: StudioInvoice, b: StudioInvoice) => {
    if (state === "paid") return (b.paidOn ?? "").localeCompare(a.paidOn ?? "");
    if (state === "draft") return numberOf(b) - numberOf(a);
    return dueDay(a).localeCompare(dueDay(b));
  };
}

function toCsv(rows: StudioInvoice[], clientOf: (id: string) => InvoiceClient) {
  const quote = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
  const head = ["Number", "Client", "Status", "Issued", "Due", "Total"].map(quote).join(",");
  return [head, ...rows.map(invoice => [invoice.number, clientOf(invoice.clientId).name, stateNames[stateOf(invoice)], invoice.issued, dueDay(invoice), totalsOf(invoice).total.toFixed(2)].map(quote).join(","))].join("\n");
}

/* ------------------------------------------------------------------------------------------------
 * Screen
 * ---------------------------------------------------------------------------------------------- */

export function InvoiceStudio({ onSave, invoices: initialInvoices = studioInvoices, clients = invoiceClients, studio = studioInfo, defaultInvoiceId = "ns-1049", onSend, onRecordPayment, className }: InvoiceStudioProps) {
  const [invoices, setInvoices] = useState(initialInvoices);
  const [selectedId, setSelectedId] = useState(() => initialInvoices.some(invoice => invoice.id === defaultInvoiceId) ? defaultInvoiceId : initialInvoices[0]?.id ?? "");
  const [view, setView] = useState<View>("all");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [sending, setSending] = useState(false);
  const [focusLine, setFocusLine] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [save, setSave] = useState<{ id: string; state: SaveState } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [pane, setPane] = useState<"list" | "doc">("list");
  const saveTimer = useRef<number | undefined>(undefined);
  const noticeTimer = useRef<number | undefined>(undefined);
  const sequence = useRef(100);
  const sendTrigger = useRef<HTMLElement | null>(null);

  const clientOf = useCallback((id: string) => clients.find(client => client.id === id) ?? clients[0], [clients]);
  const selected = invoices.find(invoice => invoice.id === selectedId) ?? invoices[0];

  useEffect(() => () => { window.clearTimeout(saveTimer.current); window.clearTimeout(noticeTimer.current); }, []);

  const notify = useCallback((next: Omit<Notice, "id">) => {
    window.clearTimeout(noticeTimer.current);
    setNotice({ ...next, id: ++sequence.current });
    noticeTimer.current = window.setTimeout(() => setNotice(null), next.undo ? 6000 : 4000);
  }, []);

  /* ---------------------------------------------------------------- Derived */

  const states = useMemo(() => new Map(invoices.map(invoice => [invoice.id, stateOf(invoice)])), [invoices]);
  const counts = useMemo(() => {
    const result: Record<InvoiceState, number> = { draft: 0, open: 0, overdue: 0, paid: 0 };
    for (const state of states.values()) result[state]++;
    return result;
  }, [states]);
  const sums = useMemo(() => {
    const result = { open: 0, overdue: 0, collected: 0, payments: 0 };
    for (const invoice of invoices) {
      const state = states.get(invoice.id);
      const { total } = totalsOf(invoice);
      if (state === "open") result.open += total;
      if (state === "overdue") result.overdue += total;
      if (state === "paid" && invoice.paidOn?.startsWith(TODAY.slice(0, 7))) { result.collected += total; result.payments++; }
    }
    return result;
  }, [invoices, states]);

  // What each client still owes. Clients are ordered once by what they owed when the screen opened, overdue first, so the order
  // carries the weight instead of a rank number, and recording a payment changes a figure without moving the rows under the pointer.
  const balances = useCallback((list: StudioInvoice[]) => clients.map(client => {
    let owed = 0, late = 0, drafts = 0;
    for (const invoice of list) {
      if (invoice.clientId !== client.id) continue;
      const state = stateOf(invoice);
      const { total } = totalsOf(invoice);
      if (state === "open" || state === "overdue") owed += total;
      if (state === "overdue") late += total;
      if (state === "draft") drafts++;
    }
    return { client, owed, late, drafts };
  }), [clients]);
  const [ledgerOrder] = useState(() => balances(initialInvoices).sort((a, b) => b.late - a.late || b.owed - a.owed || a.client.name.localeCompare(b.client.name)).map(row => row.client.id));
  const receivables = useMemo(() => {
    const rows = balances(invoices);
    const rank = (id: string) => { const index = ledgerOrder.indexOf(id); return index < 0 ? ledgerOrder.length : index; };
    return rows.sort((a, b) => rank(a.client.id) - rank(b.client.id));
  }, [balances, invoices, ledgerOrder]);

  const visible = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return invoices.filter(invoice => {
      const state = states.get(invoice.id)!;
      if (view.startsWith("client:")) { if (invoice.clientId !== view.slice(7)) return false; }
      else if (view !== "all" && viewStates[view] !== state) return false;
      if (!words.length) return true;
      const client = clientOf(invoice.clientId);
      const haystack = [invoice.number, client.name, client.contact, money(totalsOf(invoice).total), ...invoice.items.map(item => item.description)].join(" ").toLowerCase();
      return words.every(word => haystack.includes(word));
    });
  }, [invoices, states, view, query, clientOf]);

  const groups = useMemo(() => groupOrder.map(state => ({ state, rows: visible.filter(invoice => states.get(invoice.id) === state).sort(sortInGroup(state)) })).filter(group => group.rows.length), [visible, states]);
  const ordered = useMemo(() => groups.flatMap(group => group.rows), [groups]);

  const viewLabel = view.startsWith("client:") ? clientOf(view.slice(7)).name : { all: "All invoices", drafts: "Drafts", open: "Open", overdue: "Overdue", paid: "Paid" }[view as Exclude<View, `client:${string}`>];

  /* ---------------------------------------------------------------- Changes */

  const latest = useRef(invoices);
  useEffect(() => { latest.current = invoices; }, [invoices]);
  const scheduleSave = useCallback((id: string) => {
    window.clearTimeout(saveTimer.current);
    setSave({ id, state: "saving" });
    saveTimer.current = window.setTimeout(() => {
      const invoice = latest.current.find(item => item.id === id);
      if (!invoice || invoice.status !== "draft") { setSave(null); return; }
      if (invoice.items.some(item => !item.description.trim())) { setSave({ id, state: "invalid" }); return; }
      const lines = invoice.items.map(item => ({ description: item.description.trim(), quantity: item.quantity, rate: item.rate }));
      Promise.resolve().then(() => onSave?.(lines)).then(() => setSave({ id, state: "saved" }), () => setSave({ id, state: "error" }));
    }, 700);
  }, [onSave]);

  const update = useCallback((id: string, patch: Partial<StudioInvoice>) => {
    setInvoices(current => current.map(invoice => invoice.id === id ? { ...invoice, ...patch } : invoice));
    const target = invoices.find(invoice => invoice.id === id);
    if (target?.status === "draft") scheduleSave(id);
  }, [invoices, scheduleSave]);

  const select = useCallback((id: string, openDoc = false) => {
    setSelectedId(id);
    setShowErrors(false);
    if (openDoc) setPane("doc");
  }, []);

  const navigate = useCallback((id: string) => {
    setView(id as View);
    setPane("list");
  }, []);

  const nextNumber = () => Math.max(0, ...invoices.map(numberOf)) + 1;

  const createDraft = (base?: StudioInvoice) => {
    const n = nextNumber();
    const clientId = base?.clientId ?? (view.startsWith("client:") ? view.slice(7) : clients[0].id);
    const lineId = `n${++sequence.current}`;
    const draft: StudioInvoice = {
      id: `ns-${n}`, number: `NS-${n}`, clientId, status: "draft", issued: TODAY, terms: base?.terms ?? 30, taxRate: base?.taxRate ?? 0,
      items: base ? base.items.map(item => ({ ...item, id: `n${++sequence.current}` })) : [{ id: lineId, description: "", quantity: 1, rate: 0 }],
      notes: base?.notes ?? "Thank you for working with us. Payment is due by the date above.",
      methods: base?.methods ?? { card: true, applePay: true, googlePay: true, bank: true }, reminders: true,
      activity: [{ id: `e${++sequence.current}`, text: base ? `Emma Collins duplicated ${base.number}` : "Emma Collins created this draft", when: NOW_LABEL, avatar: viewer.avatar }],
    };
    setInvoices(current => [draft, ...current]);
    if (view !== "all" && view !== "drafts" && view !== `client:${clientId}`) setView("drafts");
    setQuery("");
    select(draft.id, true);
    if (!base) setFocusLine(lineId);
    notify({ text: base ? `${draft.number} created from ${base.number}` : `${draft.number} created` });
  };

  const removeDraft = (invoice: StudioInvoice) => {
    const index = invoices.indexOf(invoice);
    const position = ordered.findIndex(item => item.id === invoice.id);
    const neighbour = ordered[position + 1] ?? ordered[position - 1];
    setInvoices(current => current.filter(item => item.id !== invoice.id));
    if (neighbour) select(neighbour.id);
    setPane("list");
    notify({
      text: `${invoice.number} deleted`,
      undo: () => { setInvoices(current => { const next = [...current]; next.splice(index, 0, invoice); return next; }); select(invoice.id); setNotice(null); },
    });
  };

  const openSend = (trigger: HTMLElement) => {
    const blank = selected.items.find(item => !item.description.trim());
    if (blank) { setShowErrors(true); setFocusLine(blank.id); notify({ text: "Describe every line before sending", tone: "error" }); return; }
    if (totalsOf(selected).total <= 0) { notify({ text: "Add an amount before sending", tone: "error" }); return; }
    sendTrigger.current = trigger;
    setSending(true);
  };

  const closeSend = () => { setSending(false); requestAnimationFrame(() => sendTrigger.current?.focus()); };

  const send = async (details: { to: string; message: string; attachPdf: boolean; copyMe: boolean }) => {
    const before = selected;
    if (onSend) await onSend(before, details);
    else await new Promise(resolve => window.setTimeout(resolve, 700));
    const event = { id: `e${++sequence.current}`, text: `Sent to ${details.to}`, when: NOW_LABEL, avatar: viewer.avatar };
    setInvoices(current => current.map(invoice => invoice.id === before.id ? { ...invoice, status: "sent", issued: TODAY, activity: [event, ...invoice.activity] } : invoice));
    window.clearTimeout(saveTimer.current);
    setSave(null);
    notify({ text: `${before.number} sent to ${details.to}`, undo: () => { setInvoices(current => current.map(invoice => invoice.id === before.id ? before : invoice)); setNotice(null); } });
  };

  const recordPayment = (invoice: StudioInvoice) => {
    const event = { id: `e${++sequence.current}`, text: "Emma Collins recorded a bank transfer", when: NOW_LABEL, avatar: viewer.avatar };
    const paid: StudioInvoice = { ...invoice, status: "paid", paidOn: TODAY, paidWith: "bank", activity: [event, ...invoice.activity] };
    setInvoices(current => current.map(item => item.id === invoice.id ? paid : item));
    onRecordPayment?.(paid);
    notify({ text: `${money(totalsOf(invoice).total)} recorded on ${invoice.number}`, undo: () => { setInvoices(current => current.map(item => item.id === invoice.id ? invoice : item)); setNotice(null); } });
  };

  const remind = (invoice: StudioInvoice) => {
    const client = clientOf(invoice.clientId);
    const event = { id: `e${++sequence.current}`, text: `Reminder sent to ${client.email}`, when: NOW_LABEL, avatar: viewer.avatar };
    setInvoices(current => current.map(item => item.id === invoice.id ? { ...item, activity: [event, ...item.activity] } : item));
    notify({ text: `Reminder sent to ${client.contact}. Sending is simulated.` });
  };

  const exportCsv = () => {
    const blob = new Blob([toCsv(ordered, clientOf)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `northstar-invoices-${TODAY}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify({ text: `Exported ${ordered.length} ${ordered.length === 1 ? "invoice" : "invoices"} as CSV` });
  };

  /* ---------------------------------------------------------------- Shell config */

  const nav: ScreenShellNavItem[] = [
    { id: "all", label: "All invoices", icon: Files, count: invoices.length },
    { id: "drafts", label: "Drafts", icon: FilePen, count: counts.draft },
    { id: "open", label: "Open", icon: Clock3, count: counts.open },
    { id: "overdue", label: "Overdue", icon: CircleAlert, count: counts.overdue },
    { id: "paid", label: "Paid", icon: CircleCheck, count: counts.paid },
  ];
  const sections: ScreenShellSection[] = [{
    id: "receivables", label: "Receivables", icon: HandCoins, items: [],
    content: <Receivables rows={receivables} open={sums.open} overdue={sums.overdue} view={view} onView={navigate} />,
  }];

  if (!selected) return null;
  const selectedClient = clientOf(selected.clientId);

  return <div className={cx(styles.root, className)}>
    <ScreenShell
      className={styles.shell}
      aria-label="Invoices"
      workspace={{
        name: studio.name, detail: "Billing in USD", mark: <ScreenShellMark name={studio.name} tone="violet" variant="frame" size={22} />,
        actions: [
          { id: "new", label: "New invoice", icon: Plus, shortcut: "N", onSelect: () => createDraft() },
          { id: "export", label: "Export as CSV", icon: Download, onSelect: exportCsv },
        ],
      }}
      nav={nav}
      sections={sections}
      activeId={view}
      onNavigate={navigate}
      account={{
        name: viewer.name, detail: viewer.email, avatar: viewer.avatar,
        menu: [
          { id: "settings", label: "Billing settings", icon: Settings, onSelect: () => notify({ text: "Billing settings are not part of this preview" }) },
          { id: "sign-out", label: "Sign out", icon: LogOut, danger: true, separatorBefore: true, onSelect: () => notify({ text: "Signing out is simulated in this preview" }) },
        ],
      }}
      header={{
        breadcrumbs: [{ id: "studio", label: studio.name, onSelect: view === "all" ? undefined : () => navigate("all") }],
        title: viewLabel,
        meta: <span className={styles.headerMeta}>{ordered.length} {ordered.length === 1 ? "invoice" : "invoices"}</span>,
        actions: <HeaderActions onExport={exportCsv} onNew={() => createDraft()} />,
      }}
      rightPanel={{ label: "Invoice details", defaultWidth: 312, minWidth: 280, maxWidth: 420, content: <DetailsPanel invoice={selected} client={selectedClient} clients={clients} onUpdate={patch => update(selected.id, patch)} /> }}
      sidebarFooter={<Collected amount={sums.collected} payments={sums.payments} active={view === "paid"} onSelect={() => navigate("paid")} />}
      scroll={false}
      padding="none"
    >
      <Workspace
        pane={pane} setPane={setPane}
        query={query} setQuery={setQuery}
        groups={groups} ordered={ordered} states={states} selected={selected} onSelect={select} clientOf={clientOf}
        studio={studio} save={save?.id === selected.id ? save.state : "saved"} showErrors={showErrors}
        focusLine={focusLine} onFocused={() => setFocusLine(null)}
        onItems={(items, say) => { update(selected.id, { items }); if (say) setAnnouncement(say); }}
        onNotes={notes => update(selected.id, { notes })}
        onAddLine={afterId => {
          const id = `n${++sequence.current}`;
          const items = [...selected.items];
          const at = afterId ? items.findIndex(item => item.id === afterId) + 1 : items.length;
          items.splice(at, 0, { id, description: "", quantity: 1, rate: 0 });
          update(selected.id, { items });
          setFocusLine(id);
        }}
        onSend={openSend} onRecord={() => recordPayment(selected)} onRemind={() => remind(selected)}
        onDuplicate={() => createDraft(selected)} onDelete={() => removeDraft(selected)} onNew={() => createDraft()}
        onCopyFailed={() => notify({ text: "Could not copy the link", tone: "error" })}
        notice={notice} onDismissNotice={() => setNotice(null)}
        dialog={<AnimatePresence>
          {sending && <SendDialog key="send" invoice={selected} client={selectedClient} studioName={studio.name} onClose={closeSend} onSend={send} />}
        </AnimatePresence>}
      />
      <LiveText>{announcement}</LiveText>
    </ScreenShell>
  </div>;
}

function HeaderActions({ onExport, onNew }: { onExport: () => void; onNew: () => void }) {
  const { size } = useScreenShell();
  const phone = size === "phone";
  return <>
    <ScreenShellButton variant="ghost" icon={Download} iconOnly={phone} aria-label={phone ? "Export as CSV" : undefined} onClick={onExport}>{phone ? null : "Export"}</ScreenShellButton>
    <ScreenShellButton variant="primary" icon={Plus} iconOnly={phone} aria-label={phone ? "New invoice" : undefined} onClick={onNew}>{phone ? null : "New invoice"}</ScreenShellButton>
  </>;
}

/* ------------------------------------------------------------------------------------------------
 * Page: the list beside the invoice
 * ---------------------------------------------------------------------------------------------- */

type WorkspaceProps = {
  pane: "list" | "doc"; setPane: (pane: "list" | "doc") => void;
  query: string; setQuery: (query: string) => void;
  groups: { state: InvoiceState; rows: StudioInvoice[] }[]; ordered: StudioInvoice[]; states: Map<string, InvoiceState>;
  selected: StudioInvoice; onSelect: (id: string, openDoc?: boolean) => void; clientOf: (id: string) => InvoiceClient;
  studio: InvoiceStudioInfo; save: SaveState; showErrors: boolean; focusLine: string | null; onFocused: () => void;
  onItems: (items: InvoiceItem[], announce?: string) => void; onNotes: (notes: string) => void; onAddLine: (afterId?: string) => void;
  onSend: (trigger: HTMLElement) => void; onRecord: () => void; onRemind: () => void; onDuplicate: () => void; onDelete: () => void; onNew: () => void; onCopyFailed: () => void;
  notice: Notice | null; onDismissNotice: () => void;
  dialog: ReactNode;
};

function Workspace(props: WorkspaceProps) {
  const { pane, setPane, selected, onSelect, onNew } = props;
  const page = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const docTitle = useRef<HTMLHeadingElement>(null);
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    const element = page.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 680));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Slash searches the list and N starts a new invoice, unless someone is typing or a dialog is open.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target) || document.querySelector("[aria-modal='true']")) return;
      if (event.key === "/") { event.preventDefault(); setPane("list"); requestAnimationFrame(() => search.current?.focus()); }
      if (event.key === "n" || event.key === "N") { event.preventDefault(); onNew(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onNew, setPane]);

  const open = (id: string) => {
    onSelect(id, true);
    requestAnimationFrame(() => docTitle.current?.focus({ preventScroll: true }));
  };

  return <div ref={page} className={styles.page} data-pane={narrow ? pane : undefined}>
    <InvoiceList {...props} search={search} onOpen={open} narrow={narrow} />
    <section className={styles.doc} aria-label={`Invoice ${selected.number}`}>
      <DocBar {...props} narrow={narrow} titleRef={docTitle} onBack={() => setPane("list")} />
      <DocBody {...props} />
      <NoticeBar notice={props.notice} onDismiss={props.onDismissNotice} />
    </section>
    {props.dialog}
  </div>;
}

/* ------------------------------------------------------------------ List */

function InvoiceList({ query, setQuery, groups, ordered, states, selected, onSelect, clientOf, search, onOpen, narrow }: WorkspaceProps & { search: RefObject<HTMLInputElement | null>; onOpen: (id: string) => void; narrow: boolean }) {
  const scroller = useEdgeFade<HTMLDivElement>();
  const rows = useRef(new Map<string, HTMLButtonElement>());
  const selectedVisible = ordered.some(invoice => invoice.id === selected.id);
  const tabStop = selectedVisible ? selected.id : ordered[0]?.id;

  const onKeyDown = (event: ReactKeyboardEvent) => {
    const index = ordered.findIndex(invoice => invoice.id === (document.activeElement as HTMLElement | null)?.dataset.id);
    const next = event.key === "ArrowDown" ? index + 1 : event.key === "ArrowUp" ? index - 1 : event.key === "Home" ? 0 : event.key === "End" ? ordered.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    const target = ordered[Math.max(0, Math.min(ordered.length - 1, next))];
    if (!target) return;
    if (!narrow) onSelect(target.id);
    const node = rows.current.get(target.id);
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: "nearest" });
  };

  return <section className={styles.list} aria-label="Invoices">
    <div className={styles.listTop}>
      <div className={styles.search}>
        <SearchField ref={search} label="Search invoices" placeholder="Search invoices" value={query} onValueChange={setQuery} aria-keyshortcuts="/" autoComplete="off" spellCheck={false}
          onKeyDown={event => {
            if (event.key === "Escape") { event.stopPropagation(); if (query) { event.preventDefault(); setQuery(""); } else event.currentTarget.blur(); }
            if ((event.key === "ArrowDown" || event.key === "Enter") && ordered[0]) { event.preventDefault(); const first = ordered[0]; if (!narrow) onSelect(first.id); rows.current.get(first.id)?.focus(); }
          }} />
      </div>
    </div>

    <div ref={scroller} className={styles.listScroll}>
      {groups.length === 0
        ? <div className={styles.empty}>
          <p>{query ? `No invoices match “${query.trim()}”` : "No invoices here yet"}</p>
          {query && <button type="button" className={styles.textButton} onClick={() => setQuery("")}>Clear search</button>}
        </div>
        : <div role="listbox" aria-label="Invoices" className={styles.groups} onKeyDown={onKeyDown}>
          {groups.map(group => <div key={group.state} role="group" aria-labelledby={`group-${group.state}`} className={styles.group}>
            <div className={styles.groupHead} id={`group-${group.state}`}>
              <span>{groupNames[group.state]}</span>
              <span className={styles.muted}>{group.rows.length}</span>
              <span className={cx(styles.muted, styles.groupSum)}>{money(group.rows.reduce((sum, invoice) => sum + totalsOf(invoice).total, 0))}</span>
            </div>
            {group.rows.map(invoice => {
              const client = clientOf(invoice.clientId);
              const state = states.get(invoice.id)!;
              const on = invoice.id === selected.id;
              return <button key={invoice.id} ref={node => { if (node) rows.current.set(invoice.id, node); else rows.current.delete(invoice.id); }} type="button" role="option" aria-selected={on}
                data-id={invoice.id} tabIndex={invoice.id === tabStop ? 0 : -1} className={styles.row} data-selected={on ? "" : undefined}
                onClick={() => onOpen(invoice.id)}
                onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(invoice.id); } }}>
                <ClientMark client={client} size={30} />
                <span className={styles.rowMain}>
                  <span className={styles.rowLine}><span className={styles.truncate}>{client.name}</span><span className={styles.rowAmount}>{money(totalsOf(invoice).total)}</span></span>
                  <span className={styles.rowLine}>
                    <span className={cx(styles.muted, styles.truncate)}>{invoice.number}</span>
                    <span className={styles.rowDue} data-state={state}>{dueText(invoice)}</span>
                  </span>
                </span>
              </button>;
            })}
          </div>)}
        </div>}
    </div>
  </section>;
}

/* ------------------------------------------------------------------ Invoice toolbar and page */

function DocBar({ selected, states, save, narrow, titleRef, onBack, onSend, onRecord, onRemind, onDuplicate, onDelete, onCopyFailed }: WorkspaceProps & { narrow: boolean; titleRef: RefObject<HTMLHeadingElement | null>; onBack: () => void }) {
  const reduce = useReducedMotion();
  const state = states.get(selected.id) ?? stateOf(selected);
  const [copied, setCopied] = useState(false);
  const [reminded, setReminded] = useState<string | null>(null);
  const copyTimer = useRef<number | undefined>(undefined);
  const remindTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => { window.clearTimeout(copyTimer.current); window.clearTimeout(remindTimer.current); }, []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`https://pay.northstar.studio/${selected.number.toLowerCase()}`);
      setCopied(true);
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch { onCopyFailed(); }
  };
  const remindNow = () => {
    onRemind();
    setReminded(selected.id);
    window.clearTimeout(remindTimer.current);
    remindTimer.current = window.setTimeout(() => setReminded(null), 2400);
  };
  // One crossfade per swap: the new glyph settles from 0.9 on the snappy spring while the old one fades out faster.
  const swap = {
    initial: reduce ? false : { opacity: 0, scale: .9 }, animate: { opacity: 1, scale: 1, transition: reduce ? instant : { ...motionTokens.spring.snappy, opacity: { duration: motionTokens.duration.fast, ease: easeEnter } } },
    exit: { opacity: 0, transition: reduce ? instant : { duration: motionTokens.duration.exit, ease: easeExit } },
  };
  const sent = reminded === selected.id;
  const saveText = { saved: "Saved", saving: "Saving", invalid: "Describe every line to save", error: "Could not save" }[save];

  return <div className={styles.docBar}>
    {narrow && <ScreenShellButton variant="ghost" icon={ChevronLeft} iconOnly aria-label="Back to invoices" onClick={onBack} />}
    <div className={styles.docTitle}>
      <h2 ref={titleRef} tabIndex={-1}>{selected.number}</h2>
      <StatusTag state={state} />
      {selected.status === "draft" && <span className={styles.saveState} data-state={save} aria-live="polite">
        {save === "saved" && <Check size={14} strokeWidth={1.75} aria-hidden="true" />}{saveText}
      </span>}
    </div>
    <div className={styles.docActions}>
      <Tooltip content={copied ? "Link copied" : "Copy payment link"} side="bottom">
        <ScreenShellButton variant="ghost" className={styles.iconOnly} aria-label={copied ? "Payment link copied" : "Copy payment link"} onClick={() => void copy()}>
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span key={copied ? "done" : "copy"} {...swap} className={styles.iconSwap}>{copied ? <Check size={16} strokeWidth={1.75} aria-hidden="true" /> : <Link2 size={16} strokeWidth={1.75} aria-hidden="true" />}</motion.span>
          </AnimatePresence>
        </ScreenShellButton>
      </Tooltip>
      <Tooltip content="Duplicate" side="bottom"><ScreenShellButton variant="ghost" icon={CopyPlus} iconOnly aria-label="Duplicate invoice" onClick={onDuplicate} /></Tooltip>
      {state === "draft" && <Tooltip content="Delete draft" side="bottom"><ScreenShellButton variant="ghost" icon={Trash2} iconOnly aria-label="Delete draft" onClick={onDelete} /></Tooltip>}
      {(state === "open" || state === "overdue") && <ScreenShellButton variant="secondary" className={narrow ? styles.iconOnly : styles.remindButton} aria-label={narrow ? (sent ? "Reminder sent" : "Send reminder") : undefined} onClick={() => { if (!sent) remindNow(); }} aria-disabled={sent || undefined}>
        <AnimatePresence initial={false} mode="popLayout">
          <motion.span key={sent ? "sent" : "remind"} {...swap} className={styles.buttonLabel}>
            {sent ? <><Check size={16} strokeWidth={1.75} aria-hidden="true" />{!narrow && "Reminder sent"}</> : <><BellRing size={16} strokeWidth={1.75} aria-hidden="true" />{!narrow && "Send reminder"}</>}
          </motion.span>
        </AnimatePresence>
      </ScreenShellButton>}
      {state === "draft" && <ScreenShellButton variant="primary" icon={Send} className={styles.primaryAction} onClick={event => onSend(event.currentTarget)}>{narrow ? "Send" : "Send invoice"}</ScreenShellButton>}
      {(state === "open" || state === "overdue") && <ScreenShellButton variant="primary" icon={Wallet} className={styles.primaryAction} onClick={onRecord}>{narrow ? "Record" : "Record payment"}</ScreenShellButton>}
    </div>
  </div>;
}

function DocBody({ selected, clientOf, studio, showErrors, focusLine, onFocused, onItems, onNotes, onAddLine }: WorkspaceProps) {
  const reduce = useReducedMotion();
  const scroller = useEdgeFade<HTMLDivElement>();
  const client = clientOf(selected.clientId);
  return <div ref={scroller} className={styles.docScroll}>
    <AnimatePresence initial={false} mode="popLayout">
      <motion.div key={selected.id} className={styles.paperWrap}
        initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1, transition: reduce ? instant : { duration: motionTokens.duration.standard, ease: easeEnter } }}
        exit={{ opacity: 0, transition: reduce ? instant : { duration: motionTokens.duration.exit } }}>
        <InvoicePaper invoice={selected} client={client} studio={studio} editable={selected.status === "draft"} showErrors={showErrors}
          onItems={onItems} onNotes={onNotes} focusId={focusLine} onFocused={onFocused} onAddLine={onAddLine} />
        <p className={styles.paperCaption}>
          {selected.status === "draft" ? `Edit the page directly. Issued ${formatDay(selected.issued)} once sent.` : `Issued ${formatDay(selected.issued)}, due ${formatDay(dueDay(selected))}`}
        </p>
      </motion.div>
    </AnimatePresence>
  </div>;
}

function NoticeBar({ notice, onDismiss }: { notice: Notice | null; onDismiss: () => void }) {
  const reduce = useReducedMotion();
  return <div className={styles.noticeSlot} role="status" aria-live="polite">
    <AnimatePresence>
      {notice && <motion.div key={notice.id} className={styles.notice} data-tone={notice.tone}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0, transition: reduce ? instant : { duration: motionTokens.duration.standard, ease: easeEnter } }}
        exit={{ opacity: 0, y: reduce ? 0 : 4, transition: reduce ? instant : { duration: motionTokens.duration.exit, ease: easeExit } }}>
        {notice.tone === "error" ? <CircleAlert size={15} strokeWidth={1.75} aria-hidden="true" /> : <Check size={15} strokeWidth={2} aria-hidden="true" />}
        <span className={styles.noticeText}>{notice.text}</span>
        {notice.undo && <button type="button" className={styles.noticeAction} onClick={notice.undo}>Undo</button>}
        <button type="button" className={styles.noticeClose} aria-label="Dismiss" onClick={onDismiss}><X size={14} strokeWidth={1.75} aria-hidden="true" /></button>
      </motion.div>}
    </AnimatePresence>
  </div>;
}

/* ------------------------------------------------------------------------------------------------
 * Sidebar: what each client owes, and what came in this month
 * ---------------------------------------------------------------------------------------------- */

type ReceivableRow = { client: InvoiceClient; owed: number; late: number; drafts: number };

/** The receivables ledger: outstanding and overdue totals, then each client's balance with its logo. A row filters the list. */
function Receivables({ rows, open, overdue, view, onView }: { rows: ReceivableRow[]; open: number; overdue: number; view: View; onView: (view: View) => void }) {
  return <div className={styles.ledger}>
    <p className={styles.ledgerSummary}>
      <span className={styles.ledgerTotal}>{money(open + overdue)}</span>
      <span className={styles.muted}>outstanding{overdue > 0 && <>, <span className={styles.ledgerLate}>{compactMoney(overdue)} overdue</span></>}</span>
    </p>
    <ul className={styles.ledgerList} aria-label="Balance by client">
      {rows.map(({ client, owed, late, drafts }) => {
        const id: View = `client:${client.id}`;
        const on = view === id;
        const label = owed > 0 ? compactMoney(owed) : drafts > 0 ? `${drafts} ${drafts === 1 ? "draft" : "drafts"}` : "Settled";
        return <li key={client.id}>
          <button type="button" className={styles.ledgerRow} aria-current={on || undefined} data-state={late > 0 ? "late" : owed > 0 ? "owed" : "clear"} onClick={() => onView(on ? "all" : id)}
            aria-label={`${client.name}, ${late > 0 ? `${money(owed)} outstanding, ${money(late)} overdue` : owed > 0 ? `${money(owed)} outstanding` : drafts > 0 ? `${drafts} ${drafts === 1 ? "draft" : "drafts"}, nothing owed` : "settled"}`}>
            <ClientMark client={client} size={16} />
            <span className={styles.ledgerName}>{client.name}</span>
            <span className={styles.ledgerAmount}>{late > 0 && <CircleAlert size={14} strokeWidth={1.75} aria-hidden="true" />}{label}</span>
          </button>
        </li>;
      })}
    </ul>
  </div>;
}

/** This month's collected money. It counts up when a payment is recorded and opens the paid invoices. */
function Collected({ amount, payments, active, onSelect }: { amount: number; payments: number; active: boolean; onSelect: () => void }) {
  return <button type="button" className={styles.collected} aria-current={active || undefined} onClick={onSelect}>
    <span className={styles.collectedHead}>
      <CircleCheck size={16} strokeWidth={1.75} className={styles.collectedIcon} aria-hidden="true" />
      <span>Collected in November</span>
    </span>
    <span className={styles.collectedValue}><AnimatedCounter value={Math.round(amount)} prefix="$" /></span>
    <span className={styles.collectedDetail}>{payments} {payments === 1 ? "payment" : "payments"} received</span>
  </button>;
}

export default InvoiceStudio;
