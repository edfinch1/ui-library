"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, MutableRefObject, ReactNode } from "react";
import { AnimatePresence, Reorder, motion, useDragControls, useReducedMotion } from "motion/react";
import {
  Archive, Armchair, ArrowUpDown, BadgePercent, BedDouble, ChartColumn, ChevronDown, CircleCheck, Coffee, Download, FilePen, GripVertical, House, Lamp, Link, Package,
  Plus, ReceiptText, RotateCcw, Sofa, Store, TriangleAlert, Users, Warehouse, X,
} from "lucide-react";
import { ScreenShell, ScreenShellButton, ScreenShellMark, useScreenShell } from "../../screen-shell/screen-shell";
import type { ScreenShellContextValue, ScreenShellIcon, ScreenShellNavItem, ScreenShellSection } from "../../screen-shell/screen-shell";
import { Badge } from "../../badge/badge";
import { Button } from "../../button/button";
import { Checkbox } from "../../checkbox/checkbox";
import { DropdownMenu } from "../../dropdown-menu/dropdown-menu";
import { Kbd } from "../../kbd/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover/popover";
import { SearchField } from "../../search-field/search-field";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Slider } from "../../slider/slider";
import { motionTokens } from "../../lib/motion-tokens";
import { channelNames, channelOrder, channelSync, sampleCategories, sampleColors, sampleProducts, sampleSizes, viewer } from "./product-listing-data";
import type { ListingChannel, ListingColor, ListingProduct, ListingStatus } from "./product-listing-data";
import { normalize, stockState, stockTotal } from "./product-listing-model";
import type { Product } from "./product-listing-model";
import { ProductPanel } from "./product-listing-panel";
import { Count, Photo, StatusText, StockText, channelMarks, cx, enter, instant, statusNames, useEdgeFade } from "./product-listing-ui";
import styles from "./product-listing.module.css";

/**
 * A store admin products screen inside the Arc screen shell. The sidebar holds the store's sections and its sales channels with
 * their sync state. The page has status tabs, search with collection, price, color and size filters, a sort menu, a photo grid or
 * a dense list you can reorder by dragging, bulk actions with undo, and a details panel where price, stock per size, status and
 * channels are edited in place. Below 1080px the panel becomes a sheet; below 900px the sidebar does too.
 */

export type { ListingActivity, ListingChannel, ListingColor, ListingProduct, ListingStatus } from "./product-listing-data";
export type ListingSort = "featured" | "price-asc" | "price-desc" | "newest" | "stock-asc" | "best-selling";
export type ListingView = "grid" | "list";

export interface ProductListingProps {
  products?: ListingProduct[];
  colors?: ListingColor[];
  sizes?: string[];
  defaultSort?: ListingSort;
  currency?: string;
  locale?: string;
  /** Page title for the full catalog. Default "Products". */
  title?: string;
  className?: string;
  /** Start in the photo grid or the dense list. Default "grid". */
  defaultView?: ListingView;
  /** The store name in the sidebar and breadcrumbs. Default "Oakmere". */
  storeName?: string;
  /** Called after any edit to a product: price, name, status, stock or channels. */
  onProductChange?: (product: ListingProduct) => void;
}

type Tab = "all" | "active" | "draft" | "low" | "archived";
type Notice = { id: number; text: string; undo?: () => void };

const SORTS: { id: ListingSort; label: string }[] = [
  { id: "featured", label: "Featured" },
  { id: "best-selling", label: "Best selling" },
  { id: "newest", label: "Newest" },
  { id: "stock-asc", label: "Lowest stock" },
  { id: "price-asc", label: "Price, low to high" },
  { id: "price-desc", label: "Price, high to low" },
];
const TABS: { id: Tab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "draft", label: "Drafts" },
  { id: "low", label: "Low stock" },
  { id: "archived", label: "Archived" },
];
const OTHER: Record<string, { label: string; text: string }> = {
  home: { label: "Home", text: "Today there are 14 orders to fulfil and a few products running low." },
  orders: { label: "Orders", text: "14 orders are waiting to ship." },
  customers: { label: "Customers", text: "2,318 customers, 41 new this week." },
  discounts: { label: "Discounts", text: "The linen sale runs until November 30." },
  analytics: { label: "Analytics", text: "Sessions are up 18% on October." },
};
const STEP = 10;
const categoryIcons: Record<string, ScreenShellIcon> = { Seating: Armchair, Lighting: Lamp, Textiles: BedDouble, Tableware: Coffee, Furniture: Sofa };

function ShellBridge({ apiRef }: { apiRef: MutableRefObject<ScreenShellContextValue | null> }) {
  const shell = useScreenShell();
  useEffect(() => { apiRef.current = shell; });
  return null;
}

const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.matches("input, textarea, select, [contenteditable='true']"));

