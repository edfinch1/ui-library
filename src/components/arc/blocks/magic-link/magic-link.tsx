"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Variants } from "motion/react";
import { ArrowLeft, Check, CircleAlert } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { Button } from "../../button/button";
import { Envelope } from "./magic-link-envelope";
import { GitHubMark, GmailMark, GoogleMark, OutlookMark } from "./magic-link-marks";
import styles from "./magic-link.module.css";

export type MagicLinkProvider = "google" | "github";
export type MagicLinkMailApp = "gmail" | "outlook";

export interface MagicLinkProps {
  /** Your product's name, used in the title. Defaults to "Halden". */
  appName?: string;
  /** The address the link is sent from. The Gmail shortcut searches for it. Defaults to "login@halden.app". */
  sender?: string;
  /** Prefills the email field. */
  defaultEmail?: string;
  /** Label above the email field. Defaults to "Work email". */
  emailLabel?: string;
  /** Social sign in buttons, in order. Pass [] to hide them and the divider. Defaults to Google and GitHub. */
  providers?: MagicLinkProvider[];
  /** Inbox shortcuts on the check your inbox step. Pass [] to hide them. Defaults to Gmail and Outlook. */
  mailApps?: MagicLinkMailApp[];
  /** Seconds before the link can be sent again. Defaults to 30. */
  resendAfter?: number;
  /** How long the link stays valid, shown on the inbox step. Defaults to 15. */
  expiresInMinutes?: number;
  /** Sends the link. Throw to show a send error. Leave it out to simulate a send (nothing is sent). */
  onSendLink?: (email: string, signal: AbortSignal) => Promise<void> | void;
  /** Starts a social sign in, usually a redirect. Throw to show an error. Leave it out to simulate one. */
  onProviderSignIn?: (provider: MagicLinkProvider, signal: AbortSignal) => Promise<void> | void;
  /** Called by the inbox shortcuts. Defaults to opening the webmail inbox in a new tab. */
  onOpenMail?: (app: MagicLinkMailApp, email: string) => void;
  /** Extra validation after the format check, such as blocking personal domains. Return an error message, or nothing to accept. */
  validateEmail?: (email: string) => string | null | undefined;
  termsHref?: string;
  privacyHref?: string;
  className?: string;
}

type Message = { tone: "error" | "hint" | "info"; text: string; suggestion?: string };
type ResendPhase = "idle" | "sending" | "sent" | "failed";

const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[a-z]{2,}$/i;
const ease = (curve: readonly number[]) => [...curve] as [number, number, number, number];
const providerInfo: Record<MagicLinkProvider, { label: string; Mark: typeof GoogleMark }> = {
  google: { label: "Google", Mark: GoogleMark },
  github: { label: "GitHub", Mark: GitHubMark },
};
const mailInfo: Record<MagicLinkMailApp, { label: string; Mark: typeof GmailMark }> = {
  gmail: { label: "Gmail", Mark: GmailMark },
  outlook: { label: "Outlook", Mark: OutlookMark },
};
/** Common domain typos, checked before sending so a mistyped address never eats the link. */
const domainFixes: Record<string, string> = {
  "gmial.com": "gmail.com", "gmal.com": "gmail.com", "gmai.com": "gmail.com", "gamil.com": "gmail.com", "gnail.com": "gmail.com", "gmail.co": "gmail.com", "gmail.con": "gmail.com",
  "hotmial.com": "hotmail.com", "hotmal.com": "hotmail.com", "hotmail.co": "hotmail.com",
  "outlok.com": "outlook.com", "outloo.com": "outlook.com", "outlook.co": "outlook.com",
  "yaho.com": "yahoo.com", "yahooo.com": "yahoo.com", "iclod.com": "icloud.com", "icloud.co": "icloud.com",
};
const consumerOutlook = /@(outlook|hotmail|live|msn)\./i;

function suggestFix(email: string) {
  const at = email.lastIndexOf("@");
  const fix = domainFixes[email.slice(at + 1).toLowerCase()];
  return fix ? `${email.slice(0, at)}@${fix}` : undefined;
}

function inboxUrl(app: MagicLinkMailApp, email: string, sender: string) {
  if (app === "gmail") return `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(`from:${sender} newer_than:1d`)}`;
  return consumerOutlook.test(email) ? "https://outlook.live.com/mail/0/" : "https://outlook.office.com/mail/";
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
  });
}

