"use client";

import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from "react";
import { AnimatePresence, animate, motion, useMotionValue } from "motion/react";
import { Check, ChevronDown, CreditCard, Plug, Rocket, Shield, ThumbsDown, ThumbsUp, Undo2, Users, Wrench, X } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { Avatar as ArcAvatar } from "../../avatar/avatar";
import { Button } from "../../button/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover/popover";
import { SearchField } from "../../search-field/search-field";
import { Textarea } from "../../textarea/textarea";
import { Tooltip } from "../../tooltip/tooltip";
import type { HelpArticle, HelpBrand, HelpCategory, HelpIcon, HelpTone } from "./help-center-data";
import styles from "./help-center.module.css";

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
export const instant = { duration: 0 } as const;
export const easeEnter = [...motionTokens.ease.enter] as [number, number, number, number];
export const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const tones: HelpTone[] = ["teal", "amber", "violet", "sky", "green", "rose", "orchid"];
export const toneOf = (category: HelpCategory | undefined, categories: HelpCategory[]) =>
  category?.tone ?? tones[Math.max(0, categories.indexOf(category as HelpCategory)) % tones.length];

/** "Nov 9, 2026" to "Nov 9". */
export const shortDate = (label: string) => label.replace(/,\s*\d{4}$/, "");
export const dateValue = (label?: string) => { const value = label ? Date.parse(label) : NaN; return Number.isNaN(value) ? 0 : value; };
export const compact = (value: number) => value >= 10000 ? `${Math.round(value / 1000)}k` : value >= 1000 ? `${(value / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(value);
export const helpfulRate = (article: HelpArticle) => {
  const up = article.votes?.up ?? 0, down = article.votes?.down ?? 0;
  return up + down === 0 ? null : Math.round(up / (up + down) * 100);
};

/* ------------------------------------------------------------------ Icons and brand marks */

const categoryIcons: Record<HelpIcon, typeof Rocket> = { start: Rocket, billing: CreditCard, team: Users, integrations: Plug, security: Shield, troubleshooting: Wrench };

/** A collection's own icon. With a tone it is tinted, so a collection reads by its icon and colour instead of a coloured dot. */
export function CategoryIcon({ icon, tone, size = 16 }: { icon?: HelpIcon; tone?: HelpTone; size?: number }) {
  const Icon = (icon && categoryIcons[icon]) ?? Rocket;
  return <Icon size={size} strokeWidth={1.75} className={styles.catIcon} style={tone ? { color: `var(--tone-${tone})` } as CSSProperties : undefined} aria-hidden="true" />;
}

/** Real brand marks drawn inline. Slack, GitHub and Google paths are Simple Icons (CC0); the Microsoft mark is four squares. */
export function BrandMark({ brand, size = 16 }: { brand: HelpBrand; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true, className: styles.brandMark } as const;
  if (brand === "slack") return <svg {...common}>
    <path fill="#E01E5A" d="M5.042 15.165a2.528 2.528 0 0 1-2.52 2.523A2.528 2.528 0 0 1 0 15.165a2.527 2.527 0 0 1 2.522-2.52h2.52v2.52zM6.313 15.165a2.527 2.527 0 0 1 2.521-2.52 2.527 2.527 0 0 1 2.521 2.52v6.313A2.528 2.528 0 0 1 8.834 24a2.528 2.528 0 0 1-2.521-2.522v-6.313z" />
    <path fill="#36C5F0" d="M8.834 5.042a2.528 2.528 0 0 1-2.521-2.52A2.528 2.528 0 0 1 8.834 0a2.528 2.528 0 0 1 2.521 2.522v2.52H8.834zM8.834 6.313a2.528 2.528 0 0 1 2.521 2.521 2.528 2.528 0 0 1-2.521 2.521H2.522A2.528 2.528 0 0 1 0 8.834a2.528 2.528 0 0 1 2.522-2.521h6.312z" />
    <path fill="#2EB67D" d="M18.956 8.834a2.528 2.528 0 0 1 2.522-2.521A2.528 2.528 0 0 1 24 8.834a2.528 2.528 0 0 1-2.522 2.521h-2.522V8.834zM17.688 8.834a2.528 2.528 0 0 1-2.523 2.521 2.527 2.527 0 0 1-2.52-2.521V2.522A2.527 2.527 0 0 1 15.165 0a2.528 2.528 0 0 1 2.523 2.522v6.312z" />
    <path fill="#ECB22E" d="M15.165 18.956a2.528 2.528 0 0 1 2.523 2.522A2.528 2.528 0 0 1 15.165 24a2.527 2.527 0 0 1-2.52-2.522v-2.522h2.52zM15.165 17.688a2.527 2.527 0 0 1-2.52-2.523 2.526 2.526 0 0 1 2.52-2.52h6.313A2.527 2.527 0 0 1 24 15.165a2.528 2.528 0 0 1-2.522 2.523h-6.313z" />
  </svg>;
  if (brand === "github") return <svg {...common}><path fill="currentColor" d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" /></svg>;
  if (brand === "google") return <svg {...common}><path fill="#4285F4" d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" /></svg>;
  return <svg {...common}><path fill="#F25022" d="M1 1h10.5v10.5H1z" /><path fill="#7FBA00" d="M12.5 1H23v10.5H12.5z" /><path fill="#00A4EF" d="M1 12.5h10.5V23H1z" /><path fill="#FFB900" d="M12.5 12.5H23V23H12.5z" /></svg>;
}

/** Arc's Avatar at the small inline sizes this screen needs; the name is always written beside it, so it is hidden from assistive technology. */
export function Avatar({ src, name, size = 20 }: { src?: string; name: string; size?: number }) {
  return <ArcAvatar name={name} src={src} size="sm" className={styles.avatar} style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * .38)) }} aria-hidden="true" />;
}

/* ------------------------------------------------------------------ Scroll edges */

/** Marks a scroller's cut edges with data attributes so CSS can fade them; no re-renders. */
export function useEdgeFade<T extends HTMLElement>(key?: unknown) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      element.toggleAttribute("data-fade-top", element.scrollTop > 1);
      element.toggleAttribute("data-fade-bottom", element.scrollTop + element.clientHeight < element.scrollHeight - 1);
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(element);
    const mutations = new MutationObserver(update);
    mutations.observe(element, { childList: true, subtree: true });
    return () => { element.removeEventListener("scroll", update); resize.disconnect(); mutations.disconnect(); };
  }, [key]);
  return ref;
}

/** Follows which section heading is at the top of a scroller, and scrolls to one on request. */
export function useSectionSpy(getScroller: () => HTMLElement | null, body: RefObject<HTMLElement | null>, key: string, reduce: boolean) {
  const [active, setActive] = useState<string | undefined>();
  const lockUntil = useRef(0);
  const getter = useRef(getScroller);
  useEffect(() => { getter.current = getScroller; });
  useEffect(() => {
    const scroll = getter.current();
    if (!scroll) return;
    const update = () => {
      if (performance.now() < lockUntil.current) return;
      const headings = [...(body.current?.querySelectorAll<HTMLElement>("[data-section]") ?? [])];
      if (!headings.length) { setActive(undefined); return; }
      const top = scroll.getBoundingClientRect().top + 72;
      const atEnd = scroll.scrollTop > 0 && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 4;
      const current = atEnd ? headings[headings.length - 1] : headings.filter(node => node.getBoundingClientRect().top <= top).pop() ?? headings[0];
      setActive(current.dataset.section);
    };
    update();
    scroll.addEventListener("scroll", update, { passive: true });
    return () => scroll.removeEventListener("scroll", update);
  }, [key, body]);
  const jump = useCallback((id: string) => {
    const scroll = getter.current(), node = body.current?.querySelector<HTMLElement>(`[data-section="${id}"]`);
    if (!scroll || !node) return;
    setActive(id);
    lockUntil.current = performance.now() + (reduce ? 60 : 700);
    scroll.scrollTo({ top: scroll.scrollTop + node.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 16, behavior: reduce ? "auto" : "smooth" });
    node.focus({ preventScroll: true });
  }, [body, reduce]);
  return { active, jump };
}

/* ------------------------------------------------------------------ Picker */

export interface PickerOption<T extends string> { value: T; label: string; icon?: ReactNode; hint?: string }

/**
 * A field button that opens a listbox in Arc's Popover. Arrow keys move the highlight instantly, Enter picks,
 * Escape closes and returns focus. The highlight fills in place under the pointer; it never travels.
 */
export function Picker<T extends string>({ label, value, options, onChange, className, children, align = "start" }: {
  label: string; value: T; options: PickerOption<T>[]; onChange: (value: T) => void; className?: string; children: ReactNode; align?: "start" | "end";
}) {
  const id = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const onOpenChange = (next: boolean) => {
    if (next) setCursor(Math.max(0, options.findIndex(option => option.value === value)));
    setOpen(next);
  };
  const choose = (next: T) => { onChange(next); setOpen(false); };
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const last = options.length - 1;
    if (event.key === "ArrowDown") { event.preventDefault(); setCursor(index => Math.min(last, index + 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setCursor(index => Math.max(0, index - 1)); }
    else if (event.key === "Home" || event.key === "End") { event.preventDefault(); setCursor(event.key === "Home" ? 0 : last); }
    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); const option = options[cursor]; if (option) choose(option.value); }
    else if (event.key === "Tab") setOpen(false);
  };
  return <Popover open={open} onOpenChange={onOpenChange}>
    <PopoverTrigger className={className} aria-haspopup="listbox" onKeyDown={event => { if (event.key === "ArrowDown" && !open) { event.preventDefault(); onOpenChange(true); } }}>
      {children}
    </PopoverTrigger>
    <PopoverContent ref={listRef} id={id} align={align} className={styles.menu} role="listbox" tabIndex={-1} aria-label={label} aria-activedescendant={`${id}-${cursor}`}
      onKeyDown={onKeyDown} onOpenAutoFocus={event => { event.preventDefault(); listRef.current?.focus({ preventScroll: true }); }}>
      {options.map((option, index) => <div key={option.value} id={`${id}-${index}`} role="option" aria-selected={option.value === value} className={styles.option}
        data-cursor={index === cursor || undefined} onPointerMove={() => { if (index !== cursor) setCursor(index); }} onClick={() => choose(option.value)}>
        {option.icon && <span className={styles.optionIcon} aria-hidden="true">{option.icon}</span>}
        <span className={styles.ellipsis}>{option.label}</span>
        {option.hint && <span className={styles.optionHint}>{option.hint}</span>}
        <Check size={16} strokeWidth={1.75} className={styles.optionCheck} data-on={option.value === value || undefined} aria-hidden="true" />
      </div>)}
    </PopoverContent>
  </Popover>;
}
export const PickerChevron = () => <ChevronDown size={16} strokeWidth={1.75} className={styles.pickerChevron} aria-hidden="true" />;

/* ------------------------------------------------------------------ Bars and notices */

/** Small vertical bars for a daily series. The last bar is today. */
export function Sparkbars({ values, label, height = 40 }: { values: number[]; label: string; height?: number }) {
  const max = Math.max(1, ...values);
  const width = values.length * 8 - 3;
  return <svg className={styles.spark} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
    {values.map((value, index) => {
      const h = Math.max(2, value / max * height);
      return <rect key={index} x={index * 8} y={height - h} width={5} height={h} rx={1.5} data-last={index === values.length - 1 || undefined} />;
    })}
  </svg>;
}

/** A deterministic daily series that sums roughly to a total, for sample charts. */
export function seriesFor(seed: string, total: number, days: number) {
  let hash = 0;
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const raw = Array.from({ length: days }, (_, index) => {
    hash = (hash * 1103515245 + 12345) >>> 0;
    const weekday = (index + 3) % 7 >= 5 ? .62 : 1;
    return (.7 + (hash % 1000) / 1000 * .6) * weekday * (1 + index / days * .25);
  });
  const sum = raw.reduce((a, b) => a + b, 0) || 1;
  return raw.map(value => Math.round(value / sum * total));
}

export interface Notice { id: number; text: string; undo?: () => void }

/** The last action, in the header, with Undo. It crossfades once and leaves on its own. */
export function NoticeChip({ notice, onDone, reduce }: { notice: Notice | null; onDone: () => void; reduce: boolean }) {
  return <span className={styles.noticeSlot} aria-live="polite">
    <AnimatePresence mode="popLayout" initial={false}>
      {notice && <motion.span key={notice.id} className={styles.notice}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: reduce ? instant : { duration: motionTokens.duration.exit } }}
        transition={reduce ? instant : { duration: motionTokens.duration.standard, ease: easeEnter }}>
        <span className={styles.ellipsis} title={notice.text}>{notice.text}</span>
        {notice.undo && <Button variant="ghost" size="sm" className={styles.noticeUndo} onClick={() => { notice.undo?.(); onDone(); }}><Undo2 size={16} strokeWidth={1.75} aria-hidden="true" />Undo</Button>}
      </motion.span>}
    </AnimatePresence>
  </span>;
}

/** Arc's Button that copies a link. Every state shares one grid cell, so success and failure never change its width. */
export function CopyButton({ text, label, className, children, variant = "secondary" }: { text: string; label: string; className?: string; children?: ReactNode; variant?: "secondary" | "ghost" }) {
  const [state, setState] = useState<"idle" | "done" | "error">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), 1600);
    return () => window.clearTimeout(timer);
  }, [state]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setState("done"); } catch { setState("error"); }
  };
  const button = <Button variant={variant} size="sm" className={className} onClick={copy} aria-label={children ? undefined : label} data-copy={state}>
    <span className={styles.swap} aria-hidden={children ? true : undefined}>
      <span data-shown={state === "idle" || undefined}><CopyGlyph />{children}</span>
      <span data-shown={state === "done" || undefined}><Check size={16} strokeWidth={1.75} />{children ? "Copied" : null}</span>
      <span data-shown={state === "error" || undefined}><X size={16} strokeWidth={1.75} />{children ? "Blocked" : null}</span>
    </span>
    {children && <span className={styles.srOnly}>{label}</span>}
  </Button>;
  // The status line sits outside the button, so its text never changes the button's label key (which would crossfade it).
  return <>
    {children ? button : <Tooltip content={label} side="bottom">{button}</Tooltip>}
    <span className={styles.srOnly} role="status">{state === "done" ? "Link copied" : state === "error" ? "Copy blocked by the browser" : ""}</span>
  </>;
}
function CopyGlyph() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1" /><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1" /></svg>;
}

/* ------------------------------------------------------------------ Search */

/** Ranks title matches above summary and body matches; every word of the query must appear somewhere. */
export function searchArticles(query: string, articles: HelpArticle[]) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return articles.map(article => {
    const title = article.title.toLowerCase();
    const summary = article.summary.toLowerCase();
    const body = article.sections.map(section => `${section.heading} ${section.paragraphs.join(" ")} ${(section.steps ?? []).join(" ")}`).join(" ").toLowerCase();
    let score = 0;
    for (const word of words) {
      if (title.includes(word)) score += title.startsWith(word) ? 6 : 4;
      else if (summary.includes(word)) score += 2;
      else if (body.includes(word)) score += 1;
      else return { article, score: 0 };
    }
    return { article, score: score + (article.popular ? .5 : 0) };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).map(item => item.article);
}

/** The first sentence of the body that contains a query word, for result snippets. */
function snippetFor(article: HelpArticle, query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(word => word.length > 1);
  const text = article.sections.flatMap(section => [...section.paragraphs, ...(section.steps ?? [])]).join(" ");
  const sentences = text.split(/(?<=\.)\s+/);
  return sentences.find(sentence => words.some(word => sentence.toLowerCase().includes(word))) ?? article.summary;
}

export function Highlight({ text, query }: { text: string; query: string }) {
  const words = query.trim().split(/\s+/).filter(Boolean).map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${words.join("|")})`, "gi"));
  return <>{parts.map((part, index) => index % 2 ? <mark key={index}>{part}</mark> : <Fragment key={index}>{part}</Fragment>)}</>;
}