export function ProductListing({
  products = sampleProducts,
  colors = sampleColors,
  sizes = sampleSizes,
  defaultSort = "featured",
  currency = "USD",
  locale = "en-US",
  title = "Products",
  className,
  defaultView = "grid",
  storeName = "Oakmere",
  onProductChange,
}: ProductListingProps) {
  const uid = useId();
  const reduce = useReducedMotion() ?? false;
  const money = useMemo(() => new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }), [locale, currency]);
  const symbol = useMemo(() => money.formatToParts(0).find(part => part.type === "currency")?.value ?? "", [money]);
  const shell = useRef<ScreenShellContextValue | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  /* Catalog state. A new products prop replaces local edits (adjusted during render, not in an effect). */
  const fresh = useCallback(() => {
    const list = products.map(normalize);
    return { list, order: [...list].sort((a, b) => a.rank - b.rank).map(product => product.id) };
  }, [products]);
  const [items, setItems] = useState(() => fresh().list);
  const [order, setOrder] = useState(() => fresh().order);
  const [source, setSource] = useState(products);
  const [openId, setOpenId] = useState<string>(() => fresh().order[0] ?? "");
  if (source !== products) { const next = fresh(); setSource(products); setItems(next.list); setOrder(next.order); setOpenId(next.order[0] ?? ""); }

  const [navId, setNavId] = useState("products");
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [price, setPrice] = useState<[number, number] | null>(null);
  const [pickedCollections, setPickedCollections] = useState<string[]>([]);
  const [pickedColors, setPickedColors] = useState<string[]>([]);
  const [pickedSizes, setPickedSizes] = useState<string[]>([]);
  const [sort, setSort] = useState<ListingSort>(defaultSort);
  const [view, setView] = useState<ListingView>(defaultView);
  const [selected, setSelected] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [announce, setAnnounce] = useState("");
  const [showSales, setShowSales] = useState(true);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const notify = useCallback((text: string, undo?: () => void) => { setNotice({ id: Date.now(), text, undo }); setAnnounce(text); }, []);

  /* Derived lists */
  const rank = useMemo(() => new Map(order.map((id, index) => [id, index])), [order]);
  const bounds = useMemo<[number, number]>(() => {
    const prices = items.map(product => product.price);
    if (!prices.length) return [0, 100];
    return [Math.floor(Math.min(...prices) / STEP) * STEP, Math.ceil(Math.max(...prices) / STEP) * STEP];
  }, [items]);
  const range = price ?? bounds;
  const isCatalog = !(navId in OTHER);
  const channel = navId.startsWith("ch:") ? navId.slice(3) as ListingChannel : null;
  const scope = useMemo(() => items.filter(product => channel ? product.channels.includes(channel) : true), [items, channel]);
  const inTab = useCallback((product: Product, which: Tab) => which === "all" ? true : which === "low" ? product.status !== "archived" && stockState(product) !== "ok" : product.status === which, []);
  const tabCounts = useMemo(() => Object.fromEntries(TABS.map(entry => [entry.id, scope.filter(product => inTab(product, entry.id)).length])) as Record<Tab, number>, [scope, inTab]);
  const needle = query.trim().toLowerCase();
  const filtersOn = Boolean(price) || pickedCollections.length > 0 || pickedColors.length > 0 || pickedSizes.length > 0;
  const visible = useMemo(() => {
    const list = scope.filter(product => inTab(product, tab)
      && (!needle || `${product.name} ${product.sku} ${product.detail} ${product.category}`.toLowerCase().includes(needle))
      && product.price >= range[0] && product.price <= range[1]
      && (!pickedCollections.length || pickedCollections.includes(product.category))
      && (!pickedColors.length || product.colors.some(color => pickedColors.includes(color)))
      && (!pickedSizes.length || product.sizes.some(size => pickedSizes.includes(size))));
    const compare: Record<ListingSort, (a: Product, b: Product) => number> = {
      featured: (a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0),
      newest: (a, b) => b.added - a.added,
      "price-asc": (a, b) => a.price - b.price,
      "price-desc": (a, b) => b.price - a.price,
      "stock-asc": (a, b) => stockTotal(a) - stockTotal(b),
      "best-selling": (a, b) => b.sold30 - a.sold30,
    };
    return [...list].sort((a, b) => compare[sort](a, b) || (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  }, [scope, tab, inTab, needle, range, pickedCollections, pickedColors, pickedSizes, sort, rank]);
  const open = items.find(product => product.id === openId) ?? visible[0] ?? items[0];
  const openIndex = open ? visible.findIndex(product => product.id === open.id) : -1;
  const lowAll = items.filter(product => product.status !== "archived" && stockState(product) !== "ok").length;
  const categories = [...new Set(items.map(product => product.category))].sort((a, b) => (sampleCategories.indexOf(a) + 1 || 99) - (sampleCategories.indexOf(b) + 1 || 99));

  /* Edits */
  const patch = useCallback((id: string, change: Partial<Product> | ((product: Product) => Partial<Product>)) => {
    setItems(list => list.map(product => {
      if (product.id !== id) return product;
      const next = { ...product, ...(typeof change === "function" ? change(product) : change), updated: "Nov 12" };
      next.inStock = stockTotal(next) > 0;
      onProductChange?.(next);
      return next;
    }));
  }, [onProductChange]);

  const setStatus = (ids: string[], status: ListingStatus) => {
    const before = new Map(items.filter(product => ids.includes(product.id)).map(product => [product.id, product.status]));
    setItems(list => list.map(product => ids.includes(product.id) ? { ...product, status, updated: "Nov 12" } : product));
    setSelected([]);
    const label = status === "archived" ? "archived" : status === "draft" ? "moved to drafts" : "set active";
    notify(`${ids.length} ${ids.length === 1 ? "product" : "products"} ${label}`, () => setItems(list => list.map(product => before.has(product.id) ? { ...product, status: before.get(product.id)! } : product)));
  };

  const openProduct = (id: string) => {
    setOpenId(id);
    if (shell.current && !shell.current.panelOpen) shell.current.setPanelOpen(true);
  };
  const step = (direction: 1 | -1) => {
    const next = visible[Math.min(visible.length - 1, Math.max(0, openIndex + direction))];
    if (next) setOpenId(next.id);
  };

  const toggleSelect = (id: string, on: boolean, shift: boolean) => {
    if (shift && anchor) {
      const ids = visible.map(product => product.id);
      const [from, to] = [ids.indexOf(anchor), ids.indexOf(id)].sort((a, b) => a - b);
      if (from >= 0) { const span = ids.slice(from, to + 1); setSelected(list => [...new Set([...list, ...span])]); setAnchor(id); return; }
    }
    setSelected(list => on ? [...list, id] : list.filter(entry => entry !== id));
    setAnchor(id);
  };
  const allSelected = visible.length > 0 && visible.every(product => selected.includes(product.id));
  const someSelected = !allSelected && visible.some(product => selected.includes(product.id));

  const reorderVisible = (ids: string[]) => setOrder(list => { const set = new Set(ids); let index = 0; return list.map(id => set.has(id) ? ids[index++] : id); });
  const move = (id: string, direction: 1 | -1) => {
    const ids = visible.map(product => product.id);
    const index = ids.indexOf(id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    reorderVisible(ids);
    const product = items.find(entry => entry.id === id);
    setAnnounce(`${product?.name} moved to position ${target + 1} of ${ids.length}`);
  };

  const clearFilters = () => { setPrice(null); setPickedCollections([]); setPickedColors([]); setPickedSizes([]); setQuery(""); };

  const navigate = (id: string) => {
    setNavId(id);
    setSelected([]);
    if (id === "inventory") { setView("list"); setSort("stock-asc"); setTab("all"); }
  };

  const addProduct = () => {
    const id = `p-new-${Date.now()}`;
    const product = normalize({
      id, name: "Untitled product", detail: "No description yet", price: 50, image: "", alt: "", colors: [], sizes: ["M"], inStock: false,
      added: Math.max(0, ...items.map(entry => entry.added)) + 1, rank: items.length + 1, sku: `OM-NEW-${String(items.length + 1).padStart(3, "0")}`,
      category: pickedCollections.length === 1 ? pickedCollections[0] : "Uncategorized", status: "draft", stock: { M: 0 }, channels: [], activity: [{ id: "a0", person: viewer.id, text: "Created", when: "Nov 12" }],
    });
    setItems(list => [...list, product]);
    setOrder(list => [...list, id]);
    if (tab !== "all" && tab !== "draft") setTab("all");
    setQuery("");
    openProduct(id);
    notify("Draft product created", () => { setItems(list => list.filter(entry => entry.id !== id)); setOrder(list => list.filter(entry => entry !== id)); });
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const input = rootRef.current?.querySelector<HTMLInputElement>("input[aria-label='Product name']");
      input?.focus(); input?.select();
    }));
  };

  const exportCsv = () => {
    const rows = [["Name", "SKU", "Status", "Category", "Price", "Inventory", "Sold 30 days"], ...visible.map(product => [product.name, product.sku, statusNames[product.status], product.category, String(product.price), String(stockTotal(product)), String(product.sold30)])];
    const csv = rows.map(row => row.map(cell => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\n");
    try {
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      const link = document.createElement("a");
      link.href = url; link.download = `${storeName.toLowerCase().replace(/\W+/g, "-")}-products.csv`; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify(`Exported ${visible.length} ${visible.length === 1 ? "product" : "products"} as CSV`);
    } catch {
      notify("Export failed. Try again.");
    }
  };

  const resetDemo = () => {
    const next = fresh();
    setItems(next.list); setOrder(next.order); setOpenId(next.order[0] ?? ""); setSelected([]); clearFilters(); setTab("all"); setSort(defaultSort); setView(defaultView); setNavId("products");
    notify("Demo data reset");
  };

  /* Keyboard: / searches, J and K step the details panel, Escape clears the selection. */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      const active = document.activeElement;
      if (active && active !== document.body && !rootRef.current?.contains(active)) return;
      if (event.key === "/" && isCatalog) { event.preventDefault(); searchRef.current?.focus(); }
      else if ((event.key === "j" || event.key === "k") && isCatalog) { event.preventDefault(); step(event.key === "j" ? 1 : -1); }
      else if (event.key === "Escape" && selected.length) setSelected([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* Shell */
  const nav: ScreenShellNavItem[] = [
    { id: "home", label: "Home", icon: House },
    { id: "orders", label: "Orders", icon: ReceiptText, count: 14 },
    { id: "products", label: "Products", icon: Package },
    { id: "inventory", label: "Inventory", icon: Warehouse, count: lowAll || undefined },
    { id: "customers", label: "Customers", icon: Users },
    { id: "discounts", label: "Discounts", icon: BadgePercent },
    { id: "analytics", label: "Analytics", icon: ChartColumn },
  ];
  const listedOn = (id: ListingChannel) => items.filter(product => product.channels.includes(id) && product.status === "active").length;
  const sections: ScreenShellSection[] = [{
    id: "channels", label: "Sales channels", icon: Store, items: [],
    content: <ChannelList active={channel} counts={Object.fromEntries(channelOrder.map(id => [id, listedOn(id)])) as Record<ListingChannel, number>} onSelect={id => navigate(channel === id ? "products" : `ch:${id}`)} />,
  }];

  const pageTitle = navId === "inventory" ? "Inventory" : channel ? channelNames[channel] : isCatalog ? title : OTHER[navId].label;
  const narrowed = filtersOn || Boolean(needle);
  const meta = isCatalog ? (narrowed ? `${visible.length} of ${tabCounts[tab]}` : `${scope.length} ${scope.length === 1 ? "product" : "products"}`) : undefined;
  const sortLabel = SORTS.find(entry => entry.id === sort)?.label ?? "Sort";

  const header = {
    breadcrumbs: [
      { id: "store", label: storeName },
      ...(channel ? [{ id: "products", label: "Products", onSelect: () => navigate("products") }] : []),
    ],
    title: pageTitle,
    meta,
    actions: isCatalog ? <>
      <ScreenShellButton icon={Download} onClick={exportCsv} aria-label="Export products as CSV" className={styles.hideLabelNarrow}><span className={styles.btnText}>Export</span></ScreenShellButton>
      <ScreenShellButton variant="primary" icon={Plus} onClick={addProduct} aria-label="Add product" className={styles.hideLabelNarrow}><span className={styles.btnText}>Add product</span></ScreenShellButton>
    </> : undefined,
    below: isCatalog ? <div className={styles.tabs} id={`${uid}-tabs`}>
      <SegmentedControl label="Product status" value={tab} onValueChange={next => { setTab(next as Tab); setSelected([]); }}
        options={TABS.map(entry => ({ value: entry.id, label: entry.label, accessory: <span className={styles.tabCount}><Count value={tabCounts[entry.id]} /></span> }))} />
    </div> : undefined,
  };

  const checkList = (options: { id: string; label: string; icon?: ReactNode; count: number }[], picked: string[], setPicked: (update: (list: string[]) => string[]) => void) =>
    <div className={styles.filterList}>
      {options.map(option => { const on = picked.includes(option.id); return <label key={option.id} className={styles.filterOption}>
        <Checkbox checked={on} aria-label={option.label} onCheckedChange={() => setPicked(list => on ? list.filter(id => id !== option.id) : [...list, option.id])} />
        {option.icon}
        <span className={styles.filterLabel}>{option.label}</span>
        <span className={styles.filterCount}>{option.count}</span>
      </label>; })}
    </div>;

  return <div ref={rootRef} className={cx(styles.root, className)}>
    <ScreenShell
      className={styles.shell}
      aria-label={storeName}
      workspace={{
        name: storeName,
        detail: "Online store",
        mark: <ScreenShellMark name={storeName} variant="seed" tone="amber" />,
        actions: [
          { id: "copy", label: "Copy store link", icon: Link, onSelect: () => { void navigator.clipboard?.writeText("https://oakmere.co").then(() => notify("Store link copied"), () => notify("Could not copy the link")); } },
          { id: "reset", label: "Reset demo data", icon: RotateCcw, onSelect: resetDemo },
        ],
      }}
      nav={nav}
      sections={sections}
      activeId={navId}
      onNavigate={navigate}
      account={{
        name: viewer.name, detail: viewer.email, avatar: viewer.photo,
        menu: [
          { id: "sales", label: "Show sales numbers", icon: ChartColumn, checked: showSales, onSelect: () => setShowSales(value => !value) },
          { id: "reset", label: "Reset demo data", icon: RotateCcw, onSelect: resetDemo },
        ],
      }}
      header={header}
      rightPanel={isCatalog && open ? {
        label: "Product",
        defaultWidth: 340,
        minWidth: 300,
        maxWidth: 460,
        content: <ProductPanel product={open} position={{ index: openIndex, total: visible.length }} colors={colors} money={money} currencySymbol={symbol} showSales={showSales} onStep={step}
          onPatch={change => patch(open.id, change)}
          onStock={(size, value) => patch(open.id, product => ({ stock: { ...product.stock, [size]: value } }))}
          onChannel={(id, on) => patch(open.id, product => ({ channels: on ? channelOrder.filter(entry => entry === id || product.channels.includes(entry)) : product.channels.filter(entry => entry !== id) }))} />,
      } : undefined}
      scroll={false}
      padding="none"
    >
      <ShellBridge apiRef={shell} />
      {isCatalog ? <div className={styles.page} data-pl-bounds="" id={`${uid}-page`} aria-label={`${pageTitle}, ${TABS.find(entry => entry.id === tab)?.label}`} role="region">
        <div className={styles.toolbar}>
          <div className={styles.search}>
            <SearchField ref={searchRef} label="Search products" value={query} placeholder="Search name or SKU" aria-keyshortcuts="/" autoComplete="off" spellCheck={false}
              onValueChange={setQuery}
              onKeyDown={event => {
                if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (query) setQuery(""); else event.currentTarget.blur(); }
                if (event.key === "ArrowDown" || event.key === "Enter") { const first = rootRef.current?.querySelector<HTMLElement>("[data-card]"); if (first) { event.preventDefault(); first.focus(); } }
              }} />
            {!query && <Kbd size="sm" className={styles.searchKey} aria-hidden="true">/</Kbd>}
          </div>
          <Filters>
            <FilterPopover label="Collection" summary={pickedCollections.length ? (pickedCollections.length > 1 ? `${pickedCollections.length} collections` : pickedCollections[0]) : null} width={240}>
              {checkList(categories.map(category => { const Icon = categoryIcons[category] ?? Package; return { id: category, label: category, icon: <Icon size={16} strokeWidth={1.75} className={styles.filterIcon} aria-hidden="true" />, count: scope.filter(product => product.category === category).length }; }), pickedCollections, setPickedCollections)}
            </FilterPopover>
            <FilterPopover label="Price" summary={price ? `${money.format(price[0])} to ${money.format(price[1])}` : null} width={292}>
              <div className={styles.priceBody}>
                <Slider label="Price" value={range} min={bounds[0]} max={bounds[1]} step={STEP} minStepsBetweenThumbs={1} format={value => money.format(value)} thumbLabels={["Minimum price", "Maximum price"]}
                  onValueChange={value => setPrice(value[0] === bounds[0] && value[1] === bounds[1] ? null : value)} />
                <Button variant="ghost" size="sm" className={styles.popReset} disabled={!price} onClick={() => setPrice(null)}>Any price</Button>
              </div>
            </FilterPopover>
            <FilterPopover label="Color" summary={pickedColors.length ? (pickedColors.length > 2 ? `${pickedColors.length} colors` : pickedColors.map(id => colors.find(color => color.id === id)?.name).join(", ")) : null} width={220}>
              {checkList(colors.map(color => ({ id: color.id, label: color.name, icon: <span className={styles.swatch} style={{ background: color.swatch }} aria-hidden="true" />, count: scope.filter(product => product.colors.includes(color.id)).length })), pickedColors, setPickedColors)}
            </FilterPopover>
            <FilterPopover label="Size" summary={pickedSizes.length ? pickedSizes.join(", ") : null} width={200}>
              {checkList(sizes.map(size => ({ id: size, label: `Size ${size}`, count: scope.filter(product => product.sizes.includes(size)).length })), pickedSizes, setPickedSizes)}
            </FilterPopover>
            {narrowed && <Button variant="ghost" size="sm" className={cx(styles.toolButton, styles.clearButton)} onClick={clearFilters}>Clear</Button>}
          </Filters>
          <div className={styles.toolEnd}>
            <div className={styles.sortMenu}>
              <DropdownMenu label={sortLabel} icon={<ArrowUpDown size={16} strokeWidth={1.75} />} items={SORTS.map(entry => ({ label: entry.label, onSelect: () => setSort(entry.id) }))} />
            </div>
            <SegmentedControl label="Layout" value={view} onValueChange={next => setView(next as ListingView)} className={styles.viewSeg}
              options={[{ value: "grid", label: "Grid" }, { value: "list", label: "List" }]} />
          </div>
        </div>

        <Scroller>
          {visible.length === 0
            ? <div className={styles.empty}>
              <p className={styles.emptyTitle}>{needle ? `No products match “${query.trim()}”` : tab === "low" ? "Nothing is running low" : tab === "archived" ? "Nothing archived" : tab === "draft" ? "No drafts" : "No products match these filters"}</p>
              <p className={styles.emptyText}>{narrowed ? "Try a wider price range or fewer filters." : "Products you add show up here."}</p>
              {narrowed ? <Button variant="secondary" size="sm" className={styles.softButton} onClick={clearFilters}>Clear filters</Button> : <Button variant="secondary" size="sm" className={styles.softButton} onClick={addProduct}>Add product</Button>}
            </div>
            : <AnimatePresence mode="popLayout" initial={false}>
              <motion.div key={view} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: reduce ? instant : { duration: motionTokens.duration.standard, ease: enter } }} exit={{ opacity: 0, transition: reduce ? instant : { duration: motionTokens.duration.exit } }}>
                {view === "grid"
                  ? <Grid products={visible} openId={open?.id} selected={selected} money={money} reduce={reduce} anySelected={selected.length > 0} showSales={showSales}
                    onOpen={openProduct} onSelect={toggleSelect} />
                  : <ListView products={visible} openId={open?.id} selected={selected} money={money} reduce={reduce} sort={sort} showSales={showSales} allSelected={allSelected} someSelected={someSelected}
                    onOpen={openProduct} onSelect={toggleSelect} onSelectAll={on => setSelected(on ? visible.map(product => product.id) : [])}
                    onSort={setSort} onReorder={reorderVisible} onMove={move} />}
              </motion.div>
            </AnimatePresence>}
        </Scroller>

        <FloatBar reduce={reduce} selected={selected.length} notice={notice}
          onStatus={status => setStatus(selected, status)} onClear={() => setSelected([])}
          onUndo={() => { notice?.undo?.(); setNotice(null); setAnnounce("Undone"); }} onDismiss={() => setNotice(null)} />
      </div>
        : <div className={styles.other}>
          <Package size={20} strokeWidth={1.75} className={styles.otherIcon} aria-hidden="true" />
          <h2 className={styles.otherTitle}>{OTHER[navId].label}</h2>
          <p className={styles.otherText}>{OTHER[navId].text} This sample fills in products, inventory and sales channels.</p>
          <Button variant="secondary" size="sm" className={styles.softButton} onClick={() => navigate("products")}>Go to products</Button>
        </div>}
    </ScreenShell>
    <p className={styles.srOnly} role="status" aria-live="polite">{announce}</p>
  </div>;
}

