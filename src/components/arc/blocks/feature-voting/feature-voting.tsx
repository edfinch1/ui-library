"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FocusEvent, FormEvent, KeyboardEvent, PointerEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Transition, Variants } from "motion/react";
import { ChevronUp, CircleAlert, MessageSquare, Plus } from "lucide-react";
import { Avatar } from "../../avatar/avatar";
import { Button } from "../../button/button";
import SegmentedControl from "../../segmented-control/segmented-control";
import { motionTokens } from "../../lib/motion-tokens";
import { featureVoterPool, featureVotingDefaultUser, featureVotingSamples, findSimilarRequests, sortRequests } from "./feature-voting-data";
import type { FeatureDraft, FeatureRequest, FeatureSort, FeatureStatus, FeatureVoter } from "./feature-voting-data";
import { FeatureMark } from "./feature-voting-marks";
import styles from "./feature-voting.module.css";

export type { FeatureDraft, FeatureMarkId, FeatureRequest, FeatureSort, FeatureStatus, FeatureVoter } from "./feature-voting-data";
export { featureVotingSamples, findSimilarRequests, sortRequests } from "./feature-voting-data";

export interface FeatureVotingProps {
  /** Requests on the board. Defaults to a sample board with simulated live votes. */
  requests?: FeatureRequest[];
  title?: string;
  description?: string;
  /** Sort applied on mount. Rows only reorder when the sort changes, so nothing moves under the pointer. */
  defaultSort?: FeatureSort;
  onSortChange?: (sort: FeatureSort) => void;
  /** Called after an optimistic vote or unvote. Reject to roll the vote back. */
  onVote?: (id: string, voted: boolean, signal: AbortSignal) => void | Promise<void>;
  /** Posts a new request. Resolve with the saved request, or nothing to use the local draft. Reject to show an error. */
  onSubmit?: (draft: FeatureDraft, signal: AbortSignal) => Promise<FeatureRequest | void>;
  /** Replaces the built in duplicate finder used while someone types a title. */
  findSimilar?: (query: string, requests: FeatureRequest[]) => FeatureRequest[];
  /** Makes each title a button, for opening the request's detail page. */
  onOpenRequest?: (id: string) => void;
  /** The signed in person, shown first among voters after they vote. */
  currentUser?: FeatureVoter;
  /** Drops in votes from other people every few seconds while visible. Defaults to on for the sample board only. */
  live?: boolean;
  /** Shows placeholder rows while requests load. */
  loading?: boolean;
  /** Turns voting and suggesting off, for signed out visitors. */
  disabled?: boolean;
  className?: string;
}

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const plural = (count: number, word: string) => `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;
const SIMULATED_DELAY = 700;
const DEFAULT_MESSAGE = "Vote on what your team needs most.";

const sortOptions: { value: FeatureSort; label: string }[] = [
  { value: "top", label: "Top" },
  { value: "new", label: "New" },
  { value: "trending", label: "Trending" },
];

const statusLabel: Record<FeatureStatus, string> = { review: "Under review", planned: "Planned", progress: "In progress", shipped: "Shipped" };

/* One bounce free spring for every move and size change (spring.snappy), so reorders and folds read as one motion. */
const MOVE: Transition = { ...motionTokens.spring.snappy };
const FADE: Transition = { duration: motionTokens.duration.fast, ease: [...motionTokens.ease.standard] };
const FOLD: Transition = { height: MOVE, opacity: FADE };
const STILL: Transition = { duration: 0 };

const rollVariants: Variants = {
  enter: (dir: number) => ({ y: `${dir * 70}%`, opacity: 0 }),
  center: { y: "0%", opacity: 1 },
  exit: (dir: number) => ({ y: `${dir * -70}%`, opacity: 0 }),
};

/** Rolls only the digits that change, up for more and down for fewer, in tabular numerals so the width never jitters. */
function RollingNumber({ value, reduced }: { value: number; reduced: boolean }) {
  const [last, setLast] = useState({ value, dir: 1 });
  if (last.value !== value) setLast({ value, dir: value > last.value ? 1 : -1 });
  const dir = last.value === value ? last.dir : value > last.value ? 1 : -1;
  const chars = value.toLocaleString("en-US").split("");
  return (
    <span className={styles.roll} aria-hidden="true">
      {chars.map((char, index) => (
        <span key={chars.length - index} className={styles.rollSlot}>
          <AnimatePresence initial={false} custom={dir}>
            <motion.span key={char} custom={dir} variants={rollVariants} initial="enter" animate="center" exit="exit" transition={reduced ? STILL : { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.standard] }}>
              {char}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

/** Linear style stage glyphs: dashed ring, ring, half filled, filled check. Always paired with a label. */
function StatusGlyph({ status }: { status: FeatureStatus }) {
  return (
    <svg className={styles.glyph} viewBox="0 0 14 14" width={14} height={14} aria-hidden="true" focusable="false">
      {status === "review" && <circle cx="7" cy="7" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2.2 1.9" />}
      {status === "planned" && <circle cx="7" cy="7" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />}
      {status === "progress" && <>
        <circle cx="7" cy="7" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M7 3.5a3.5 3.5 0 0 1 0 7Z" fill="currentColor" />
      </>}
      {status === "shipped" && <>
        <circle cx="7" cy="7" r="6" fill="currentColor" />
        <path d="M4.4 7.1 6.2 8.9 9.6 5.4" fill="none" stroke="var(--surface)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </>}
    </svg>
  );
}

function StatusChip({ status }: { status: FeatureStatus }) {
  return (
    <span className={styles.chip} data-status={status}>
      <StatusGlyph status={status} />
      {statusLabel[status]}
    </span>
  );
}

function voterLine(request: FeatureRequest, user: FeatureVoter) {
  const names = (request.voters ?? []).slice(0, 2).map(voter => (request.voted && voter.name === user.name ? "You" : voter.name));
  const rest = Math.max(0, request.votes - names.length);
  if (!names.length) return { names: [], rest: request.votes };
  return { names, rest };
}

/** Local ids and dates for a request posted without onSubmit. */
const newRequestId = () => `request-${Date.now().toString(36)}`;
const today = () => new Date().toISOString().slice(0, 10);

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
  });
}

/**
 * A public feature request board: vote with a rolling count, sort by Top, New or Trending with a smooth reorder,
 * and suggest a request inline with duplicate detection as you type.
 */
export function FeatureVoting({
  requests,
  title = "Feature requests",
  description = "Vote on what we build next. We read every request.",
  defaultSort = "top",
  onSortChange,
  onVote,
  onSubmit,
  findSimilar = findSimilarRequests,
  onOpenRequest,
  currentUser = featureVotingDefaultUser,
  live,
  loading = false,
  disabled = false,
  className,
}: FeatureVotingProps) {
  const reduced = !!useReducedMotion();
  const uid = useId();
  const root = useRef<HTMLDivElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const suggestButton = useRef<HTMLButtonElement>(null);

  const [source, setSource] = useState(requests);
  const [items, setItems] = useState<FeatureRequest[]>(() => requests ?? featureVotingSamples);
  const [sort, setSort] = useState<FeatureSort>(defaultSort);
  const [order, setOrder] = useState<string[]>(() => sortRequests(requests ?? featureVotingSamples, defaultSort));
  if (requests !== source) {
    const next = requests ?? featureVotingSamples;
    setSource(requests);
    setItems(next);
    setOrder(sortRequests(next, sort));
  }

  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState<FeatureDraft>({ title: "", details: "" });
  const [phase, setPhase] = useState<"idle" | "sending" | "error">("idle");
  const [peek, setPeek] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ id: string; n: number } | null>(null);
  const [message, setMessage] = useState(DEFAULT_MESSAGE);

  const voteControllers = useRef(new Map<string, AbortController>());
  const submitController = useRef<AbortController | null>(null);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const simulated = !onVote;

  const byId = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const rows = useMemo(() => {
    const listed = order.map(id => byId.get(id)).filter((item): item is FeatureRequest => !!item);
    const missing = items.filter(item => !order.includes(item.id));
    return [...listed, ...missing];
  }, [order, byId, items]);
  const totalVotes = useMemo(() => items.reduce((sum, item) => sum + item.votes, 0), [items]);
  const similar = useMemo(() => (composing ? findSimilar(draft.title, items).slice(0, 3) : []), [composing, draft.title, items, findSimilar]);

  // Simulated live votes from other customers, only while the board is on screen and the tab is visible.
  const liveOn = (live ?? requests === undefined) && !reduced && !loading;
  useEffect(() => {
    const node = root.current;
    if (!liveOn || !node) return;
    let visible = false;
    let timer: ReturnType<typeof setTimeout>;
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    observer?.observe(node);
    const tick = () => {
      timer = setTimeout(() => {
        if (visible && !document.hidden) {
          setItems(list => {
            const open = list.filter(item => item.status !== "shipped");
            if (!open.length) return list;
            const weights = open.map(item => (item.trend ?? 1) + 4);
            let pick = Math.random() * weights.reduce((a, b) => a + b, 0);
            const target = open.find((_, index) => (pick -= weights[index]) <= 0) ?? open[0];
            const recent = new Set((target.voters ?? []).map(voter => voter.name));
            const fresh = featureVoterPool.filter(voter => !recent.has(voter.name) && voter.name !== currentUser.name);
            const voter = fresh[Math.floor(Math.random() * fresh.length)];
            return list.map(item => item.id !== target.id ? item : {
              ...item,
              votes: item.votes + 1,
              trend: (item.trend ?? 0) + 1,
              voters: voter ? (item.voted && item.voters?.[0]?.name === currentUser.name ? [item.voters[0], voter, ...item.voters.slice(1)] : [voter, ...(item.voters ?? [])]).slice(0, 6) : item.voters,
            });
          });
        }
        tick();
      }, 2400 + Math.random() * 1800);
    };
    tick();
    return () => { clearTimeout(timer); observer?.disconnect(); };
  }, [liveOn, currentUser.name]);

  useEffect(() => {
    const controllers = voteControllers.current;
    return () => {
      controllers.forEach(controller => controller.abort());
      submitController.current?.abort();
      clearTimeout(peekTimer.current);
    };
  }, []);

  const applyVote = (id: string, voted: boolean) => setItems(list => list.map(item => {
    if (item.id !== id || !!item.voted === voted) return item;
    const others = (item.voters ?? []).filter(voter => voter.name !== currentUser.name);
    return {
      ...item,
      voted,
      votes: Math.max(0, item.votes + (voted ? 1 : -1)),
      trend: Math.max(0, (item.trend ?? 0) + (voted ? 1 : -1)),
      voters: voted ? [currentUser, ...others] : others,
    };
  }));

  const vote = (id: string, next?: boolean) => {
    const item = byId.get(id);
    if (!item || disabled) return;
    const voted = next ?? !item.voted;
    if (voted === !!item.voted) return;
    applyVote(id, voted);
    setMessage(voted ? `Voted for ${item.title}.${simulated ? " Simulated, nothing was sent." : ""}` : `Removed your vote from ${item.title}.`);
    voteControllers.current.get(id)?.abort();
    const controller = new AbortController();
    voteControllers.current.set(id, controller);
    Promise.resolve()
      .then(() => onVote?.(id, voted, controller.signal))
      .catch(() => {
        if (controller.signal.aborted) return;
        applyVote(id, !voted);
        setMessage("Your vote was not saved. Try again.");
      });
  };

  const changeSort = (value: string) => {
    const next = value as FeatureSort;
    setSort(next);
    setOrder(sortRequests(items, next));
    setPeek(null);
    onSortChange?.(next);
  };

  const openComposer = () => {
    if (disabled) return;
    setComposing(true);
    requestAnimationFrame(() => titleInput.current?.focus());
  };

  const closeComposer = (restoreFocus = false) => {
    submitController.current?.abort();
    setComposing(false);
    setPhase("idle");
    setDraft({ title: "", details: "" });
    if (restoreFocus) suggestButton.current?.focus();
  };

  const highlight = (id: string) => setFlash(current => ({ id, n: (current?.n ?? 0) + 1 }));

  const voteInstead = (request: FeatureRequest) => {
    if (!request.voted) vote(request.id, true);
    closeComposer();
    highlight(request.id);
    setMessage(request.voted ? `You already voted for ${request.title}.` : `Voted for ${request.title} instead of posting a duplicate.${simulated ? " Simulated, nothing was sent." : ""}`);
  };

  const trimmed: FeatureDraft = { title: draft.title.trim(), details: draft.details.trim() };
  const canSubmit = trimmed.title.length >= 4 && phase !== "sending";

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSubmit) return;
    submitController.current?.abort();
    const controller = new AbortController();
    submitController.current = controller;
    setPhase("sending");
    try {
      const saved = onSubmit ? await onSubmit(trimmed, controller.signal) : await wait(SIMULATED_DELAY, controller.signal);
      if (controller.signal.aborted) return;
      const created: FeatureRequest = saved ?? {
        id: newRequestId(),
        title: trimmed.title,
        status: "review",
        votes: 1,
        comments: 0,
        createdAt: today(),
        trend: 1,
        voters: [currentUser],
        voted: true,
      };
      setItems(list => [created, ...list.filter(item => item.id !== created.id)]);
      setOrder(list => [created.id, ...list.filter(id => id !== created.id)]);
      setComposing(false);
      setPhase("idle");
      setDraft({ title: "", details: "" });
      highlight(created.id);
      setMessage(`Posted ${created.title}.${onSubmit ? "" : " Simulated, nothing was sent."}`);
    } catch {
      if (!controller.signal.aborted) setPhase("error");
    }
  };

  const onComposerKey = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === "Escape") { event.preventDefault(); closeComposer(true); }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void submit(); }
  };

  /* Voters appear after a short hover, or at once on keyboard focus. Moving between rows swaps without waiting. */
  const peekEnter = (id: string) => (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    clearTimeout(peekTimer.current);
    if (peek) setPeek(id);
    else peekTimer.current = setTimeout(() => setPeek(id), 320);
  };
  const peekLeave = () => {
    clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => setPeek(null), 90);
  };
  const peekFocus = (id: string) => (event: FocusEvent<HTMLButtonElement>) => {
    if (event.currentTarget.matches(":focus-visible")) { clearTimeout(peekTimer.current); setPeek(id); }
  };

  const statusId = `${uid}-status`;

  return (
    <div ref={root} className={cx(styles.root, className)}>
      <section className={styles.card} aria-labelledby={`${uid}-title`} aria-busy={loading || undefined}>
        <header className={styles.head}>
          <div className={styles.headText}>
            <h2 id={`${uid}-title`} className={styles.title}>{title}</h2>
            <p className={styles.description}>{description}</p>
          </div>
          {!disabled && (
            <Button ref={suggestButton} size="sm" onClick={openComposer} aria-expanded={composing} aria-controls={`${uid}-composer`} className={styles.suggest}>
              <Plus size={16} aria-hidden="true" />
              <span>Suggest<span className={styles.wide}> a feature</span></span>
            </Button>
          )}
        </header>

        <AnimatePresence initial={false}>
          {composing && (
            <motion.div key="composer" id={`${uid}-composer`} className={styles.fold} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={reduced ? STILL : FOLD}>
              <form className={styles.composer} onSubmit={submit} onKeyDown={onComposerKey} aria-label="Suggest a feature">
                <input
                  ref={titleInput}
                  className={styles.titleInput}
                  value={draft.title}
                  onChange={event => { setDraft(current => ({ ...current, title: event.target.value })); if (phase === "error") setPhase("idle"); }}
                  onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void submit(); } }}
                  placeholder="Short title, like Export votes to CSV"
                  aria-label="Request title"
                  aria-describedby={similar.length ? `${uid}-similar` : undefined}
                  maxLength={80}
                  autoComplete="off"
                  disabled={phase === "sending"}
                />
                <AnimatePresence initial={false}>
                  {similar.length > 0 && (
                    <motion.div key="similar" className={styles.fold} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={reduced ? STILL : FOLD}>
                      <div className={styles.similar}>
                        <p id={`${uid}-similar`} className={styles.similarHead}>Similar requests already exist. Vote instead?</p>
                        <ul className={styles.similarList}>
                          <AnimatePresence initial={false}>
                            {similar.map(request => (
                              <motion.li key={request.id} className={styles.fold} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={reduced ? STILL : FOLD}>
                                <div className={styles.similarRow}>
                                  <span className={styles.similarGlyph} data-status={request.status ?? "review"}><StatusGlyph status={request.status ?? "review"} /></span>
                                  <span className={styles.similarTitle}>{request.title}</span>
                                  <span className={styles.similarVotes}>{plural(request.votes, "vote")}</span>
                                  <button type="button" className={styles.similarVote} data-voted={request.voted || undefined} onClick={() => voteInstead(request)} aria-label={`${request.voted ? "Go to" : "Vote for"} ${request.title}`}>
                                    {request.voted ? "Voted" : "Vote"}
                                  </button>
                                </div>
                              </motion.li>
                            ))}
                          </AnimatePresence>
                        </ul>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                <textarea
                  className={styles.detailsInput}
                  value={draft.details}
                  onChange={event => setDraft(current => ({ ...current, details: event.target.value }))}
                  placeholder="What would it help your team do? (optional)"
                  aria-label="Details, optional"
                  rows={2}
                  maxLength={600}
                  disabled={phase === "sending"}
                />
                <div className={styles.composerFoot}>
                  <span className={styles.hint} data-error={phase === "error" || undefined} role={phase === "error" ? "alert" : undefined}>
                    {phase === "error" ? <><CircleAlert size={14} aria-hidden="true" />Your request was not posted. Try again.</> : "Public, with your name and vote."}
                  </span>
                  <Button type="button" size="sm" variant="ghost" onClick={() => closeComposer(true)}>Cancel</Button>
                  <Button type="submit" size="sm" disabled={!canSubmit} loading={phase === "sending"}>Post request</Button>
                </div>
              </form>
            </motion.div>
          )}
        </AnimatePresence>

        <div className={styles.toolbar}>
          <SegmentedControl options={sortOptions} value={sort} onValueChange={changeSort} label="Sort requests" />
          <span className={styles.tally}>
            <RollingNumber value={totalVotes} reduced={reduced} /> votes
            <span className={styles.srOnly}>{plural(totalVotes, "vote")} on {plural(items.length, "request")}</span>
          </span>
        </div>

        {loading ? (
          <ul className={styles.list} aria-label="Loading requests">
            {[0, 1, 2, 3].map(index => (
              <li key={index} className={styles.row}>
                <div className={styles.rowInner}>
                  <span className={styles.skeletonVote} />
                  <span className={styles.body}>
                    <span className={styles.skeletonLine} style={{ width: `${[62, 48, 56, 40][index]}%` }} />
                    <span className={styles.skeletonLine} data-short />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : rows.length === 0 ? (
          <div className={styles.empty}>
            <p className={styles.emptyTitle}>No requests yet</p>
            <p className={styles.emptyText}>Be the first to tell the team what to build.</p>
            {!disabled && !composing && <Button size="sm" variant="secondary" onClick={openComposer}><Plus size={16} aria-hidden="true" />Suggest a feature</Button>}
          </div>
        ) : (
          <ul className={styles.list} aria-label={`Requests, sorted by ${sortOptions.find(option => option.value === sort)?.label.toLowerCase()}`}>
            <AnimatePresence initial={false}>
              {rows.map(request => {
                const voters = voterLine(request, currentUser);
                const showPeek = peek === request.id && (request.voters?.length ?? 0) > 0;
                return (
                  <motion.li
                    key={request.id}
                    layout="position"
                    className={styles.row}
                    data-peek={showPeek || undefined}
                    initial={{ height: 0, opacity: 0, overflow: "hidden" }}
                    animate={{ height: "auto", opacity: 1, transitionEnd: { overflow: "visible" } }}
                    transition={reduced ? STILL : { layout: MOVE, height: MOVE, opacity: FADE }}
                  >
                    {flash?.id === request.id && (
                      <motion.span key={flash.n} className={styles.flash} aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }} transition={{ duration: reduced ? 0.9 : 1.5, times: [0, 0.12, 0.5, 1], ease: "easeOut" }} /* motion: a marker flash that holds, then fades. */ />
                    )}
                    <div className={styles.rowInner}>
                      <div className={styles.voteCell} onPointerEnter={peekEnter(request.id)} onPointerLeave={peekLeave}>
                        <motion.button
                          type="button"
                          className={styles.vote}
                          aria-pressed={!!request.voted}
                          aria-label={`${request.voted ? "Remove vote from" : "Vote for"} ${request.title}, ${plural(request.votes, "vote")}`}
                          onClick={() => vote(request.id)}
                          onFocus={peekFocus(request.id)}
                          onBlur={() => setPeek(current => (current === request.id ? null : current))}
                          disabled={disabled}
                          whileTap={reduced || disabled ? undefined : { scale: 0.96 }}
                          transition={motionTokens.spring.snappy}
                        >
                          <span className={styles.voteIcon}>
                            <ChevronUp size={16} strokeWidth={2.25} aria-hidden="true" />
                          </span>
                          <RollingNumber value={request.votes} reduced={reduced} />
                        </motion.button>
                        <AnimatePresence>
                          {showPeek && (
                            <motion.div key="peek" className={styles.peek} aria-hidden="true" initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 2, transition: { duration: reduced ? 0 : 0.1 } }} transition={reduced ? STILL : FADE}>
                              <span className={styles.stack}>
                                {(request.voters ?? []).slice(0, 4).map(voter => <Avatar key={voter.name} name={voter.name} src={voter.src} size="sm" className={styles.face} />)}
                              </span>
                              <span className={styles.peekText}>
                                {voters.names.map((name, index) => (
                                  <span key={name}>{index > 0 && (voters.rest > 0 ? ", " : " and ")}<span className={styles.peekName}>{name}</span></span>
                                ))}
                                {voters.rest > 0 && <> and {plural(voters.rest, "other")}</>}
                              </span>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                      <div className={styles.body}>
                        {onOpenRequest
                          ? <button type="button" className={cx(styles.rowTitle, styles.titleButton)} onClick={() => onOpenRequest(request.id)}>{request.title}</button>
                          : <p className={styles.rowTitle}>{request.title}</p>}
                        <div className={styles.meta}>
                          {request.status && <StatusChip status={request.status} />}
                          {request.tag && (
                            <span className={cx(styles.metaItem, styles.tag)}>
                              {request.tag.mark && <FeatureMark id={request.tag.mark} className={styles.mark} />}
                              {request.tag.label}
                            </span>
                          )}
                          <span className={styles.metaItem} aria-label={plural(request.comments, "comment")}>
                            <MessageSquare size={14} aria-hidden="true" />
                            <span className={styles.num}>{request.comments}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}

        <footer className={styles.foot}>
          <span className={styles.message} aria-hidden="true">
            <AnimatePresence initial={false}>
              <motion.span key={message} className={styles.messageText} initial={{ opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0, transition: reduced ? STILL : { ...FADE, delay: 0.06 } }} exit={{ opacity: 0, transition: { duration: reduced ? 0 : 0.1 } }}>
                {message}
              </motion.span>
            </AnimatePresence>
          </span>
          <span id={statusId} className={styles.srOnly} role="status" aria-live="polite">{message === DEFAULT_MESSAGE ? "" : message}</span>
        </footer>
      </section>
    </div>
  );
}

export default FeatureVoting;
