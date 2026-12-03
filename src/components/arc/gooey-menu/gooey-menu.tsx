"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { Transition } from "motion/react";
import { Plus } from "lucide-react";
import { motionTokens } from "../lib/motion-tokens";
import styles from "./gooey-menu.module.css";

export interface GooeyMenuItem {
  /** Visible label beside the item and its accessible name. */
  label: string;
  /** Icon inside the bubble. */
  icon: ReactNode;
  onSelect?: () => void;
  disabled?: boolean;
}

/**
 * A floating action button whose actions bud off it like drops of liquid. Opening stretches each bubble out of the button
 * and lets it pinch off; closing pulls them back in until they merge. Labels fade in beside the bubbles once they land.
 * Use it for three to five quick create actions on a canvas, a map, or a mobile screen.
 */
export interface GooeyMenuProps {
  items: GooeyMenuItem[];
  /** Controlled open state. */
  open?: boolean;
  /** Initial open state when uncontrolled. */
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Where the bubbles travel. Defaults to "up". */
  direction?: "up" | "down" | "left" | "right";
  /** Which side labels sit on when the bubbles travel up or down. Defaults to "start" (left in left to right text). */
  labelSide?: "start" | "end";
  /** Accessible name of the trigger. Defaults to "Create". */
  label?: string;
  /** Trigger icon. It turns 45 degrees when the menu opens, so a plus becomes a close mark. */
  icon?: ReactNode;
  /** Trigger diameter in px. Defaults to 56. Items are 80% of it. */
  size?: number;
  /** Space between bubbles in px. Defaults to 14. */
  gap?: number;
  className?: string;
  style?: CSSProperties;
}

type Vector = { x: number; y: number };
const DIRECTIONS: Record<NonNullable<GooeyMenuProps["direction"]>, Vector> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

/** motion: gooey effect whose point is the bounce, so OUT and FAST keep their own springs. Out with a little overshoot so the bubble visibly pinches off; back in without it so the merge reads as one pull. */
const OUT: Transition = { type: "spring", visualDuration: .46, bounce: .32 };
const BACK: Transition = { ...motionTokens.spring.smooth };
const FAST: Transition = { type: "spring", visualDuration: .22, bounce: .2 };

const subscribe = () => () => {};
function useReducedFlag() {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}