/* ------------------------------------------------------------------------------------------------
 * Sidebar: sales channels with their sync state. Pressing one scopes the catalog to it; pressing it again clears.
 * The selected row fills in place, hover is instant, and the list keeps the sidebar's arrow key order.
 * ---------------------------------------------------------------------------------------------- */

function ChannelList({ active, counts, onSelect }: { active: ListingChannel | null; counts: Record<ListingChannel, number>; onSelect: (id: ListingChannel) => void }) {
  const shell = useScreenShell();
  return <ul className={styles.channelList}>
    {channelOrder.map(id => {
      const Mark = channelMarks[id];
      const sync = channelSync[id];
      const on = active === id;
      return <li key={id}>
        <button type="button" data-ss-item="" className={styles.channelItem} aria-current={on ? "page" : undefined} aria-label={`${channelNames[id]}, ${counts[id]} listed, ${sync.text}`}
          onClick={() => { onSelect(id); if (shell.compact) shell.closeSidebar(); }}>
          <span className={styles.channelLogo} data-channel={id}><Mark size={16} /></span>
          <span className={styles.channelText}>
            <span className={styles.channelTitle}>{channelNames[id]}</span>
            <span className={styles.channelSync} data-issue={sync.issue || undefined}>{sync.issue && <TriangleAlert size={12} strokeWidth={1.75} aria-hidden="true" />}{sync.text}</span>
          </span>
          <span className={styles.channelCount}>{counts[id]}</span>
        </button>
      </li>;
    })}
  </ul>;
}

