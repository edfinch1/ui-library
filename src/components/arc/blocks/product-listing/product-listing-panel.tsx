"use client";

import { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { avatar } from "../../lib/media";
import { Avatar } from "../../avatar/avatar";
import { Button } from "../../button/button";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Switch } from "../../switch/switch";
import { channelNames, channelOrder } from "./product-listing-data";
import type { ListingChannel, ListingColor, ListingStatus } from "./product-listing-data";
import type { Product } from "./product-listing-model";
import { LOW_STOCK } from "./product-listing-model";
import { Count, Photo, Stepper, StockText, channelMarks, enter, instant, statusNames, useEdgeFade } from "./product-listing-ui";
import styles from "./product-listing.module.css";

const statusOptions = (["active", "draft", "archived"] as ListingStatus[]).map(id => ({ value: id, label: statusNames[id] }));

/** Day labels for the 14 day sales bars, ending today (Nov 12, 2026). */
const dayLabels = Array.from({ length: 14 }, (_, index) => {
  const date = new Date(Date.UTC(2026, 10, 12 - 13 + index));
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
});

export interface ProductPanelProps {
  product: Product;
  position: { index: number; total: number };
  colors: ListingColor[];
  money: Intl.NumberFormat;
  currencySymbol: string;
  showSales: boolean;
  onStep: (direction: 1 | -1) => void;
  onPatch: (patch: Partial<Product>) => void;
  onStock: (size: string, value: number) => void;
  onChannel: (channel: ListingChannel, on: boolean) => void;
}

export function ProductPanel(props: ProductPanelProps) {
  const { product, position, onStep } = props;
  const reduce = useReducedMotion() ?? false;
  return <div className={styles.panel}>
    <div className={styles.panelBar}>
      <div className={styles.panelNav} role="group" aria-label="Browse products">
          <Button variant="ghost" size="sm" className={styles.iconBtn} aria-label="Previous product" aria-keyshortcuts="K" disabled={position.index <= 0} onClick={() => onStep(-1)}><ChevronUp size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
          <Button variant="ghost" size="sm" className={styles.iconBtn} aria-label="Next product" aria-keyshortcuts="J" disabled={position.index >= position.total - 1} onClick={() => onStep(1)}><ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" /></Button>
      </div>
      <span className={styles.panelPos}>{position.index >= 0 ? <><Count value={position.index + 1} /> of {position.total}</> : "Not in this view"}</span>
    </div>
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.div key={product.id} className={styles.panelSwap}
        initial={{ opacity: 0 }} animate={{ opacity: 1, transition: reduce ? instant : { duration: motionTokens.duration.standard, ease: enter } }}
        exit={{ opacity: 0, transition: reduce ? instant : { duration: motionTokens.duration.exit } }}>
        <PanelBody {...props} reduce={reduce} />
      </motion.div>
    </AnimatePresence>
  </div>;
}