/** The help site search: Arc's SearchField as a combobox whose results appear as you type. Arrows move, Enter opens, Escape clears. */
export function SiteSearch({ articles, categories, search, onOpen, reduce, suggestions }: { articles: HelpArticle[]; categories: HelpCategory[]; search: (query: string, articles: HelpArticle[]) => HelpArticle[]; onOpen: (article: HelpArticle) => void; reduce: boolean; suggestions?: string[] }) {
  const [query, setQuery] = useState("");
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const results = useMemo(() => search(query, articles).slice(0, 6), [search, query, articles]);
  const open = focused && query.trim().length > 0;
  const index = Math.min(active, Math.max(0, results.length - 1));
  const categoryOf = (id: string) => categories.find(item => item.id === id);

  const choose = (article: HelpArticle) => { setQuery(""); setFocused(false); input.current?.blur(); onOpen(article); };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!results.length) return;
      event.preventDefault();
      setActive((index + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
    } else if (event.key === "Enter") {
      if (results[index]) { event.preventDefault(); choose(results[index]); }
    } else if (event.key === "Escape") {
      event.stopPropagation();
      if (query) { event.preventDefault(); setQuery(""); } else input.current?.blur();
    }
  };

  return <div className={styles.siteSearch} data-open={open || undefined} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setFocused(false); }}>
    <SearchField ref={input} label="Search help articles" className={styles.siteInput} value={query} onValueChange={next => { setQuery(next); setActive(0); }}
      role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={open && results[index] ? `${listId}-${results[index].id}` : undefined}
      onFocus={() => setFocused(true)} onKeyDown={onKeyDown} placeholder="Search articles, like invite or SSO" autoComplete="off" spellCheck={false} />
    {suggestions && suggestions.length > 0 && <p className={styles.suggest}>Try {suggestions.map(word => <Button key={word} variant="secondary" size="sm" className={styles.suggestion}
      onClick={() => { setQuery(word); setActive(0); input.current?.focus(); }}>{word}</Button>)}</p>}
    <AnimatePresence>
      {open && <motion.div className={styles.results} initial={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: .985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, transition: reduce ? instant : { duration: motionTokens.duration.exit } }} transition={reduce ? instant : { duration: motionTokens.duration.fast, ease: easeEnter }}>
        <ul id={listId} role="listbox" aria-label="Matching articles">
          {results.map((article, position) => {
            const category = categoryOf(article.categoryId);
            return <li key={article.id} id={`${listId}-${article.id}`} role="option" aria-selected={position === index} className={styles.result} onMouseDown={event => event.preventDefault()} onMouseMove={() => { if (position !== index) setActive(position); }} onClick={() => choose(article)}>
              <span className={styles.resultIcon} aria-hidden="true">{article.brand ? <BrandMark brand={article.brand} /> : <CategoryIcon icon={category?.icon} tone={toneOf(category, categories)} />}</span>
              <span className={styles.resultText}>
                <span className={styles.resultTitle}><Highlight text={article.title} query={query} /></span>
                <span className={styles.resultSnippet}><Highlight text={snippetFor(article, query)} query={query} /></span>
              </span>
              <span className={styles.resultMeta}>{category?.name}</span>
            </li>;
          })}
        </ul>
        {!results.length && <p className={styles.noResults}>No articles match &ldquo;{query.trim()}&rdquo;. Try fewer words.</p>}
        <p className={styles.srOnly} role="status" aria-live="polite">{results.length} {results.length === 1 ? "result" : "results"}</p>
      </motion.div>}
    </AnimatePresence>
  </div>;
}

