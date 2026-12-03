"use client";

import Image from "next/image";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform, useVelocity } from "motion/react";
import { MapPin, MessageCircle, Phone, PhoneOff, RotateCcw, X } from "lucide-react";
import { Avatar } from "@/registry/components/avatar/avatar";
import { Button } from "@/registry/components/button/button";
import { TextMorph } from "@/registry/components/text-morph/text-morph";
import { motionTokens } from "@/lib/motion-tokens";
import chairPhoto from "@/public/media/photos/lounge-chair.jpg";
import carafePhoto from "@/public/media/photos/glass-carafe.jpg";
import samPhoto from "@/public/media/people/marcus-johnson.svg";
import styles from "./delivery-tracker.module.css";

type Stage = 0 | 1 | 2 | 3 | 4;
type TrackingUpdate = { id: string; stage: Stage; progress: number; now: string; eta: string; status: string; detail: string; title: string; note: string; photo?: boolean };

/** Sample tracking feed. Each press of "Simulate next update" reveals the next entry; nothing is fetched or sent. */
const updates: TrackingUpdate[] = [
  { id: "confirmed", stage: 0, progress: 0, now: "08:12", eta: "14:45", status: "Order confirmed", detail: "Halden Studio is preparing your order", title: "Order confirmed", note: "Halden Studio accepted your order" },
  { id: "packed", stage: 1, progress: .25, now: "11:40", eta: "14:45", status: "Packed", detail: "Waiting for pickup in Altstetten", title: "Packed", note: "Two items wrapped and labeled" },
  { id: "out", stage: 2, progress: .5, now: "13:58", eta: "14:44", status: "Out for delivery", detail: "Marcus is 6 stops away", title: "Out for delivery", note: "Marcus Keller loaded your order" },
  { id: "four", stage: 2, progress: .57, now: "14:09", eta: "14:41", status: "Out for delivery", detail: "Marcus is 4 stops away", title: "4 stops away", note: "Running 3 minutes ahead" },
  { id: "traffic", stage: 2, progress: .65, now: "14:20", eta: "14:43", status: "Out for delivery", detail: "Marcus is 2 stops away", title: "2 stops away", note: "Slow traffic on Bellerivestrasse" },
  { id: "arriving", stage: 3, progress: .75, now: "14:29", eta: "14:36", status: "Arriving", detail: "Marcus is on your street", title: "Arriving", note: "You are the next stop" },
  { id: "outside", stage: 3, progress: .88, now: "14:34", eta: "14:36", status: "Arriving", detail: "Marcus is outside your building", title: "Courier is outside", note: "Parked at Seefeldstrasse 118" },
  { id: "delivered", stage: 4, progress: 1, now: "14:38", eta: "14:38", status: "Delivered", detail: "Placed in your living room", title: "Delivered", note: "Placed in the living room and signed for", photo: true },
];
const stages = ["Ordered", "Packed", "Out for delivery", "Arriving", "Delivered"] as const;
const stops = [0, .25, .5, .75, 1];
const replies = ["Please use the side entrance", "I'm on my way down", "Call me from the door"];
const answers = ["Noted, side entrance it is", "Great, see you in a minute", "Will do, calling when I'm there"];
const START = 1;
const MARKER = 16;
const DIGITS = Array.from("0123456789");
const enter = [...motionTokens.ease.enter] as [number, number, number, number];
const standard = [...motionTokens.ease.standard] as [number, number, number, number];
const softBlur = `blur(${motionTokens.blur.soft}px)`;
const subtleBlur = `blur(${motionTokens.blur.subtle}px)`;
/** motion: the marker glides a little longer than a control would, so the eye can follow it between stops. */
const glide = { ...motionTokens.spring.morph, visualDuration: .72 };

const toMinutes = (time: string) => { const [hours, minutes] = time.split(":").map(Number); return hours * 60 + minutes; };
const formatSeconds = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const countReached = (value: number) => stops.filter(stop => value >= stop - .005).length;