/* ------------------------------------------------------------------------------------------------
 * Parts
 * ---------------------------------------------------------------------------------------------- */

function Scroller({ children }: { children: ReactNode }) {
  const ref = useEdgeFade<HTMLDivElement>();
  return <motion.div ref={ref} layoutScroll className={styles.scroller}><div className={styles.scrollInner}>{children}</div></motion.div>;
}

function Filters({ children }: { children: ReactNode }) {
  const ref = useEdgeFade<HTMLDivElement>("x");
  return <div ref={ref} className={styles.filters} role="group" aria-label="Filters">{children}</div>;
}

/** A filter chip: Arc's Button as the trigger of Arc's Popover. It answers a press with colour only, since it anchors the layer. */
function FilterPopover({ label, summary, width, children }: { label: string; summary: string | null; width: number; children: ReactNode }) {
  return <Popover>
    <PopoverTrigger asChild>
      <Button variant="secondary" size="sm" className={styles.toolButton} data-active={summary ? "" : undefined} aria-label={summary ? `${label}: ${summary}` : `Filter by ${label.toLowerCase()}`}>
        <span className={summary ? styles.chipKey : undefined}>{label}</span>{summary && <span className={styles.chipValue}>{summary}</span>}
        <ChevronDown size={14} strokeWidth={1.75} className={styles.chipChevron} aria-hidden="true" />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className={styles.filterPanel} style={{ width }} aria-label={`Filter by ${label.toLowerCase()}`}>{children}</PopoverContent>
  </Popover>;
}