/* ------------------------------------------------------------------ Article body and reader feedback */

export function ArticleProse({ article, idPrefix, bodyRef }: { article: HelpArticle; idPrefix: string; bodyRef: RefObject<HTMLDivElement | null> }) {
  return <div ref={bodyRef} className={styles.prose}>
    {article.sections.map(section => <section key={section.id} aria-labelledby={section.heading ? `${idPrefix}-${section.id}` : undefined}>
      {section.heading && <h3 id={`${idPrefix}-${section.id}`} data-section={section.id} tabIndex={-1}>{section.heading}</h3>}
      {section.paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
      {section.steps && <ol>{section.steps.map(step => <li key={step}>{step}</li>)}</ol>}
    </section>)}
  </div>;
}

/** "Was this helpful?" for readers. The card follows its content's height on a spring, so swapping states never jumps. */
export function ReaderFeedback({ articleId, reduce, onFeedback }: { articleId: string; reduce: boolean; onFeedback?: (articleId: string, helpful: boolean, comment?: string) => void | Promise<void> }) {
  const [state, setState] = useState<"ask" | "comment" | "thanks">("ask");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const height = useMotionValue<number | "auto">("auto");
  useEffect(() => {
    const node = inner.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    let measured = false;
    const observer = new ResizeObserver(() => {
      const next = node.offsetHeight;
      if (!measured || reduce) { measured = next > 0; height.jump(next || "auto"); return; }
      animate(height, next, motionTokens.spring.smooth);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [height, reduce]);
  const send = async (helpful: boolean, note?: string) => {
    setBusy(true);
    try { await onFeedback?.(articleId, helpful, note); setState("thanks"); } catch { /* keep the question open so the person can retry */ }
    setBusy(false);
  };
  const swap = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0, transition: reduce ? instant : { duration: motionTokens.duration.exit } }, transition: reduce ? instant : { duration: motionTokens.duration.fast } };

  return <motion.section className={styles.feedback} aria-live="polite" style={{ height }}>
    <div ref={inner} className={styles.feedbackInner}><AnimatePresence mode="wait" initial={false}>
      {state === "ask" && <motion.div key="ask" className={styles.feedbackRow} {...swap}>
        <p>Was this article helpful?</p>
        <div className={styles.votes}>
          <Button variant="secondary" size="sm" className={styles.btn} onClick={() => send(true)} loading={busy}><ThumbsUp size={16} strokeWidth={1.75} aria-hidden="true" />Yes</Button>
          <Button variant="secondary" size="sm" className={styles.btn} onClick={() => { setState("comment"); requestAnimationFrame(() => textarea.current?.focus()); }}><ThumbsDown size={16} strokeWidth={1.75} aria-hidden="true" />No</Button>
        </div>
      </motion.div>}
      {state === "comment" && <motion.form key="comment" className={styles.feedbackForm} {...swap} onSubmit={event => { event.preventDefault(); send(false, comment.trim() || undefined); }}>
        <Textarea ref={textarea} label="What was missing?" className={styles.textarea} value={comment} onChange={event => setComment(event.target.value)} rows={3} placeholder="Tell us what you were looking for" />
        <div className={styles.votes}>
          <Button variant="ghost" size="sm" className={styles.btn} onClick={() => setState("ask")}>Back</Button>
          <Button type="submit" variant="primary" size="sm" className={styles.btn} loading={busy}>Send feedback</Button>
        </div>
      </motion.form>}
      {state === "thanks" && <motion.div key="thanks" className={styles.feedbackRow} {...swap}>
        <p className={styles.thanks}><Check size={16} strokeWidth={1.75} aria-hidden="true" />Thanks, your feedback reached the docs team.</p>
      </motion.div>}
    </AnimatePresence></div>
  </motion.section>;
}
