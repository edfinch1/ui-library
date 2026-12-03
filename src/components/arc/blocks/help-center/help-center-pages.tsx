"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from "react";
import { AnimatePresence, Reorder, motion, useDragControls } from "motion/react";
import { ArrowLeft, ArrowRight, Check, ChevronRight, Clock, Eye, FileText, Globe, GripVertical, MessageSquare, PencilLine, RotateCcw, ThumbsDown, ThumbsUp } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import { Button } from "../../button/button";
import SegmentedControl from "../../segmented-control/segmented-control";
import type { HelpArticle, HelpCategory, HelpFeedbackItem, HelpMissedSearch, HelpSearchQuery, HelpStatus } from "./help-center-data";
import { reviewQuarterStart } from "./help-center-data";
import {
  ArticleProse, Avatar, BrandMark, CategoryIcon, CopyButton, Picker, PickerChevron, ReaderFeedback, SiteSearch, Sparkbars,
  compact, cx, dateValue, easeEnter, helpfulRate, instant, seriesFor, shortDate, toneOf, useEdgeFade, useSectionSpy, wait,
} from "./help-center-parts";
import styles from "./help-center.module.css";

/** An article as the screen holds it: new drafts keep their body as plain text until they are published. */
export type WorkingArticle = HelpArticle & { editable?: boolean; body?: string };

const statusLabel: Record<HelpStatus, string> = { published: "Published", draft: "Draft", review: "In review" };
const statusIcon = { published: Globe, draft: PencilLine, review: Clock } as const;
export const isReviewed = (article: HelpArticle) => dateValue(article.reviewed) >= dateValue(reviewQuarterStart);

/** Status as an icon and a word: a globe for live on the help site, a pencil for a draft, a clock for waiting on review. */
export function StatusTag({ status, size = 14 }: { status: HelpStatus; size?: number }) {
  const Icon = statusIcon[status];
  return <span className={styles.status} data-status={status}><Icon size={size} strokeWidth={1.75} aria-hidden="true" />{statusLabel[status]}</span>;
}

/* ================================================================== Articles: list and reader */

export interface ArticleGroup { category: HelpCategory; items: WorkingArticle[] }

export interface ArticlesPageProps {
  uid: string;
  reduce: boolean;
  categories: HelpCategory[];
  groups: ArticleGroup[] | null;
  flat: WorkingArticle[];
  selected?: WorkingArticle;
  draggable: boolean;
  readerOpen: boolean;
  onReaderOpenChange: (open: boolean) => void;
  onSelect: (id: string) => void;
  onReorder: (categoryId: string, ids: string[]) => void;
  onMove: (id: string, delta: -1 | 1) => void;
  onEdit: (id: string, patch: Partial<WorkingArticle>) => void;
  onPublish: (id: string, publish: boolean) => void;
  onPreview: (id: string) => void;
  onCategory: (id: string) => void;
  readerScrollRef: RefObject<HTMLDivElement | null>;
  readerBodyRef: RefObject<HTMLDivElement | null>;
  titleRef: RefObject<HTMLTextAreaElement | null>;
  empty: ReactNode;
  linkBase: string;
}

