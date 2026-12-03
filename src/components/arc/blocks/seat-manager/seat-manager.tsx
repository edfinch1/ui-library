"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { CircleAlert, CircleCheck, CircleMinus, CirclePlus, Info, Mail, Minus, Plus, TriangleAlert } from "lucide-react";
import { Avatar } from "../../avatar/avatar";
import { Button } from "../../button/button";
import { TextShimmer } from "../../text-shimmer/text-shimmer";
import {
  DEFAULT_INVITES, DEFAULT_MEMBERS, DEFAULT_NOW, DEFAULT_PAYMENT, DEFAULT_PERIOD, DEFAULT_PLAN, DEFAULT_PURCHASED, DEFAULT_RECEIPT_EMAIL, DEFAULT_WORKSPACE,
  buildQuote, isAbort, wait,
} from "./seat-manager-data";
import type { SeatInvite, SeatMember, SeatPaymentMethod, SeatPeriod, SeatPlan, SeatQuote } from "./seat-manager-data";
import { Roll, SeatMeter, StripeMark, Swap, resize } from "./seat-manager-parts";
import type { CellKind } from "./seat-manager-parts";
import styles from "./seat-manager.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export type { SeatInvite, SeatMember, SeatPaymentMethod, SeatPeriod, SeatPlan, SeatQuote } from "./seat-manager-data";
export { buildQuote } from "./seat-manager-data";

export type SeatManagerPhase = "idle" | "confirm" | "saving" | "done" | "error";

export interface SeatManagerProps {
  /** Workspace name shown under the title. */
  workspace?: string;
  /** Plan name, seat price, interval, currency and seat cap. Defaults to Pro at $16 per seat per month, up to 25 seats. */
  plan?: SeatPlan;
  /** Seats paid for right now. */
  purchased?: number;
  /** Members holding a seat. The first four show as avatars. */
  members?: SeatMember[];
  /** Total members when `members` is only a sample for the avatars. Defaults to members.length. */
  memberCount?: number;
  /** Pending invites. Each one reserves a seat until it is accepted or revoked. */
  invites?: SeatInvite[];
  /** Current billing period, used to prorate added seats. */
  period?: SeatPeriod;
  /** "Today" for proration. Defaults to the current time (the sample date in the demo). */
  now?: Date;
  /** Card the charge goes to. Pass null to hide it. */
  paymentMethod?: SeatPaymentMethod | null;
  /** Where receipts go, named in the done message. */
  receiptEmail?: string;
  /** Applies the change. Resolve when the subscription is updated; reject with an Error to show its message. */
  updateSeats?: (quote: SeatQuote, signal: AbortSignal) => Promise<void>;
  /** Sends the invite email again. */
  resendInvite?: (invite: SeatInvite, signal: AbortSignal) => Promise<void>;
  /** Revokes the invite once the undo window closes. Reject to put the invite back. */
  revokeInvite?: (invite: SeatInvite, signal: AbortSignal) => Promise<void>;
  /** Seconds the Undo stays available after a revoke. Defaults to 3. */
  undoSeconds?: number;
  /** Called whenever the stepper changes the quote. */
  onQuoteChange?: (quote: SeatQuote) => void;
  /** Called after a seat change is applied, with the new seat count. */
  onSeatsChange?: (seats: number, quote: SeatQuote) => void;
  onPhaseChange?: (phase: SeatManagerPhase) => void;
  /** Plays a short loop (add three seats, pay, resend, revoke) until someone interacts. Defaults to true when no handlers are passed. */
  autoPlay?: boolean;
  className?: string;
}

type InviteState = "idle" | "sending" | "sent" | "revoked";
type Notice = "min" | "max" | null;
type PressKey = string | null;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;
const fade = { duration: motionTokens.duration.fast, ease: motionTokens.ease.standard } as const;

/** Press and hold steps again after 380ms, then every 70ms. Keyboard clicks (detail 0) step once. */
function useRepeat(step: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stepRef = useRef(step);
  useLayoutEffect(() => { stepRef.current = step; });
  const stop = useCallback(() => clearTimeout(timer.current), []);
  useEffect(() => stop, [stop]);
  return {
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return;
      stepRef.current();
      const loop = (delay: number) => { timer.current = setTimeout(() => { stepRef.current(); loop(70); }, delay); };
      loop(380);
    },
    onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop,
    onClick: (event: MouseEvent<HTMLButtonElement>) => { if (event.detail === 0) stepRef.current(); },
  };
}

