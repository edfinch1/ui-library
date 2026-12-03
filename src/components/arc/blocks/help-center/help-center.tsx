"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "motion/react";
import { ArrowUpDown, CalendarCheck, ChartColumn, Clock, Eye, FileText, Globe, Library, MessageSquare, Plus, Rows3, Search, ThumbsDown, UserRound, X } from "lucide-react";
import { Button } from "../../button/button";
import { DropdownMenu } from "../../dropdown-menu/dropdown-menu";
import { Kbd } from "../../kbd/kbd";
import { Progress } from "../../progress/progress";
import { SearchField } from "../../search-field/search-field";
import SegmentedControl from "../../segmented-control/segmented-control";
import { ScreenShell, ScreenShellButton, ScreenShellMark } from "../../screen-shell/screen-shell";
import type { ScreenShellHeader, ScreenShellSection } from "../../screen-shell/screen-shell";
import { sampleArticles, sampleCategories, sampleFeedback, sampleMissedSearches, sampleSearches, sampleViewer, today } from "./help-center-data";
import type { HelpArticle, HelpAuthor, HelpCategory, HelpFeedbackItem, HelpMissedSearch, HelpSearchQuery } from "./help-center-data";
import { CategoryIcon, CopyButton, NoticeChip, cx, dateValue, helpfulRate, searchArticles, toneOf, useSectionSpy } from "./help-center-parts";
import type { Notice } from "./help-center-parts";
import { ArticlePanel, ArticlesPage, FeedbackPage, InsightsPage, SitePage, isReviewed } from "./help-center-pages";
import type { ArticleGroup, FeedbackFilter, Range, SiteView, WorkingArticle } from "./help-center-pages";
import styles from "./help-center.module.css";

export type { HelpArticle, HelpAuthor, HelpBrand, HelpCategory, HelpFeedbackItem, HelpIcon, HelpMissedSearch, HelpSearchQuery, HelpSection, HelpStatus, HelpTone } from "./help-center-data";
export { sampleArticles, sampleCategories } from "./help-center-data";
export { searchArticles } from "./help-center-parts";

export type HelpCenterPage = "articles" | "site" | "insights" | "feedback";

export interface HelpCenterProps {
  articles?: HelpArticle[];
  categories?: HelpCategory[];
  /** Product name in the workspace switcher and on the help site. */
  brand?: string;
  /** Heading above the big search on the help site. */
  heading?: string;
  /** Selects this article on mount. */
  defaultArticleId?: string;
  /** Replaces the built-in search. Return the matching articles in ranked order. */
  search?: (query: string, articles: HelpArticle[]) => HelpArticle[];
  /** Records a helpful vote and the optional comment from the help site. */
  onFeedback?: (articleId: string, helpful: boolean, comment?: string) => void | Promise<void>;
  /** Opens your support channel from the help site. Without it the preview simulates a sent request. */
  onContact?: () => void | Promise<void>;
  /** Quick searches under the big search field on the help site. */
  suggestions?: string[];
  /** Called when an article is selected or opened, for routing or analytics. */
  onArticleOpen?: (article: HelpArticle) => void;
  /** The page that opens first. Default "articles". */
  defaultPage?: HelpCenterPage;
  /** Called with the full article whenever it is edited, moved, published or unpublished. */
  onArticleChange?: (article: HelpArticle) => void;
  /** Called when the order inside a collection changes, with the article ids in their new order. */
  onReorder?: (categoryId: string, articleIds: string[]) => void;
  /** Top searches for Search insights. */
  searches?: HelpSearchQuery[];
  /** Searches that found nothing, for Search insights. */
  missedSearches?: HelpMissedSearch[];
  /** Reader comments for the Feedback inbox. */
  feedback?: HelpFeedbackItem[];
  /** The person signed in: new drafts are theirs. */
  viewer?: HelpAuthor & { email?: string };
  /** Base URL used for copied article links. */
  siteUrl?: string;
  className?: string;
}

