"use client";

import { useEffect, useRef } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactElement, ReactNode, RefObject } from "react";
import type { Transition } from "motion/react";
import { Avatar } from "../../avatar/avatar";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover/popover";
import styles from "./support-conversation.module.css";

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
export const instant: Transition = { duration: 0 };

/** Marks a scroller's cut edges with data-fade-top and data-fade-bottom, so CSS can fade them, without re-rendering. */
export function useEdgeFade<T extends HTMLElement>(ref: RefObject<T | null>, key?: unknown) {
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
  }, [ref, key]);
}

/** A person: Arc's Avatar at any pixel size. Hidden from assistive technology, since the name is always written beside it. */
export function Face({ name, src, size = 28, status, className }: { name: string; src: string; size?: number; status?: "online" | "offline"; className?: string }) {
  return <Avatar name={name} src={src} size={size > 36 ? "lg" : size > 28 ? "md" : "sm"} status={status} className={cx(styles.face, className)} style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * .36)) }} aria-hidden="true" />;
}

/* Brand marks from Simple Icons (CC0), drawn in currentColor. */
export function GoogleMark({ size = 14 }: { size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true" className={styles.brand}><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" /></svg>;
}
export function StripeMark({ size = 14 }: { size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true" className={styles.brand}><path d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z" /></svg>;
}

/**
 * Keyboard for a menu inside Arc's Popover: arrow keys, Home and End walk the items (from a search field too), Enter in
 * the field picks the first match. Escape and outside presses are Radix's, which also return focus to the trigger.
 */
export function menuKeys(event: ReactKeyboardEvent<HTMLElement>) {
  const root = event.currentTarget;
  if (event.key === "Tab") { event.preventDefault(); return; }
  const items = [...root.querySelectorAll<HTMLElement>("[role^=menuitem]:not(:disabled)")];
  if (!items.length) return;
  const active = document.activeElement as HTMLElement | null;
  const index = items.indexOf(active as HTMLElement);
  const field = root.querySelector<HTMLElement>("input");
  const fromField = Boolean(active?.matches("input"));
  let next: HTMLElement | null | undefined;
  if (event.key === "ArrowDown") next = fromField ? items[0] : items[(index + 1) % items.length];
  else if (event.key === "ArrowUp") next = fromField ? items.at(-1) : index <= 0 && field ? field : items[(index - 1 + items.length) % items.length];
  else if (!fromField && event.key === "Home") next = items[0];
  else if (!fromField && event.key === "End") next = items.at(-1);
  else if (fromField && event.key === "Enter") { event.preventDefault(); items[0].click(); return; }
  if (next) { event.preventDefault(); next.focus({ preventScroll: true }); }
}

/** Where focus lands when a menu opens: its search field, the checked item, or the first item. */
export function focusMenu(root: HTMLElement | null) {
  const target = root?.querySelector<HTMLElement>("input") ?? root?.querySelector<HTMLElement>("[aria-checked=true]") ?? root?.querySelector<HTMLElement>("[role^=menuitem]");
  target?.focus({ preventScroll: true });
}

/** The screenshot Sofia shared: a week in the front desk calendar where every appointment appears twice. */
export function CalendarShot({ large = false }: { large?: boolean }) {
  const days = ["Mon 9", "Tue 10", "Wed 11", "Thu 12", "Fri 13"];
  const events: { day: number; start: number; length: number; tone: "a" | "b" | "c" }[] = [
    { day: 0, start: 0, length: 2, tone: "a" }, { day: 0, start: 3, length: 1, tone: "b" },
    { day: 1, start: 1, length: 2, tone: "c" }, { day: 1, start: 4, length: 1, tone: "a" },
    { day: 2, start: 0, length: 1, tone: "b" }, { day: 2, start: 2, length: 2, tone: "a" },
    { day: 3, start: 1, length: 1, tone: "a" }, { day: 3, start: 3, length: 2, tone: "c" },
    { day: 4, start: 0, length: 2, tone: "c" }, { day: 4, start: 3, length: 1, tone: "b" },
  ];
  const left = 34, top = 30, col = 56, row = 30;
  return <svg viewBox="0 0 320 190" className={cx(styles.shot, large && styles.shotLarge)} role="img" aria-label="Calendar week 46 where each appointment appears twice, the copy one hour later">
    <rect x="0" y="0" width="320" height="190" className={styles.shotBg} />
    <rect x="0" y="0" width="320" height="22" className={styles.shotBar} />
    <circle cx="10" cy="11" r="3" className={styles.shotDot} /><circle cx="20" cy="11" r="3" className={styles.shotDot} /><circle cx="30" cy="11" r="3" className={styles.shotDot} />
    {days.map((day, index) => <text key={day} x={left + index * col + 4} y={top - 1} className={styles.shotDay}>{day}</text>)}
    {[0, 1, 2, 3, 4, 5].map(index => <g key={index}>
      <line x1={left} x2={316} y1={top + 4 + index * row} y2={top + 4 + index * row} className={styles.shotLine} />
      {index < 5 && <text x={6} y={top + 12 + index * row} className={styles.shotHour}>{9 + index}:00</text>}
    </g>)}
    {events.map((event, index) => {
      const x = left + event.day * col + 2, y = top + 6 + event.start * row, w = col - 6, h = event.length * row - 4;
      const copyY = y + row, copyH = Math.min(h, 186 - copyY);
      const tone = styles[`shotEvent${event.tone.toUpperCase()}`];
      return <g key={index}>
        <rect x={x} y={y} width={w} height={h} rx="3" className={tone} />
        {copyH > 8 && <rect x={x + 6} y={copyY} width={w - 6} height={copyH} rx="3" className={cx(tone, styles.shotCopy)} />}
      </g>;
    })}
  </svg>;
}

/**
 * A menu in Arc's Popover. Focus moves into it on open (or stays put with `passive`, for the "/" saved replies that open
 * while you type), arrow keys walk it, and Radix closes it on Escape or an outside press and returns focus to the trigger.
 */
export function MenuPanel({ open, onOpenChange, trigger, label, side = "bottom", align = "end", passive = false, onCloseAutoFocus, panelRef, className, children }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactElement;
  label: string;
  side?: "top" | "bottom";
  align?: "start" | "end";
  passive?: boolean;
  onCloseAutoFocus?: (event: Event) => void;
  panelRef?: RefObject<HTMLDivElement | null>;
  className?: string;
  children: ReactNode;
}) {
  const local = useRef<HTMLDivElement>(null);
  const ref = panelRef ?? local;
  return <Popover open={open} onOpenChange={onOpenChange}>
    <PopoverTrigger asChild>{trigger}</PopoverTrigger>
    <PopoverContent ref={ref} role="menu" aria-label={label} side={side} align={align} className={cx(styles.menu, className)} onKeyDown={menuKeys}
      onOpenAutoFocus={event => { event.preventDefault(); if (!passive) focusMenu(ref.current); }} onCloseAutoFocus={onCloseAutoFocus}>
      {children}
    </PopoverContent>
  </Popover>;
}
