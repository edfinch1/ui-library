"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, BadgePercent, ChartColumn, Check, Eye, History, House, Link, Package, ReceiptText, RotateCcw, Users, Warehouse } from "lucide-react";
import { ScreenShell, ScreenShellButton, ScreenShellMark, useScreenShell } from "../../screen-shell/screen-shell";
import type { ScreenShellContextValue, ScreenShellNavItem, ScreenShellSection } from "../../screen-shell/screen-shell";
import { Tabs, TabsList, TabsTrigger } from "../../tabs/tabs";
import SegmentedControl from "../../segmented-control/segmented-control";
import { motionTokens } from "../../lib/motion-tokens";
import { avatar } from "../../lib/media";
import { sampleInsights, sampleProduct, sampleRecent, viewer } from "./product-detail-data";
import type { DetailActivity, DetailImage, DetailInsights, DetailProduct, DetailRecentProduct, DetailStatus } from "./product-detail-data";
import { DEFAULT_LOCATIONS, changeCount, cx, initialDraft, initialStock, keyOf, levelOf, onHand as onHandOf, typing, variantKeys } from "./product-detail-model";
import type { DetailDraft, DetailStock, DetailVariant, DetailView } from "./product-detail-model";
import type { DetailCtx } from "./product-detail-context";
import { OverviewView } from "./product-detail-overview";
import { AnalyticsView, InventoryView, VariantPanel } from "./product-detail-views";
import { Storefront } from "./product-detail-storefront";
import type { DetailSelection } from "./product-detail-storefront";
import { channelMeta } from "./product-detail-parts";
import styles from "./product-detail.module.css";

/**
 * A product detail screen inside a store admin: the product's photos (drag to reorder), title, status, description and tags;
 * a variants list with stock and sales that opens each variant in a side panel for price, cost, stock per location and
 * identifiers; inventory by location with an incoming transfer and a change history; sales analytics with a daily chart,
 * traffic sources and a funnel; and a storefront preview of the unsaved draft where add to bag works. Composed inside the
 * Arc screen shell. Content edits wait for Save; stock changes apply right away and are logged.
 */

export type { DetailRecentProduct } from "./product-detail-data";
export type { DetailActivity, DetailChannelId, DetailFinish, DetailImage, DetailInsights, DetailLocation, DetailOrder, DetailProduct, DetailSection, DetailSize, DetailSource, DetailStatus, DetailTransfer } from "./product-detail-data";
export type { DetailDraft, DetailVariant, DetailView } from "./product-detail-model";
export type { DetailSelection } from "./product-detail-storefront";

export interface ProductDetailProps {
  product?: DetailProduct;
  /** Admin data: stock per location, sales, traffic, orders and history. Defaults to the sample store. */
  insights?: DetailInsights;
  /** Finish selected first, in the variant panel and the storefront preview. */
  defaultFinish?: string;
  defaultSize?: string;
  /** The tab shown first. Default "overview". */
  defaultView?: DetailView;
  /** Storefront preview: adds the selection to the bag. Return a promise to show a pending state; reject it to show an error. */
  onAddToCart?: (selection: DetailSelection) => void | Promise<void>;
  /** Storefront preview: someone asked to hear about a sold out combination. */
  onNotify?: (selection: Omit<DetailSelection, "quantity">) => void;
  onWishlistChange?: (saved: boolean) => void;
  /** Storefront preview: items already in the bag. */
  defaultCartCount?: number;
  maxQuantity?: number;
  /** Saves the draft. Return a promise to show Saving until it settles; a rejection keeps the changes and says so. */
  onSave?: (draft: DetailDraft) => void | Promise<void>;
  /** Called after every stock change with the variant key, location id and new units on hand. */
  onStockChange?: (variant: string, location: string, units: number) => void;
  storeName?: string;
  /** Other products in the sidebar's recently edited list. The product on screen joins the top of it. */
  recentProducts?: DetailRecentProduct[];
  currency?: string;
  locale?: string;
  className?: string;
}