export function ArticlesPage(props: ArticlesPageProps) {
  const { uid, reduce, categories, groups, flat, selected, draggable, readerOpen, onReaderOpenChange, onSelect, onReorder, onMove, empty } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const listRef = useEdgeFade<HTMLDivElement>(groups ? "groups" : "flat");
  const [announce, setAnnounce] = useState("");

  useLayoutEffect(() => {
    const node = rootRef.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 700));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const visible = flat.map(article => article.id);
  const focusRow = (id: string) => rootRef.current?.querySelector<HTMLElement>(`[data-article="${id}"]`)?.focus({ preventScroll: false });
  const onRowKey = (event: ReactKeyboardEvent, id: string) => {
    const index = visible.indexOf(id);
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && event.altKey) {
      if (!draggable) return;
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      onMove(id, delta);
      setAnnounce(`Moved ${delta === 1 ? "down" : "up"}`);
      requestAnimationFrame(() => focusRow(id));
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
      event.preventDefault();
      const next = event.key === "Home" ? 0 : event.key === "End" ? visible.length - 1 : Math.min(visible.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)));
      const nextId = visible[next];
      if (!nextId) return;
      onSelect(nextId);
      requestAnimationFrame(() => focusRow(nextId));
    } else if (event.key === "Enter" || event.key === "ArrowRight") {
      event.preventDefault();
      onSelect(id);
      if (narrow) onReaderOpenChange(true);
      requestAnimationFrame(() => props.titleRef.current?.focus({ preventScroll: true }));
    }
  };
  const pick = (id: string) => { onSelect(id); if (narrow) onReaderOpenChange(true); };
  const tabStop = selected && visible.includes(selected.id) ? selected.id : visible[0];
  const rowProps = (article: WorkingArticle, showCategory: boolean) => ({
    article, showCategory, categories, reduce, selected: article.id === selected?.id, focusable: article.id === tabStop, draggable,
    onPick: pick, onKey: onRowKey,
  });

  return <div ref={rootRef} className={styles.split} data-narrow={narrow || undefined} data-reader={readerOpen || undefined} data-hc-split={uid}>
    <div className={styles.listPane} inert={narrow && readerOpen ? true : undefined}>
      <motion.div ref={listRef} layoutScroll className={styles.listScroll}>
        {flat.length === 0 ? empty : groups
          ? groups.map(group => <section key={group.category.id} className={styles.group} aria-labelledby={`${uid}-g-${group.category.id}`}>
            <h3 id={`${uid}-g-${group.category.id}`} className={styles.groupHead}>
              <CategoryIcon icon={group.category.icon} tone={toneOf(group.category, categories)} />
              {group.category.name}<span className={styles.groupCount}>{group.items.length}</span>
            </h3>
            <Reorder.Group as="ul" axis="y" role="listbox" aria-labelledby={`${uid}-g-${group.category.id}`} className={styles.rows}
              values={group.items.map(article => article.id)} onReorder={(ids: string[]) => onReorder(group.category.id, ids)}>
              {group.items.map(article => <ArticleRow key={article.id} {...rowProps(article, false)} grouped />)}
            </Reorder.Group>
          </section>)
          : <ul role="listbox" aria-label="Articles" className={styles.rows}>{flat.map(article => <ArticleRow key={article.id} {...rowProps(article, true)} grouped={false} />)}</ul>}
        {draggable && flat.length > 0 && <p className={styles.listHint}>Drag the handle, or press Alt with the arrow keys, to set the order readers see.</p>}
      </motion.div>
      <p className={styles.srOnly} role="status" aria-live="polite">{announce}</p>
    </div>

    <div className={styles.readerPane} inert={narrow && !readerOpen ? true : undefined}>
      {selected ? <Reader {...props} article={selected} narrow={narrow} /> : <div className={styles.readerEmpty}><FileText size={20} strokeWidth={1.5} aria-hidden="true" /><p>Pick an article to read it here.</p></div>}
    </div>
  </div>;
}

function ArticleRow({ article, categories, showCategory, selected, focusable, draggable, grouped, reduce, onPick, onKey }: {
  article: WorkingArticle; categories: HelpCategory[]; showCategory: boolean; selected: boolean; focusable: boolean; draggable: boolean; grouped: boolean; reduce: boolean;
  onPick: (id: string) => void; onKey: (event: ReactKeyboardEvent, id: string) => void;
}) {
  const controls = useDragControls();
  const [dragging, setDragging] = useState(false);
  const category = categories.find(item => item.id === article.categoryId);
  const status = article.status ?? "published";
  const rate = helpfulRate(article);
  const content = <>
    <span className={styles.grip} data-enabled={draggable || undefined} aria-hidden="true"
      onPointerDown={event => { if (!draggable) return; event.preventDefault(); controls.start(event); }}>
      <GripVertical size={14} strokeWidth={1.75} />
    </span>
    <span className={styles.rowIcon} aria-hidden="true">{article.brand ? <BrandMark brand={article.brand} /> : <FileText size={16} strokeWidth={1.75} />}</span>
    <span className={styles.rowMain}>
      <span className={styles.rowTitle}>{article.title || "Untitled article"}</span>
      <span className={styles.rowMeta}>
        {status !== "published" && <><StatusTag status={status} /><span className={styles.sep} aria-hidden="true">·</span></>}
        {showCategory && category && <span className={styles.inline}><CategoryIcon icon={category.icon} tone={toneOf(category, categories)} size={14} />{category.name}</span>}
        {!showCategory && <span>{article.author?.name.split(" ")[0] ?? "Unassigned"}</span>}
        <span className={styles.sep} aria-hidden="true">·</span>
        <span>{shortDate(article.updated)}</span>
      </span>
    </span>
    <span className={styles.rowStats}>
      <span className={styles.num}>{article.views ? compact(article.views) : "0"}<span className={styles.srOnly}> views</span></span>
      <span className={cx(styles.rowRate, styles.num)} data-low={rate !== null && rate < 85 || undefined}>{rate === null ? "No votes" : `${rate}%`}{rate !== null && <span className={styles.srOnly}> helpful</span>}</span>
    </span>
  </>;
  const common = {
    role: "option", "aria-selected": selected, tabIndex: focusable ? 0 : -1, "data-article": article.id, className: styles.row,
    onClick: () => onPick(article.id), onKeyDown: (event: ReactKeyboardEvent) => onKey(event, article.id),
  } as const;
  if (!grouped || !draggable) return <li {...common}>{content}</li>;
  return <Reorder.Item as="li" value={article.id} dragListener={false} dragControls={controls} layout="position"
    transition={reduce ? instant : motionTokens.spring.smooth} data-dragging={dragging || undefined}
    onDragStart={() => setDragging(true)} onDragEnd={() => setDragging(false)} {...common}>
    {content}
  </Reorder.Item>;
}