const formatCountdown = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * A passwordless sign in card. Social buttons and an email field with inline validation and typo fixes send a magic link, then the
 * card crossfades in place to a check your inbox step with an animated envelope, inbox shortcuts, a resend countdown and a way back.
 * Both steps share one grid cell, so the card never changes size. With no props it simulates every send.
 */
export function MagicLink({
  appName = "Halden", sender = "login@halden.app", defaultEmail = "", emailLabel = "Work email",
  providers = ["google", "github"], mailApps = ["gmail", "outlook"], resendAfter = 30, expiresInMinutes = 15,
  onSendLink, onProviderSignIn, onOpenMail, validateEmail, termsHref = "#", privacyHref = "#", className,
}: MagicLinkProps) {
  const reduced = useReducedMotion() ?? false;
  const ids = useId();
  const [email, setEmail] = useState(defaultEmail);
  const [sentTo, setSentTo] = useState("");
  const [stage, setStage] = useState<"form" | "sent">("form");
  const [sending, setSending] = useState(false);
  const [busyProvider, setBusyProvider] = useState<MagicLinkProvider | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [offeredFix, setOfferedFix] = useState("");
  const [sendCount, setSendCount] = useState(0);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(0);
  const [resendPhase, setResendPhase] = useState<ResendPhase>("idle");
  const [notice, setNotice] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sendAbort = useRef<AbortController | null>(null);
  const providerAbort = useRef<AbortController | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const moved = useRef(false);

  useEffect(() => () => { sendAbort.current?.abort(); providerAbort.current?.abort(); clearTimeout(settleTimer.current); }, []);

  // Focus follows the step: the inbox heading is announced when the link goes out, the field comes back ready to edit.
  useEffect(() => {
    if (!moved.current) return;
    if (stage === "sent") headingRef.current?.focus({ preventScroll: true });
    else { inputRef.current?.focus({ preventScroll: true }); inputRef.current?.select(); }
  }, [stage]);

  // The countdown ticks only while it runs, and stops itself at zero.
  useEffect(() => {
    if (stage !== "sent" || !resendAt) return;
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= resendAt) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [stage, resendAt]);

  const remaining = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const simulated = !onSendLink;

  function check(value: string): Message | null {
    if (!value) return { tone: "error", text: "Enter your email address" };
    if (!EMAIL.test(value)) return { tone: "error", text: "Check the email address for typos" };
    const custom = validateEmail?.(value);
    return custom ? { tone: "error", text: custom } : null;
  }

  async function deliver(value: string, mode: "first" | "resend") {
    sendAbort.current?.abort();
    const controller = new AbortController();
    sendAbort.current = controller;
    try {
      if (onSendLink) await onSendLink(value, controller.signal);
      else await wait(mode === "first" ? 900 : 700, controller.signal);
      if (controller.signal.aborted) return;
      const time = Date.now();
      setNow(time);
      setResendAt(time + resendAfter * 1000);
      setSendCount(count => count + 1);
      return true;
    } catch {
      return controller.signal.aborted ? undefined : false;
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending || busyProvider) return;
    const value = email.trim();
    setAttempted(true);
    const problem = check(value);
    if (problem) { setMessage(problem); setNotice(""); inputRef.current?.focus(); return; }
    const fix = suggestFix(value);
    if (fix && offeredFix !== value) { setOfferedFix(value); setMessage({ tone: "hint", text: "Did you mean", suggestion: fix }); return; }
    setMessage(null);
    setSending(true);
    setNotice("Sending your sign in link");
    const result = await deliver(value, "first");
    if (result === undefined) return;
    setSending(false);
    if (!result) { setMessage({ tone: "error", text: "We couldn't send the link. Try again." }); setNotice("We couldn't send the link"); return; }
    moved.current = true;
    setSentTo(value);
    setResendPhase("idle");
    setStage("sent");
    setNotice(`Magic link sent to ${value}.${simulated ? " Simulated, nothing was sent." : ""}`);
  }

  async function resend() {
    if (remaining > 0 || resendPhase === "sending") return;
    clearTimeout(settleTimer.current);
    setResendPhase("sending");
    const result = await deliver(sentTo, "resend");
    if (result === undefined) return;
    if (!result) { setResendPhase("failed"); setNotice("We couldn't resend the link"); return; }
    setResendPhase("sent");
    setNotice(`New link sent to ${sentTo}.${simulated ? " Simulated, nothing was sent." : ""}`);
    settleTimer.current = setTimeout(() => setResendPhase("idle"), 1800);
  }

  function changeEmail() {
    sendAbort.current?.abort();
    clearTimeout(settleTimer.current);
    moved.current = true;
    setResendPhase("idle");
    setStage("form");
    setNotice("");
  }

  async function signInWith(provider: MagicLinkProvider) {
    if (busyProvider || sending) return;
    const { label } = providerInfo[provider];
    providerAbort.current?.abort();
    const controller = new AbortController();
    providerAbort.current = controller;
    setBusyProvider(provider);
    setMessage(null);
    try {
      if (onProviderSignIn) await onProviderSignIn(provider, controller.signal);
      else {
        await wait(800, controller.signal);
        setMessage({ tone: "info", text: `Simulated, ${label} sign in would open here` });
        setNotice(`Simulated, ${label} sign in was not opened`);
      }
    } catch {
      if (controller.signal.aborted) return;
      setMessage({ tone: "error", text: `${label} sign in didn't finish. Try again.` });
    }
    if (!controller.signal.aborted) setBusyProvider(null);
  }

  function openMail(app: MagicLinkMailApp) {
    if (onOpenMail) return onOpenMail(app, sentTo);
    window.open(inboxUrl(app, sentTo, sender), "_blank", "noopener,noreferrer");
    setNotice(`Opened ${mailInfo[app].label} in a new tab`);
  }

  function edit(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;
    setEmail(value);
    if (!message) return;
    if (message.tone === "error" && attempted) setMessage(check(value.trim()));
    else if (message.tone !== "error") setMessage(null);
  }

  function applyFix(fix: string) {
    setEmail(fix);
    setMessage(null);
    inputRef.current?.focus();
  }

  const view: Variants = {
    shown: { opacity: 1, y: 0, transition: { duration: reduced ? motionTokens.duration.instant : motionTokens.duration.standard, delay: reduced ? 0 : .08, ease: ease(motionTokens.ease.enter) } },
    hidden: (offset: number) => ({ opacity: 0, y: reduced ? 0 : offset, transition: { duration: motionTokens.duration.instant, ease: ease(motionTokens.ease.standard) } }),
  };
  const fade = reduced ? { duration: motionTokens.duration.instant } : { duration: motionTokens.duration.fast, ease: ease(motionTokens.ease.enter) };
  const errorId = `${ids}-message`;
  const busy = sending || busyProvider !== null;

  return <div className={[styles.root, className].filter(Boolean).join(" ")}><section className={styles.card} aria-label={`Sign in to ${appName}`}>
    <div className={styles.stack}>
      <motion.div className={styles.view} custom={-4} variants={view} initial={false} animate={stage === "form" ? "shown" : "hidden"} inert={stage !== "form"}>
        <div className={styles.body}>
          <header className={styles.header}>
            <h2 className={styles.title}>Sign in to {appName}</h2>
            <p className={styles.subtitle}>Welcome back. No password needed.</p>
          </header>

          {providers.length ? <>
            <div className={[styles.pair, providers.length === 1 ? styles.single : ""].filter(Boolean).join(" ")}>
              {providers.map(provider => {
                const { label, Mark } = providerInfo[provider];
                return <Button key={provider} type="button" variant="secondary" className={styles.wide} loading={busyProvider === provider}
                  disabled={busy && busyProvider !== provider} onClick={() => signInWith(provider)} aria-label={`Continue with ${label}`}>
                  <Mark className={styles.mark} />{label}
                </Button>;
              })}
            </div>
            <div className={styles.divider} role="separator" aria-label="or"><span aria-hidden="true">or</span></div>
          </> : null}

          <form className={styles.form} onSubmit={submit} noValidate>
            <label className={styles.label} htmlFor={`${ids}-email`}>{emailLabel}</label>
            <input ref={inputRef} id={`${ids}-email`} className={styles.input} type="email" inputMode="email" autoComplete="email" spellCheck={false} autoCapitalize="none"
              placeholder="you@company.com" value={email} onChange={edit} readOnly={sending}
              aria-invalid={message?.tone === "error" || undefined} aria-describedby={message ? errorId : undefined} />
            <div className={styles.message} id={errorId}>
              <AnimatePresence initial={false}>
                {message ? <motion.div key={`${message.tone}:${message.text}:${message.suggestion ?? ""}`} className={[styles.messageRow, styles[message.tone]].join(" ")}
                  role={message.tone === "error" ? "alert" : undefined} initial={{ opacity: 0, y: reduced ? 0 : 2 }} animate={{ opacity: 1, y: 0, transition: fade }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }}>
                  {message.tone === "error" ? <CircleAlert className={styles.messageIcon} aria-hidden="true" /> : null}
                  {message.tone === "info" ? <Check className={styles.messageIcon} aria-hidden="true" /> : null}
                  <span className={styles.messageText}>{message.text}</span>
                  {message.suggestion ? <span className={styles.suggestion}><button type="button" className={styles.fix} onClick={() => applyFix(message.suggestion!)}>{message.suggestion}</button>?</span> : null}
                </motion.div> : null}
              </AnimatePresence>
            </div>
            <Button type="submit" className={styles.wide} loading={sending} disabled={busyProvider !== null}>Send magic link</Button>
          </form>
        </div>

        <footer className={styles.footer}>
          <p className={styles.terms}>By continuing, you agree to the <a href={termsHref}>Terms</a> and <a href={privacyHref}>Privacy Policy</a>.</p>
        </footer>
      </motion.div>

      <motion.div className={styles.view} custom={4} variants={view} initial={false} animate={stage === "sent" ? "shown" : "hidden"} inert={stage !== "sent"}>
        <div className={[styles.body, styles.sentBody].join(" ")}>
          <Envelope key={sendCount} play={sendCount > 0} />
          <h2 ref={headingRef} tabIndex={-1} className={styles.title}>Check your inbox</h2>
          <p className={styles.subtitle}>We sent a sign in link to</p>
          <p className={styles.email} title={sentTo}>{sentTo || " "}</p>
          <p className={styles.meta}>From {sender} · expires in {expiresInMinutes} minutes</p>
          {mailApps.length ? <div className={[styles.pair, styles.apps, mailApps.length === 1 ? styles.single : ""].filter(Boolean).join(" ")}>
            {mailApps.map(app => {
              const { label, Mark } = mailInfo[app];
              return <Button key={app} type="button" variant="secondary" className={styles.wide} onClick={() => openMail(app)}>
                <Mark className={styles.mark} />Open {label}
              </Button>;
            })}
          </div> : null}
        </div>

        <footer className={[styles.footer, styles.sentFooter].join(" ")}>
          <button type="button" className={styles.textButton} onClick={changeEmail}>
            <ArrowLeft className={styles.textIcon} aria-hidden="true" />Use a different email
          </button>
          <button type="button" className={styles.textButton} onClick={resend} aria-disabled={remaining > 0 || resendPhase === "sending" || undefined}>
            <ResendLabel phase={resendPhase} remaining={remaining} fade={fade} />
          </button>
        </footer>
      </motion.div>
    </div>
    <p className={styles.srOnly} role="status" aria-live="polite">{notice}</p>
  </section></div>;
}

