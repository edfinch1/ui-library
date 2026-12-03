"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { Check, CircleAlert, CircleCheck, CreditCard, Lock, RefreshCw, TriangleAlert } from "lucide-react";
import { Button } from "../../button/button";
import { Slider } from "../../slider/slider";
import { Switch } from "../../switch/switch";
import { CardChip, cardBrandNames } from "./credit-topup-marks";
import { quoteCredits, samplePacks, samplePaymentMethods, samplePricing, sampleRange, sampleThresholds, sampleUsage } from "./credit-topup-data";
import type { CreditPaymentMethod, CreditPricing, CreditQuote, CreditUsageDay } from "./credit-topup-data";
import { RollingNumber } from "./rolling-number";
import styles from "./credit-topup.module.css";
import { motionTokens } from "../../lib/motion-tokens";

export type { CreditBonusTier, CreditPaymentMethod, CreditPricing, CreditQuote, CreditUsageDay } from "./credit-topup-data";
export { quoteCredits } from "./credit-topup-data";

export interface CreditOrder extends CreditQuote {
  paymentMethodId: string;
}

export interface CreditAutoTopup {
  enabled: boolean;
  /** Refill when the balance drops below this many credits. */
  threshold: number;
  /** Credits bought on each refill: the amount selected in the card. */
  credits: number;
}

export interface CreditTopupProps {
  /** The current balance in credits. Leave it out and the card keeps its own, starting at `defaultBalance`. Any change rolls the numerals. */
  balance?: number;
  defaultBalance?: number;
  /** Daily usage, oldest first. The last day is today. Drives the chart and the days left estimate. */
  usage?: CreditUsageDay[];
  /** Preset pack sizes in credits. */
  packs?: number[];
  pricing?: CreditPricing;
  /** The custom amount slider's range, in credits. */
  range?: { min: number; max: number; step: number };
  /** The selected amount on mount. */
  defaultCredits?: number;
  paymentMethods?: CreditPaymentMethod[];
  /** Choices for the auto top-up threshold. */
  thresholds?: number[];
  defaultAutoTopup?: { enabled: boolean; threshold: number };
  onAutoTopupChange?: (settings: CreditAutoTopup) => void;
  onPaymentMethodChange?: (id: string) => void;
  /** Charges the order. Resolve once the credits are added; reject with an Error to show its message. Leave it out to simulate a 1.2s charge. */
  onPurchase?: (order: CreditOrder, signal: AbortSignal) => Promise<void>;
  /** Called after a purchase succeeds, with the new balance. */
  onPurchased?: (order: CreditOrder, balance: number) => void;
  className?: string;
}

type Phase = "idle" | "processing" | "done" | "error";

const number = (value: number) => value.toLocaleString("en-US");
const swap = { initial: { opacity: 0, y: 2 }, animate: { opacity: 1, y: 0, transition: { duration: motionTokens.duration.fast, ease: motionTokens.ease.enter } }, exit: { opacity: 0, transition: { duration: motionTokens.duration.instant } } };
const glide = { ...motionTokens.spring.snappy } as const;

function money(value: number, currency: string, cents: boolean) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 }).format(value);
}

function currencySymbol(currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).formatToParts(0).find(part => part.type === "currency")?.value ?? "";
}

function shortDate(iso: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function moveFocus(event: KeyboardEvent<HTMLElement>, index: number, count: number, select: (index: number) => void) {
  const next = event.key === "ArrowRight" || event.key === "ArrowDown" ? (index + 1) % count : event.key === "ArrowLeft" || event.key === "ArrowUp" ? (index - 1 + count) % count : event.key === "Home" ? 0 : event.key === "End" ? count - 1 : -1;
  if (next < 0) return;
  event.preventDefault();
  select(next);
  const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLElement>("[role=radio]");
  buttons?.[next]?.focus();
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
  });
}