export function SeatManager({
  workspace = DEFAULT_WORKSPACE, plan = DEFAULT_PLAN, purchased: initialPurchased = DEFAULT_PURCHASED, members = DEFAULT_MEMBERS, memberCount,
  invites: initialInvites = DEFAULT_INVITES, period = DEFAULT_PERIOD, now, paymentMethod = DEFAULT_PAYMENT, receiptEmail = DEFAULT_RECEIPT_EMAIL,
  updateSeats, resendInvite, revokeInvite, undoSeconds = 3, onQuoteChange, onSeatsChange, onPhaseChange, autoPlay, className,
}: SeatManagerProps) {
  const reduced = !!useReducedMotion();
  const titleId = useId();
  const root = useRef<HTMLElement>(null);
  const inView = useInView(root, { amount: .3 });
  const simulated = !updateSeats && !resendInvite && !revokeInvite;
  const [takenOver, setTakenOver] = useState(false);
  const playing = (autoPlay ?? simulated) && !takenOver && inView;
  const today = useMemo(() => now ?? (simulated ? DEFAULT_NOW : new Date()), [now, simulated]);

  const [purchased, setPurchased] = useState(initialPurchased);
  const [target, setTargetState] = useState(initialPurchased);
  const [invites, setInvites] = useState(initialInvites);
  const [inviteState, setInviteState] = useState<Record<string, InviteState>>({});
  const [phase, setPhaseState] = useState<SeatManagerPhase>("idle");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [live, setLive] = useState("");
  const [pressed, setPressed] = useState<PressKey>(null);

  const memberTotal = memberCount ?? members.length;
  const heldByInvites = invites.filter(invite => inviteState[invite.id] !== "revoked").length;
  const occupied = memberTotal + heldByInvites;
  const minSeats = Math.max(1, occupied);
  const maxSeats = plan.maxSeats ?? 9999;
  const quote = useMemo(() => buildQuote(purchased, target, plan, period, today), [purchased, target, plan, period, today]);
  const currency = useMemo(() => new Intl.NumberFormat("en-US", { style: "currency", currency: plan.currency ?? "USD" }), [plan.currency]);
  const money = (value: number) => currency.format(value);
  const per = plan.interval === "year" ? "/yr" : "/mo";
  const renews = quote.renewsOn.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const card = paymentMethod ? `${paymentMethod.brand} ending ${paymentMethod.last4}` : "your card";
  const dirty = quote.delta !== 0;
  const locked = phase === "confirm" || phase === "saving";
  const simNote = (what: string) => (simulated ? ` Simulated, ${what}.` : "");
  // The self-playing loop stays silent; announcements start once a person takes over.
  const playingRef = useRef(playing);
  useLayoutEffect(() => { playingRef.current = playing; });
  const announce = (message: string) => { if (!playingRef.current) setLive(message); };

  // Refs so timers, hold-to-repeat and the demo script always read current values.
  const targetRef = useRef(target);
  const limits = useRef({ minSeats, maxSeats });
  useLayoutEffect(() => { limits.current = { minSeats, maxSeats }; });
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const later = useCallback((ms: number, fn: () => void) => {
    const id = setTimeout(() => { timers.current.delete(id); fn(); }, ms);
    timers.current.add(id);
    return id;
  }, []);
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const doneTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const revokeTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const controllers = useRef(new Set<AbortController>());
  const confirmButton = useRef<HTMLButtonElement>(null);
  const updateButton = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<"confirm" | "update" | null>(null);

  useEffect(() => {
    const pending = timers.current, revokes = revokeTimers.current, aborts = controllers.current;
    return () => {
      pending.forEach(clearTimeout); revokes.forEach(clearTimeout); aborts.forEach(controller => controller.abort());
      clearTimeout(noticeTimer.current); clearTimeout(doneTimer.current);
    };
  }, []);

  const track = () => { const controller = new AbortController(); controllers.current.add(controller); return controller; };
  const setPhase = (next: SeatManagerPhase) => { setPhaseState(next); onPhaseChange?.(next); };
  const setTarget = (next: number) => { targetRef.current = next; setTargetState(next); };

  useEffect(() => { onQuoteChange?.(quote); }, [quote]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const goal = focusAfter.current;
    focusAfter.current = null;
    // Only carry focus when it is already inside the card, so the demo never steals focus or scrolls the page.
    if (!root.current?.contains(document.activeElement)) return;
    if (goal === "confirm") confirmButton.current?.focus();
    if (goal === "update") updateButton.current?.focus();
  }, [phase]);

  const flashNotice = (kind: Notice) => {
    clearTimeout(noticeTimer.current);
    setNotice(kind);
    noticeTimer.current = setTimeout(() => setNotice(null), 2600);
  };

  const stepBy = (delta: number) => {
    if (locked) return;
    const { minSeats: lo, maxSeats: hi } = limits.current;
    const wanted = targetRef.current + delta;
    const next = Math.min(hi, Math.max(lo, wanted));
    if (wanted < lo) flashNotice("min");
    else if (wanted > hi) flashNotice("max");
    else if (notice) { clearTimeout(noticeTimer.current); setNotice(null); }
    if (next === targetRef.current) return;
    setTarget(next);
    if (phase === "done" || phase === "error") { clearTimeout(doneTimer.current); setPhase("idle"); }
  };
  const minus = useRepeat(() => stepBy(-1));
  const plus = useRepeat(() => stepBy(1));

  const onSpinKey = (event: KeyboardEvent<HTMLSpanElement>) => {
    const map: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 5, PageDown: -5, Home: -9999, End: 9999 };
    const delta = map[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    if (event.key === "Home") stepBy(limits.current.minSeats - targetRef.current);
    else if (event.key === "End") stepBy(Math.min(limits.current.maxSeats, 9999) - targetRef.current);
    else stepBy(delta);
  };

  const review = () => {
    if (!dirty || locked) return;
    focusAfter.current = "confirm";
    setPhase("confirm");
    announce(quote.delta > 0 ? `Review: ${plural(quote.delta, "seat")} added, ${money(quote.dueToday)} due today.` : `Review: ${plural(-quote.delta, "seat")} removed on ${renews}.`);
  };
  const back = () => { focusAfter.current = "update"; setError(""); setPhase("idle"); };

  const confirm = async () => {
    if (phase !== "confirm" && phase !== "error") return;
    const snapshot = quote;
    setPhase("saving");
    setError("");
    const controller = track();
    try {
      if (updateSeats) await updateSeats(snapshot, controller.signal);
      else await wait(900, controller.signal);
      setPurchased(snapshot.target);
      focusAfter.current = "update";
      setPhase("done");
      announce(`Updated to ${plural(snapshot.target, "seat")}.${snapshot.delta > 0 ? ` ${money(snapshot.dueToday)} charged.` : ""}${simNote("nothing was charged")}`);
      onSeatsChange?.(snapshot.target, snapshot);
      clearTimeout(doneTimer.current);
      // Stepping or reviewing clears this timer, so it only ever ends the done state.
      doneTimer.current = setTimeout(() => setPhase("idle"), 2800);
    } catch (reason) {
      if (isAbort(reason)) return;
      const message = reason instanceof Error && reason.message ? reason.message : "Payment failed. Nothing was charged.";
      setError(message);
      setPhase("error");
      announce(message);
    } finally {
      controllers.current.delete(controller);
    }
  };

  const resend = async (invite: SeatInvite) => {
    if (inviteState[invite.id]) return;
    setInviteState(state => ({ ...state, [invite.id]: "sending" }));
    const controller = track();
    try {
      if (resendInvite) await resendInvite(invite, controller.signal);
      else await wait(650, controller.signal);
      setInviteState(state => ({ ...state, [invite.id]: "sent" }));
      announce(`Invite sent again to ${invite.email}.${simNote("no email was sent")}`);
    } catch (reason) {
      if (isAbort(reason)) return;
      setInviteState(state => { const next = { ...state }; delete next[invite.id]; return next; });
      announce(`Could not resend the invite to ${invite.email}.`);
    } finally {
      controllers.current.delete(controller);
    }
  };

  const revoke = (invite: SeatInvite) => {
    setInviteState(state => ({ ...state, [invite.id]: "revoked" }));
    announce(`Invite to ${invite.email} revoked, 1 seat freed. Undo is available for ${undoSeconds} seconds.`);
    const id = setTimeout(async () => {
      revokeTimers.current.delete(invite.id);
      const controller = track();
      try {
        if (revokeInvite) await revokeInvite(invite, controller.signal);
        setInvites(list => list.filter(item => item.id !== invite.id));
        setInviteState(state => { const next = { ...state }; delete next[invite.id]; return next; });
        if (simulated) announce(`Invite to ${invite.email} removed.${simNote("nothing was sent")}`);
      } catch (reason) {
        if (isAbort(reason)) return;
        undo(invite);
        announce(`Could not revoke the invite to ${invite.email}. It is still pending.`);
      } finally {
        controllers.current.delete(controller);
      }
    }, undoSeconds * 1000);
    revokeTimers.current.set(invite.id, id);
  };

  const undo = (invite: SeatInvite) => {
    clearTimeout(revokeTimers.current.get(invite.id));
    revokeTimers.current.delete(invite.id);
    setInviteState(state => { const next = { ...state }; delete next[invite.id]; return next; });
    // The restored invite needs its seat back.
    const needed = limits.current.minSeats + 1;
    if (targetRef.current < needed) setTarget(Math.min(needed, limits.current.maxSeats));
    announce(`Invite to ${invite.email} restored.`);
  };

  const reset = () => {
    revokeTimers.current.forEach(clearTimeout);
    revokeTimers.current.clear();
    clearTimeout(doneTimer.current);
    setPurchased(initialPurchased);
    setTarget(initialPurchased);
    setInvites(initialInvites);
    setInviteState({});
    setNotice(null);
    setError("");
    setPhaseState("idle");
  };

  // Demo script: each step runs after the previous one, against the latest state.
  const actions = useRef({ stepBy, review, confirm, resend, revoke, reset, invites });
  useLayoutEffect(() => { actions.current = { stepBy, review, confirm, resend, revoke, reset, invites }; });
  const [scriptStep, setScriptStep] = useState(0);
  useEffect(() => {
    if (!playing) return;
    const press = (key: string) => { setPressed(key); later(140, () => setPressed(current => (current === key ? null : current))); };
    const firstInvite = () => actions.current.invites[0], lastInvite = () => actions.current.invites[actions.current.invites.length - 1];
    const script: [number, () => void][] = [
      [1300, () => { press("plus"); actions.current.stepBy(1); }],
      [280, () => { press("plus"); actions.current.stepBy(1); }],
      [280, () => { press("plus"); actions.current.stepBy(1); }],
      [1100, () => { press("update"); actions.current.review(); }],
      [1300, () => { press("confirm"); void actions.current.confirm(); }],
      [2300, () => { const invite = firstInvite(); if (invite) { press(`resend:${invite.id}`); void actions.current.resend(invite); } }],
      [1500, () => { const invite = lastInvite(); if (invite) { press(`revoke:${invite.id}`); actions.current.revoke(invite); } }],
      [undoSeconds * 1000 + 1600, () => actions.current.reset()],
    ];
    const [delay, run] = script[scriptStep % script.length]!;
    const id = later(delay, () => { run(); setScriptStep(step => (step + 1) % script.length); });
    const pending = timers.current;
    return () => { clearTimeout(id); pending.delete(id); };
  }, [playing, scriptStep, later, undoSeconds]);

  // Any real press or key inside the card hands control to the person, from the current state.
  const takeOver = () => { if (!takenOver && (autoPlay ?? simulated)) setTakenOver(true); };

  /* Derived view state. */
  const cells: CellKind[] = useMemo(() => {
    const count = Math.max(purchased, target, occupied);
    return Array.from({ length: count }, (_, index) => {
      if (index < memberTotal) return "member";
      if (index < occupied) return "invited";
      if (index < Math.min(purchased, target)) return "open";
      return target > purchased ? "adding" : "removing";
    });
  }, [purchased, target, occupied, memberTotal]);
  const open = Math.max(0, purchased - occupied);
  const limitReached = occupied >= purchased;

  const noticeView = (() => {
    if (notice === "min") return { id: "min", tone: "info", icon: <Info {...ICON} />, text: heldByInvites > 0 ? `${plural(occupied, "seat")} are taken. Revoke an invite to go lower.` : `${plural(occupied, "seat")} are taken. Remove a member to go lower.` };
    if (notice === "max") return { id: "max", tone: "info", icon: <Info {...ICON} />, text: `${plan.name} includes up to ${maxSeats} seats. Contact sales for more.` };
    if (quote.delta > 0) return { id: "add", tone: "accent", icon: <CirclePlus {...ICON} />, text: `${plural(quote.delta, "new seat")} open after you update.` };
    if (quote.delta < 0) return { id: "remove", tone: "muted", icon: <CircleMinus {...ICON} />, text: `${plural(-quote.delta, "open seat")} removed on ${renews}.` };
    if (limitReached) return { id: "limit", tone: "warning", icon: <TriangleAlert {...ICON} />, text: "Seat limit reached. New invites need a seat.", action: true };
    return { id: "open", tone: "success", icon: <CircleCheck {...ICON} />, text: `${plural(open, "seat")} open for new invites.` };
  })();

  const footer = (() => {
    if (phase === "saving") return { id: "saving", node: <TextShimmer className={styles.ellipsis}>{quote.delta > 0 ? `Charging ${card}` : "Updating seats"}</TextShimmer> };
    if (phase === "done") return { id: "done", node: <span className={styles.footLine} data-tone="success"><CircleCheck {...ICON} /><span className={styles.ellipsis}>Now on {plural(purchased, "seat")}. Receipt sent to {receiptEmail}.</span></span> };
    if (phase === "error") return { id: "error", node: <span className={styles.footLine} data-tone="danger"><CircleAlert {...ICON} /><span className={styles.ellipsis}>{error}</span></span> };
    if (phase === "confirm") return { id: `confirm${Math.sign(quote.delta)}`, node: <span className={styles.ellipsis}>{quote.delta > 0 ? <>Charge <span className={styles.strong}>{money(quote.dueToday)}</span> to {card} now?</> : <>Remove {plural(-quote.delta, "seat")} on {renews}?</>}</span> };
    if (dirty) return { id: `dirty${Math.sign(quote.delta)}`, node: <span className={styles.ellipsis}>{quote.delta > 0 ? <><span className={styles.strong}>+<Roll value={String(quote.delta)} /> {quote.delta === 1 ? "seat" : "seats"}</span>, <Roll value={money(quote.dueToday)} /> due today</> : <><span className={styles.strong}>−<Roll value={String(-quote.delta)} /> {quote.delta === -1 ? "seat" : "seats"}</span> from {renews}, nothing due today</>}</span> };
    return { id: "idle", node: paymentMethod ? <span className={styles.footLine}><StripeMark /><span className={styles.ellipsis} title="Billed via Stripe"><span className={styles.srOnly}>Billed via Stripe, </span>{card}</span></span> : <span className={styles.ellipsis}>No changes</span> };
  })();

  const shown = members.slice(0, 4);
  const extra = memberTotal - shown.length;

  return <section ref={root} className={[styles.root, className].filter(Boolean).join(" ")} aria-labelledby={titleId} onPointerDown={takeOver} onKeyDown={takeOver}>
    <div className={styles.block}>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h3 id={titleId} className={styles.title}>Seats</h3>
          <span className={styles.badge}>{plan.name}</span>
        </div>
        <p className={styles.description}>{workspace} · {money(plan.pricePerSeat).replace(/\.00$/, "")} per seat{per} · Renews {renews}</p>
      </header>

      <div className={styles.usage}>
        <div className={styles.usageRow}>
          <div className={styles.avatars} aria-label={`${plural(memberTotal, "member")}`} role="group">
            {shown.map(member => <Avatar key={member.id} name={member.name} src={member.avatar} size="sm" className={styles.avatar} title={member.name} />)}
            {extra > 0 && <span className={styles.more} aria-hidden="true">+{extra}</span>}
          </div>
          <span className={styles.used}><Roll value={String(occupied)} /> of <Roll value={String(purchased)} /> seats used</span>
        </div>
        <SeatMeter cells={cells} reduced={reduced} label={`${occupied} of ${purchased} seats used: ${plural(memberTotal, "member")}, ${heldByInvites} invited, ${open} open${quote.delta > 0 ? `, ${quote.delta} being added` : quote.delta < 0 ? `, ${-quote.delta} being removed` : ""}`} />
        <ul className={styles.legend} aria-hidden="true">
          <li><i data-kind="member" /><span><Roll value={String(memberTotal)} /> members</span></li>
          <li><i data-kind="invited" /><span><Roll value={String(heldByInvites)} /> invited</span></li>
          <li><i data-kind="open" /><span><Roll value={String(open)} /> open</span></li>
          <AnimatePresence initial={false}>
            {quote.delta !== 0 && <motion.li key="delta" className={styles.legendDelta} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }} transition={reduced ? { duration: 0 } : fade}>
              <i data-kind={quote.delta > 0 ? "adding" : "removing"} /><span><Roll value={String(Math.abs(quote.delta))} /> {quote.delta > 0 ? "new" : "removed"}</span>
            </motion.li>}
          </AnimatePresence>
        </ul>
        <Swap id={noticeView.id} reduced={reduced} className={styles.notice}>
          <span className={styles.noticeLine} data-tone={noticeView.tone}>
            {noticeView.icon}
            <span className={styles.ellipsis}>{noticeView.text}</span>
            {noticeView.action && <button type="button" className={styles.link} onClick={() => stepBy(1)} disabled={locked}>Add a seat</button>}
          </span>
        </Swap>
      </div>
    </div>

    <div className={styles.block}>
      <div className={styles.seatsRow}>
        <div className={styles.label}>
          <span className={styles.name}>Seats</span>
          <span className={styles.meta}><Roll value={String(purchased)} /> purchased</span>
        </div>
        <div className={styles.stepper} data-locked={locked || undefined}>
          <Button variant="ghost" size="sm" className={styles.stepBtn} aria-label="Remove a seat" aria-controls={`${titleId}-seats`} aria-disabled={target <= minSeats || locked || undefined} data-pressed={pressed === "minus" || undefined} {...minus}><Minus {...ICON} /></Button>
          <span id={`${titleId}-seats`} className={styles.count} role="spinbutton" tabIndex={locked ? -1 : 0} aria-label="Seats" aria-valuemin={minSeats} aria-valuemax={maxSeats} aria-valuenow={target} aria-valuetext={plural(target, "seat")} aria-disabled={locked || undefined} onKeyDown={onSpinKey}>
            <Roll value={String(target)} />
          </span>
          <Button variant="ghost" size="sm" className={styles.stepBtn} aria-label="Add a seat" aria-controls={`${titleId}-seats`} aria-disabled={target >= maxSeats || locked || undefined} data-pressed={pressed === "plus" || undefined} {...plus}><Plus {...ICON} /></Button>
        </div>
      </div>
      <dl className={styles.quote}>
        <div className={styles.quoteRow}>
          <dt><span>Due today</span><Swap id={quote.delta > 0 ? "pro" : quote.delta < 0 ? "renewal" : "none"} reduced={reduced} className={styles.quoteMeta}><span className={styles.ellipsis}>{quote.delta > 0 ? `Prorated for ${plural(quote.daysLeft, "day")}` : quote.delta < 0 ? `Removals apply on ${renews}` : "No change"}</span></Swap></dt>
          <dd className={styles.amount} data-strong={quote.dueToday > 0 || undefined}><Roll value={money(quote.dueToday)} /></dd>
        </div>
        <div className={styles.quoteRow}>
          <dt><span>From {renews}</span><Swap id={dirty ? "was" : "same"} reduced={reduced} className={styles.quoteMeta}><span className={styles.ellipsis}>{dirty ? `Was ${money(purchased * plan.pricePerSeat)}` : "Current total"}</span></Swap></dt>
          <dd className={styles.amount}><Roll value={`${money(quote.nextTotal)}${per}`} /></dd>
        </div>
      </dl>
    </div>

    <div className={styles.block}>
      <div className={styles.sectionHead}>
        <span className={styles.name}>Pending invites</span>
        <span className={styles.meta}><Roll value={String(heldByInvites)} /></span>
      </div>
      <ul className={styles.invites} aria-label="Pending invites">
        <AnimatePresence initial={false}>
          {invites.map(invite => {
            const state = inviteState[invite.id] ?? "idle";
            return <motion.li key={invite.id} className={styles.invite} initial={{ height: 0, opacity: 0 }} animate={{ height: 56, opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={reduced ? { duration: 0 } : { height: resize, opacity: fade }}>
              <Swap id={state === "revoked" ? "revoked" : "active"} reduced={reduced} className={styles.inviteSwap}>
                {state === "revoked" ? <span className={styles.inviteInner}>
                  <Mail {...ICON} className={styles.inviteIcon} />
                  <span className={styles.inviteText}><span className={[styles.email, styles.struck].join(" ")}>{invite.email}</span><span className={styles.meta}>Invite revoked, 1 seat freed</span></span>
                  <span className={styles.actions}><Button variant="ghost" size="sm" onClick={() => undo(invite)}>Undo</Button></span>
                </span> : <span className={styles.inviteInner}>
                  <Mail {...ICON} className={styles.inviteIcon} />
                  <span className={styles.inviteText}>
                    <span className={styles.email} title={invite.email}>{invite.email}</span>
                    <span className={[styles.meta, styles.ellipsis].join(" ")}>{[invite.invitedBy && `Invited by ${invite.invitedBy}`, invite.note].filter(Boolean).join(", ")}</span>
                  </span>
                  <span className={styles.actions}>
                    <Button variant="ghost" size="sm" loading={state === "sending"} disabled={state === "sent"} onClick={() => void resend(invite)} data-pressed={pressed === `resend:${invite.id}` || undefined} aria-label={state === "sent" ? `Invite sent to ${invite.email}` : `Resend invite to ${invite.email}`}>
                      {state === "sent" ? <><CircleCheck {...ICON} className={styles.sentIcon} />Sent</> : "Resend"}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => revoke(invite)} disabled={state === "sending"} data-pressed={pressed === `revoke:${invite.id}` || undefined} aria-label={`Revoke invite to ${invite.email}`}>Revoke</Button>
                  </span>
                </span>}
              </Swap>
            </motion.li>;
          })}
        </AnimatePresence>
        <AnimatePresence>
          {invites.length === 0 && <motion.li key="empty" className={styles.empty} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={reduced ? { duration: 0 } : { ...fade, delay: .12 }}>
            <Mail {...ICON} className={styles.inviteIcon} />No pending invites
          </motion.li>}
        </AnimatePresence>
      </ul>
    </div>

    <footer className={styles.footer}>
      <Swap id={footer.id} reduced={reduced} className={styles.footText}>{footer.node}</Swap>
      <Swap id={phase === "confirm" || phase === "saving" || phase === "error" ? "confirm" : "main"} reduced={reduced} className={styles.footActions}>
        {phase === "confirm" || phase === "saving" || phase === "error"
          ? <span className={styles.buttons}>
            <Button variant="ghost" size="sm" onClick={back} disabled={phase === "saving"}>Back</Button>
            <Button ref={confirmButton} size="sm" loading={phase === "saving"} onClick={() => void confirm()} data-pressed={pressed === "confirm" || undefined}>
              {phase === "error" ? "Try again" : quote.delta > 0 ? `Pay ${money(quote.dueToday)}` : "Confirm"}
            </Button>
          </span>
          : <span className={styles.buttons}>
            <Button ref={updateButton} size="sm" onClick={review} disabled={!dirty} data-pressed={pressed === "update" || undefined}>Update seats</Button>
          </span>}
      </Swap>
    </footer>

    <div className={styles.srOnly} aria-live="polite" role="status">{live}</div>
  </section>;
}

export default SeatManager;
