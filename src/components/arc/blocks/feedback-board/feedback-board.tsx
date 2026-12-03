"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import Image from "next/image";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { ChevronUp, MessageSquare, Plus, X } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { sampleCategories, sampleRequests, sampleStatuses } from "./feedback-board-data";
import type { FeedbackAuthor, FeedbackRequest, FeedbackStatus } from "./feedback-board-data";
import styles from "./feedback-board.module.css";

/**
 * A feature request board: submit an idea, upvote with a rolling count, sort by top or new, and filter by status. While
 * you type a title it surfaces similar requests so people vote instead of posting duplicates. Opening a request expands it
 * in place with the full details and comments, and a new comment rolls the count.
 */

export type { FeedbackAuthor, FeedbackComment, FeedbackRequest, FeedbackStatus } from "./feedback-board-data";
export type FeedbackSort = "top" | "new";
export interface FeedbackDraft { title: string; details: string; category: string }

export interface FeedbackBoardProps {
  /** Controlled requests. */
  requests?: FeedbackRequest[];
  /** Initial requests when uncontrolled. */
  defaultRequests?: FeedbackRequest[];
  onRequestsChange?: (requests: FeedbackRequest[]) => void;
  onVote?: (id: string, voted: boolean) => void;
  /** Called with a new request after it passes validation. */
  onSubmit?: (draft: FeedbackDraft) => void;
  onComment?: (id: string, text: string) => void;
  statuses?: { id: FeedbackStatus; name: string }[];
  categories?: string[];
  /** Shown as the author of new requests and comments. */
  currentUser?: FeedbackAuthor;
  defaultSort?: FeedbackSort;
  title?: string;
  className?: string;
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const MIN_TITLE = 8;
const cx = (...names: (string | false | undefined | null)[]) => names.filter(Boolean).join(" ");
const words = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length > 3);
const snapshot = (list: FeedbackRequest[]) => Object.fromEntries(list.map(request => [request.id, request.votes])) as Record<string, number>;
let seed = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(seed += 1)}`;

function Roll({ text }: { text: string }) {
  const reduced = useReducedMotion();
  const chars = Array.from(text);
  return <span className={styles.roll}>
    <span aria-hidden="true" className={styles.rollChars}>
      {chars.map((char, index) => {
        const key = chars.length - index;
        if (!/\d/.test(char)) return <span key={`s${key}`}>{char}</span>;
        return <span key={key} className={styles.rollDigit}>
          <motion.span className={styles.rollStrip} initial={false} animate={{ y: `${Number(char) * -10}%` }} transition={reduced ? { duration: 0 } : motionTokens.spring.snappy}>
            {DIGITS.map(digit => <span key={digit}>{digit}</span>)}
          </motion.span>
        </span>;
      })}
    </span>
    <span className={styles.srOnly}>{text}</span>
  </span>;
}

function Face({ author, size = 20 }: { author: FeedbackAuthor; size?: number }) {
  const initials = author.name.split(" ").map(part => part[0]).join("").slice(0, 2);
  return <span className={styles.face} style={{ width: size, height: size }}>
    {author.avatar ? <Image src={author.avatar} alt="" fill sizes={`${size}px`} /> : <span aria-hidden="true">{initials}</span>}
  </span>;
}

function VoteBox({ request, onVote, compact }: { request: FeedbackRequest; onVote: (id: string) => void; compact?: boolean }) {
  const reduced = useReducedMotion();
  const [hops, setHops] = useState(0);
  return <button type="button" className={cx(styles.vote, compact && styles.voteCompact)} aria-pressed={Boolean(request.voted)} aria-label={`${request.voted ? "Remove vote" : "Upvote"}: ${request.title}, ${request.votes} votes`}
    onClick={event => { event.stopPropagation(); if (!request.voted) setHops(count => count + 1); onVote(request.id); }}>
    <motion.span key={hops} className={styles.voteIcon} initial={false} animate={reduced || !hops ? undefined : { y: [0, -5, 0] }} transition={{ duration: motionTokens.duration.considered, ease: motionTokens.ease.standard, times: [0, 0.4, 1] }}>
      <ChevronUp size={compact ? 14 : 16} strokeWidth={2} aria-hidden="true" />
    </motion.span>
    <Roll text={String(request.votes)} />
  </button>;
}

export function FeedbackBoard({
  requests: controlled,
  defaultRequests = sampleRequests,
  onRequestsChange,
  onVote,
  onSubmit,
  onComment,
  statuses = sampleStatuses,
  categories = sampleCategories,
  currentUser = { name: "You" },
  defaultSort = "top",
  title = "Feedback",
  className,
}: FeedbackBoardProps) {
  const uid = useId();
  const reduced = useReducedMotion() ?? false;
  const [inner, setInner] = useState(defaultRequests);
  const requests = controlled ?? inner;
  const requestsRef = useRef(requests);
  useLayoutEffect(() => { requestsRef.current = requests; });
  const commit = useCallback((next: FeedbackRequest[]) => { requestsRef.current = next; if (!controlled) setInner(next); onRequestsChange?.(next); }, [controlled, onRequestsChange]);

  const [sort, setSortState] = useState<FeedbackSort>(defaultSort);
  const [status, setStatusState] = useState<FeedbackStatus | "all">("all");
  /** Vote counts captured when the sort or filter last changed, so voting never moves a row out from under the pointer. */
  const [frozen, setFrozen] = useState(() => snapshot(requests));
  const setSort = (next: FeedbackSort) => { setSortState(next); setFrozen(snapshot(requestsRef.current)); };
  const setStatus = (next: FeedbackStatus | "all") => { setStatusState(next); setFrozen(snapshot(requestsRef.current)); };
  const [composing, setComposing] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftDetails, setDraftDetails] = useState("");
  const [draftCategory, setDraftCategory] = useState(categories[0] ?? "Feature");
  const [titleError, setTitleError] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [fresh, setFresh] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const titleRef = useRef<HTMLInputElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);

  useEffect(() => { if (composing) titleRef.current?.focus({ preventScroll: true }); }, [composing]);
  useEffect(() => {
    if (!fresh) return;
    const timer = window.setTimeout(() => setFresh(null), 2200);
    return () => window.clearTimeout(timer);
  }, [fresh]);

  const statusName = (id: FeedbackStatus) => statuses.find(item => item.id === id)?.name ?? id;
  const counts = useMemo(() => {
    const map: Record<string, number> = { all: requests.length };
    for (const request of requests) map[request.status] = (map[request.status] ?? 0) + 1;
    return map;
  }, [requests]);
  const visible = useMemo(() => {
    const list = requests.filter(request => status === "all" || request.status === status);
    const rank = (request: FeedbackRequest) => frozen[request.id] ?? Number.MAX_SAFE_INTEGER;
    return [...list].sort(sort === "top" ? (a, b) => rank(b) - rank(a) : (a, b) => b.created - a.created);
  }, [requests, status, sort, frozen]);
  const similar = useMemo(() => {
    const needles = new Set(words(draftTitle));
    if (!needles.size) return [];
    return requests
      .map(request => ({ request, score: words(request.title).filter(word => needles.has(word)).length }))
      .filter(entry => entry.score > 0)
      .sort((a, b) => b.score - a.score || b.request.votes - a.request.votes)
      .slice(0, 2)
      .map(entry => entry.request);
  }, [draftTitle, requests]);

  const vote = (id: string) => {
    const request = requestsRef.current.find(item => item.id === id);
    if (!request) return;
    const voted = !request.voted;
    commit(requestsRef.current.map(item => item.id === id ? { ...item, voted, votes: item.votes + (voted ? 1 : -1) } : item));
    onVote?.(id, voted);
    setAnnouncement(`${voted ? "Voted for" : "Removed vote from"} ${request.title}`);
  };

  const closeComposer = () => { setComposing(false); setTitleError(""); newButton.current?.focus({ preventScroll: true }); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const clean = draftTitle.trim();
    if (clean.length < MIN_TITLE) { setTitleError("Add a few more words to the title"); titleRef.current?.focus(); return; }
    const created = Math.max(0, ...requestsRef.current.map(item => item.created)) + 1;
    const request: FeedbackRequest = { id: nextId("f"), title: clean, details: draftDetails.trim(), status: "review", category: draftCategory, votes: 1, voted: true, author: currentUser, at: "Just now", created, comments: [] };
    commit([request, ...requestsRef.current]);
    onSubmit?.({ title: clean, details: request.details, category: draftCategory });
    setDraftTitle(""); setDraftDetails(""); setTitleError(""); setComposing(false);
    setSort("new"); setStatus("all"); setFresh(request.id);
    setAnnouncement("Request posted. Your vote was added.");
    newButton.current?.focus({ preventScroll: true });
  };

  const addComment = (id: string) => {
    const text = comment.trim();
    if (!text) return;
    commit(requestsRef.current.map(item => item.id === id ? { ...item, comments: [...item.comments, { id: nextId("c"), author: currentUser, text, at: "Just now" }] } : item));
    onComment?.(id, text);
    setComment("");
    setAnnouncement("Comment posted");
  };

  const toggleOpen = (id: string) => { setOpenId(current => current === id ? null : id); setComment(""); };

  const onSortKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = sort === "top" ? "new" : "top";
    setSort(next);
    document.getElementById(`${uid}-sort-${next}`)?.focus();
  };

  const filterOptions: { id: FeedbackStatus | "all"; name: string }[] = [{ id: "all", name: "All" }, ...statuses];
  const heightTransition = reduced ? { duration: 0 } : { height: motionTokens.spring.smooth, opacity: { duration: motionTokens.duration.fast } };

  return <div className={cx(styles.root, className)}>
    <div className={styles.scroller}>
      <header className={styles.head}>
        <div className={styles.titleRow}>
          <h2>{title}</h2>
          <button ref={newButton} type="button" className={styles.newButton} aria-expanded={composing} aria-controls={`${uid}-form`} onClick={() => (composing ? closeComposer() : setComposing(true))}>
            <motion.span className={styles.newIcon} animate={{ rotate: composing ? 45 : 0 }} transition={reduced ? { duration: 0 } : motionTokens.spring.snappy}><Plus size={16} strokeWidth={1.75} aria-hidden="true" /></motion.span>
            <span className={styles.newLabel}><span data-show={!composing || undefined}>New request</span><span data-show={composing || undefined}>Cancel</span></span>
          </button>
        </div>

        <AnimatePresence initial={false}>
          {composing ? <motion.div key="form" className={styles.formWrap} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={heightTransition}>
            <form id={`${uid}-form`} className={styles.form} onSubmit={submit} onKeyDown={event => { if (event.key === "Escape") closeComposer(); }} noValidate>
              <label className={styles.field}>
                <span>Title</span>
                <input ref={titleRef} value={draftTitle} onChange={event => { setDraftTitle(event.target.value); if (titleError) setTitleError(""); }} placeholder="Short, specific, one idea" aria-invalid={Boolean(titleError)} aria-describedby={titleError ? `${uid}-title-error` : undefined} maxLength={90} />
              </label>
              <AnimatePresence initial={false}>
                {titleError ? <motion.p key="error" id={`${uid}-title-error`} className={styles.error} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={heightTransition}>{titleError}</motion.p> : null}
              </AnimatePresence>
              <AnimatePresence initial={false}>
                {similar.length ? <motion.div key="similar" className={styles.similar} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={heightTransition}>
                  <div className={styles.similarInner}>
                    <p className={styles.muted}>Similar requests</p>
                    <ul>{similar.map(request => <li key={request.id}><VoteBox request={request} onVote={vote} compact /><span className={styles.similarTitle}>{request.title}</span></li>)}</ul>
                  </div>
                </motion.div> : null}
              </AnimatePresence>
              <label className={styles.field}>
                <span>Details <span className={styles.muted}>optional</span></span>
                <textarea value={draftDetails} onChange={event => setDraftDetails(event.target.value)} rows={3} placeholder="What are you trying to do?" />
              </label>
              <div className={styles.formFoot}>
                <div className={styles.categories} role="radiogroup" aria-label="Category">
                  {categories.map(category => <button key={category} type="button" role="radio" aria-checked={draftCategory === category} className={styles.category} onClick={() => setDraftCategory(category)}>{category}</button>)}
                </div>
                <button type="submit" className={styles.submit}>Post request</button>
              </div>
            </form>
          </motion.div> : null}
        </AnimatePresence>

        <div className={styles.toolbar}>
          <LayoutGroup id={`${uid}-status`}>
            <div className={styles.statuses} role="radiogroup" aria-label="Filter by status">
              {filterOptions.map(option => <button key={option.id} type="button" role="radio" aria-checked={status === option.id} className={styles.statusFilter} onClick={() => setStatus(option.id)}>
                {status === option.id ? <motion.span layoutId="status" className={styles.statusPill} transition={reduced ? { duration: 0 } : motionTokens.spring.morph} /> : null}
                <span>{option.id !== "all" ? <span className={styles.statusDot} data-status={option.id} aria-hidden="true" /> : null}{option.name}</span>
                <span className={styles.statusCount}><Roll text={String(counts[option.id] ?? 0)} /></span>
              </button>)}
            </div>
          </LayoutGroup>
          <LayoutGroup id={`${uid}-sort`}>
            <div className={styles.sort} role="radiogroup" aria-label="Sort" onKeyDown={onSortKey}>
              {(["top", "new"] as FeedbackSort[]).map(option => <button key={option} id={`${uid}-sort-${option}`} type="button" role="radio" aria-checked={sort === option} tabIndex={sort === option ? 0 : -1} className={styles.sortOption} onClick={() => setSort(option)}>
                {sort === option ? <motion.span layoutId="sort" className={styles.sortPill} transition={reduced ? { duration: 0 } : motionTokens.spring.snappy} /> : null}
                <span>{option === "top" ? "Top" : "New"}</span>
              </button>)}
            </div>
          </LayoutGroup>
        </div>
      </header>

      {visible.length ? <ul className={styles.list}>
        <AnimatePresence mode="popLayout" initial={false}>
          {visible.map(request => {
            const open = openId === request.id;
            return <motion.li key={request.id} className={styles.item} data-open={open || undefined} data-fresh={fresh === request.id || undefined} layout={reduced ? false : "position"}
              initial={{ opacity: 0, y: reduced ? 0 : -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: motionTokens.duration.exit } }} transition={reduced ? { duration: motionTokens.duration.instant } : motionTokens.spring.smooth}>
              <VoteBox request={request} onVote={vote} />
              <div className={styles.itemBody}>
                <h3><button type="button" className={styles.itemTitle} aria-expanded={open} aria-controls={`${uid}-d-${request.id}`} onClick={() => toggleOpen(request.id)}>{request.title}</button></h3>
                <AnimatePresence initial={false}>
                  {!open && request.details ? <motion.div key="excerpt" className={styles.excerptWrap} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={heightTransition}><p className={styles.excerpt}>{request.details}</p></motion.div> : null}
                </AnimatePresence>
                <AnimatePresence initial={false}>
                  {open ? <motion.div key="detail" id={`${uid}-d-${request.id}`} className={styles.detail} initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={heightTransition}>
                    <div className={styles.detailInner}>
                      {request.details ? <p className={styles.fullText}>{request.details}</p> : null}
                      {request.comments.length ? <ol className={styles.comments}>
                        <AnimatePresence initial={false}>
                          {request.comments.map(entry => <motion.li key={entry.id} className={styles.comment} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} transition={heightTransition}>
                            <div className={styles.commentInner}>
                              <Face author={entry.author} size={24} />
                              <div>
                                <p className={styles.commentMeta}><span className={styles.commentName}>{entry.author.name}</span>{entry.team ? <span className={styles.teamTag}>Team</span> : null}<span className={styles.muted}>{entry.at}</span></p>
                                <p className={styles.commentText}>{entry.text}</p>
                              </div>
                            </div>
                          </motion.li>)}
                        </AnimatePresence>
                      </ol> : null}
                      <form className={styles.commentForm} onSubmit={event => { event.preventDefault(); addComment(request.id); }}>
                        <input value={comment} onChange={event => setComment(event.target.value)} placeholder="Add a comment" aria-label={`Comment on ${request.title}`} />
                        <button type="submit" className={styles.commentSend} disabled={!comment.trim()}>Post</button>
                      </form>
                    </div>
                  </motion.div> : null}
                </AnimatePresence>
                <div className={styles.meta}>
                  <span className={styles.statusTag} data-status={request.status}><span className={styles.statusDot} data-status={request.status} aria-hidden="true" />{statusName(request.status)}</span>
                  <span className={styles.metaItem}>{request.category}</span>
                  <span className={styles.metaItem} aria-label={`${request.comments.length} comments`}><MessageSquare size={13} strokeWidth={1.75} aria-hidden="true" /><Roll text={String(request.comments.length)} /></span>
                  <span className={styles.author}><Face author={request.author} />{request.author.name}<span className={styles.muted}>{request.at}</span></span>
                </div>
              </div>
              <AnimatePresence initial={false}>
                {open ? <motion.button key="collapse" type="button" className={styles.collapse} onClick={() => toggleOpen(request.id)} aria-label="Collapse"
                  initial={{ opacity: 0, scale: reduced ? 1 : 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: reduced ? 1 : 0.8, transition: { duration: motionTokens.duration.instant } }} transition={reduced ? { duration: 0 } : motionTokens.spring.snappy}>
                  <X size={16} strokeWidth={1.75} aria-hidden="true" />
                </motion.button> : null}
              </AnimatePresence>
            </motion.li>;
          })}
        </AnimatePresence>
      </ul> : <div className={styles.empty}>
        <p>No requests {status === "all" ? "yet" : `marked ${statusName(status).toLowerCase()}`}</p>
        <button type="button" className={styles.category} onClick={() => setStatus("all")}>Show all</button>
      </div>}
    </div>
    <p className={styles.srOnly} role="status" aria-live="polite">{announcement}</p>
  </div>;
}

export default FeedbackBoard;