/** Arrow keys move focus between cards by position on screen, instantly; X toggles the selection. */
function gridKeys(event: ReactKeyboardEvent<HTMLElement>, onSelect: (id: string) => void) {
  const target = event.target as HTMLElement;
  if (!target.matches("[data-card]")) return;
  if (event.key === "x" || event.key === "X") { event.preventDefault(); onSelect(target.dataset.card ?? ""); return; }
  const cards = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-card]")];
  const index = cards.indexOf(target);
  const columns = Math.max(1, cards.filter(card => card.getBoundingClientRect().top === cards[0].getBoundingClientRect().top).length);
  const next = event.key === "ArrowRight" ? index + 1 : event.key === "ArrowLeft" ? index - 1 : event.key === "ArrowDown" ? index + columns : event.key === "ArrowUp" ? index - columns
    : event.key === "Home" ? 0 : event.key === "End" ? cards.length - 1 : null;
  if (next === null) return;
  event.preventDefault();
  const card = cards[Math.min(cards.length - 1, Math.max(0, next))];
  card?.focus({ preventScroll: true });
  card?.scrollIntoView({ block: "nearest" });
}

/** Arc's Checkbox for a product: the click carries Shift for range selection and never reaches the card underneath. */
function SelectBox({ checked, mixed, label, className, onToggle }: { checked: boolean; mixed?: boolean; label: string; className?: string; onToggle: (next: boolean, shift: boolean) => void }) {
  return <span className={cx(styles.selectBox, className)}>
    <Checkbox checked={mixed ? "indeterminate" : checked} aria-label={label} tabIndex={-1}
      onClick={(event: ReactMouseEvent<HTMLButtonElement>) => { event.stopPropagation(); event.preventDefault(); onToggle(!checked, event.shiftKey); }}
      onKeyDown={event => event.stopPropagation()} />
  </span>;
}