type Tab = "all" | "published" | "draft" | "review";
type Sort = "order" | "updated" | "views" | "rating";

const sortOptions: { value: Sort; label: string; icon: typeof Rows3 }[] = [
  { value: "order", label: "Site order", icon: Rows3 },
  { value: "updated", label: "Last updated", icon: Clock },
  { value: "views", label: "Most viewed", icon: Eye },
  { value: "rating", label: "Least helpful", icon: ThumbsDown },
];

/**
 * A help center workspace inside the Arc screen shell: an article library grouped by collection with drag to reorder, a reader that edits
 * titles and publishes in place, an insights panel with views, votes and the searches that land on each article, a live preview of the
 * public help site with instant search, search insights with the queries that found nothing, and a reader feedback inbox.
 */
export function HelpCenter({
  articles: articlesProp = sampleArticles,
  categories = sampleCategories,
  brand = "Fernway",
  heading = "How can we help?",
  defaultArticleId,
  search = searchArticles,
  onFeedback,
  onContact,
  onArticleOpen,
  suggestions = ["invoice", "single sign-on", "slack"],
  defaultPage = "articles",
  onArticleChange,
  onReorder,
  searches = sampleSearches,
  missedSearches = sampleMissedSearches,
  feedback: feedbackProp = sampleFeedback,
  viewer = sampleViewer,
  siteUrl = "https://help.fernway.app/articles",
  className,
}: HelpCenterProps) {
  const uid = useId().replace(/:/g, "");
  const reduce = useReducedMotion() ?? false;
  const searchRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const readerScrollRef = useRef<HTMLDivElement | null>(null);
  const readerBodyRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);

  const [articles, setArticles] = useState<WorkingArticle[]>(articlesProp);
  const [feedback, setFeedback] = useState(feedbackProp);
  const [missed, setMissed] = useState(missedSearches);
  const [navActive, setNavActive] = useState<string>(defaultArticleId ? "articles" : defaultPage);
  const [selectedId, setSelectedId] = useState(() => articlesProp.some(article => article.id === defaultArticleId) ? defaultArticleId! : articlesProp.find(article => article.id === "sso")?.id ?? articlesProp[0]?.id ?? "");
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("order");
  const [staleOnly, setStaleOnly] = useState(false);
  const [mineOnly, setMineOnly] = useState(false);
  const [readerOpen, setReaderOpen] = useState(false);
  const [siteView, setSiteView] = useState<SiteView>({ kind: "home" });
  const [range, setRange] = useState<Range>("30d");
  const [feedbackFilter, setFeedbackFilter] = useState<FeedbackFilter>("open");
  const [notice, setNotice] = useState<Notice | null>(null);
  /* The article panel is secondary detail: it opens on demand from the header, or from the review meter in the sidebar. */
  const [panelOpen, setPanelOpen] = useState(false);

  const page: HelpCenterPage = navActive.startsWith("col:") ? "articles" : navActive as HelpCenterPage;
  const collectionId = navActive.startsWith("col:") ? navActive.slice(4) : null;
  const collection = categories.find(category => category.id === collectionId);
  const selected = articles.find(article => article.id === selectedId);

  /* Notices sit in the header and leave on their own. */
  const noticeId = useRef(0);
  const notify = useCallback((text: string, undo?: () => void) => setNotice({ id: ++noticeId.current, text, undo }), []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /* Every page starts at its top: the shell keeps one scroll container for the pages that scroll. */
  useEffect(() => { pageRef.current?.closest<HTMLElement>("[data-padding]")?.scrollTo({ top: 0 }); }, [page, siteView]);

  /* "/" focuses the article search, the way most admin tools do. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]") || !searchRef.current) return;
      event.preventDefault();
      searchRef.current.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const select = useCallback((id: string) => {
    setSelectedId(id);
    const article = articles.find(entry => entry.id === id);
    if (article && id !== selectedId) onArticleOpen?.(article);
  }, [articles, selectedId, onArticleOpen]);

  const edit = useCallback((id: string, patch: Partial<WorkingArticle>) => {
    setArticles(list => list.map(article => {
      if (article.id !== id) return article;
      const next = { ...article, ...patch, updated: today };
      onArticleChange?.(next);
      return next;
    }));
  }, [onArticleChange]);

  const spy = useSectionSpy(() => readerScrollRef.current, readerBodyRef, `${page}-${selectedId}-${selected?.editable ? "e" : "r"}`, reduce);

  /* ---------------------------------------------------------------- Filtering and order */

  const needle = query.trim();
  const inScope = useMemo(() => articles.filter(article => (!collectionId || article.categoryId === collectionId) && (!mineOnly || article.author?.name === viewer.name)), [articles, collectionId, mineOnly, viewer.name]);
  const counts = useMemo(() => ({
    all: inScope.length,
    published: inScope.filter(article => (article.status ?? "published") === "published").length,
    draft: inScope.filter(article => article.status === "draft").length,
    review: inScope.filter(article => article.status === "review").length,
  }), [inScope]);
  const filtered = useMemo(() => {
    let list = inScope.filter(article => tab === "all" || (article.status ?? "published") === tab);
    if (staleOnly) list = list.filter(article => (article.status ?? "published") === "published" && !isReviewed(article));
    if (needle) {
      const ranked = search(needle, list) as WorkingArticle[];
      const ids = new Set(list.map(article => article.id));
      return ranked.filter(article => ids.has(article.id)).map(article => list.find(entry => entry.id === article.id)!);
    }
    if (sort === "updated") return [...list].sort((a, b) => dateValue(b.updated) - dateValue(a.updated));
    if (sort === "views") return [...list].sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
    if (sort === "rating") return [...list].sort((a, b) => (helpfulRate(a) ?? 101) - (helpfulRate(b) ?? 101));
    return list;
  }, [inScope, tab, staleOnly, needle, sort, search]);
  const grouped = sort === "order" && !needle;
  const groups: ArticleGroup[] | null = grouped
    ? categories.map(category => ({ category, items: filtered.filter(article => article.categoryId === category.id) })).filter(group => group.items.length > 0)
    : null;
  const flat = groups ? groups.flatMap(group => group.items) : filtered;
  const draggable = grouped && tab === "all" && !staleOnly && !mineOnly;

  const reorder = useCallback((categoryId: string, ids: string[]) => {
    setArticles(list => {
      const byId = new Map(list.map(article => [article.id, article]));
      const queue = ids.filter(id => byId.get(id)?.categoryId === categoryId);
      if (queue.length !== list.filter(article => article.categoryId === categoryId).length) return list;
      let index = 0;
      return list.map(article => article.categoryId === categoryId ? byId.get(queue[index++])! : article);
    });
    onReorder?.(categoryId, ids);
  }, [onReorder]);
  const move = useCallback((id: string, delta: -1 | 1) => {
    const article = articles.find(entry => entry.id === id);
    if (!article) return;
    const ids = articles.filter(entry => entry.categoryId === article.categoryId).map(entry => entry.id);
    const index = ids.indexOf(id), target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    reorder(article.categoryId, ids);
  }, [articles, reorder]);

  /* ---------------------------------------------------------------- Actions */

  const publish = (id: string, on: boolean) => {
    const before = articles.find(article => article.id === id);
    if (!before) return;
    const body = before.editable ? (before.body ?? "").split(/\n\s*\n/).map(text => text.trim()).filter(Boolean) : null;
    const patch: Partial<WorkingArticle> = on
      ? { status: "published", ...(body ? { editable: false, sections: body.length ? [{ id: "body", heading: "", paragraphs: body }] : [], minutes: Math.max(1, Math.round((before.body ?? "").split(/\s+/).length / 200)) } : {}) }
      : { status: "draft" };
    edit(id, patch);
    notify(on ? `Published "${before.title || "Untitled article"}"` : `Moved "${before.title || "Untitled article"}" to drafts`, () => setArticles(list => list.map(article => article.id === id ? before : article)));
  };

  const createArticle = (title = "", categoryId = collectionId ?? categories[0]?.id ?? "start") => {
    const id = `draft-${Date.now().toString(36)}`;
    const article: WorkingArticle = {
      id, title, categoryId, summary: "", updated: today, minutes: 1, sections: [], status: "draft", views: 0, votes: { up: 0, down: 0 },
      author: { name: viewer.name, avatar: viewer.avatar }, editable: true, body: "",
    };
    setArticles(list => {
      const index = list.findIndex(entry => entry.categoryId === categoryId);
      const next = [...list];
      next.splice(index < 0 ? next.length : index, 0, article);
      return next;
    });
    setSelectedId(id);
    setQuery("");
    setStaleOnly(false);
    if (tab === "published" || tab === "review") setTab("all");
    setReaderOpen(true);
    requestAnimationFrame(() => requestAnimationFrame(() => titleRef.current?.focus({ preventScroll: true })));
    return article;
  };

  const markReviewed = (id: string) => {
    const before = articles.find(article => article.id === id);
    if (!before) return;
    setArticles(list => list.map(article => article.id === id ? { ...article, reviewed: today } : article));
    notify(`Marked "${before.title}" as reviewed`, () => setArticles(list => list.map(article => article.id === id ? before : article)));
  };

  const toggleFeedback = (id: string) => {
    const item = feedback.find(entry => entry.id === id);
    if (!item) return;
    setFeedback(list => list.map(entry => entry.id === id ? { ...entry, resolved: !entry.resolved } : entry));
    notify(item.resolved ? `Reopened ${item.name.split(" ")[0]}'s comment` : `Resolved ${item.name.split(" ")[0]}'s comment`, () => setFeedback(list => list.map(entry => entry.id === id ? item : entry)));
  };

  const openArticle = (id: string) => {
    setNavActive(collectionId && articles.find(article => article.id === id)?.categoryId === collectionId ? navActive : "articles");
    setTab("all"); setQuery(""); setStaleOnly(false); setMineOnly(false);
    select(id);
    setReaderOpen(true);
  };

  const draftFromSearch = (searchQuery: string) => {
    const title = searchQuery.charAt(0).toUpperCase() + searchQuery.slice(1);
    const before = missed;
    setMissed(list => list.filter(item => item.query !== searchQuery));
    setNavActive("articles");
    createArticle(title);
    notify(`Drafted "${title}" from a missed search`, () => setMissed(before));
  };

  /* ---------------------------------------------------------------- Shell */

  const openFeedback = feedback.filter(item => !item.resolved).length;
  const published = articles.filter(article => (article.status ?? "published") === "published");
  const reviewedCount = published.filter(isReviewed).length;

  const due = published.length - reviewedCount;

  const nav = [
    { id: "articles", label: "Articles", icon: FileText, count: articles.length },
    { id: "site", label: "Help site", icon: Globe },
    { id: "insights", label: "Search insights", icon: ChartColumn, count: missed.length || undefined },
    { id: "feedback", label: "Feedback", icon: MessageSquare, count: openFeedback || undefined },
  ];

  const onNavigate = (id: string) => {
    if (id === "site" && page === "site") setSiteView({ kind: "home" });
    if (id === "articles" || id.startsWith("col:")) setReaderOpen(false);
    setNavActive(id);
  };

  /* Collections: the site's own structure, each with the icon readers see on the help site and its live and draft counts. */
  const sections: ScreenShellSection[] = [{
    id: "collections", label: "Collections", icon: Library, items: [],
    content: <CollectionList categories={categories} articles={articles} activeId={collectionId} onSelect={id => onNavigate(`col:${id}`)} />,
  }];

  /* The review meter opens the queue: live articles not checked this quarter, the first one selected, with its panel open to Mark reviewed. */
  const reviewDue = () => {
    const first = categories.flatMap(category => published.filter(article => article.categoryId === category.id)).find(article => !isReviewed(article));
    setNavActive("articles"); setTab("published"); setStaleOnly(true); setMineOnly(false); setQuery(""); setReaderOpen(false); setPanelOpen(true);
    if (first) select(first.id);
  };

  const articleTabs = [
    { value: "all" as const, label: "All", count: counts.all },
    { value: "published" as const, label: "Published", count: counts.published },
    { value: "draft" as const, label: "Drafts", count: counts.draft },
    { value: "review" as const, label: "In review", count: counts.review },
  ];

  const siteArticle = siteView.kind === "article" ? articles.find(article => article.id === siteView.id) : undefined;
  const header: ScreenShellHeader = page === "articles" ? {
    breadcrumbs: collection ? [{ id: "articles", label: "Articles", onSelect: () => onNavigate("articles") }] : [{ id: "ws", label: "Help center" }],
    title: collection?.name ?? "Articles",
    meta: `${flat.length === inScope.length ? inScope.length : `${flat.length} of ${inScope.length}`} articles`,
    actions: <>
      <NoticeChip notice={notice} onDone={() => setNotice(null)} reduce={reduce} />
      <ScreenShellButton variant="primary" icon={Plus} onClick={() => createArticle()}>New article</ScreenShellButton>
    </>,
    below: <div className={styles.filters}>
      <SegmentedControl label="Status" className={styles.segmented} value={tab} onValueChange={value => setTab(value as Tab)}
        options={articleTabs.map(item => ({ value: item.value, label: item.label, accessory: <span className={styles.segCount}>{item.count}</span> }))} />
      {staleOnly && <Button variant="secondary" size="sm" className={cx(styles.btn, styles.chip)} onClick={() => setStaleOnly(false)} aria-label="Remove filter: not reviewed this quarter">Not reviewed<X size={16} strokeWidth={1.75} aria-hidden="true" /></Button>}
      {mineOnly && <Button variant="secondary" size="sm" className={cx(styles.btn, styles.chip)} onClick={() => setMineOnly(false)} aria-label="Remove filter: my articles">Mine<X size={16} strokeWidth={1.75} aria-hidden="true" /></Button>}
      <div className={styles.search} data-filled={query ? "" : undefined}>
        <SearchField ref={searchRef} label="Search articles" value={query} placeholder="Search articles" aria-keyshortcuts="/" autoComplete="off" spellCheck={false}
          onValueChange={setQuery}
          onKeyDown={event => {
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (query) setQuery(""); else event.currentTarget.blur(); }
            if (event.key === "ArrowDown" || event.key === "Enter") {
              const first = flat[0];
              if (!first) return;
              event.preventDefault();
              select(first.id);
              requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-hc-split="${uid}"] [data-article="${first.id}"]`)?.focus());
            }
          }} />
        <Kbd size="sm" className={styles.searchKey} aria-hidden="true">/</Kbd>
      </div>
      <div className={styles.sort}>
        <DropdownMenu label={sortOptions.find(option => option.value === sort)?.label ?? "Sort"} icon={<ArrowUpDown size={16} strokeWidth={1.75} />}
          items={sortOptions.map(option => { const Icon = option.icon; return { label: option.label, icon: <Icon size={16} strokeWidth={1.75} />, onSelect: () => setSort(option.value) }; })} />
      </div>
    </div>,
  } : page === "site" ? {
    breadcrumbs: siteView.kind === "home" ? [{ id: "ws", label: "Help center" }] : [{ id: "site", label: "Help site", onSelect: () => setSiteView({ kind: "home" }) }],
    title: siteView.kind === "article" ? (siteArticle?.title || "Untitled article") : siteView.kind === "category" ? categories.find(category => category.id === siteView.id)?.name ?? "Topic" : "Help site",
    meta: siteView.kind === "home" ? siteUrl.replace(/^https?:\/\//, "").replace(/\/articles$/, "") : undefined,
    actions: <>
      <CopyButton text={siteView.kind === "article" ? `${siteUrl}/${siteView.id}` : siteUrl.replace(/\/articles$/, "")} label="Copy page link" variant="ghost" className={styles.headerBtn}>Copy link</CopyButton>
      {siteView.kind === "article" && <ScreenShellButton variant="primary" icon={FileText} onClick={() => openArticle(siteView.id)}>Edit</ScreenShellButton>}
    </>,
  } : page === "insights" ? {
    breadcrumbs: [{ id: "ws", label: "Help center" }],
    title: "Search insights",
    meta: "Updated 4 minutes ago",
    actions: <NoticeChip notice={notice} onDone={() => setNotice(null)} reduce={reduce} />,
    below: <div className={styles.filters}><SegmentedControl label="Range" className={styles.segmented} value={range} onValueChange={value => setRange(value as Range)}
      options={[{ value: "7d", label: "7 days" }, { value: "30d", label: "30 days" }, { value: "90d", label: "90 days" }]} /></div>,
  } : {
    breadcrumbs: [{ id: "ws", label: "Help center" }],
    title: "Feedback",
    meta: openFeedback ? `${openFeedback} open` : "All handled",
    actions: <NoticeChip notice={notice} onDone={() => setNotice(null)} reduce={reduce} />,
    below: <div className={styles.filters}><SegmentedControl label="Show" className={styles.segmented} value={feedbackFilter} onValueChange={value => setFeedbackFilter(value as FeedbackFilter)}
      options={[{ value: "open", label: "Open", count: openFeedback }, { value: "resolved", label: "Resolved", count: feedback.length - openFeedback }, { value: "all", label: "All", count: feedback.length }]
        .map(item => ({ value: item.value, label: item.label, accessory: <span className={styles.segCount}>{item.count}</span> }))} /></div>,
  };

  const emptyList = <div className={styles.emptyState}>
    <Search size={20} strokeWidth={1.5} aria-hidden="true" />
    <p className={styles.emptyTitle}>{needle ? `No articles match "${needle}"` : "No articles here"}</p>
    <p className={styles.muted}>{needle ? "Try fewer words, or write the article people are looking for." : "Try another status or collection."}</p>
    <div className={styles.emptyActions}>
      {(needle || tab !== "all" || staleOnly || mineOnly) && <Button variant="secondary" size="sm" className={styles.btn} onClick={() => { setQuery(""); setTab("all"); setStaleOnly(false); setMineOnly(false); }}>Clear filters</Button>}
      {needle && <Button variant="primary" size="sm" className={styles.btn} onClick={() => createArticle(needle.charAt(0).toUpperCase() + needle.slice(1))}>Draft &ldquo;{needle}&rdquo;</Button>}
    </div>
  </div>;

  return <div className={cx(styles.root, className)} data-hc-root={uid}>
    <ScreenShell
      className={styles.shell}
      aria-label={`${brand} help center`}
      workspace={{
        name: brand,
        options: [
          { id: "help", name: `${brand} Help`, detail: `Help center, ${published.length} live articles`, mark: <ScreenShellMark name={brand} variant="bridge" tone="amber" /> },
          { id: "dev", name: `${brand} Developers`, detail: "API docs, 48 articles", mark: <ScreenShellMark name={`${brand} Developers`} variant="bridge" tone="violet" /> },
        ],
      }}
      nav={nav}
      sections={sections}
      activeId={navActive}
      onNavigate={onNavigate}
      account={{
        name: viewer.name, detail: viewer.email, avatar: viewer.avatar,
        menu: [
          { id: "mine", label: "Only my articles", icon: UserRound, checked: mineOnly, onSelect: () => { setMineOnly(value => !value); setNavActive(active => active.startsWith("col:") ? active : "articles"); } },
          { id: "site", label: "View help site", icon: Globe, onSelect: () => { setSiteView({ kind: "home" }); setNavActive("site"); } },
        ],
      }}
      header={header}
      scroll={page !== "articles"}
      padding={page === "articles" ? "none" : "default"}
      rightPanel={page === "articles" ? {
        label: "Article insights",
        open: panelOpen,
        onOpenChange: setPanelOpen,
        defaultWidth: 300,
        minWidth: 268,
        maxWidth: 440,
        content: <ArticlePanel article={selected} categories={categories} searches={searches} feedback={feedback} reduce={reduce} uid={uid} toc={spy}
          onEdit={edit} onMarkReviewed={markReviewed} onResolve={toggleFeedback} onOpenFeedback={() => { setFeedbackFilter("open"); setNavActive("feedback"); }} />,
      } : undefined}
      sidebarFooter={<div className={styles.review}>
        <Progress label="Quarterly review" showValue value={reviewedCount} max={published.length || 1} className={styles.reviewBar} />
        <div className={styles.reviewFoot}>
          <span className={styles.reviewNote}><CalendarCheck size={16} strokeWidth={1.75} aria-hidden="true" />{due > 0 ? `${due} ${due === 1 ? "article" : "articles"} to check` : "Every live article is checked"}</span>
          {due > 0 && <Button variant="ghost" size="sm" className={styles.linkBtn} onClick={reviewDue}>Review</Button>}
        </div>
      </div>}
    >
      <div ref={pageRef} className={cx(styles.page, page === "articles" && styles.pageFill)}>
        {page === "articles" && <ArticlesPage uid={uid} reduce={reduce} categories={categories} groups={groups} flat={flat} selected={selected} draggable={draggable}
          readerOpen={readerOpen} onReaderOpenChange={setReaderOpen} onSelect={select} onReorder={reorder} onMove={move} onEdit={edit} onPublish={publish}
          onPreview={id => { setSiteView({ kind: "article", id }); setNavActive("site"); }} onCategory={id => { setNavActive(`col:${id}`); }}
          readerScrollRef={readerScrollRef} readerBodyRef={readerBodyRef} titleRef={titleRef} empty={emptyList} linkBase={siteUrl} />}
        {page === "site" && <SitePage uid={uid} reduce={reduce} brand={brand} heading={heading} articles={articles} categories={categories} view={siteView} onView={view => { setSiteView(view); if (view.kind === "article") { const article = articles.find(entry => entry.id === view.id); if (article) onArticleOpen?.(article); } }}
          suggestions={suggestions} search={search} onFeedback={onFeedback} onContact={onContact} />}
        {page === "insights" && <InsightsPage uid={uid} reduce={reduce} range={range} searches={searches} missed={missed} articles={articles} onOpenArticle={openArticle} onDraft={draftFromSearch} />}
        {page === "feedback" && <FeedbackPage reduce={reduce} items={feedback} filter={feedbackFilter} articles={articles} onOpenArticle={openArticle} onToggle={toggleFeedback} />}
      </div>
    </ScreenShell>
  </div>;
}

/**
 * The sidebar's collections: each row carries the collection's own icon in its tone (the same icon readers see on the help site),
 * and its article count. Review state lives in one place, the meter in the sidebar footer. Rows join the shell's arrow-key roving; the open one fills in place.
 */
function CollectionList({ categories, articles, activeId, onSelect }: { categories: HelpCategory[]; articles: HelpArticle[]; activeId: string | null; onSelect: (id: string) => void }) {
  return <div className={styles.collections}>
    {categories.map(category => {
      const inside = articles.filter(article => article.categoryId === category.id);
      const pending = inside.filter(article => (article.status ?? "published") !== "published").length;
      return <button key={category.id} type="button" data-ss-item="" className={styles.collection} aria-current={activeId === category.id ? "page" : undefined}
        aria-label={`${category.name}, ${inside.length} articles${pending ? `, ${pending} unpublished` : ""}`} onClick={() => onSelect(category.id)}>
        <CategoryIcon icon={category.icon} tone={toneOf(category, categories)} />
        <span className={styles.collectionName}>{category.name}</span>
        <span className={styles.collectionCount} aria-hidden="true">{inside.length}</span>
      </button>;
    })}
  </div>;
}

export default HelpCenter;
