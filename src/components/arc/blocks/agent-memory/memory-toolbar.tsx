"use client";

import { forwardRef, useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { LayoutGroup, motion } from "motion/react";
import { Search, X } from "lucide-react";
import type { MemoryGroup, MemoryGroupId } from "./agent-memory-data";
import { quickGlide } from "./memory-parts";
import styles from "./agent-memory.module.css";

export type MemoryView = "all" | MemoryGroupId;

interface ToolbarProps {
  groups: MemoryGroup[];
  view: MemoryView;
  onViewChange: (view: MemoryView) => void;
  searchOpen: boolean;
  query: string;
  reduced: boolean;
  onOpenSearch: () => void;
  onCloseSearch: () => void;
  onQueryChange: (query: string) => void;
}

/**
 * The filter pills and a search button that widens into a field over them. The active pill's background glides to
 * the new pill on a critically damped spring.
 */
export const MemoryToolbar = forwardRef<HTMLInputElement, ToolbarProps>(function MemoryToolbar(
  { groups, view, onViewChange, searchOpen, query, reduced, onOpenSearch, onCloseSearch, onQueryChange },
  inputRef,
) {
  const id = useId();
  const options: { value: MemoryView; label: string }[] = [{ value: "all", label: "All" }, ...groups.map(group => ({ value: group.id, label: group.label }))];
  const selected = Math.max(0, options.findIndex(option => option.value === view));
  const track = useRef<HTMLDivElement>(null);

  // On narrow cards the pills scroll sideways; an edge fades only while there is more to see past it.
  useLayoutEffect(() => {
    const node = track.current;
    if (!node) return;
    const edges = () => {
      node.toggleAttribute("data-fade-start", node.scrollLeft > 1);
      node.toggleAttribute("data-fade-end", node.scrollWidth - node.clientWidth - node.scrollLeft > 1);
    };
    edges();
    node.addEventListener("scroll", edges, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(edges);
    observer?.observe(node);
    return () => { node.removeEventListener("scroll", edges); observer?.disconnect(); };
  }, []);

  // The selected pill is always scrolled fully into view, with a little room to clear the fade.
  useEffect(() => {
    const node = track.current;
    const pill = node?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!node || !pill || node.scrollWidth <= node.clientWidth) return;
    const room = 20, start = pill.offsetLeft - room, end = pill.offsetLeft + pill.offsetWidth + room - node.clientWidth;
    const left = node.scrollLeft > start ? start : node.scrollLeft < end ? end : node.scrollLeft;
    if (left !== node.scrollLeft) node.scrollTo({ left: Math.max(0, left), behavior: reduced ? "auto" : "smooth" });
  }, [view, reduced]);

  // Arrow keys, Home and End move the filter like a tab list; only the selected pill is a tab stop.
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const last = options.length - 1;
    const target = event.key === "ArrowRight" ? (selected === last ? 0 : selected + 1)
      : event.key === "ArrowLeft" ? (selected === 0 ? last : selected - 1)
        : event.key === "Home" ? 0 : event.key === "End" ? last : -1;
    if (target < 0) return;
    event.preventDefault();
    onViewChange(options[target].value);
    event.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-value="${options[target].value}"]`)?.focus({ preventScroll: true });
  }

  return <div className={styles.toolbar} data-search={searchOpen || undefined}>
    <LayoutGroup id={id}>
      <motion.div ref={track} layoutScroll className={styles.filters} role="group" aria-label="Filter memories" inert={searchOpen || undefined}>
        {options.map((option, index) => <button key={option.value} type="button" className={styles.filter} data-value={option.value}
          aria-pressed={view === option.value} tabIndex={index === selected ? 0 : -1} onClick={() => onViewChange(option.value)} onKeyDown={onKeyDown}>
          {view === option.value ? <motion.span layoutId="filter" className={styles.filterBg} style={{ borderRadius: 999 }} transition={reduced ? { duration: 0 } : quickGlide} aria-hidden="true" /> : null}
          <span className={styles.filterLabel}>{option.label}</span>
        </button>)}
      </motion.div>
    </LayoutGroup>
    <div className={styles.search} data-open={searchOpen || undefined}>
      <button type="button" className={styles.searchToggle} aria-label="Search memories" aria-expanded={searchOpen} tabIndex={searchOpen ? -1 : 0}
        onClick={searchOpen ? () => (inputRef && "current" in inputRef ? inputRef.current?.focus() : undefined) : onOpenSearch}>
        <Search aria-hidden="true" />
      </button>
      <input ref={inputRef} type="search" className={styles.searchInput} placeholder="Search memories" aria-label="Search memories" value={query}
        tabIndex={searchOpen ? 0 : -1} autoComplete="off" spellCheck={false}
        onChange={event => onQueryChange(event.target.value)}
        onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onCloseSearch(); } }}
        onBlur={event => { if (!event.currentTarget.value.trim() && !event.currentTarget.closest(`.${styles.search}`)?.contains(event.relatedTarget as Node | null)) onCloseSearch(); }} />
      <button type="button" className={styles.searchClose} aria-label="Close search" tabIndex={searchOpen ? 0 : -1} onClick={onCloseSearch}>
        <X aria-hidden="true" />
      </button>
    </div>
  </div>;
});