function ChannelMarks({ channels }: { channels: ListingChannel[] }) {
  if (!channels.length) return <span className={styles.channelsNone}>Not listed</span>;
  return <span className={styles.channels} role="img" aria-label={`Listed on ${channels.map(id => channelNames[id]).join(", ")}`}>
    {channels.map(id => { const Mark = channelMarks[id]; return <span key={id} className={styles.channelMark} data-channel={id}><Mark size={14} /></span>; })}
  </span>;
}

interface ViewProps {
  products: Product[];
  openId?: string;
  selected: string[];
  money: Intl.NumberFormat;
  reduce: boolean;
  showSales: boolean;
  onOpen: (id: string) => void;
  onSelect: (id: string, on: boolean, shift: boolean) => void;
}

function Grid({ products, openId: openProp, selected, money, reduce, anySelected, showSales, onOpen, onSelect }: ViewProps & { anySelected: boolean }) {
  // The open product is only marked while its panel is showing; a closed sheet leaves no stale highlight.
  const openId = useScreenShell().panelOpen ? openProp : undefined;
  return <ul className={styles.grid} data-selecting={anySelected || undefined} onKeyDown={event => gridKeys(event, id => onSelect(id, !selected.includes(id), false))}>
    <AnimatePresence mode="popLayout" initial={false}>
      {products.map(product => {
        const isSelected = selected.includes(product.id);
        const tag = product.status !== "active" ? statusNames[product.status] : product.badge;
        return <motion.li key={product.id} layout={reduce ? false : "position"} className={styles.card} data-open={product.id === openId || undefined} data-selected={isSelected || undefined}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : motionTokens.duration.exit } }} transition={reduce ? instant : motionTokens.spring.smooth}>
          <button type="button" className={styles.cardHit} data-card={product.id} aria-label={`${product.name}, ${money.format(product.price)}, ${statusNames[product.status]}, ${stockTotal(product)} in stock`} aria-current={product.id === openId || undefined}
            onClick={event => { if (event.metaKey || event.ctrlKey || event.shiftKey) onSelect(product.id, !isSelected, event.shiftKey); else onOpen(product.id); }} />
          <div className={styles.media}>
            <Photo src={product.image} alt="" sizes="(max-width: 600px) 50vw, 240px" />
            {tag && <Badge size="sm" className={styles.mediaTag}>{tag}</Badge>}
          </div>
          <SelectBox checked={isSelected} label={`Select ${product.name}`} className={styles.cardCheck} onToggle={(on, shift) => onSelect(product.id, on, shift)} />
          <div className={styles.cardInfo}>
            <p className={styles.cardName}>{product.name}</p>
            <p className={styles.cardRow}>
              <span className={styles.priceTag}>{product.compareAt ? <s className={styles.compare}>{money.format(product.compareAt)}</s> : null}<span data-sale={product.compareAt ? "" : undefined}>{money.format(product.price)}</span></span>
              <StockText product={product} />
            </p>
            <p className={styles.cardRow}>
              <span className={styles.sku}>{showSales ? `${product.sold30} sold` : product.sku}</span>
              <ChannelMarks channels={product.channels} />
            </p>
          </div>
        </motion.li>;
      })}
    </AnimatePresence>
  </ul>;
}

