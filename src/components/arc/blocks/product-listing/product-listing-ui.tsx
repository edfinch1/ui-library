"use client";

import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import Image from "next/image";
import type { Transition } from "motion/react";
import { Archive, CircleCheck, Globe, CircleDashed, ImageOff, Minus, Package, PackageMinus, PackageX, Plus } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import type { ListingChannel, ListingStatus } from "./product-listing-data";
import type { Product } from "./product-listing-model";
import { stockState, stockTotal } from "./product-listing-model";
import styles from "./product-listing.module.css";

export const cx = (...names: (string | false | undefined | null)[]) => names.filter(Boolean).join(" ");
export const instant: Transition = { duration: 0 };
export const enter = [...motionTokens.ease.enter] as [number, number, number, number];
export const standard = [...motionTokens.ease.standard] as [number, number, number, number];

/* ------------------------------------------------------------------------------------------------
 * Counts: Arc's AnimatedCounter set in the surrounding text instead of its display size.
 * ---------------------------------------------------------------------------------------------- */

export function Count({ value, prefix, className }: { value: number; prefix?: string; className?: string }) {
  return <span className={cx(styles.count, className)}><AnimatedCounter value={value} prefix={prefix} /></span>;
}

/* ------------------------------------------------------------------------------------------------
 * Edge fades: marks a scroller's cut edges with data attributes, without re-rendering.
 * ---------------------------------------------------------------------------------------------- */

export function useEdgeFade<T extends HTMLElement>(axis: "y" | "x" = "y") {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      if (axis === "y") {
        element.toggleAttribute("data-fade-start", element.scrollTop > 1);
        element.toggleAttribute("data-fade-end", element.scrollTop + element.clientHeight < element.scrollHeight - 1);
      } else {
        element.toggleAttribute("data-fade-start", element.scrollLeft > 1);
        element.toggleAttribute("data-fade-end", element.scrollLeft + element.clientWidth < element.scrollWidth - 1);
      }
    };
    update();
    element.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    const mutations = new MutationObserver(update);
    mutations.observe(element, { childList: true, subtree: true });
    return () => { element.removeEventListener("scroll", update); observer.disconnect(); mutations.disconnect(); };
  }, [axis]);
  return ref;
}

/* ------------------------------------------------------------------------------------------------
 * Small controls
 * ---------------------------------------------------------------------------------------------- */