function Reader({ article, narrow, reduce, categories, onReaderOpenChange, onEdit, onPublish, onPreview, onCategory, readerScrollRef, readerBodyRef, titleRef, uid, linkBase }: ArticlesPageProps & { article: WorkingArticle; narrow: boolean }) {
  const category = categories.find(item => item.id === article.categoryId);
  const status = article.status ?? "published";
  const fadeRef = useEdgeFade<HTMLDivElement>(article.id);
  const setScroll = (node: HTMLDivElement | null) => { fadeRef.current = node; readerScrollRef.current = node; };
  useEffect(() => { readerScrollRef.current?.scrollTo({ top: 0 }); }, [article.id, readerScrollRef]);

  return <>
    <div className={styles.readerBar}>
      {narrow && <Button variant="ghost" size="sm" className={styles.iconBtn} aria-label="Back to articles" onClick={() => onReaderOpenChange(false)}><ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" /></Button>}
      {category && <button type="button" className={styles.crumbChip} onClick={() => onCategory(category.id)} title={`Show ${category.name}`}>
        <CategoryIcon icon={category.icon} tone={toneOf(category, categories)} /><span className={styles.ellipsis}>{category.name}</span>
      </button>}
      <StatusTag status={status} />
      <span className={styles.spacer} />
      <CopyButton text={`${linkBase}/${article.id}`} label="Copy article link" variant="ghost" className={styles.iconBtn} />
      <Button variant="secondary" size="sm" className={styles.btn} onClick={() => onPreview(article.id)}><Eye size={16} strokeWidth={1.75} aria-hidden="true" /><span className={styles.hideTight}>Preview</span></Button>
      <Button variant={status === "published" ? "secondary" : "primary"} size="sm" className={cx(styles.btn, styles.publishBtn)} onClick={() => onPublish(article.id, status !== "published")}>
        {status === "published" ? "Unpublish" : "Publish"}
      </Button>
    </div>
    <div ref={setScroll} className={styles.readerScroll}>
      <motion.article key={article.id} className={styles.readerArticle} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={reduce ? instant : { duration: motionTokens.duration.fast }}>
        <textarea ref={titleRef} className={styles.titleInput} rows={1} value={article.title} placeholder="Untitled article" aria-label="Article title" spellCheck={false}
          onChange={event => onEdit(article.id, { title: event.target.value.replace(/\n/g, "") })}
          onKeyDown={event => { if (event.key === "Enter" || event.key === "Escape") { event.preventDefault(); event.currentTarget.blur(); } }} />
        <p className={styles.byline}>
          {article.author && <span className={styles.inline}><Avatar src={article.author.avatar} name={article.author.name} size={20} />{article.author.name}</span>}
          <span className={styles.sep} aria-hidden="true">·</span><span>Updated {shortDate(article.updated)}</span>
          <span className={styles.sep} aria-hidden="true">·</span><span className={styles.inline}><Clock size={14} strokeWidth={1.75} aria-hidden="true" />{article.minutes} min read</span>
        </p>
        {article.editable
          ? <>
            <textarea className={styles.summaryInput} rows={1} value={article.summary} placeholder="One line summary for search results" aria-label="Summary" onChange={event => onEdit(article.id, { summary: event.target.value.replace(/\n/g, "") })} />
            <textarea className={styles.bodyInput} value={article.body ?? ""} placeholder="Write the article. A blank line starts a new paragraph." aria-label="Article body"
              onChange={event => onEdit(article.id, { body: event.target.value })} />
          </>
          : <>
            <p className={styles.lede}>{article.summary}</p>
            <ArticleProse article={article} idPrefix={`${uid}-r`} bodyRef={readerBodyRef} />
          </>}
      </motion.article>
    </div>
  </>;
}

/* ================================================================== Article panel (opens on demand) */

/** The outline that follows reading. The current heading fills in place; nothing travels between rows. */
function Outline({ headings, active, onJump }: { headings: { id: string; heading: string }[]; active?: string; onJump: (id: string) => void }) {
  return <ul className={styles.toc}>
    {headings.map(section => <li key={section.id}>
      <button type="button" aria-current={active === section.id ? "location" : undefined} onClick={() => onJump(section.id)}>
        <span className={styles.tocLabel}>{section.heading}</span>
      </button>
    </li>)}
  </ul>;
}

export function ArticlePanel({ article, categories, searches, feedback, reduce, uid, toc, onEdit, onMarkReviewed, onResolve, onOpenFeedback }: {
  article?: WorkingArticle; categories: HelpCategory[]; searches: HelpSearchQuery[]; feedback: HelpFeedbackItem[]; reduce: boolean; uid: string;
  toc: { active?: string; jump: (id: string) => void };
  onEdit: (id: string, patch: Partial<WorkingArticle>) => void; onMarkReviewed: (id: string) => void; onResolve: (id: string) => void; onOpenFeedback: () => void;
}) {
  if (!article) return <div className={styles.panelEmpty}>Pick an article to see how readers use it.</div>;
  const views = article.views ?? 0;
  const series = seriesFor(article.id, Math.round(views * 14 / 30), 14);
  const up = article.votes?.up ?? 0, down = article.votes?.down ?? 0;
  const rate = helpfulRate(article);
  const leads = searches.filter(item => item.articleId === article.id);
  const comments = feedback.filter(item => item.articleId === article.id && !item.resolved);
  const headings = article.editable ? [] : article.sections.filter(section => section.heading);
  const reviewed = isReviewed(article);
  const category = categories.find(item => item.id === article.categoryId);

  return <div className={styles.panel}>
    {headings.length > 1 && <section className={styles.panelSection} aria-labelledby={`${uid}-toc`}>
      <h3 id={`${uid}-toc`} className={styles.panelTitle}>On this page</h3>
      <Outline headings={headings} active={toc.active} onJump={toc.jump} />
    </section>}

    <section className={styles.panelSection} aria-labelledby={`${uid}-perf`}>
      <h3 id={`${uid}-perf`} className={styles.panelTitle}>Last 30 days</h3>
      <div className={styles.statPair}>
        <div className={styles.stat}>
          <span className={styles.statLabel}>Views</span>
          <span className={styles.statValue}><AnimatedCounter value={views} /></span>
          {views > 0 ? <Sparkbars values={series} label={`Daily views over two weeks, ${series[series.length - 1]} today`} height={28} /> : <span className={styles.statFoot}>Not on the help site yet</span>}
        </div>
        <div className={styles.stat}>
          <span className={styles.statLabel}>Helpful</span>
          <span className={styles.statValue}>{rate === null ? "No votes" : <AnimatedCounter value={rate} suffix="%" />}</span>
          <span className={styles.voteBar} data-empty={rate === null || undefined} aria-hidden="true"><span style={{ width: `${rate ?? 0}%` }} /></span>
          <span className={styles.statFoot}><ThumbsUp size={14} strokeWidth={1.75} aria-hidden="true" />{up}<ThumbsDown size={14} strokeWidth={1.75} aria-hidden="true" />{down}</span>
        </div>
      </div>
    </section>

    {leads.length > 0 && <section className={styles.panelSection} aria-labelledby={`${uid}-leads`}>
      <h3 id={`${uid}-leads`} className={styles.panelTitle}>Searches that land here</h3>
      <ul className={styles.leadList}>{leads.map(item => <li key={item.query}><span className={styles.ellipsis}>&ldquo;{item.query}&rdquo;</span><span className={styles.num}>{item.count.toLocaleString("en-US")}</span></li>)}</ul>
    </section>}

    <section className={styles.panelSection} aria-labelledby={`${uid}-details`}>
      <h3 id={`${uid}-details`} className={styles.panelTitle}>Details</h3>
      <dl className={styles.details}>
        <dt>Collection</dt>
        <dd>
          <Picker label="Collection" value={article.categoryId} className={styles.fieldButton} align="end"
            options={categories.map(item => ({ value: item.id, label: item.name, icon: <CategoryIcon icon={item.icon} tone={toneOf(item, categories)} /> }))}
            onChange={value => onEdit(article.id, { categoryId: value })}>
            <CategoryIcon icon={category?.icon} tone={toneOf(category, categories)} />
            <span className={styles.ellipsis}>{category?.name ?? "None"}</span><PickerChevron />
          </Picker>
        </dd>
        <dt>Visible to</dt>
        <dd>
          <SegmentedControl fullWidth label="Visible to" className={styles.visibility} value={article.visibility ?? "public"}
            options={[{ value: "public", label: "Everyone" }, { value: "customers", label: "Customers" }]}
            onValueChange={value => onEdit(article.id, { visibility: value as "public" | "customers" })} />
        </dd>
        <dt>Owner</dt>
        <dd className={styles.inline}>{article.author ? <><Avatar src={article.author.avatar} name={article.author.name} size={20} />{article.author.name}</> : "Unassigned"}</dd>
        <dt>Reviewed</dt>
        <dd className={styles.reviewRow}>
          <span className={styles.reviewText} data-due={!reviewed || undefined}>{article.reviewed ? shortDate(article.reviewed) : "Never"}</span>
          <Button variant="ghost" size="sm" className={styles.linkBtn} onClick={() => onMarkReviewed(article.id)} disabled={reviewed}>
            {reviewed ? <><Check size={16} strokeWidth={1.75} aria-hidden="true" />This quarter</> : "Mark reviewed"}
          </Button>
        </dd>
      </dl>
    </section>

    <section className={styles.panelSection} aria-labelledby={`${uid}-fb`}>
      <h3 id={`${uid}-fb`} className={styles.panelTitle}>Reader comments<span className={styles.groupCount}>{comments.length}</span></h3>
      {comments.length === 0
        ? <p className={styles.muted}>No open comments on this article.</p>
        : <ul className={styles.commentList}>
          <AnimatePresence initial={false}>
            {comments.map(item => <motion.li key={item.id} className={styles.comment} initial={false} exit={{ opacity: 0, height: 0, transition: reduce ? instant : { duration: motionTokens.duration.standard, ease: easeEnter } }}>
              <div className={styles.commentHead}><Avatar src={item.avatar} name={item.name} size={20} /><span className={styles.ellipsis}>{item.name}</span><span className={styles.muted}>{item.date}</span></div>
              <p>{item.comment}</p>
              <Button variant="ghost" size="sm" className={styles.linkBtn} onClick={() => onResolve(item.id)}><Check size={16} strokeWidth={1.75} aria-hidden="true" />Resolve</Button>
            </motion.li>)}
          </AnimatePresence>
        </ul>}
      <Button variant="ghost" size="sm" className={styles.linkBtn} onClick={onOpenFeedback}>All feedback<ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
    </section>
  </div>;
}

/* ================================================================== Help site preview */

export type SiteView = { kind: "home" } | { kind: "category"; id: string } | { kind: "article"; id: string };

export function SitePage({ uid, reduce, brand, heading, articles, categories, view, onView, suggestions, search, onFeedback, onContact }: {
  uid: string; reduce: boolean; brand: string; heading: string; articles: WorkingArticle[]; categories: HelpCategory[]; view: SiteView; onView: (view: SiteView) => void;
  suggestions: string[]; search: (query: string, articles: HelpArticle[]) => HelpArticle[];
  onFeedback?: (articleId: string, helpful: boolean, comment?: string) => void | Promise<void>; onContact?: () => void | Promise<void>;
}) {
  const live = articles.filter(article => (article.status ?? "published") === "published");
  const popular = [...live].sort((a, b) => (b.views ?? 0) - (a.views ?? 0)).slice(0, 6);
  const category = (id: string) => categories.find(item => item.id === id);
  const open = (article: HelpArticle) => onView({ kind: "article", id: article.id });

  return <motion.div key={view.kind === "home" ? "home" : `${view.kind}-${view.id}`} className={styles.site} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={reduce ? instant : { duration: motionTokens.duration.fast }}>
    {view.kind === "home" && <>
      <section className={styles.hero}>
        <h2>{heading}</h2>
        <SiteSearch articles={live} categories={categories} search={search} onOpen={open} reduce={reduce} suggestions={suggestions} />
      </section>
      <section className={styles.siteSection} aria-labelledby={`${uid}-topics`}>
        <h3 id={`${uid}-topics`} className={styles.siteSectionTitle}>Browse by topic</h3>
        <ul className={styles.topicGrid}>{categories.map(item => {
          const count = live.filter(article => article.categoryId === item.id).length;
          return <li key={item.id}><button type="button" className={styles.topic} onClick={() => onView({ kind: "category", id: item.id })}>
            <span className={styles.topicName}><CategoryIcon icon={item.icon} tone={toneOf(item, categories)} />{item.name}</span>
            <span className={styles.topicText}>{item.description}</span>
            <span className={styles.topicCount}>{count} {count === 1 ? "article" : "articles"}</span>
          </button></li>;
        })}</ul>
      </section>
      <section className={styles.siteSection} aria-labelledby={`${uid}-popular`}>
        <h3 id={`${uid}-popular`} className={styles.siteSectionTitle}>Popular articles</h3>
        <SiteList articles={popular} categories={categories} meta={article => category(article.categoryId)?.name} onOpen={open} />
      </section>
      <ContactCard onContact={onContact} brand={brand} />
    </>}

    {view.kind === "category" && (() => {
      const current = category(view.id);
      const list = live.filter(article => article.categoryId === view.id);
      return <div className={styles.siteNarrow}>
        <nav className={styles.siteCrumbs} aria-label="Breadcrumb"><button type="button" onClick={() => onView({ kind: "home" })}><ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />All topics</button></nav>
        <h2 className={styles.siteTitle}>{current?.name}</h2>
        <p className={styles.siteLede}>{current?.description}</p>
        {list.length ? <SiteList articles={list} categories={categories} meta={article => article.summary} onOpen={open} /> : <p className={styles.muted}>No published articles in this topic yet.</p>}
      </div>;
    })()}

    {view.kind === "article" && (() => {
      const article = articles.find(item => item.id === view.id);
      if (!article) return <div className={styles.siteNarrow}><p>This article was moved or deleted.</p><Button variant="secondary" size="sm" className={styles.btn} onClick={() => onView({ kind: "home" })}>Back to help center</Button></div>;
      return <SiteArticle uid={uid} article={article} category={category(article.categoryId)} reduce={reduce} onView={onView} onFeedback={onFeedback}
        related={live.filter(item => item.categoryId === article.categoryId && item.id !== article.id).slice(0, 3)} />;
    })()}
  </motion.div>;
}

function SiteList({ articles, categories, meta, onOpen }: { articles: HelpArticle[]; categories: HelpCategory[]; meta: (article: HelpArticle) => ReactNode; onOpen: (article: HelpArticle) => void }) {
  return <ul className={styles.siteList}>{articles.map(article => {
    const category = categories.find(item => item.id === article.categoryId);
    return <li key={article.id}>
      <button type="button" className={styles.siteRow} onClick={() => onOpen(article)}>
        {article.brand ? <BrandMark brand={article.brand} /> : <CategoryIcon icon={category?.icon} tone={toneOf(category, categories)} />}
        <span className={styles.siteRowText}><span className={styles.siteRowTitle}>{article.title}</span><span className={styles.muted}>{meta(article)}</span></span>
        <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" className={styles.siteChevron} />
      </button>
    </li>;
  })}</ul>;
}

function SiteArticle({ uid, article, category, related, reduce, onView, onFeedback }: {
  uid: string; article: WorkingArticle; category?: HelpCategory; related: HelpArticle[]; reduce: boolean; onView: (view: SiteView) => void;
  onFeedback?: (articleId: string, helpful: boolean, comment?: string) => void | Promise<void>;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const spy = useSectionSpy(() => bodyRef.current?.closest<HTMLElement>("[data-padding]") ?? null, bodyRef, article.id, reduce);
  const headings = article.sections.filter(section => section.heading);
  const status = article.status ?? "published";
  return <div className={styles.siteArticle}>
    <article className={styles.siteArticleMain}>
      <nav className={styles.siteCrumbs} aria-label="Breadcrumb">
        <button type="button" onClick={() => onView({ kind: "home" })}>Help</button><ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
        {category && <button type="button" onClick={() => onView({ kind: "category", id: category.id })}>{category.name}</button>}
      </nav>
      {status !== "published" && <p className={styles.draftNote}>Preview of a {statusLabel[status].toLowerCase()} article. Readers cannot see it yet.</p>}
      <h2 className={styles.siteTitle}>{article.title || "Untitled article"}</h2>
      <p className={styles.byline}><span>Updated {article.updated}</span><span className={styles.sep} aria-hidden="true">·</span><span className={styles.inline}><Clock size={14} strokeWidth={1.75} aria-hidden="true" />{article.minutes} min read</span></p>
      <p className={styles.lede}>{article.summary}</p>
      {article.editable
        ? <div className={styles.prose}>{(article.body ?? "").split(/\n\s*\n/).filter(Boolean).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>
        : <ArticleProse article={article} idPrefix={`${uid}-s`} bodyRef={bodyRef} />}
      <ReaderFeedback key={article.id} articleId={article.id} reduce={reduce} onFeedback={onFeedback} />
      {related.length > 0 && <section className={styles.related} aria-labelledby={`${uid}-related`}>
        <h3 id={`${uid}-related`} className={styles.siteSectionTitle}>Related articles</h3>
        <ul>{related.map(item => <li key={item.id}><button type="button" onClick={() => onView({ kind: "article", id: item.id })}>{item.title}<ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" /></button></li>)}</ul>
      </section>}
    </article>
    {headings.length > 1 && <aside className={styles.siteToc} aria-label="On this page">
      <p className={styles.panelTitle}>On this page</p>
      <Outline headings={headings} active={spy.active} onJump={spy.jump} />
    </aside>}
  </div>;
}

function ContactCard({ onContact, brand }: { onContact?: () => void | Promise<void>; brand: string }) {
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const contact = async () => {
    if (state !== "idle") return;
    setState("busy");
    try { if (onContact) await onContact(); else await wait(700); setState("sent"); } catch { setState("idle"); }
  };
  return <section className={styles.contact}>
    <div><h3>Still need help?</h3><p className={styles.muted}>{state === "sent" ? "Request sent. We reply by email within one business day." : `The ${brand} support team replies within one business day.`}</p></div>
    <Button variant={state === "sent" ? "secondary" : "primary"} size="sm" className={styles.btn} onClick={contact} loading={state === "busy"} disabled={state === "sent"}>
      {state === "sent" ? <><Check size={16} strokeWidth={1.75} aria-hidden="true" />Request sent</> : "Contact support"}
    </Button>
  </section>;
}

/* ================================================================== Search insights */

export type Range = "7d" | "30d" | "90d";
const rangeScale: Record<Range, number> = { "7d": .24, "30d": 1, "90d": 2.85 };

export function InsightsPage({ uid, reduce, range, searches, missed, articles, onOpenArticle, onDraft }: {
  uid: string; reduce: boolean; range: Range; searches: HelpSearchQuery[]; missed: HelpMissedSearch[]; articles: WorkingArticle[];
  onOpenArticle: (id: string) => void; onDraft: (query: string) => void;
}) {
  const scale = rangeScale[range];
  const total = Math.round(18420 * scale);
  const rate = range === "7d" ? 73 : range === "30d" ? 71 : 68;
  const missRate = range === "7d" ? 3.6 : range === "30d" ? 4.2 : 4.9;
  const deflected = Math.round(1312 * scale);
  const max = Math.max(...searches.map(item => item.count));
  const titleOf = (id?: string) => articles.find(article => article.id === id)?.title;

  return <div className={styles.insights}>
    <div className={styles.kpis}>
      <Kpi label="Searches" value={total} delta="+12% on last period" />
      <Kpi label="Opened a result" value={rate} suffix="%" delta="+3 points" />
      <Kpi label="No results" value={missRate} suffix="%" decimals={1} delta={missed.length ? `${missed.length} ${missed.length === 1 ? "query" : "queries"} to cover` : "Every common search is covered"} warn={missed.length > 0} />
      <Kpi label="Tickets avoided" value={deflected} delta="Did not contact support" />
    </div>

    <div className={styles.insightCols}>
      <section className={styles.card} aria-labelledby={`${uid}-missed`}>
        <div className={styles.cardHead}><h3 id={`${uid}-missed`}>No results</h3><span className={styles.muted}>Readers found nothing</span></div>
        {missed.length === 0
          ? <p className={styles.cardEmpty}><Check size={16} strokeWidth={1.75} aria-hidden="true" />Every common search has an article.</p>
          : <ul className={styles.missList}>
            <AnimatePresence initial={false}>
              {missed.map(item => <motion.li key={item.query} className={styles.missRow} initial={false} exit={{ opacity: 0, height: 0, transition: reduce ? instant : { duration: motionTokens.duration.standard, ease: easeEnter } }}>
                <span className={styles.queryMain}>
                  <span className={styles.queryText}>&ldquo;{item.query}&rdquo;</span>
                  <span className={styles.queryMeta}><span className={styles.num}>{Math.max(1, Math.round(item.count * scale))}</span> searches, last {item.last.toLowerCase().startsWith("nov") ? item.last : item.last.toLowerCase()}</span>
                </span>
                <Button variant="secondary" size="sm" className={styles.btn} onClick={() => onDraft(item.query)}><PencilLine size={16} strokeWidth={1.75} aria-hidden="true" />Draft article</Button>
              </motion.li>)}
            </AnimatePresence>
          </ul>}
      </section>

      <section className={styles.card} aria-labelledby={`${uid}-top`}>
        <div className={styles.cardHead}><h3 id={`${uid}-top`}>Top searches</h3><span className={styles.muted}>Opened a result</span></div>
        <ul className={styles.queryList}>{searches.map(item => <li key={item.query}>
          <button type="button" className={styles.queryRow} onClick={() => item.articleId && onOpenArticle(item.articleId)} disabled={!item.articleId}>
            <span className={styles.queryMain}>
              <span className={styles.queryText}>&ldquo;{item.query}&rdquo;</span>
              <span className={styles.queryMeta}>{titleOf(item.articleId) ?? "No top result"}</span>
            </span>
            <span className={styles.queryCount}>{Math.round(item.count * scale).toLocaleString("en-US")}</span>
            <span className={styles.queryBar} aria-hidden="true"><span style={{ width: `${item.count / max * 100}%` }} /></span>
            <span className={styles.queryRate} data-low={item.clickRate < .6 || undefined}>{Math.round(item.clickRate * 100)}%</span>
          </button>
        </li>)}</ul>
      </section>
    </div>
  </div>;
}

function Kpi({ label, value, suffix, decimals, delta, warn }: { label: string; value: number; suffix?: string; decimals?: number; delta: string; warn?: boolean }) {
  return <div className={styles.kpi}>
    <span className={styles.statLabel}>{label}</span>
    <span className={styles.kpiValue}><AnimatedCounter value={value} suffix={suffix} decimals={decimals} /></span>
    <span className={styles.kpiDelta} data-warn={warn || undefined}>{delta}</span>
  </div>;
}

/* ================================================================== Reader feedback inbox */

export type FeedbackFilter = "open" | "resolved" | "all";

export function FeedbackPage({ reduce, items, filter, articles, onOpenArticle, onToggle }: {
  reduce: boolean; items: HelpFeedbackItem[]; filter: FeedbackFilter; articles: WorkingArticle[]; onOpenArticle: (id: string) => void; onToggle: (id: string) => void;
}) {
  const shown = items.filter(item => filter === "all" || (filter === "open" ? !item.resolved : item.resolved));
  const open = items.filter(item => !item.resolved);
  const byArticle = [...open.reduce((map, item) => map.set(item.articleId, (map.get(item.articleId) ?? 0) + 1), new Map<string, number>())]
    .map(([id, count]) => ({ article: articles.find(entry => entry.id === id), count })).filter(entry => entry.article).sort((a, b) => b.count - a.count);
  const aside = <aside className={styles.feedbackAside} aria-label="Open by article">
    <div className={styles.card}>
      <div className={styles.cardHead}><h3>Open by article</h3></div>
      {byArticle.length === 0 ? <p className={styles.muted}>Nothing open.</p> : <ul className={styles.byArticle}>{byArticle.map(({ article, count }) => <li key={article!.id}>
        <button type="button" className={styles.queryRow} onClick={() => onOpenArticle(article!.id)}>
          <span className={styles.queryMain}><span className={styles.queryText}>{article!.title}</span><span className={styles.queryMeta}>{helpfulRate(article!) ?? 0}% helpful</span></span>
          <span className={styles.queryCount}>{count}</span>
        </button>
      </li>)}</ul>}
    </div>
  </aside>;
  if (!shown.length) return <div className={styles.feedbackLayout}><div className={styles.emptyState}>
    <Check size={20} strokeWidth={1.5} aria-hidden="true" />
    <p className={styles.emptyTitle}>{filter === "open" ? "Inbox zero" : "Nothing here yet"}</p>
    <p className={styles.muted}>{filter === "open" ? "Every reader comment has been handled." : "Resolved comments show up here."}</p>
  </div>{aside}</div>;
  return <div className={styles.feedbackLayout}><ul className={styles.feedbackList}>
    <AnimatePresence initial={false}>
      {shown.map(item => {
        const article = articles.find(entry => entry.id === item.articleId);
        return <motion.li key={item.id} className={styles.feedbackItem} initial={false} exit={{ opacity: 0, height: 0, transition: reduce ? instant : { duration: motionTokens.duration.standard, ease: easeEnter } }}>
          <div className={styles.feedbackItemInner}>
            <Avatar src={item.avatar} name={item.name} size={28} />
            <div className={styles.feedbackBody}>
              <p className={styles.feedbackHead}>
                <span className={styles.feedbackName}>{item.name}</span><span className={styles.muted}>{item.company}</span>
                <span className={styles.sep} aria-hidden="true">·</span><span className={styles.muted}>{item.date}</span>
              </p>
              <p className={styles.feedbackComment}>{item.comment}</p>
              <p className={styles.feedbackFoot}>
                <span className={styles.vote} data-helpful={item.helpful || undefined}>{item.helpful ? <ThumbsUp size={14} strokeWidth={1.75} aria-hidden="true" /> : <ThumbsDown size={14} strokeWidth={1.75} aria-hidden="true" />}{item.helpful ? "Helpful" : "Not helpful"}</span>
                {article && <button type="button" className={styles.articleLink} onClick={() => onOpenArticle(article.id)}><MessageSquare size={14} strokeWidth={1.75} aria-hidden="true" /><span className={styles.ellipsis}>{article.title}</span></button>}
              </p>
            </div>
            <Button variant="secondary" size="sm" className={styles.btn} onClick={() => onToggle(item.id)}>
              {item.resolved ? <><RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />Reopen</> : <><Check size={16} strokeWidth={1.75} aria-hidden="true" />Resolve</>}
            </Button>
          </div>
        </motion.li>;
      })}
    </AnimatePresence>
  </ul>{aside}</div>;
}