function ListView({ products, openId: openProp, selected, money, reduce, sort, showSales, allSelected, someSelected, onOpen, onSelect, onSelectAll, onSort, onReorder, onMove }: ViewProps & {
  sort: ListingSort; allSelected: boolean; someSelected: boolean; onSelectAll: (on: boolean) => void; onSort: (sort: ListingSort) => void; onReorder: (ids: string[]) => void; onMove: (id: string, direction: 1 | -1) => void;
}) {
  const openId = useScreenShell().panelOpen ? openProp : undefined;
  const manual = sort === "featured";
  const sortHead = (label: string, key: ListingSort, alt?: ListingSort) => {
    const on = sort === key || sort === alt;
    return <button type="button" className={styles.headSort} data-on={on || undefined} onClick={() => onSort(alt && sort === key ? alt : key)}>
      {label}{on ? <ChevronDown size={12} strokeWidth={2} data-up={sort === "price-asc" || sort === "stock-asc" || undefined} className={styles.headChevron} aria-hidden="true" /> : null}
    </button>;
  };
  const ariaSort = (keys: ListingSort[]): "ascending" | "descending" | "none" => keys.includes(sort) ? (sort === "price-asc" || sort === "stock-asc" ? "ascending" : "descending") : "none";
  return <div className={styles.table} role="table" aria-label="Products" data-sales={showSales || undefined} data-manual={manual || undefined}>
    <div className={styles.thead} role="row">
      <span role="columnheader" className={styles.cCheck}><SelectBox checked={allSelected} mixed={someSelected} label={allSelected ? "Deselect all products" : "Select all products"} onToggle={on => onSelectAll(someSelected ? true : on)} /></span>
      <span role="columnheader" className={styles.cProduct}>{manual ? <span className={styles.headNote}>Product, drag to reorder</span> : <button type="button" className={styles.headSort} onClick={() => onSort("featured")}>Product</button>}</span>
      <span role="columnheader" className={styles.cStatus}>Status</span>
      <span role="columnheader" className={styles.cStock} aria-sort={ariaSort(["stock-asc"])}>{sortHead("Inventory", "stock-asc")}</span>
      <span role="columnheader" className={styles.cPrice} aria-sort={ariaSort(["price-asc", "price-desc"])}>{sortHead("Price", "price-desc", "price-asc")}</span>
      {showSales && <span role="columnheader" className={styles.cSold} aria-sort={ariaSort(["best-selling"])}>{sortHead("Sold", "best-selling")}</span>}
      <span role="columnheader" className={styles.cChannels}>Channels</span>
    </div>
    {manual
      ? <Reorder.Group as="div" axis="y" values={products.map(product => product.id)} onReorder={onReorder} className={styles.tbody} role="rowgroup">
        {products.map((product, index) => <DragRow key={product.id} product={product} index={index} total={products.length} open={product.id === openId} selected={selected.includes(product.id)} money={money} reduce={reduce} showSales={showSales} onOpen={onOpen} onSelect={onSelect} onMove={onMove} />)}
      </Reorder.Group>
      : <div className={styles.tbody} role="rowgroup">
        <AnimatePresence mode="popLayout" initial={false}>
          {products.map(product => <motion.div key={product.id} layout={reduce ? false : "position"} role="row" className={styles.row} data-open={product.id === openId || undefined} data-selected={selected.includes(product.id) || undefined}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : motionTokens.duration.exit } }} transition={reduce ? instant : motionTokens.spring.smooth}>
            <RowCells product={product} selected={selected.includes(product.id)} open={product.id === openId} money={money} showSales={showSales} onOpen={onOpen} onSelect={onSelect} />
          </motion.div>)}
        </AnimatePresence>
      </div>}
  </div>;
}

function DragRow({ product, index, total, open, selected, money, reduce, showSales, onOpen, onSelect, onMove }: {
  product: Product; index: number; total: number; open: boolean; selected: boolean; money: Intl.NumberFormat; reduce: boolean; showSales: boolean;
  onOpen: (id: string) => void; onSelect: (id: string, on: boolean, shift: boolean) => void; onMove: (id: string, direction: 1 | -1) => void;
}) {
  const controls = useDragControls();
  const [dragging, setDragging] = useState(false);
  return <Reorder.Item as="div" value={product.id} dragListener={false} dragControls={controls} role="row" className={styles.row} data-open={open || undefined} data-selected={selected || undefined} data-dragging={dragging || undefined}
    layout="position" transition={reduce ? instant : motionTokens.spring.smooth} onDragStart={() => setDragging(true)} onDragEnd={() => setDragging(false)}>
    <RowCells product={product} selected={selected} open={open} money={money} showSales={showSales} onOpen={onOpen} onSelect={onSelect}
      handle={<button type="button" className={styles.handle} aria-label={`Reorder ${product.name}, position ${index + 1} of ${total}. Use the arrow keys.`} aria-keyshortcuts="ArrowUp ArrowDown"
        onPointerDown={event => { event.preventDefault(); controls.start(event); }}
        onKeyDown={event => { if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); event.stopPropagation(); onMove(product.id, event.key === "ArrowUp" ? -1 : 1); } }}>
        <GripVertical size={16} strokeWidth={1.75} aria-hidden="true" />
      </button>} />
  </Reorder.Item>;
}

