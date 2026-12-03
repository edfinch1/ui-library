import type { DetailChannelId, DetailInsights, DetailLocation, DetailProduct, DetailStatus } from "./product-detail-data";

/** Plain state and helpers for the product detail screen, kept apart from the views. */

export type DetailView = "overview" | "inventory" | "analytics" | "storefront";

export interface DetailVariant {
  /** `${finishId}:${sizeId}` */
  key: string;
  finishId: string;
  sizeId: string;
  price: number;
  /** Previous price shown struck through on the storefront. */
  compareAt: number | null;
  cost: number;
  sku: string;
  barcode: string;
  /** Count units and mark the variant sold out at zero. */
  track: boolean;
  /** Keep selling when no units are left. */
  oversell: boolean;
}

export interface DetailDraft {
  name: string;
  summary: string;
  status: DetailStatus;
  tags: string[];
  channels: DetailChannelId[];
  images: { src: string; alt: string }[];
  variants: Record<string, DetailVariant>;
}

export type DetailStock = Record<string, Record<string, number>>;

export const DEFAULT_LOCATIONS: DetailLocation[] = [{ id: "main", name: "Main warehouse" }];

export const keyOf = (finishId: string, sizeId: string) => `${finishId}:${sizeId}`;

export function variantKeys(product: DetailProduct) {
  return product.finishes.flatMap(finish => product.sizes.map(size => keyOf(finish.id, size.id)));
}

const code = (value: string, length: number) => value.replace(/[^a-z0-9]/gi, "").slice(0, length).toUpperCase();

export function initialDraft(product: DetailProduct, insights: DetailInsights): DetailDraft {
  const prefix = insights.sku ?? code(product.id, 8);
  const variants: Record<string, DetailVariant> = {};
  let barcode = 5601234500120;
  for (const finish of product.finishes) for (const size of product.sizes) {
    const key = keyOf(finish.id, size.id);
    variants[key] = {
      key, finishId: finish.id, sizeId: size.id, price: size.price, compareAt: null,
      cost: insights.cost?.[size.id] ?? Math.round(size.price * 0.36),
      sku: `${prefix}-${code(finish.id, 2)}-${code(size.id, 1)}`,
      barcode: String(barcode += 7),
      track: true, oversell: false,
    };
  }
  const seen = new Set<string>();
  /* The first photo of each finish leads, then the rest, up to six. */
  const ordered = [...product.finishes.map(finish => finish.images[0]), ...product.finishes.flatMap(finish => finish.images.slice(1))].filter(Boolean);
  const images = ordered.filter(image => !seen.has(image.src) && Boolean(seen.add(image.src))).slice(0, 6);
  return {
    name: product.name, summary: product.summary, status: insights.status ?? "active",
    tags: insights.tags ?? [], channels: insights.channels ?? ["online"], images, variants,
  };
}

export function initialStock(product: DetailProduct, insights: DetailInsights, locations: DetailLocation[]): DetailStock {
  const stock: DetailStock = {};
  for (const finish of product.finishes) for (const size of product.sizes) {
    const key = keyOf(finish.id, size.id);
    const given = insights.stock?.[key];
    const out = size.soldOutIn?.includes(finish.id);
    stock[key] = Object.fromEntries(locations.map((location, index) => [location.id, given?.[location.id] ?? (out ? 0 : index === 0 ? 12 : 6)]));
  }
  return stock;
}

export const onHand = (stock: DetailStock, key: string) => Object.values(stock[key] ?? {}).reduce((sum, value) => sum + value, 0);

export type StockLevel = "in" | "low" | "out";
export const LOW_AT = 5;
export function levelOf(available: number, variant: DetailVariant): StockLevel {
  if (!variant.track) return "in";
  if (available <= 0) return variant.oversell ? "low" : "out";
  return available <= LOW_AT ? "low" : "in";
}
export const levelLabel = (level: StockLevel, variant: DetailVariant, available: number) =>
  !variant.track ? "Not tracked" : level === "out" ? "Sold out" : available <= 0 ? "Backorder" : level === "low" ? `Low, ${available} left` : "In stock";

/** Dates for daily series: index 0 is `length - 1` days before lastDay. */
export function dayLabel(lastDay: string, length: number, index: number, locale: string, withWeekday = false) {
  const [y, m, d] = lastDay.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d - (length - 1 - index)));
  return date.toLocaleDateString(locale, { month: "short", day: "numeric", timeZone: "UTC", ...(withWeekday ? { weekday: "short" } : {}) });
}

export const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export function typing(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return Boolean(element && (element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName)));
}

export const cx = (...names: (string | false | undefined | null)[]) => names.filter(Boolean).join(" ");

/** Counts the fields that differ between two drafts, for the save button. */
export function changeCount(a: DetailDraft, b: DetailDraft) {
  let count = 0;
  if (a.name !== b.name) count += 1;
  if (a.summary !== b.summary) count += 1;
  if (a.status !== b.status) count += 1;
  if (a.tags.join("|") !== b.tags.join("|")) count += 1;
  if ([...a.channels].sort().join("|") !== [...b.channels].sort().join("|")) count += 1;
  if (a.images.map(image => image.src).join("|") !== b.images.map(image => image.src).join("|")) count += 1;
  for (const key of Object.keys(a.variants)) {
    const x = a.variants[key];
    const y = b.variants[key];
    if (!y) { count += 1; continue; }
    if (x.price !== y.price || x.compareAt !== y.compareAt || x.cost !== y.cost || x.sku !== y.sku || x.barcode !== y.barcode || x.track !== y.track || x.oversell !== y.oversell) count += 1;
  }
  return count;
}