/** Text that changes rises into place from a small blur while the old text lifts away. */
function Swap({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  return <AnimatePresence mode="popLayout" initial={false}>
    <motion.span key={id} className={className ?? styles.swap}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4, filter: subtleBlur }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -4, filter: subtleBlur, transition: { duration: motionTokens.duration.exit, ease: standard } }}
      transition={reduce ? { duration: motionTokens.duration.instant } : { duration: motionTokens.duration.standard, ease: enter, delay: .06 }}>
      {children}
    </motion.span>
  </AnimatePresence>;
}

/** Each digit is a strip of 0 to 9 that rolls to its new value; digits settle right to left like an odometer. */
function RollingText({ value, className }: { value: string; className?: string }) {
  const reduce = useReducedMotion();
  const chars = Array.from(value);
  return <span className={[styles.rolling, className].filter(Boolean).join(" ")} aria-hidden="true">
    <AnimatePresence mode="popLayout" initial={false}>
      {chars.map((char, index) => {
        const slot = chars.length - index;
        if (!/\d/.test(char)) return <motion.span key={`s${slot}${char}`} className={styles.glyph} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }}>{char}</motion.span>;
        return <motion.span key={`d${slot}`} className={styles.digit} initial={reduce ? { opacity: 0 } : { opacity: 0, filter: softBlur }} animate={{ opacity: 1, filter: "blur(0px)" }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }} transition={{ duration: motionTokens.duration.standard }}>
          <motion.span className={styles.strip} initial={false} animate={{ y: `${Number(char) * -10}%` }} transition={reduce ? { duration: 0 } : { ...motionTokens.spring.smooth, delay: (slot - 1) * .045 }}>
            {DIGITS.map(digit => <span key={digit}>{digit}</span>)}
          </motion.span>
        </motion.span>;
      })}
    </AnimatePresence>
  </span>;
}

/** Follows the natural height of its content so the surface around it never snaps. */
function useContentHeight() {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [height, setHeight] = useState<number | "auto">("auto");
  // A callback ref, because the measured content mounts later than the block.
  const ref = useCallback((element: HTMLDivElement | null) => { setNode(element); if (!element) setHeight("auto"); }, []);
  useEffect(() => {
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setHeight(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height));
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);
  return [ref, height] as const;
}

export interface DeliveryTrackerProps { className?: string }