export function Stepper({ value, label, onChange, min = 0 }: { value: number; label: string; onChange: (next: number) => void; min?: number }) {
  return <span className={styles.stepper} role="group" aria-label={label}>
    <button type="button" className={styles.stepperButton} aria-label={`Remove one from ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}><Minus size={13} strokeWidth={2} aria-hidden="true" /></button>
    <span className={styles.stepperValue} aria-live="polite"><Count value={value} /></span>
    <button type="button" className={styles.stepperButton} aria-label={`Add one to ${label}`} onClick={() => onChange(value + 1)}><Plus size={13} strokeWidth={2} aria-hidden="true" /></button>
  </span>;
}

/* ------------------------------------------------------------------------------------------------
 * Stock and status: a meaningful icon plus words, never a coloured dot.
 * ---------------------------------------------------------------------------------------------- */

export const statusNames: Record<ListingStatus, string> = { active: "Active", draft: "Draft", archived: "Archived" };
const stockIcons = { ok: Package, low: PackageMinus, out: PackageX };
const statusIcons = { active: CircleCheck, draft: CircleDashed, archived: Archive };

export function StockText({ product, long }: { product: Product; long?: boolean }) {
  const total = stockTotal(product);
  const state = stockState(product);
  const Icon = stockIcons[state];
  return <span className={styles.stockLabel} data-state={state}>
    <Icon size={14} strokeWidth={1.75} className={styles.stockIcon} aria-hidden="true" />
    {state === "out" ? "Out of stock" : state === "low" ? `${long ? "Low, " : ""}${total} left` : `${total} in stock`}
  </span>;
}

export function StatusText({ status }: { status: ListingStatus }) {
  const Icon = statusIcons[status];
  return <span className={styles.status} data-status={status}><Icon size={14} strokeWidth={1.75} className={styles.statusIcon} aria-hidden="true" />{statusNames[status]}</span>;
}

/* ------------------------------------------------------------------------------------------------
 * Product photo with a calm placeholder for products that have none yet.
 * ---------------------------------------------------------------------------------------------- */

export function Photo({ src, alt, sizes, className }: { src: string; alt: string; sizes: string; className?: string }) {
  if (!src) return <span className={cx(styles.photoEmpty, className)} role="img" aria-label="No photo yet"><ImageOff size={18} strokeWidth={1.75} aria-hidden="true" /></span>;
  return <Image className={cx(styles.photo, className)} src={src} alt={alt} fill sizes={sizes} />;
}

/* ------------------------------------------------------------------------------------------------
 * Channel marks. Instagram, TikTok and Amazon are Simple Icons paths (CC0), drawn in currentColor.
 * They are sample content, not an endorsement. The online store uses a globe.
 * ---------------------------------------------------------------------------------------------- */

type IconProps = { size?: number | string; strokeWidth?: number | string; className?: string };

/** The online store: lucide's globe at the shared 1.75 stroke. */
export function StoreMark({ size = 16, className }: IconProps) {
  return <Globe size={size} strokeWidth={1.75} className={className} aria-hidden="true" />;
}

export function InstagramMark({ size = 16, className }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077" />
  </svg>;
}

export function TikTokMark({ size = 16, className }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12.53.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
  </svg>;
}

export function AmazonMark({ size = 16, className }: IconProps) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M.045 18.02c.072-.116.187-.124.348-.022 3.636 2.11 7.594 3.166 11.87 3.166 2.852 0 5.668-.533 8.447-1.595l.315-.14c.138-.06.234-.1.293-.13.226-.088.39-.046.525.13.12.174.09.336-.12.48-.256.19-.6.41-1.006.654-1.244.743-2.64 1.316-4.185 1.726a17.617 17.617 0 0 1-10.951-.577 17.88 17.88 0 0 1-5.43-3.35c-.1-.074-.151-.15-.151-.22 0-.047.021-.09.051-.13zm6.565-6.218c0-1.005.247-1.863.743-2.577.495-.71 1.17-1.25 2.04-1.615.796-.335 1.756-.575 2.912-.72.39-.046 1.033-.103 1.92-.174v-.37c0-.93-.105-1.558-.3-1.875-.302-.43-.78-.65-1.44-.65h-.182c-.48.046-.896.196-1.246.46-.35.27-.575.63-.675 1.096-.06.3-.206.465-.435.51l-2.52-.315c-.248-.06-.372-.18-.372-.39 0-.046.007-.09.022-.15.247-1.29.855-2.25 1.82-2.88.976-.616 2.1-.975 3.39-1.05h.54c1.65 0 2.957.434 3.888 1.29.135.15.27.3.405.48.12.165.224.314.283.45.075.134.15.33.195.57.06.254.105.42.135.51.03.104.062.3.076.615.01.313.02.493.02.553v5.28c0 .376.06.72.165 1.036.105.313.21.54.315.674l.51.674c.09.136.136.256.136.36 0 .12-.06.226-.18.314-1.2 1.05-1.86 1.62-1.963 1.71-.165.135-.375.15-.63.045a6.062 6.062 0 0 1-.526-.496l-.31-.347a9.391 9.391 0 0 1-.317-.42l-.3-.435c-.81.886-1.603 1.44-2.4 1.665-.494.15-1.093.227-1.83.227-1.11 0-2.04-.343-2.76-1.034-.72-.69-1.08-1.665-1.08-2.94l-.05-.076zm3.753-.438c0 .566.14 1.02.425 1.364.285.34.675.512 1.155.512.045 0 .106-.007.195-.02.09-.016.134-.023.166-.023.614-.16 1.08-.553 1.424-1.178.165-.28.285-.58.36-.91.09-.32.12-.59.135-.8.015-.195.015-.54.015-1.005v-.54c-.84 0-1.484.06-1.92.18-1.275.36-1.92 1.17-1.92 2.43l-.035-.02zm9.162 7.027c.03-.06.075-.11.132-.17.362-.243.714-.41 1.05-.5a8.094 8.094 0 0 1 1.612-.24c.14-.012.28 0 .41.03.65.06 1.05.168 1.172.33.063.09.099.228.099.39v.15c0 .51-.149 1.11-.424 1.8-.278.69-.664 1.248-1.156 1.68-.073.06-.14.09-.197.09-.03 0-.06 0-.09-.012-.09-.044-.107-.12-.064-.24.54-1.26.806-2.143.806-2.64 0-.15-.03-.27-.087-.344-.145-.166-.55-.257-1.224-.257-.243 0-.533.016-.87.046-.363.045-.7.09-1 .135-.09 0-.148-.014-.18-.044-.03-.03-.036-.047-.02-.077 0-.017.006-.03.02-.063v-.06z" />
  </svg>;
}

export const channelMarks: Record<ListingChannel, (props: IconProps) => ReactNode> = { online: StoreMark, instagram: InstagramMark, tiktok: TikTokMark, amazon: AmazonMark };