export function GooeyMenu({ items, open: openProp, defaultOpen = false, onOpenChange, direction = "up", labelSide = "start", label = "Create", icon, size = 56, gap = 14, className, style }: GooeyMenuProps) {
  const reduced = useReducedFlag();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const filterId = `goo-${uid}`, menuId = `menu-${uid}`;
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const open = openProp ?? localOpen;
  const [hovered, setHovered] = useState(-1);
  const [pressed, setPressed] = useState(-2);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const focusFirst = useRef(false);

  const setOpen = useCallback((next: boolean) => {
    if (openProp === undefined) setLocalOpen(next);
    onOpenChange?.(next);
  }, [openProp, onOpenChange]);

  const itemSize = Math.round(size * .8);
  const vector = DIRECTIONS[direction];
  const vertical = direction === "up" || direction === "down";
  const offset = (index: number) => {
    const distance = size / 2 + gap + itemSize / 2 + index * (itemSize + gap);
    return { x: vector.x * distance, y: vector.y * distance };
  };
  const reach = size / 2 + gap + items.length * (itemSize + gap);
  const count = items.length;

  // Keyboard opening lands on the first action; pointer opening leaves focus on the trigger.
  useEffect(() => {
    if (!open || !focusFirst.current) return;
    focusFirst.current = false;
    const first = itemRefs.current.find((node, index) => node && !items[index]?.disabled);
    first?.focus();
  }, [open, items]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, setOpen]);

  const toggle = (event: ReactMouseEvent) => {
    if (!open && event.detail === 0) focusFirst.current = true;
    setOpen(!open);
  };

  const select = (item: GooeyMenuItem) => {
    if (item.disabled) return;
    item.onSelect?.();
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onMenuKey = (event: ReactKeyboardEvent) => {
    const enabled = itemRefs.current.filter((node, index): node is HTMLButtonElement => !!node && !items[index]?.disabled);
    const current = enabled.indexOf(document.activeElement as HTMLButtonElement);
    const outward = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" }[direction];
    const inward = { up: "ArrowDown", down: "ArrowUp", left: "ArrowRight", right: "ArrowLeft" }[direction];
    const move = (next: number) => { event.preventDefault(); enabled[(next + enabled.length) % enabled.length]?.focus(); };
    if (event.key === outward || (vertical ? event.key === "ArrowRight" : event.key === "ArrowDown")) move(current + 1);
    else if (event.key === inward || (vertical ? event.key === "ArrowLeft" : event.key === "ArrowUp")) move(current - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(enabled.length - 1);
    else if (event.key === "Escape") { event.preventDefault(); setOpen(false); triggerRef.current?.focus(); }
    else if (event.key === "Tab") setOpen(false);
  };

  const transitionFor = (index: number): Transition => {
    // Reduced motion: no travel. Bubbles fade in at their spot, and on close they fade out before snapping home.
    if (reduced) return { duration: 0, delay: open ? 0 : motionTokens.duration.fast };
    return open ? { ...OUT, delay: index * .04 } : { ...BACK, delay: (count - 1 - index) * .025 };
  };

  const blobScale = (index: number) => {
    if (!open) return .7;
    if (pressed === index) return .9;
    return hovered === index ? 1.12 : 1;
  };

  const vars = { "--goo-size": `${size}px`, "--goo-item": `${itemSize}px`, "--goo-reach": `${reach}px`, ...style } as CSSProperties;
  const labelAt = labelSide === "end" ? "end" : "start";

  return <div ref={rootRef} className={[styles.root, className].filter(Boolean).join(" ")} style={vars} data-direction={direction} data-open={open || undefined} data-reduced={reduced || undefined}>
    <svg className={styles.defs} aria-hidden="true" focusable="false">
      <filter id={filterId} colorInterpolationFilters="sRGB">
        <feGaussianBlur in="SourceGraphic" stdDeviation={size / 7} result="blur" />
        <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" result="goo" />
        <feComposite in="SourceGraphic" in2="goo" operator="atop" result="shape" />
        <feDropShadow in="shape" dx="0" dy={size / 9} stdDeviation={size / 7} floodColor="#000" floodOpacity=".16" />
      </filter>
    </svg>

    {/* The liquid: plain circles merged by the filter. Icons and labels live in a crisp layer above it. */}
    <div className={styles.goo} style={reduced ? undefined : { filter: `url(#${filterId})` }} aria-hidden="true">
      {items.map((item, index) => <motion.span key={item.label} className={styles.blob} data-item=""
        initial={false}
        animate={{ ...(open ? offset(index) : { x: 0, y: 0 }), scale: reduced ? 1 : blobScale(index), opacity: reduced && !open ? 0 : 1 }}
        transition={reduced ? { default: transitionFor(index), opacity: { duration: motionTokens.duration.fast } } : hovered === index || pressed === index ? FAST : transitionFor(index)} />)}
      <motion.span className={styles.blob} initial={false} animate={{ scale: pressed === -1 && !reduced ? .92 : 1 }} transition={FAST} />
    </div>

    <div id={menuId} role="menu" aria-label={label} aria-orientation={vertical ? "vertical" : "horizontal"} className={styles.menu} inert={!open || undefined} onKeyDown={onMenuKey}>
      {items.map((item, index) => {
        const at = offset(index);
        return <motion.button key={item.label} ref={node => { itemRefs.current[index] = node; }} type="button" role="menuitem" tabIndex={-1}
          className={styles.item} disabled={item.disabled} aria-disabled={item.disabled || undefined}
          initial={false}
          animate={{ ...(open ? at : { x: 0, y: 0 }), opacity: open ? 1 : 0, scale: open ? 1 : .7 }}
          transition={{ default: transitionFor(index), opacity: { duration: reduced ? motionTokens.duration.fast : open ? motionTokens.duration.exit : .1, delay: open && !reduced ? index * .04 + .14 : 0 } }}
          onPointerEnter={() => setHovered(index)} onPointerLeave={() => { setHovered(-1); setPressed(-2); }}
          onPointerDown={() => setPressed(index)} onPointerUp={() => setPressed(-2)} onPointerCancel={() => setPressed(-2)}
          onFocus={() => setHovered(index)} onBlur={() => setHovered(-1)}
          onClick={() => select(item)}>
          <span className={styles.icon} aria-hidden="true">{item.icon}</span>
          <motion.span className={styles.label} data-side={vertical ? labelAt : "above"}
            initial={false}
            animate={{ opacity: open && (vertical || hovered === index) ? 1 : 0, x: reduced || !vertical || open ? 0 : labelAt === "start" ? 6 : -6 }}
            transition={{ duration: open ? motionTokens.duration.standard : .08, delay: open && vertical && !reduced ? .16 + index * .04 : 0, ease: motionTokens.ease.enter }}>
            {item.label}
          </motion.span>
        </motion.button>;
      })}
    </div>

    <button ref={triggerRef} type="button" className={styles.trigger} aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={menuId}
      onClick={toggle} onPointerDown={() => setPressed(-1)} onPointerUp={() => setPressed(-2)} onPointerLeave={() => setPressed(-2)} onPointerCancel={() => setPressed(-2)}
      onKeyDown={event => { if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); } if ((event.key === "ArrowUp" || event.key === "ArrowDown") && !open) { event.preventDefault(); focusFirst.current = true; setOpen(true); } }}>
      <motion.span className={styles.triggerIcon} aria-hidden="true" initial={false} animate={{ rotate: open ? 45 : 0, scale: pressed === -1 && !reduced ? .92 : 1 }} transition={reduced ? { duration: 0 } : { type: "spring", visualDuration: .34, bounce: .25 }}>
        {icon ?? <Plus size={22} strokeWidth={1.75} />}
      </motion.span>
    </button>
  </div>;
}