/** A simulated live delivery: the marker glides between stops, the arrival time rolls, and each update lands at the top of the feed. */
export function DeliveryTracker({ className }: DeliveryTrackerProps) {
  const uid = useId();
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(START);
  const [pingKey, setPingKey] = useState(0);
  const [contactOpen, setContactOpen] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [replied, setReplied] = useState(false);
  const [calling, setCalling] = useState(false);
  const [callSeconds, setCallSeconds] = useState(0);
  const replyTimer = useRef<number | undefined>(undefined);
  const pendingFocus = useRef<(() => void) | null>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const contactRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const firstReplyRef = useRef<HTMLButtonElement>(null);
  const [courierRef, courierHeight] = useContentHeight();

  const update = updates[index];
  const done = update.stage === 4;
  const last = index === updates.length - 1;
  const minutesLeft = toMinutes(update.eta) - toMinutes(update.now);
  const events = updates.slice(0, index + 1).reverse();
  const etaKind = done ? "done" : update.stage < 2 ? "window" : "live";

  // One motion value drives the fill, the marker, and the stops, so they can never disagree.
  const progress = useMotionValue(updates[START].progress);
  const velocity = useVelocity(progress);
  const clamped = useTransform(progress, value => Math.min(1, Math.max(0, value)));
  const travel = useTransform(clamped, value => `${value * 100}%`);
  const stretch = useTransform(velocity, value => Math.min(Math.abs(value) * 26, 22));
  const markerWidth = useTransform(stretch, value => MARKER + value);
  // The leading edge stays on the position while the tail stretches behind, whichever way the marker travels.
  const markerX = useTransform(() => velocity.get() < 0 ? -MARKER / 2 : -MARKER / 2 - stretch.get());
  const [reached, setReached] = useState(() => countReached(updates[START].progress));
  useMotionValueEvent(progress, "change", value => { const next = countReached(value); setReached(current => current === next ? current : next); });

  useEffect(() => {
    if (reduce) { progress.jump(update.progress); return; }
    const controls = animate(progress, update.progress, glide);
    return () => controls.stop();
  }, [progress, update.progress, reduce]);
  useEffect(() => {
    if (!calling) return;
    const timer = window.setInterval(() => setCallSeconds(seconds => seconds + 1), 1000);
    return () => window.clearInterval(timer);
  }, [calling]);
  useEffect(() => () => window.clearTimeout(replyTimer.current), []);
  // Focus moves after the commit that mounts its target.
  useEffect(() => { const move = pendingFocus.current; pendingFocus.current = null; move?.(); });

  function closeContact() {
    window.clearTimeout(replyTimer.current);
    setContactOpen(false); setSent(null); setReplied(false); setCalling(false); setCallSeconds(0);
  }
  function reset() { closeContact(); setIndex(START); }
  function advance() {
    if (last) { reset(); return; }
    const next = updates[index + 1];
    setIndex(index + 1);
    setPingKey(key => key + 1);
    if (next.stage === 4) closeContact();
  }
  function openContact() {
    setContactOpen(true);
    pendingFocus.current = () => firstReplyRef.current?.focus({ preventScroll: true });
  }
  function dismissContact() {
    closeContact();
    pendingFocus.current = () => contactRef.current?.focus({ preventScroll: true });
  }
  function send(reply: number) {
    setSent(reply); setReplied(false);
    window.clearTimeout(replyTimer.current);
    replyTimer.current = window.setTimeout(() => setReplied(true), reduce ? 500 : 1500);
    pendingFocus.current = () => closeRef.current?.focus({ preventScroll: true });
  }
  function newMessage() {
    window.clearTimeout(replyTimer.current);
    setSent(null); setReplied(false);
    pendingFocus.current = () => firstReplyRef.current?.focus({ preventScroll: true });
  }
  function toggleCall() {
    if (calling) { setCalling(false); return; }
    setCallSeconds(0); setCalling(true);
  }

  const announcement = done ? `Delivered at ${update.now}. ${update.detail}.` : `${update.status}. ${update.detail}. Estimated arrival ${update.eta}.`;
  const etaLabel = done ? `Delivered at ${update.now}` : etaKind === "window" ? `Estimated arrival ${update.eta}, delivery window 14:00 to 15:00` : `Estimated arrival ${update.eta}, in ${minutesLeft} minutes`;

  return <section className={[styles.tracker, className].filter(Boolean).join(" ")} aria-label="Delivery tracker" data-done={done || undefined}>
    <div className={styles.hero}>
      <div className={styles.headline}>
        <h2 className={styles.status}><Swap id={update.status}>{update.status}</Swap></h2>
        <p className={styles.detail}><Swap id={update.detail}>{update.detail}</Swap></p>
      </div>
      <div className={styles.eta}>
        <span className={styles.srOnly}>{etaLabel}</span>
        <RollingText value={done ? update.now : update.eta} className={styles.clock} />
        <p className={styles.etaNote} aria-hidden="true">
          <Swap id={etaKind} className={styles.etaSwap}>
            {etaKind === "done" ? <><CheckMark />Delivered</>
              : etaKind === "window" ? "Delivery window 14:00–15:00"
                : <>Estimated arrival, in <RollingText value={String(minutesLeft)} /><motion.span layout="position" transition={motionTokens.spring.morph}>min</motion.span></>}
          </Swap>
        </p>
      </div>
    </div>

    <div className={styles.track}>
      <div className={styles.rail} aria-hidden="true"><motion.span className={styles.fill} style={{ scaleX: clamped }} /></div>
      <ol className={styles.stops} aria-label="Delivery progress">
        {stages.map((label, stageIndex) => <li key={label} className={styles.stop} style={{ left: `${stops[stageIndex] * 100}%` }} data-reached={stageIndex < reached || undefined} data-current={stageIndex === update.stage || undefined} aria-current={stageIndex === update.stage ? "step" : undefined}>
          <motion.span className={styles.dot} aria-hidden="true" initial={false} animate={{ scale: stageIndex < reached ? [1, 1.7, 1] : 1 }} transition={reduce ? { duration: 0 } : { duration: .42, ease: standard }} />
          <span className={styles.stopLabel}>{label}<span className={styles.srOnly}>{stageIndex < update.stage ? ", complete" : stageIndex === update.stage ? ", current" : ""}</span></span>
        </li>)}
      </ol>
      <motion.div className={styles.markerLayer} style={{ x: travel }} aria-hidden="true">
        {/* motion: the arrival ping is a one-shot pulse, slower than interface motion so it reads as a signal. */}
        {pingKey > 0 && !done && !reduce ? <motion.span key={pingKey} className={styles.ping} initial={{ scale: 1, opacity: .5 }} animate={{ scale: 2.8, opacity: 0 }} transition={{ duration: .9, ease: enter, delay: .38 }} /> : null}
        <AnimatePresence initial={false}>
          {done
            ? <motion.span key="done" className={styles.doneBadge} initial={{ scale: MARKER / 26, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0, scale: .6, transition: { duration: motionTokens.duration.fast } }} transition={reduce ? { duration: 0 } : { ...motionTokens.spring.morph, delay: .42, opacity: { duration: motionTokens.duration.instant, delay: .42 } }}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><motion.path d="M4 8.4 6.7 11 12 5.4" initial={{ pathLength: reduce ? 1 : 0 }} animate={{ pathLength: 1 }} transition={{ duration: motionTokens.duration.standard, ease: enter, delay: .6 }} /></svg>
              </motion.span>
            : <motion.span key="marker" className={styles.marker} style={{ width: markerWidth, x: markerX }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant, delay: reduce ? 0 : .42 } }} />}
        </AnimatePresence>
      </motion.div>
    </div>

    <div className={styles.lower}>
      <section className={styles.updates} aria-labelledby={`${uid}-updates`}>
        <h3 id={`${uid}-updates`} className={styles.sectionTitle}>Updates</h3>
        <ul className={styles.events}>
          <AnimatePresence initial={false}>
            {events.map((event, eventIndex) => <motion.li key={event.id} className={styles.event} data-latest={eventIndex === 0 || undefined} data-done={event.stage === 4 || undefined}
              initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { height: 0, opacity: 0, transition: { height: { duration: motionTokens.duration.exit, ease: standard }, opacity: { duration: motionTokens.duration.instant } } }}
              transition={reduce ? { duration: motionTokens.duration.instant } : { height: motionTokens.spring.smooth, opacity: { duration: motionTokens.duration.standard, delay: .05 } }}>
              <motion.div className={styles.eventInner} initial={reduce ? false : { y: -4, filter: subtleBlur }} animate={{ y: 0, filter: "blur(0px)" }} transition={{ duration: motionTokens.duration.standard, ease: enter, delay: .08 }}>
                <time className={styles.time}>{event.now}</time>
                <span className={styles.node} aria-hidden="true" />
                <div className={styles.eventText}>
                  <strong>{event.title}</strong>
                  <span>{event.note}</span>
                  {event.photo ? <motion.figure className={styles.proof} initial={reduce ? false : { opacity: 0, scale: .96, filter: softBlur }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} transition={{ duration: motionTokens.duration.considered, ease: enter, delay: .3 }}>
                    <Image src={chairPhoto} alt="Delivery photo: the oak lounge chair placed in the living room" fill sizes="260px" placeholder="blur" />
                  </motion.figure> : null}
                </div>
              </motion.div>
            </motion.li>)}
          </AnimatePresence>
        </ul>
      </section>

      <AnimatePresence initial={false}>
        {update.stage >= 2 ? <motion.section key="courier" className={styles.courierArea} aria-label="Courier"
          initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { height: 0, opacity: 0, transition: { duration: motionTokens.duration.exit, ease: standard } }}
          transition={reduce ? { duration: motionTokens.duration.instant } : { height: motionTokens.spring.smooth, opacity: { duration: motionTokens.duration.standard, delay: .1 } }}>
          <motion.div className={styles.courierClip} initial={false} animate={{ height: courierHeight }} transition={reduce ? { duration: 0 } : motionTokens.spring.smooth}>
            <div ref={courierRef} className={styles.courierMeasure}><div className={styles.courierInner}>
              <div className={styles.courierRow}>
                <Avatar name="Marcus Keller" src={samPhoto.src} size="lg" />
                <div className={styles.courierText}>
                  <strong>Marcus Keller</strong>
                  <span className={styles.courierMeta}><Swap id={done ? "done" : "van"}>{done ? `Delivered your order at ${update.now}` : "Electric van, ZH 482 113"}</Swap></span>
                </div>
                {!contactOpen && !done ? <motion.button ref={contactRef} type="button" layoutId={`${uid}-contact`} className={styles.contactButton} style={{ borderRadius: 18 }} onClick={openContact} aria-expanded={false} transition={reduce ? { duration: 0 } : motionTokens.spring.morph}>
                  <motion.span layout="position" className={styles.contactLabel} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ opacity: { duration: motionTokens.duration.standard, delay: reduce ? 0 : .16 }, layout: reduce ? { duration: 0 } : motionTokens.spring.morph }}><MessageCircle size={16} strokeWidth={1.75} aria-hidden="true" />Contact</motion.span>
                </motion.button> : null}
              </div>
              {contactOpen ? <motion.div layoutId={`${uid}-contact`} className={styles.contactPanel} style={{ borderRadius: 20 }} transition={reduce ? { duration: 0 } : motionTokens.spring.morph} role="group" aria-label="Contact Marcus">
                <motion.div layout className={styles.panelBody} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ opacity: { duration: motionTokens.duration.standard, delay: reduce ? 0 : .14 }, layout: motionTokens.spring.morph }}>
                  <div className={styles.panelHead}>
                    <span className={styles.panelTitle}>Message Marcus</span>
                    <button ref={closeRef} type="button" className={styles.iconButton} aria-label="Close contact options" onClick={dismissContact}><X size={16} strokeWidth={1.75} aria-hidden="true" /></button>
                  </div>
                  {sent === null
                    ? <div className={styles.replies} role="group" aria-label="Quick replies">
                        {replies.map((reply, replyIndex) => <motion.button key={reply} ref={replyIndex === 0 ? firstReplyRef : undefined} type="button" layoutId={`${uid}-reply-${replyIndex}`} className={styles.reply} style={{ borderRadius: 16 }} onClick={() => send(replyIndex)} transition={reduce ? { duration: 0 } : motionTokens.spring.morph}>{reply}</motion.button>)}
                      </div>
                    : <div className={styles.thread}>
                        <motion.p layoutId={`${uid}-reply-${sent}`} className={styles.bubbleOut} style={{ borderRadius: 16 }} transition={reduce ? { duration: 0 } : motionTokens.spring.morph}>{replies[sent]}</motion.p>
                        <span className={styles.sentNote}>Sent</span>
                        <div className={styles.replySlot} aria-live="polite">
                          <AnimatePresence mode="popLayout" initial={false}>
                            {replied
                              ? <motion.div key="reply" className={styles.replyRow} initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4, filter: subtleBlur }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} transition={{ duration: motionTokens.duration.standard, ease: enter }}>
                                  <p className={styles.bubbleIn}><span className={styles.srOnly}>Marcus replied: </span>{answers[sent]}</p>
                                  <button type="button" className={styles.textButton} onClick={newMessage}>New message</button>
                                </motion.div>
                              : <motion.span key="typing" className={styles.typing} role="status" aria-label="Marcus is typing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }} transition={{ duration: motionTokens.duration.standard, delay: .3 }}>
                                  {/* motion: typing dots are a continuous loop. */}
                                  {[0, 1, 2].map(dot => <motion.i key={dot} animate={reduce ? undefined : { opacity: [.35, 1, .35] }} transition={{ duration: .9, repeat: Infinity, delay: dot * .15, ease: "easeInOut" }} />)}
                                </motion.span>}
                          </AnimatePresence>
                        </div>
                      </div>}
                  <div className={styles.callRow}>
                    <button type="button" className={styles.callButton} data-active={calling || undefined} onClick={toggleCall}>
                      {calling ? <PhoneOff size={16} strokeWidth={1.75} aria-hidden="true" /> : <Phone size={16} strokeWidth={1.75} aria-hidden="true" />}
                      <TextMorph>{calling ? "End call" : "Call Marcus"}</TextMorph>
                    </button>
                    <span className={styles.callStatus} aria-live="polite">
                      {calling ? <><span className={styles.srOnly}>Call in progress</span><span aria-hidden="true">On call <RollingText value={formatSeconds(callSeconds)} /></span></>
                        : callSeconds > 0 ? `Call ended, ${formatSeconds(callSeconds)}` : "Private number"}
                    </span>
                  </div>
                </motion.div>
              </motion.div> : null}
            </div></div>
          </motion.div>
        </motion.section> : null}
      </AnimatePresence>

      <section className={styles.order} aria-labelledby={`${uid}-order`}>
        <div className={styles.orderHead}><h3 id={`${uid}-order`} className={styles.sectionTitle}>Halden Studio</h3><span>2 items</span></div>
        <ul className={styles.items}>
          <li><Image className={styles.thumb} src={chairPhoto} alt="" width={44} height={44} sizes="44px" /><div className={styles.itemText}><strong>Oak lounge chair</strong><span>Natural oak, white glove delivery</span></div></li>
          <li><Image className={styles.thumb} src={carafePhoto} alt="" width={44} height={44} sizes="44px" /><div className={styles.itemText}><strong>Glass carafe set</strong><span>Carafe and two tumblers</span></div></li>
        </ul>
        <p className={styles.address}><MapPin size={16} strokeWidth={1.75} aria-hidden="true" />Seefeldstrasse 118, 8008 Zürich</p>
      </section>
    </div>

    <footer className={styles.foot}>
      <p className={styles.footNote}>
        <span className={styles.updated}>Updated <Swap id={update.now} className={styles.inlineSwap}>{update.now}</Swap></span>
      </p>
      <div className={styles.footActions}>
        <AnimatePresence mode="popLayout" initial={false}>
          {index > START && !last ? <motion.div key="reset" initial={reduce ? { opacity: 0 } : { opacity: 0, filter: subtleBlur, x: 4 }} animate={{ opacity: 1, filter: "blur(0px)", x: 0 }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }} transition={{ duration: motionTokens.duration.standard, ease: enter }}>
            <Button variant="ghost" size="sm" onClick={() => { reset(); pendingFocus.current = () => nextRef.current?.focus(); }}>Start over</Button>
          </motion.div> : null}
        </AnimatePresence>
        <Button ref={nextRef} size="sm" onClick={advance}>{last ? <><RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />Start over</> : "Simulate next update"}</Button>
      </div>
    </footer>
    <p className={styles.srOnly} aria-live="polite">{announcement}</p>
  </section>;
}

function CheckMark() {
  return <svg className={styles.check} viewBox="0 0 16 16" aria-hidden="true"><path d="M4 8.4 6.7 11 12 5.4" /></svg>;
}

export default DeliveryTracker;