type SaveState = "idle" | "saving" | "saved" | "error";
const tabs: { id: DetailView; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "inventory", label: "Inventory" },
  { id: "analytics", label: "Analytics" },
  { id: "storefront", label: "Storefront" },
];
const OTHER: Record<string, { label: string; text: string }> = {
  home: { label: "Home", text: "Today's sales, orders to fulfil and tasks for the store." },
  orders: { label: "Orders", text: "14 orders are waiting to be fulfilled." },
  products: { label: "Products", text: "All 14 products in the catalog." },
  inventory: { label: "Inventory", text: "Stock for every product across both locations." },
  customers: { label: "Customers", text: "1,286 customers, 312 of them repeat buyers." },
  discounts: { label: "Discounts", text: "WINTER15 runs until Dec 1." },
  analytics: { label: "Analytics", text: "Store wide sales, traffic and conversion." },
};
const nowLabel = () => {
  const date = new Date();
  return `Nov 12, ${date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase()}`;
};

/** Hands the shell's API to the page without re-rendering it. */
function ShellBridge({ apiRef }: { apiRef: { current: ScreenShellContextValue | null } }) {
  const shell = useScreenShell();
  useEffect(() => { apiRef.current = shell; }, [apiRef, shell]);
  return null;
}

/** The header's section switch on Arc's Tabs. The page below is the panel, so the triggers only carry the choice. */
function SectionTabs({ value, onChange }: { value: DetailView; onChange: (view: DetailView) => void }) {
  return <div className={styles.tabs}>
    <Tabs value={value} onValueChange={next => onChange(next as DetailView)}>
      <TabsList aria-label="Product sections">
        {tabs.map(tab => <TabsTrigger key={tab.id} value={tab.id}>{tab.label}</TabsTrigger>)}
      </TabsList>
    </Tabs>
  </div>;
}

/** Where a product's stock stands, as coloured words: no dots, the number or the state carries it. */
function recentMeta(item: { status: DetailStatus; available?: number }) {
  if (item.status === "draft") return { text: "Draft", tone: "muted" };
  if (item.status === "archived") return { text: "Archived", tone: "muted" };
  if (item.available == null) return { text: "", tone: "muted" };
  if (item.available <= 0) return { text: "Sold out", tone: "out" };
  if (item.available <= 5) return { text: `${item.available} left`, tone: "low" };
  return { text: String(item.available), tone: "in" };
}

/** The sidebar's recently edited products: a photo, the name and where stock stands. The open product keeps a calm full-row fill. */
function RecentProducts({ items, activeId, onOpen }: { items: { id: string; name: string; image?: DetailImage; status: DetailStatus; available?: number }[]; activeId: string | null; onOpen: (id: string) => void }) {
  return <ul className={styles.recent}>
    {items.map(item => {
      const meta = recentMeta(item);
      return <li key={item.id}>
        <button type="button" className={styles.recentItem} aria-current={item.id === activeId ? "page" : undefined} onClick={() => onOpen(item.id)}>
          <span className={styles.recentThumb} aria-hidden="true">{item.image ? <Image src={item.image.src} alt="" fill sizes="48px" draggable={false} /> : null}</span>
          <span className={styles.recentName}>{item.name}</span>
          {meta.text ? <span className={styles.recentMeta} data-tone={meta.tone}>{meta.text}</span> : null}
        </button>
      </li>;
    })}
  </ul>;
}

