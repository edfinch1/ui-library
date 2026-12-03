"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronRight, CircleDot, Clock3, Mail, MessageCircle, MousePointerClick, Phone, RefreshCw, UserPlus } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { Button } from "../../button/button";
import { CopyButton } from "../../copy-button/copy-button";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../../tabs/tabs";
import { Face, GoogleMark, StripeMark, cx, instant, useEdgeFade } from "./support-conversation-parts";
import type { SupportActivity, SupportCustomer } from "./support-conversation-data";
import styles from "./support-conversation.module.css";

type Tab = "profile" | "activity";
type ActivityFilter = "all" | "product" | "billing";

const activityIcons: Record<SupportActivity["kind"], ReactNode> = {
  page: <MousePointerClick size={14} strokeWidth={1.75} aria-hidden="true" />,
  app: <GoogleMark size={13} />,
  payment: <StripeMark size={13} />,
  team: <UserPlus size={14} strokeWidth={1.75} aria-hidden="true" />,
  conversation: <MessageCircle size={14} strokeWidth={1.75} aria-hidden="true" />,
  clock: <Clock3 size={14} strokeWidth={1.75} aria-hidden="true" />,
};

export interface CustomerPanelProps {
  customer: SupportCustomer;
  reduce: boolean;
  onChange: (patch: Partial<SupportCustomer>) => void;
  /** Called once a Google Calendar resync finishes. */
  onResync: () => void;
}

export function CustomerPanel({ customer, reduce, onChange, onResync }: CustomerPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>("profile");
  useEdgeFade(scrollRef, tab);
  return <div ref={scrollRef} className={styles.panel}>
    <div className={styles.panelHead}>
      <Face name={customer.name} src={customer.avatar} size={40} status={customer.online ? "online" : "offline"} />
      <div className={styles.panelWho}>
        <h2 className={styles.panelName}>{customer.name}</h2>
        <p className={styles.panelRole}>{customer.role} at {customer.company}</p>
      </div>
    </div>
    <p className={styles.panelPresence}>
      <span data-online={customer.online ? "" : undefined} className={styles.presenceText}>{customer.online ? `Online on ${customer.lastPage}` : "Offline"}</span>
      <span aria-hidden="true">·</span>
      <span className={styles.tabular}>{customer.localTime} in {customer.city}</span>
    </p>

    <Tabs value={tab} onValueChange={value => setTab(value === "activity" ? "activity" : "profile")} className={styles.panelTabs}>
      <TabsList aria-label="Customer">
        <TabsTrigger value="profile">Profile</TabsTrigger>
        <TabsTrigger value="activity">Activity</TabsTrigger>
      </TabsList>
      <TabsContent value="profile" className={styles.panelBody}><Profile customer={customer} reduce={reduce} onChange={onChange} onResync={onResync} /></TabsContent>
      <TabsContent value="activity" className={styles.panelBody}><Activity customer={customer} /></TabsContent>
    </Tabs>
  </div>;
}