/** Every label sits in one grid cell, so the button keeps the width of its longest label and only the visible one crossfades. */
function ResendLabel({ phase, remaining, fade }: { phase: ResendPhase; remaining: number; fade: object }) {
  const state = phase === "idle" ? (remaining > 0 ? "count" : "ready") : phase;
  const labels: Record<string, ReactNode> = {
    count: <span>Resend in <span className={styles.count}>{formatCountdown(remaining)}</span></span>,
    ready: "Resend link",
    sending: "Sending…",
    sent: <><Check className={styles.textIcon} aria-hidden="true" />New link sent</>,
    failed: <><CircleAlert className={styles.textIcon} aria-hidden="true" />Retry resend</>,
  };
  return <span className={styles.resend}>
    {Object.entries(labels).map(([key, label]) => <span key={`ghost-${key}`} className={styles.ghost} aria-hidden="true">{key === "count" ? <span>Resend in <span className={styles.count}>0:00</span></span> : label}</span>)}
    <AnimatePresence initial={false}>
      <motion.span key={state} className={[styles.resendLabel, state === "count" ? styles.waiting : ""].filter(Boolean).join(" ")}
        initial={{ opacity: 0 }} animate={{ opacity: 1, transition: fade }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }}>{labels[state]}</motion.span>
    </AnimatePresence>
  </span>;
}

export default MagicLink;