function PanelBody({ product, colors, money, currencySymbol, showSales, onPatch, onStock, onChannel, reduce }: ProductPanelProps & { reduce: boolean }) {
  const scrollRef = useEdgeFade<HTMLDivElement>();
  const [shot, setShot] = useState(0);
  const [name, setName] = useState(product.name);
  const [price, setPrice] = useState(String(product.price));
  const [bar, setBar] = useState<number | null>(null);
  const shots = [product.image, product.hoverImage].filter((value): value is string => Boolean(value));
  const peak = Math.max(1, ...product.sales14);
  const revenue = product.sold30 * product.price;

  const commitPrice = () => {
    const value = Math.round(Number(price.replace(/[^\d.]/g, "")));
    if (Number.isFinite(value) && value > 0) { onPatch({ price: value }); setPrice(String(value)); }
    else setPrice(String(product.price));
  };
  const commitName = () => {
    const value = name.trim();
    if (value) onPatch({ name: value }); else setName(product.name);
  };

  return <div ref={scrollRef} className={styles.panelScroll}>
    <div className={styles.gallery}>
      <div className={styles.galleryMain}>
        {shots.length ? shots.map((src, index) => <motion.div key={src} className={styles.galleryShot} initial={false} animate={{ opacity: shot === index ? 1 : 0 }} transition={reduce ? instant : { duration: motionTokens.duration.standard, ease: enter }} aria-hidden={shot !== index}>
          <Photo src={src} alt={index === 0 ? product.alt : `${product.name}, styled in a room`} sizes="360px" />
        </motion.div>) : <Photo src="" alt="" sizes="360px" />}
      </div>
      {shots.length > 1 && <div className={styles.thumbs} role="radiogroup" aria-label="Photos">
        {shots.map((src, index) => <button key={src} type="button" role="radio" aria-checked={shot === index} aria-label={index === 0 ? "Product photo" : "Room photo"} className={styles.thumbButton} onClick={() => setShot(index)}>
          <Photo src={src} alt="" sizes="48px" />
        </button>)}
      </div>}
    </div>

    <div className={styles.panelHead}>
      <input className={styles.nameInput} value={name} aria-label="Product name" spellCheck={false} onChange={event => setName(event.target.value)} onBlur={commitName}
        onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { setName(product.name); event.currentTarget.blur(); } }} />
      <p className={styles.panelSub}>{product.sku}<span aria-hidden="true">·</span>{product.category}<span aria-hidden="true">·</span>Updated {product.updated}</p>
    </div>

    <div className={styles.statusBlock}>
      <SegmentedControl label="Status" fullWidth value={product.status} options={statusOptions} onValueChange={status => onPatch({ status: status as ListingStatus })} className={styles.statusSeg} />
      {product.status !== "active" && <p className={styles.hint}>{product.status === "draft" ? "Drafts stay off every channel until you set them active." : "Archived products are hidden and keep their sales history."}</p>}
    </div>

    <dl className={styles.facts}>
      <div className={styles.fact}>
        <dt>Price</dt>
        <dd><label className={styles.priceField}><span aria-hidden="true">{currencySymbol}</span>
          <input value={price} inputMode="numeric" aria-label="Price" onChange={event => setPrice(event.target.value)} onBlur={commitPrice} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { setPrice(String(product.price)); event.currentTarget.blur(); } }} />
        </label>{product.compareAt ? <s className={styles.compare}>{money.format(product.compareAt)}</s> : null}</dd>
      </div>
      {showSales && <>
        <div className={styles.fact}><dt>Sold, 30 days</dt><dd><Count value={product.sold30} /></dd></div>
        <div className={styles.fact}><dt>Revenue</dt><dd><Count value={revenue} prefix={currencySymbol} /></dd></div>
      </>}
    </dl>

    {showSales && <section className={styles.block} aria-label="Daily sales">
      <div className={styles.blockHead}><h3>Daily sales</h3><span className={styles.blockMeta}>{bar === null ? "Last 14 days" : `${dayLabels[bar]}, ${product.sales14[bar]} sold`}</span></div>
      {product.sales14.every(value => value === 0) ? <p className={styles.hint}>No sales in the last 14 days</p> : <div className={styles.bars} onPointerLeave={() => setBar(null)}>
        {product.sales14.map((value, index) => <span key={index} className={styles.barCol} data-on={bar === index || undefined} onPointerEnter={() => setBar(index)}>
          <motion.span className={styles.barFill} initial={false} animate={{ scaleY: Math.max(.04, value / peak) }} transition={reduce ? instant : motionTokens.spring.smooth} />
        </span>)}
      </div>}
    </section>}

    <section className={styles.block} aria-label="Inventory">
      <div className={styles.blockHead}><h3>Inventory</h3><StockText product={product} long /></div>
      <ul className={styles.stockRows}>
        {product.sizes.map(entry => {
          const value = product.stock[entry] ?? 0;
          return <li key={entry} className={styles.stockRow}>
            <span className={styles.stockSize}>{product.sizes.length === 1 ? "One size" : `Size ${entry}`}</span>
            <span className={styles.stockMeter} aria-hidden="true"><motion.span initial={false} animate={{ scaleX: Math.min(1, value / 40) }} transition={reduce ? instant : motionTokens.spring.smooth} data-state={value === 0 ? "out" : value <= LOW_STOCK / 2 ? "low" : "ok"} /></span>
            <Stepper value={value} label={product.sizes.length === 1 ? "stock" : `size ${entry} stock`} onChange={next => onStock(entry, next)} />
          </li>;
        })}
      </ul>
      {product.colors.length > 0 && <p className={styles.colorLine}>
        {product.colors.map(id => { const color = colors.find(entry => entry.id === id); return <span key={id} className={styles.colorTag}><span className={styles.swatch} style={{ background: color?.swatch }} aria-hidden="true" />{color?.name ?? id}</span>; })}
      </p>}
    </section>

    <section className={styles.block} aria-label="Sales channels">
      <div className={styles.blockHead}><h3>Sales channels</h3><span className={styles.blockMeta}>{product.channels.length} of {channelOrder.length}</span></div>
      <ul className={styles.channelRows}>
        {channelOrder.map(channel => {
          const Mark = channelMarks[channel];
          return <li key={channel} className={styles.channelRow}>
            <span className={styles.channelMark} data-channel={channel}><Mark size={16} /></span>
            <span className={styles.channelName}>{channelNames[channel]}</span>
            <Switch checked={product.channels.includes(channel)} aria-label={`List on ${channelNames[channel]}`} onCheckedChange={on => onChannel(channel, on)} className={styles.channelSwitch} />
          </li>;
        })}
      </ul>
    </section>

    {product.activity.length > 0 && <section className={styles.block} aria-label="Activity">
      <div className={styles.blockHead}><h3>Activity</h3></div>
      <ol className={styles.activity}>
        {product.activity.map(entry => <li key={entry.id} className={styles.activityRow}>
          <Avatar name={entry.person.replace(/-/g, " ")} src={avatar(entry.person)} size="sm" className={styles.activityFace} aria-hidden="true" />
          <span className={styles.activityText}>{entry.text}</span>
          <span className={styles.activityWhen}>{entry.when}</span>
        </li>)}
      </ol>
    </section>}
  </div>;
}