export function ProductDetail({
  product = sampleProduct,
  insights = sampleInsights,
  defaultFinish,
  defaultSize,
  defaultView = "overview",
  onAddToCart,
  onNotify,
  onWishlistChange,
  defaultCartCount = 0,
  maxQuantity = 9,
  onSave,
  onStockChange,
  storeName = "Fernhill",
  recentProducts = sampleRecent,
  currency = "USD",
  locale = "en-US",
  className,
}: ProductDetailProps) {
  const reduce = useReducedMotion() ?? false;
  const money = useMemo(() => new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }), [locale, currency]);
  const symbol = useMemo(() => money.formatToParts(0).find(part => part.type === "currency")?.value ?? "$", [money]);
  const locations = insights.locations?.length ? insights.locations : DEFAULT_LOCATIONS;
  const keys = useMemo(() => variantKeys(product), [product]);
  const firstKey = keyOf(defaultFinish ?? product.finishes[0]?.id ?? "", defaultSize ?? product.sizes[0]?.id ?? "");

  const [view, setView] = useState<DetailView>(defaultView);
  const [navId, setNavId] = useState("products");
  const [saved, setSaved] = useState<DetailDraft>(() => initialDraft(product, insights));
  const [draft, setDraft] = useState<DetailDraft>(saved);
  const [stock, setStock] = useState<DetailStock>(() => initialStock(product, insights, locations));
  const [activity, setActivity] = useState<DetailActivity[]>(insights.activity ?? []);
  const [selected, setSelected] = useState(keys.includes(firstKey) ? firstKey : keys[0]);
  const [showCost, setShowCost] = useState(true);
  const [received, setReceived] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [updated, setUpdated] = useState(insights.updated ?? "today");
  const shell = useRef<ScreenShellContextValue | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const lastAdjust = useRef<{ cell: string; id: string; from: number } | null>(null);

  const changes = changeCount(draft, saved);
  const dirty = changes > 0;

  const notify = (text: string) => setToast({ id: Date.now(), text });
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (saveState !== "saved" && saveState !== "error") return;
    const timer = window.setTimeout(() => setSaveState("idle"), 1600);
    return () => window.clearTimeout(timer);
  }, [saveState]);

  /* A variant's photo: the first of its finish's photos in the editor's order. */
  const variantImage = (key: string) => {
    const own = product.finishes.find(item => item.id === key.split(":")[0])?.images ?? [];
    const lead = own[0] && draft.images.find(image => image.src === own[0].src);
    return lead ?? draft.images.find(image => own.some(item => item.src === image.src)) ?? own[0] ?? draft.images[0];
  };
  const variantName = (key: string) => {
    const [finishId, sizeId] = key.split(":");
    const finish = product.finishes.find(item => item.id === finishId)?.name ?? finishId;
    const size = product.sizes.find(item => item.id === sizeId)?.name ?? sizeId;
    return `${finish}, ${size}`;
  };
  const committed = (key: string) => insights.committed?.[key] ?? 0;
  const onHand = (key: string) => onHandOf(stock, key);
  const available = (key: string) => onHandOf(stock, key) - (insights.committed?.[key] ?? 0);

  const select = (key: string, options?: { open?: boolean }) => {
    setSelected(key);
    if (options?.open && shell.current && !shell.current.panelOpen) shell.current.setPanelOpen(true);
  };

  const patchDraft = (change: Partial<DetailDraft>) => { setDraft(current => ({ ...current, ...change })); setSaveState("idle"); };
  const patchVariant = (key: string, change: Partial<DetailVariant>) => {
    setDraft(current => ({ ...current, variants: { ...current.variants, [key]: { ...current.variants[key], ...change } } }));
    setSaveState("idle");
  };

  /* Stock applies right away. Consecutive changes to one cell fold into a single history entry. */
  const setUnits = (key: string, location: string, value: number) => {
    const before = stock[key]?.[location] ?? 0;
    if (value === before) return;
    setStock(current => ({ ...current, [key]: { ...current[key], [location]: value } }));
    onStockChange?.(key, location, value);
    const cell = `${key}@${location}`;
    const where = locations.find(item => item.id === location)?.name ?? location;
    const previous = lastAdjust.current?.cell === cell ? lastAdjust.current : null;
    const from = previous ? previous.from : before;
    const diff = value - from;
    const text = `set ${variantName(key)} at ${where} to ${value} (${diff >= 0 ? "+" : ""}${diff})`;
    if (previous) setActivity(list => list.map(entry => entry.id === previous.id ? { ...entry, text, when: nowLabel() } : entry));
    else {
      const id = `adj-${Date.now()}`;
      lastAdjust.current = { cell, id, from };
      setActivity(list => [{ id, person: viewer.id, text, when: nowLabel() }, ...list]);
    }
  };

  const receiveTransfer = () => {
    const transfer = insights.transfer;
    if (!transfer || received) return;
    const to = locations.some(item => item.id === transfer.to) ? transfer.to : locations[0].id;
    setStock(current => {
      const next = { ...current };
      for (const [key, units] of Object.entries(transfer.items)) if (next[key]) next[key] = { ...next[key], [to]: (next[key][to] ?? 0) + units };
      return next;
    });
    setReceived(true);
    lastAdjust.current = null;
    const total = Object.values(transfer.items).reduce((sum, value) => sum + value, 0);
    setActivity(list => [{ id: `rcv-${Date.now()}`, person: viewer.id, text: `received transfer ${transfer.id}, ${total} units at ${locations.find(item => item.id === to)?.name ?? to}`, when: nowLabel() }, ...list]);
    notify(`${total} units added from ${transfer.id}`);
  };

  const save = async () => {
    if (!dirty || saveState === "saving") return;
    const snapshot = draft;
    const count = changes;
    setSaveState("saving");
    try {
      if (onSave) await onSave(snapshot);
      else await new Promise(resolve => window.setTimeout(resolve, 520));
      setSaved(snapshot);
      setUpdated("just now");
      setSaveState("saved");
      lastAdjust.current = null;
      setActivity(list => [{ id: `save-${Date.now()}`, person: viewer.id, text: `saved ${count} ${count === 1 ? "change" : "changes"} to the product`, when: nowLabel() }, ...list]);
    } catch {
      setSaveState("error");
      notify("Could not save. Your changes are still here.");
    }
  };

  const discard = () => { setDraft(saved); setSaveState("idle"); notify("Changes discarded"); };
  const resetDemo = () => {
    const fresh = initialDraft(product, insights);
    setSaved(fresh); setDraft(fresh); setStock(initialStock(product, insights, locations)); setActivity(insights.activity ?? []);
    setReceived(false); setUpdated(insights.updated ?? "today"); setView("overview"); setNavId("products"); setSelected(keys[0]); lastAdjust.current = null;
    notify("Demo data reset");
  };

  /* Keyboard: ⌘S saves, J and K step through variants. The listener reads the latest save through a ref. */
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const active = document.activeElement;
      const inside = !active || active === document.body || rootRef.current?.contains(active);
      if (!inside) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") { event.preventDefault(); void saveRef.current(); return; }
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      if ((event.key === "j" || event.key === "k") && navId === "products" && view !== "storefront") {
        event.preventDefault();
        const index = keys.indexOf(selected);
        setSelected(keys[(index + (event.key === "j" ? 1 : -1) + keys.length) % keys.length]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keys, selected, navId, view]);

  const averagePrice = useMemo(() => {
    const sold = insights.sold30 ?? {};
    const units = keys.reduce((total, key) => total + (sold[key] ?? 1), 0) || 1;
    return keys.reduce((total, key) => total + draft.variants[key].price * (sold[key] ?? 1), 0) / units;
  }, [keys, draft.variants, insights.sold30]);

  const ctx: DetailCtx = {
    product, insights, locations, draft, stock, keys, money, symbol, locale, reduce, averagePrice, selected, select, patchDraft, patchVariant,
    setUnits, onHand, committed, available, variantName, variantImage, activity, transferReceived: received, receiveTransfer, showCost, notify, setView,
  };

  /* Storefront preview reads the draft: name, description, photo order, prices and stock. */
  const storeProduct = useMemo(() => ({ ...product, name: draft.name || product.name, summary: draft.summary }), [product, draft.name, draft.summary]);
  const imagesFor = (finishId: string) => {
    const own = product.finishes.find(item => item.id === finishId)?.images ?? [];
    const ordered = draft.images.filter(image => own.some(item => item.src === image.src));
    return ordered.length ? ordered : draft.images;
  };
  const isSoldOut = (key: string) => {
    const variant = draft.variants[key];
    return !variant || levelOf(available(key), variant) === "out";
  };

  const onProduct = navId === "products";
  const lowCount = keys.filter(key => levelOf(available(key), draft.variants[key]) !== "in").length;
  const nav: ScreenShellNavItem[] = [
    { id: "home", label: "Home", icon: House },
    { id: "orders", label: "Orders", icon: ReceiptText, count: 14 },
    { id: "products", label: "Products", icon: Package },
    { id: "inventory", label: "Inventory", icon: Warehouse, count: lowCount || undefined },
    { id: "customers", label: "Customers", icon: Users },
    { id: "discounts", label: "Discounts", icon: BadgePercent },
    { id: "analytics", label: "Analytics", icon: ChartColumn },
  ];
  /* The product on screen leads the recently edited list, drawn from the draft so a rename or a sale shows up here too. */
  const recentItems = [
    { id: product.id, name: draft.name || product.name, image: draft.images[0], status: draft.status, available: keys.reduce((total, key) => total + Math.max(0, available(key)), 0) },
    ...recentProducts.filter(item => item.id !== product.id),
  ];
  const openRecent = (id: string) => setNavId(id === product.id ? "products" : `product:${id}`);
  const recentActive = onProduct ? product.id : navId.startsWith("product:") ? navId.slice(8) : null;
  const sections: ScreenShellSection[] = [
    { id: "recent", label: "Recently edited", icon: History, items: [], content: <RecentProducts items={recentItems} activeId={recentActive} onOpen={openRecent} /> },
  ];
  const otherProduct = navId.startsWith("product:") ? recentProducts.find(item => item.id === navId.slice(8)) : undefined;
  const otherLabel = otherProduct ? otherProduct.name : navId.startsWith("ch:") ? channelMeta[navId.slice(3) as keyof typeof channelMeta]?.name : OTHER[navId]?.label;

  const saveLabel = saveState === "saving" ? "Saving" : saveState === "saved" ? "Saved" : "Save";
  const header = onProduct ? {
    breadcrumbs: [{ id: "store", label: storeName, onSelect: () => setNavId("home") }, { id: "products", label: "Products", onSelect: () => setNavId("products-list") }],
    title: draft.name || product.name,
    meta: <span className={styles.headerMeta} data-dirty={dirty || undefined}>{dirty ? `${changes} unsaved ${changes === 1 ? "change" : "changes"}` : `Saved, updated ${updated}`}</span>,
    actions: <>
      {dirty ? <ScreenShellButton variant="ghost" icon={RotateCcw} onClick={discard} className={styles.hideLabelNarrow} aria-label="Discard changes"><span className={styles.btnText}>Discard</span></ScreenShellButton> : null}
      <ScreenShellButton icon={Eye} onClick={() => setView("storefront")} className={styles.hideLabelNarrow} aria-label="Preview in store"><span className={styles.btnText}>Preview</span></ScreenShellButton>
      <ScreenShellButton variant="primary" onClick={() => void save()} disabled={!dirty && saveState !== "saved"} aria-busy={saveState === "saving"} aria-keyshortcuts="Meta+S" className={styles.saveButton}>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span key={saveLabel} className={styles.saveInner} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0 : motionTokens.duration.fast }}>
            {saveState === "saved" ? <Check size={15} strokeWidth={2} aria-hidden="true" /> : null}{saveLabel}
          </motion.span>
        </AnimatePresence>
      </ScreenShellButton>
    </>,
    below: <SectionTabs value={view} onChange={setView} />,
  } : {
    breadcrumbs: otherProduct ? [{ id: "store", label: storeName, onSelect: () => setNavId("home") }, { id: "products", label: "Products", onSelect: () => setNavId("products-list") }] : [{ id: "store", label: storeName }],
    title: navId === "products-list" ? "Products" : otherLabel ?? storeName,
  };

  return <div ref={rootRef} className={cx(styles.root, className)}>
    <ScreenShell
      className={styles.shell}
      aria-label={storeName}
      workspace={{
        name: storeName,
        detail: "Home goods, 2 locations",
        mark: <ScreenShellMark name={storeName} variant="seed" tone="green" />,
        actions: [
          { id: "copy", label: "Copy product link", icon: Link, onSelect: () => { void navigator.clipboard?.writeText(`https://fernhill.co/products/${product.id}`).then(() => notify("Product link copied"), () => notify("Could not copy the link")); } },
          { id: "reset", label: "Reset demo data", icon: RotateCcw, onSelect: resetDemo },
        ],
      }}
      nav={nav}
      sections={sections}
      activeId={navId === "products-list" || navId.startsWith("product:") ? "products" : navId}
      onNavigate={id => setNavId(id === "products" ? "products-list" : id)}
      account={{
        name: viewer.name, detail: viewer.email, avatar: avatar(viewer.id),
        menu: [
          { id: "cost", label: "Show cost and margin", icon: BadgePercent, checked: showCost, onSelect: () => setShowCost(value => !value) },
          { id: "reset", label: "Reset demo data", icon: RotateCcw, onSelect: resetDemo },
        ],
      }}
      header={header}
      rightPanel={onProduct ? { label: "Variant", defaultWidth: 320, minWidth: 288, maxWidth: 440, content: <VariantPanel ctx={ctx} /> } : undefined}
      padding={onProduct && view === "storefront" ? "none" : "default"}
    >
      <ShellBridge apiRef={shell} />
      {onProduct
        ? <motion.div key={view} id="pd-tabpanel" role="region" aria-label={tabs.find(tab => tab.id === view)?.label} className={styles.tabPanel} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reduce ? 0 : motionTokens.duration.standard, ease: [...motionTokens.ease.standard] }}>
          {view === "overview" ? <OverviewView ctx={ctx} />
            : view === "inventory" ? <InventoryView ctx={ctx} />
              : view === "analytics" ? <AnalyticsView ctx={ctx} />
                : <div className={styles.storeWrap}>
                  <div className={styles.storeBar}>
                    <span className={styles.storeUrl}>fernhill.co/products/{product.id}</span>
                    {dirty ? <span className={styles.storeNote}>Showing unsaved changes</span> : null}
                    <SegmentedControl label="Device" className={styles.deviceSwitch} value={device} onValueChange={value => setDevice(value as "desktop" | "mobile")} options={[{ value: "desktop", label: "Desktop" }, { value: "mobile", label: "Mobile" }]} />
                  </div>
                  <div className={styles.storeFrame} data-device={device}>
                    {draft.status !== "active" ? <p className={styles.storeHidden}>This product is {draft.status === "draft" ? "a draft" : "archived"}, so customers cannot see this page yet.</p> : null}
                    <Storefront product={storeProduct} imagesFor={imagesFor} variants={draft.variants} isSoldOut={isSoldOut}
                      defaultFinish={defaultFinish} defaultSize={defaultSize} onAddToCart={onAddToCart} onNotify={onNotify} onWishlistChange={onWishlistChange}
                      defaultCartCount={defaultCartCount} maxQuantity={maxQuantity} money={money} storeName={storeName} />
                  </div>
                </div>}
        </motion.div>
        : <div className={styles.elsewhere}>
          <p className={styles.elsewhereTitle}>{navId === "products-list" ? "Products" : otherLabel}</p>
          <p>{navId === "products-list" ? OTHER.products.text : otherProduct ? otherProduct.status === "draft" ? "A draft, hidden from every channel." : otherProduct.available == null ? "Stock is not tracked." : otherProduct.available <= 0 ? "Sold out at both locations." : `${otherProduct.available} available across both locations.` : navId.startsWith("ch:") ? `Products listed on ${otherLabel}.` : OTHER[navId]?.text} This preview opens on one product.</p>
          <ScreenShellButton icon={ArrowLeft} onClick={() => setNavId("products")}>Back to {draft.name || product.name}</ScreenShellButton>
        </div>}
    </ScreenShell>
    <div className={styles.toastLayer} aria-live="polite">
      <AnimatePresence>
        {toast ? <motion.div key={toast.id} className={styles.toast} role="status" initial={{ opacity: 0, y: reduce ? 0 : 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : motionTokens.duration.exit } }} transition={reduce ? { duration: 0 } : motionTokens.spring.snappy}>{toast.text}</motion.div> : null}
      </AnimatePresence>
    </div>
  </div>;
}

export default ProductDetail;