function RowCells({ product, selected, open, money, showSales, onOpen, onSelect, handle }: {
  product: Product; selected: boolean; open: boolean; money: Intl.NumberFormat; showSales: boolean; onOpen: (id: string) => void; onSelect: (id: string, on: boolean, shift: boolean) => void; handle?: ReactNode;
}) {
  const total = stockTotal(product);
  return <>
    <button type="button" className={styles.rowHit} data-card={product.id} aria-label={`Open ${product.name}`} aria-current={open || undefined}
      onClick={event => { if (event.metaKey || event.ctrlKey || event.shiftKey) onSelect(product.id, !selected, event.shiftKey); else onOpen(product.id); }}
      onKeyDown={event => {
        if (event.key === "x" || event.key === "X") { event.preventDefault(); onSelect(product.id, !selected, false); return; }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const rows = [...(event.currentTarget.closest("[role=table]")?.querySelectorAll<HTMLElement>("[data-card]") ?? [])];
        const next = rows[rows.indexOf(event.currentTarget) + (event.key === "ArrowDown" ? 1 : -1)];
        if (next) { event.preventDefault(); next.focus({ preventScroll: true }); next.scrollIntoView({ block: "nearest" }); }
      }} />
    <span role="cell" className={styles.cCheck}>{handle}<SelectBox checked={selected} label={`Select ${product.name}`} onToggle={(on, shift) => onSelect(product.id, on, shift)} /></span>
    <span role="cell" className={styles.cProduct}>
      <span className={styles.rowThumb}><Photo src={product.image} alt="" sizes="40px" /></span>
      <span className={styles.rowName}><span className={styles.rowTitle}>{product.name}</span><span className={styles.sku}>{product.sku}<span className={styles.rowMobileMeta}> · {money.format(product.price)}</span></span></span>
    </span>
    <span role="cell" className={styles.cStatus}><StatusText status={product.status} /></span>
    <span role="cell" className={styles.cStock}>
      <span className={styles.meter} aria-hidden="true"><span style={{ transform: `scaleX(${Math.min(1, total / 80)})` }} data-state={stockState(product)} /></span>
      <StockText product={product} />
    </span>
    <span role="cell" className={styles.cPrice}><span className={styles.priceTag}><span data-sale={product.compareAt ? "" : undefined}>{money.format(product.price)}</span></span></span>
    {showSales && <span role="cell" className={styles.cSold}>{product.sold30}</span>}
    <span role="cell" className={styles.cChannels}><ChannelMarks channels={product.channels} /></span>
  </>;
}

function FloatBar({ reduce, selected, notice, onStatus, onClear, onUndo, onDismiss }: {
  reduce: boolean; selected: number; notice: Notice | null; onStatus: (status: ListingStatus) => void; onClear: () => void; onUndo: () => void; onDismiss: () => void;
}) {
  const key = selected ? "bulk" : notice ? `n${notice.id}` : null;
  return <div className={styles.floatLayer}>
    <AnimatePresence mode="popLayout" initial={false}>
      {key && <motion.div key={key} className={styles.floatBar} role={selected ? "toolbar" : "status"} aria-label={selected ? "Bulk actions" : undefined}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transition: reduce ? instant : { duration: motionTokens.duration.standard, ease: enter } }}
        exit={{ opacity: 0, y: reduce ? 0 : 4, transition: reduce ? instant : { duration: motionTokens.duration.exit } }}>
        {selected ? <>
          <span className={styles.floatText}><Count value={selected} /><span>selected</span></span>
          <span className={styles.floatSep} aria-hidden="true" />
          <Button variant="ghost" size="sm" className={styles.floatButton} aria-label="Set active" onClick={() => onStatus("active")}><CircleCheck size={16} strokeWidth={1.75} aria-hidden="true" /><span className={styles.floatLabel}>Set active</span></Button>
          <Button variant="ghost" size="sm" className={styles.floatButton} aria-label="Move to drafts" onClick={() => onStatus("draft")}><FilePen size={16} strokeWidth={1.75} aria-hidden="true" /><span className={styles.floatLabel}>Move to drafts</span></Button>
          <Button variant="ghost" size="sm" className={styles.floatButton} aria-label="Archive" onClick={() => onStatus("archived")}><Archive size={16} strokeWidth={1.75} aria-hidden="true" /><span className={styles.floatLabel}>Archive</span></Button>
          <Button variant="ghost" size="sm" className={cx(styles.floatButton, styles.floatIcon)} aria-label="Clear selection" aria-keyshortcuts="Escape" onClick={onClear}><X size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
        </> : notice ? <>
          <span className={styles.floatText}>{notice.text}</span>
          {notice.undo && <Button variant="ghost" size="sm" className={styles.floatButton} onClick={onUndo}>Undo</Button>}
          <Button variant="ghost" size="sm" className={cx(styles.floatButton, styles.floatIcon)} aria-label="Dismiss" onClick={onDismiss}><X size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
        </> : null}
      </motion.div>}
    </AnimatePresence>
  </div>;
}

export default ProductListing;