function Profile({ customer, reduce, onChange, onResync }: CustomerPanelProps) {
  const [sync, setSync] = useState<"idle" | "syncing">("idle");
  const [openPast, setOpenPast] = useState<string | null>(null);
  const [note, setNote] = useState(customer.note);
  const [noteSaved, setNoteSaved] = useState(false);
  const [issueLinked, setIssueLinked] = useState(true);
  const timer = useRef(0);
  const savedTimer = useRef(0);
  useEffect(() => () => { window.clearTimeout(timer.current); window.clearTimeout(savedTimer.current); }, []);

  const resync = () => {
    if (sync === "syncing") return;
    setSync("syncing");
    timer.current = window.setTimeout(() => { setSync("idle"); onResync(); }, 1400);
  };
  const saveNote = () => {
    if (note === customer.note) return;
    onChange({ note });
    setNoteSaved(true);
    window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setNoteSaved(false), 1600);
  };

  return <>
    <section className={styles.block} aria-label="Contact">
      <div className={styles.contact}><Mail size={14} strokeWidth={1.75} aria-hidden="true" /><span className={styles.truncate}>{customer.email}</span><CopyButton value={customer.email} label="Copy email" iconOnly variant="plain" className={styles.copy} /></div>
      <div className={styles.contact}><Phone size={14} strokeWidth={1.75} aria-hidden="true" /><span className={cx(styles.truncate, styles.tabular)}>{customer.phone}</span><CopyButton value={customer.phone} label="Copy phone number" iconOnly variant="plain" className={styles.copy} /></div>
    </section>

    <section className={styles.block}>
      <h3 className={styles.blockTitle}>Details</h3>
      <dl className={styles.facts}>
        <div><dt>Plan</dt><dd>{customer.plan}<span className={styles.factNote}>{customer.price}</span></dd></div>
        <div><dt>Seats</dt><dd>{customer.seats}</dd></div>
        <div><dt>Customer since</dt><dd>{customer.since}</dd></div>
        <div><dt>Browser</dt><dd>{customer.browser}</dd></div>
      </dl>
    </section>

    {(customer.calendar || customer.stripe) && <section className={styles.block}>
      <h3 className={styles.blockTitle}>Apps</h3>
      <div className={styles.apps}>
        {customer.calendar && <div className={styles.app}>
          <GoogleMark size={15} />
          <span className={styles.appText}><span className={styles.appName}>Google Calendar</span><span className={styles.appDetail} title={customer.calendar.name}>{sync === "syncing" ? "Syncing now" : `Synced ${customer.calendar.synced}`} · {customer.calendar.name}</span></span>
          <Button variant="secondary" size="sm" onClick={resync} loading={sync === "syncing"}><RefreshCw size={14} strokeWidth={1.75} aria-hidden="true" />Resync</Button>
        </div>}
        {customer.stripe && <div className={styles.app}>
          <StripeMark size={15} />
          <span className={styles.appText}><span className={styles.appName}>Stripe</span><span className={styles.appDetail}>{customer.stripe.lastPayment}</span></span>
          <CopyButton value={customer.stripe.id} label="Copy Stripe customer ID" iconOnly variant="plain" className={styles.copy} />
        </div>}
      </div>
    </section>}

    {customer.issue && <section className={styles.block}>
      <h3 className={styles.blockTitle}>Linked issue</h3>
      <AnimatePresence initial={false} mode="popLayout">
        {issueLinked
          ? <motion.div key="linked" className={styles.issue} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : motionTokens.duration.exit } }}>
            <CircleDot size={14} strokeWidth={1.75} className={styles.issueIcon} aria-hidden="true" />
            <span className={styles.appText}><span className={styles.appName}><span className={styles.issueKey}>{customer.issue.key}</span> {customer.issue.title}</span><span className={styles.appDetail}>{customer.issue.state} · {customer.issue.owner}</span></span>
            <Button variant="secondary" size="sm" onClick={() => setIssueLinked(false)}>Unlink</Button>
          </motion.div>
          : <motion.div key="unlinked" className={styles.issue} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : motionTokens.duration.exit } }}>
            <span className={styles.appText}><span className={styles.appDetail}>No issue linked to this conversation</span></span>
            <Button variant="secondary" size="sm" onClick={() => setIssueLinked(true)}>Link {customer.issue.key}</Button>
          </motion.div>}
      </AnimatePresence>
    </section>}

    {customer.past.length > 0 && <section className={styles.block}>
      <h3 className={styles.blockTitle}>Previous conversations</h3>
      <ul className={styles.past}>
        {customer.past.map(item => {
          const open = openPast === item.id;
          return <li key={item.id}>
            <button type="button" className={styles.pastRow} aria-expanded={open} onClick={() => setOpenPast(open ? null : item.id)}>
              <ChevronRight size={13} strokeWidth={1.75} className={styles.pastChevron} data-open={open ? "" : undefined} aria-hidden="true" />
              <span className={styles.truncate}>{item.subject}</span>
              <span className={styles.pastDate}>{item.date}</span>
            </button>
            <AnimatePresence initial={false}>
              {open && <motion.div className={styles.pastBody} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                transition={reduce ? instant : { height: motionTokens.spring.smooth, opacity: { duration: motionTokens.duration.fast } }}>
                <p>{item.summary}</p>
              </motion.div>}
            </AnimatePresence>
          </li>;
        })}
      </ul>
    </section>}

    <section className={styles.block}>
      <h3 className={styles.blockTitle}>Note<span className={styles.saved} data-show={noteSaved ? "" : undefined} aria-live="polite">{noteSaved ? "Saved" : ""}</span></h3>
      <textarea className={styles.note} value={note} rows={3} placeholder={`Add a note about ${customer.name.split(" ")[0]}`} aria-label="Customer note" onChange={event => setNote(event.target.value)} onBlur={saveNote} />
    </section>
  </>;
}

function Activity({ customer }: { customer: SupportCustomer }) {
  const [filter, setFilter] = useState<ActivityFilter>("all");
  const filters: { value: ActivityFilter; label: string }[] = [{ value: "all", label: "All" }, { value: "product", label: "Product" }, { value: "billing", label: "Billing" }];
  const visible = customer.activity.filter(item => filter === "all" || (filter === "billing" ? item.kind === "payment" : item.kind !== "payment"));
  const groups = (["Today", "Earlier"] as const).map(group => ({ group, items: visible.filter(item => item.group === group) })).filter(entry => entry.items.length);
  return <>
    <SegmentedControl label="Show activity" fullWidth className={styles.filters} value={filter} onValueChange={value => setFilter(filters.find(item => item.value === value)?.value ?? "all")} options={filters} />
    {groups.length
      ? groups.map(entry => <section key={entry.group} className={styles.timelineGroup}>
        <h3 className={styles.blockTitle}>{entry.group}</h3>
        <ol className={styles.timeline}>
          {entry.items.map(item => <li key={item.id} className={styles.timelineItem}>
            <span className={styles.timelineIcon}>{activityIcons[item.kind]}</span>
            <span className={styles.timelineText}>{item.text}</span>
            <span className={styles.timelineWhen}>{item.when}</span>
          </li>)}
        </ol>
      </section>)
      : <p className={styles.emptyNote}>No billing activity yet.</p>}
  </>;
}