/** A credit purchase card: balance with usage, preset packs with bonus credits, a custom amount, auto top-up, the saved card, and a checkout that rolls the new balance in. */
export function CreditTopup({
  balance: balanceProp,
  defaultBalance = 840,
  usage = sampleUsage,
  packs = samplePacks,
  pricing = samplePricing,
  range = sampleRange,
  defaultCredits,
  paymentMethods = samplePaymentMethods,
  thresholds = sampleThresholds,
  defaultAutoTopup = { enabled: false, threshold: 1000 },
  onAutoTopupChange,
  onPaymentMethodChange,
  onPurchase,
  onPurchased,
  className,
}: CreditTopupProps) {
  const id = useId();
  const reduced = useReducedMotion() ?? false;
  const [ownBalance, setOwnBalance] = useState(defaultBalance);
  const balance = balanceProp ?? ownBalance;
  const [credits, setCredits] = useState(defaultCredits ?? packs[1] ?? packs[0] ?? range.min);
  const [methodIndex, setMethodIndex] = useState(0);
  const [auto, setAuto] = useState(defaultAutoTopup);
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<{ key: number; text: string; tone: "auto" | "done" | "error" } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const busy = phase === "processing";

  useEffect(() => () => { abort.current?.abort(); clearTimeout(timer.current); }, []);

  const quote = quoteCredits(credits, pricing);
  const method = paymentMethods[methodIndex] ?? paymentMethods[0];
  const symbol = useMemo(() => currencySymbol(pricing.currency), [pricing.currency]);
  const simulated = !onPurchase;

  // Average over full days; today is still running.
  const fullDays = usage.length > 1 ? usage.slice(0, -1) : usage;
  const average = Math.max(1, Math.round(fullDays.reduce((sum, day) => sum + day.credits, 0) / Math.max(1, fullDays.length)));
  const daysLeft = Math.floor(balance / average);
  const peak = Math.max(1, ...usage.map(day => day.credits));
  const low = balance < auto.threshold;
  const perThousand = money(pricing.unitPrice * 1000, pricing.currency, pricing.unitPrice * 1000 % 1 !== 0);

  function flash(text: string, tone: "auto" | "done" | "error", hold = 2600) {
    clearTimeout(timer.current);
    setMessage({ key: Date.now(), text, tone });
    if (tone !== "error") timer.current = setTimeout(() => { setMessage(null); setPhase(current => (current === "done" ? "idle" : current)); }, hold);
  }

  function choose(next: number) {
    if (busy) return;
    setCredits(next);
    if (phase === "error") { setPhase("idle"); setMessage(null); }
  }

  function updateAuto(next: { enabled: boolean; threshold: number }) {
    if (busy) return;
    setAuto(next);
    onAutoTopupChange?.({ ...next, credits: quote.total });
    flash(next.enabled ? `Auto top-up on below ${number(next.threshold)} credits` : "Auto top-up off", "auto");
  }

  function changeMethod() {
    if (busy || paymentMethods.length < 2) return;
    const next = (methodIndex + 1) % paymentMethods.length;
    setMethodIndex(next);
    onPaymentMethodChange?.(paymentMethods[next].id);
    if (phase === "error") { setPhase("idle"); setMessage(null); }
  }

  async function buy() {
    if (busy || !method) return;
    clearTimeout(timer.current);
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const order: CreditOrder = { ...quote, paymentMethodId: method.id };
    setMessage(null);
    setPhase("processing");
    try {
      if (onPurchase) await onPurchase(order, controller.signal);
      else await wait(1200, controller.signal);
      if (controller.signal.aborted) return;
      const next = balance + order.total;
      if (balanceProp === undefined) setOwnBalance(next);
      setPhase("done");
      flash(`Added ${number(order.total)} credits.${simulated ? " Nothing was charged." : ""}`, "done", 2400);
      onPurchased?.(order, next);
    } catch (error) {
      if (controller.signal.aborted) return;
      setPhase("error");
      flash(error instanceof Error && error.message ? error.message : "Payment failed. Try again or change card.", "error");
    }
  }

  const status = message
    ? { key: `m${message.key}`, text: message.text, icon: message.tone === "done" ? <CircleCheck className={styles.good} /> : message.tone === "error" ? <CircleAlert className={styles.bad} /> : <RefreshCw /> }
    : busy && method
      ? { key: "busy", text: `Charging ${cardBrandNames[method.brand]} ending ${method.last4}`, icon: <CreditCard /> }
      : { key: "idle", text: simulated ? "Simulated checkout. Credits never expire." : "Credits never expire.", icon: <Lock /> };

  const selectedPack = packs.indexOf(credits);
  const selectedThreshold = thresholds.indexOf(auto.threshold);
  const hovered = hover === null ? null : usage[hover];

  return (
    <section className={[styles.card, className].filter(Boolean).join(" ")} aria-label="Buy AI credits" aria-busy={busy || undefined}>
      <div className={styles.head}>
        <div className={styles.balance}>
          <div className={styles.labelRow}>
            <span className={styles.muted}>Credit balance</span>
            <span className={styles.health}>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={low ? "low" : "ok"} className={styles.healthInner} {...swap}>
                  {low ? <TriangleAlert className={styles.warn} aria-hidden="true" /> : <CircleCheck className={styles.good} aria-hidden="true" />}
                  {low ? "Running low" : "Healthy"}
                </motion.span>
              </AnimatePresence>
            </span>
          </div>
          <div className={styles.amount}>
            <RollingNumber value={balance} format={number} duration={0.9} spin className={styles.big} /* motion: balance roll is a number drawing in, slower so the digits read */ />
            <span className={styles.unit}>credits</span>
          </div>
          <div className={styles.metaSlot}>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span key={daysLeft} className={styles.meta} {...swap}>
                {daysLeft < 1 ? "Less than a day left" : `About ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left at ${number(average)} a day`}
              </motion.span>
            </AnimatePresence>
          </div>
        </div>
        <div className={styles.chart}>
          <div className={styles.bars} role="img" aria-label={`Daily usage, last ${usage.length} days. Average ${number(average)} credits a day.`} onPointerLeave={() => setHover(null)}>
            {usage.map((day, index) => (
              <span
                key={day.date}
                className={styles.barHit}
                onPointerEnter={() => setHover(index)}
                data-today={index === usage.length - 1 || undefined}
                data-active={hover === index || undefined}
                data-dim={(hover !== null && hover !== index) || undefined}
              >
                <span className={styles.bar} style={{ height: `${Math.max(6, (day.credits / peak) * 100)}%` }} />
              </span>
            ))}
          </div>
          <div className={styles.caption} aria-hidden="true">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span key={hovered ? hovered.date : "all"} {...swap}>
                {hovered ? <>{hover === usage.length - 1 ? "Today" : shortDate(hovered.date)}: <span className={styles.num}>{number(hovered.credits)}</span></> : `Last ${usage.length} days`}
              </motion.span>
            </AnimatePresence>
          </div>
        </div>
      </div>

      <div className={[styles.section, styles.buySection].join(" ")}>
        <div className={styles.titleRow}>
          <span className={styles.title} id={`${id}-packs`}>Add credits</span>
          <span className={styles.muted}>{perThousand} per 1,000</span>
        </div>
        <LayoutGroup id={`${id}-pack`}>
          <div className={styles.packs} role="radiogroup" aria-labelledby={`${id}-packs`}>
            {packs.map((pack, index) => {
              const packQuote = quoteCredits(pack, pricing);
              const percent = packQuote.bonus ? Math.round((packQuote.bonus / pack) * 100) : 0;
              const selected = index === selectedPack;
              return (
                <button
                  key={pack}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={`${number(pack)} credits, ${money(packQuote.price, pricing.currency, false)}${percent ? `, ${percent}% bonus` : ""}`}
                  tabIndex={selected || (selectedPack < 0 && index === 0) ? 0 : -1}
                  className={styles.pack}
                  data-selected={selected || undefined}
                  onClick={() => choose(pack)}
                  onKeyDown={event => moveFocus(event, index, packs.length, next => choose(packs[next]))}
                >
                  <AnimatePresence initial={false}>
                    {selected ? <motion.span key="ring" layoutId="ring" className={styles.ring} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={reduced ? { duration: 0 } : { ...glide, opacity: { duration: motionTokens.duration.fast } }} /> : null}
                  </AnimatePresence>
                  <span className={styles.packAmount}>{number(pack)}</span>
                  <span className={styles.packFoot}>
                    <span className={styles.muted}>{money(packQuote.price, pricing.currency, packQuote.price % 1 !== 0)}</span>
                    {percent ? <span className={styles.bonus}>+{percent}%</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>
        <Slider
          label="Custom amount"
          value={credits}
          onValueChange={value => choose(value)}
          min={range.min}
          max={range.max}
          step={range.step}
          format={value => `${number(value)} credits`}
          showValue
          className={styles.slider}
        />
      </div>

      <div className={styles.section}>
        <div className={styles.row}>
          <div className={styles.rowText}>
            <span className={styles.title} id={`${id}-auto`}>Auto top-up</span>
            <span className={styles.meta}>Refills with your selected amount</span>
          </div>
          <Switch checked={auto.enabled} onCheckedChange={enabled => updateAuto({ ...auto, enabled })} aria-labelledby={`${id}-auto`} />
        </div>
        <div className={styles.row} data-off={!auto.enabled || undefined}>
          <span className={styles.muted} id={`${id}-threshold`}>Refill when below</span>
          <LayoutGroup id={`${id}-threshold`}>
            <div className={styles.thresholds} role="radiogroup" aria-labelledby={`${id}-threshold`} aria-disabled={!auto.enabled || undefined}>
              {thresholds.map((value, index) => {
                const selected = index === selectedThreshold;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={!auto.enabled}
                    tabIndex={selected || (selectedThreshold < 0 && index === 0) ? 0 : -1}
                    className={styles.chip}
                    data-selected={selected || undefined}
                    onClick={() => updateAuto({ ...auto, threshold: value })}
                    onKeyDown={event => moveFocus(event, index, thresholds.length, next => updateAuto({ ...auto, threshold: thresholds[next] }))}
                  >
                    {selected ? <motion.span layoutId="pill" className={styles.pill} transition={reduced ? { duration: 0 } : glide} /> : null}
                    <span className={styles.chipLabel}>{number(value)}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        </div>
      </div>

      {method ? (
        <div className={styles.section}>
          <div className={styles.row}>
            <div className={styles.methodSlot}>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.div key={method.id} className={styles.method} {...swap}>
                  <CardChip brand={method.brand} className={styles.chipMark} />
                  <div className={styles.rowText}>
                    <span className={styles.body}>{cardBrandNames[method.brand]} ending {method.last4}</span>
                    <span className={styles.meta}>Expires {method.expires}</span>
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>
            {paymentMethods.length > 1 ? <Button variant="ghost" size="sm" className={styles.change} onClick={changeMethod} aria-disabled={busy || undefined} aria-label={`Change card, ${paymentMethods.length} saved`}>Change</Button> : null}
          </div>
        </div>
      ) : null}

      <div className={styles.foot}>
        <div className={styles.total}>
          <div className={styles.rowText}>
            <span className={styles.title}><RollingNumber value={quote.total} format={number} /> credits</span>
            <span className={styles.metaSlot}>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span key={quote.bonus ? "bonus" : `none-${pricing.bonusTiers[0]?.min ?? 0}`} className={styles.meta} {...swap}>
                  {quote.bonus ? <>Includes <RollingNumber value={quote.bonus} format={number} /> bonus</> : pricing.bonusTiers.length ? `Bonus starts at ${number(Math.min(...pricing.bonusTiers.map(tier => tier.min)))}` : "No bonus"}
                </motion.span>
              </AnimatePresence>
            </span>
          </div>
          <span className={styles.price}>{symbol}<RollingNumber value={quote.price} format={value => value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} /></span>
        </div>
        <Button className={styles.buy} loading={busy} onClick={buy} disabled={!method}>
          {busy ? "Processing" : phase === "done" ? <><Check aria-hidden="true" /> Credits added</> : phase === "error" ? "Try again" : "Buy credits"}
        </Button>
        <div className={styles.status} role="status" aria-live="polite">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={status.key} className={styles.statusInner} data-tone={message?.tone} {...swap}>
              <span className={styles.statusIcon} aria-hidden="true">{status.icon}</span>
              <span className={styles.statusText}>{status.text}</span>
            </motion.span>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}

export default CreditTopup;
