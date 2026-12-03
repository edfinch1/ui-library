"use client";

import { useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import Image from "next/image";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDownToLine, Check, ChevronDown, ChevronUp, Truck } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { avatar } from "../../lib/media";
import { AnimatedCounter } from "../../animated-counter/animated-counter";
import { Avatar } from "../../avatar/avatar";
import { Badge } from "../../badge/badge";
import { Button } from "../../button/button";
import { Input } from "../../input/input";
import { Kbd } from "../../kbd/kbd";
import { NumberField } from "../../number-field/number-field";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Switch } from "../../switch/switch";
import { Tooltip } from "../../tooltip/tooltip";
import { cx, dayLabel, levelLabel, levelOf, sum } from "./product-detail-model";
import { LevelIcon, LevelMark, PriceField, Sparkline, VariantThumb, levelTone, sourceMeta, useKeyboardFlag } from "./product-detail-parts";
import type { DetailCtx } from "./product-detail-context";
import styles from "./product-detail.module.css";

/* ------------------------------------------------------------------ Inventory */

export function InventoryView({ ctx }: { ctx: DetailCtx }) {
  const { keys, locations, draft, insights } = ctx;
  const transfer = insights.transfer;
  const incoming = transfer && !ctx.transferReceived ? sum(Object.values(transfer.items)) : 0;
  const onHand = sum(keys.map(ctx.onHand));
  const committed = sum(keys.map(ctx.committed));
  const toName = locations.find(location => location.id === transfer?.to)?.name ?? transfer?.to;
  const cols = `minmax(170px, 1.6fr) repeat(${locations.length}, minmax(72px, 1fr)) 84px 96px`;
  return <div className={styles.stack}>
    <div className={styles.stats}>
      <div className={styles.stat}><span className={styles.statLabel}>On hand</span><span className={styles.statValue}><AnimatedCounter value={onHand} locale={ctx.locale} /></span><span className={styles.statMeta}>Across {locations.length} {locations.length === 1 ? "location" : "locations"}</span></div>
      <div className={styles.stat}><span className={styles.statLabel}>Committed</span><span className={styles.statValue}>{committed}</span><span className={styles.statMeta}>In unfulfilled orders</span></div>
      <div className={styles.stat}><span className={styles.statLabel}>Available</span><span className={styles.statValue}><AnimatedCounter value={onHand - committed} locale={ctx.locale} /></span><span className={styles.statMeta}>Ready to sell</span></div>
      <div className={styles.stat}><span className={styles.statLabel}>Incoming</span><span className={styles.statValue}><AnimatedCounter value={incoming} locale={ctx.locale} /></span><span className={styles.statMeta}>{incoming ? `Expected ${transfer?.eta}` : "Nothing on the way"}</span></div>
    </div>

    {transfer ? <section className={styles.transfer} aria-label={`Transfer ${transfer.id}`}>
      <Truck size={18} strokeWidth={1.75} className={styles.transferIcon} aria-hidden="true" />
      <div className={styles.transferText}>
        <p>Transfer {transfer.id} from {transfer.from} to {toName}</p>
        <p>{Object.entries(transfer.items).map(([key, units]) => `${ctx.variantName(key)}, ${units}`).join("  ·  ")}</p>
      </div>
      <AnimatePresence initial={false} mode="popLayout">
        {ctx.transferReceived
          ? <motion.span key="done" className={styles.received} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: ctx.reduce ? 0 : motionTokens.duration.standard }}><Check size={16} strokeWidth={1.75} aria-hidden="true" />Received today</motion.span>
          : <motion.span key="go" exit={{ opacity: 0, transition: { duration: ctx.reduce ? 0 : motionTokens.duration.exit } }}><Button variant="secondary" size="sm" onClick={ctx.receiveTransfer}><ArrowDownToLine size={16} strokeWidth={1.75} aria-hidden="true" />Mark received</Button></motion.span>}
      </AnimatePresence>
    </section> : null}

    <section className={styles.card} aria-labelledby="pd-stock">
      <div className={styles.cardHead}><h3 id="pd-stock">Stock by location</h3><span className={styles.cardNote}>Open a variant to adjust its stock</span></div>
      <div className={styles.invTable} style={{ ["--inv-cols" as string]: cols }} role="table" aria-labelledby="pd-stock">
        <div className={styles.invHead} role="row">
          <span role="columnheader">Variant</span>
          {locations.map(location => <span role="columnheader" key={location.id}>{location.name}</span>)}
          <span role="columnheader" className={styles.right}>Committed</span>
          <span role="columnheader" className={styles.right}>Available</span>
        </div>
        {keys.map(key => {
          const variant = draft.variants[key];
          const available = ctx.available(key);
          const level = levelOf(available, variant);
          return <div key={key} role="row" className={styles.invRow} aria-selected={key === ctx.selected} onClick={event => { if (!(event.target as HTMLElement).closest("button")) ctx.select(key, { open: true }); }}>
            <span role="rowheader" className={styles.invName}>
              <VariantThumb image={ctx.variantImage(key)} size={28} />
              <button type="button" className={styles.invNameButton} onClick={() => ctx.select(key, { open: true })}>{ctx.variantName(key)}</button>
            </span>
            {locations.map(location => <span role="cell" key={location.id} className={cx(styles.invCell, styles.num)} data-label={location.name}>{ctx.stock[key]?.[location.id] ?? 0}</span>)}
            <span role="cell" className={cx(styles.right, styles.num, styles.muted)} data-label="Committed">{ctx.committed(key)}</span>
            <span role="cell" className={cx(styles.right, styles.invAvail)} data-label="Available"><LevelMark level={level} tracked={variant.track}><span className={styles.num}>{available}</span><span className={styles.srOnly}>{levelLabel(level, variant, available)}</span></LevelMark></span>
          </div>;
        })}
      </div>
    </section>

    <section className={styles.card} aria-labelledby="pd-history">
      <div className={styles.cardHead}><h3 id="pd-history">History</h3></div>
      <ul className={styles.history}>
        <AnimatePresence initial={false}>
          {ctx.activity.slice(0, 7).map(entry => <motion.li key={entry.id} className={styles.historyItem} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: ctx.reduce ? 0 : motionTokens.duration.standard }}>
            <Avatar name={personName(entry.person)} src={avatar(entry.person)} size="sm" aria-hidden="true" />
            <p><span className={styles.historyWho}>{personName(entry.person)}</span> {entry.text}</p>
            <time>{entry.when}</time>
          </motion.li>)}
        </AnimatePresence>
      </ul>
    </section>
  </div>;
}

/* ------------------------------------------------------------------ Analytics */

type Range = "7" | "30" | "90";
type Metric = "revenue" | "units" | "views";

function Chart({ values, labels, format, metric, reduce }: { values: number[]; labels: string[]; format: (value: number) => string; metric: Metric; reduce: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const [keyIndex, setKeyIndex] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const max = Math.max(1, ...values) * 1.12;
  const index = hover ?? keyIndex;
  const n = values.length;
  const ticks = [0, 0.5, 1].map(part => Math.round(max * part));
  const pick = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(n - 1, Math.floor(((event.clientX - rect.left) / rect.width) * n))));
  };
  const onKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const dir = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (dir) { event.preventDefault(); setHover(null); setKeyIndex(current => Math.max(0, Math.min(n - 1, (current ?? n - 1) + (current == null ? 0 : dir)))); }
    else if (event.key === "Home") { event.preventDefault(); setKeyIndex(0); }
    else if (event.key === "End") { event.preventDefault(); setKeyIndex(n - 1); }
    else if (event.key === "Escape") setKeyIndex(null);
  };
  const labelEvery = n <= 7 ? 1 : n <= 30 ? 7 : 21;
  const gap = n <= 7 ? 18 : n <= 30 ? 4 : 1.5;
  const tipLeft = index == null ? 0 : ((index + 0.5) / n) * 100;
  return <div className={styles.chart}>
    <div className={styles.chartAxis} aria-hidden="true">{[...ticks].reverse().map(tick => <span key={tick}>{format(tick)}</span>)}</div>
    <div className={styles.chartBody}>
      <div ref={box} className={styles.chartPlot} tabIndex={0} role="img" aria-label={`${metric} by day. Use the arrow keys to read each day.`} onPointerMove={pick} onPointerLeave={() => setHover(null)} onKeyDown={onKey} onBlur={() => setKeyIndex(null)}>
        <div className={styles.chartGrid} aria-hidden="true"><span /><span /><span /></div>
        <AnimatePresence initial={false} mode="popLayout">
          <motion.div key={`${n}-${metric}`} className={styles.bars} style={{ gap }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reduce ? 0 : motionTokens.duration.exit } }} transition={{ duration: reduce ? 0 : motionTokens.duration.standard }}>
            {values.map((value, i) => <span key={i} className={styles.barCol} data-active={i === index || undefined} data-dim={index != null && i !== index ? "" : undefined}><span className={styles.barFill} style={{ height: `${(value / max) * 100}%` }} /></span>)}
          </motion.div>
        </AnimatePresence>
        {index != null ? <div className={styles.tip} style={{ left: `clamp(64px, ${tipLeft}%, calc(100% - 64px))` }} role="status">
          <span>{labels[index]}</span><span className={styles.num}>{format(values[index])}</span>
        </div> : null}
      </div>
      <div className={styles.chartX} aria-hidden="true">{labels.map((label, i) => <span key={i} style={{ visibility: (n - 1 - i) % labelEvery === 0 ? "visible" : "hidden" }}>{label}</span>)}</div>
    </div>
  </div>;
}

const personName = (id: string) => id.split("-").map(part => part[0].toUpperCase() + part.slice(1)).join(" ");

/** The latest orders for this product, newest first. Refunds are struck through. */
function RecentOrders({ ctx }: { ctx: DetailCtx }) {
  const orders = ctx.insights.orders ?? [];
  return <section className={styles.card} aria-labelledby="pd-orders">
    <div className={styles.cardHead}><h3 id="pd-orders">Recent orders</h3><span className={styles.cardNote}>{orders.length} this week</span></div>
    <ul className={styles.orderList}>
      {orders.slice(0, 5).map(order => <li key={order.id} className={styles.order}>
        <Avatar name={personName(order.customer)} src={avatar(order.customer)} size="sm" aria-hidden="true" />
        <span className={styles.orderText}><span>{personName(order.customer)}</span><span>{order.id}, {ctx.variantName(order.variant)}{order.quantity > 1 ? ` × ${order.quantity}` : ""}</span></span>
        <span className={styles.orderMeta}><span className={styles.num} data-refunded={order.status === "Refunded" || undefined}>{ctx.money.format(order.total)}</span><span>{order.status === "Refunded" ? "Refunded" : order.when}</span></span>
      </li>)}
    </ul>
  </section>;
}

export function AnalyticsView({ ctx }: { ctx: DetailCtx }) {
  const { insights, money, locale } = ctx;
  const [range, setRange] = useState<Range>("30");
  const [metric, setMetric] = useState<Metric>("revenue");
  const days = Number(range);
  const allUnits = insights.dailyUnits ?? [];
  const allViews = insights.dailyViews ?? [];
  const lastDay = insights.lastDay ?? "2026-11-11";
  const units = allUnits.slice(-days);
  const views = allViews.slice(-days);
  const prevUnits = allUnits.slice(-days * 2, -days);
  const price = ctx.averagePrice;
  const series = metric === "revenue" ? units.map(value => value * price) : metric === "units" ? units : views;
  const labels = units.map((_, i) => dayLabel(lastDay, allUnits.length, allUnits.length - days + i, locale, days <= 7));
  const totalUnits = sum(units);
  const totalViews = sum(views);
  const delta = prevUnits.length === days ? Math.round(((totalUnits - sum(prevUnits)) / Math.max(1, sum(prevUnits))) * 100) : null;
  const orders = Math.round(totalUnits * 0.92);
  const scale = days / 30;
  const sources = (insights.sources ?? []).map(source => ({ ...source, visits: Math.round(source.visits * scale), orders: Math.round(source.orders * scale) }));
  const maxVisits = Math.max(1, ...sources.map(source => source.visits));
  const format = metric === "revenue" ? (value: number) => money.format(value) : (value: number) => Math.round(value).toLocaleString(locale);
  const since = dayLabel(lastDay, allUnits.length, allUnits.length - days, locale);

  return <div className={styles.stack}>
    <div className={styles.toolbar}>
      <SegmentedControl label="Range" value={range} onValueChange={value => setRange(value as Range)} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />
      <span className={styles.toolbarNote}>{since} to {dayLabel(lastDay, 1, 0, locale)}</span>
    </div>
    <div className={styles.stats}>
      <div className={styles.stat}><span className={styles.statLabel}>Revenue</span><span className={styles.statValue}><AnimatedCounter value={Math.round(totalUnits * price)} prefix={ctx.symbol} locale={locale} /></span><span className={styles.statMeta}>{delta == null ? "No earlier period to compare" : <><span data-trend={delta >= 0 ? "up" : "down"}>{delta >= 0 ? "+" : ""}{delta}%</span> on the period before</>}</span></div>
      <div className={styles.stat}><span className={styles.statLabel}>Orders</span><span className={styles.statValue}><AnimatedCounter value={orders} locale={locale} /></span><span className={styles.statMeta}>{totalUnits} units</span></div>
      <div className={styles.stat}><span className={styles.statLabel}>Conversion</span><span className={styles.statValue}><AnimatedCounter value={totalViews ? (orders / totalViews) * 100 : 0} decimals={2} suffix="%" locale={locale} /></span><span className={styles.statMeta}>Store average 0.71%</span></div>
      <div className={styles.stat}><span className={styles.statLabel}>Average order</span><span className={styles.statValue}><AnimatedCounter value={orders ? Math.round((totalUnits * price) / orders) : 0} prefix={ctx.symbol} locale={locale} /></span><span className={styles.statMeta}>Including multi lamp orders</span></div>
    </div>
    <section className={styles.card} aria-labelledby="pd-chart">
      <div className={styles.cardHead}>
        <h3 id="pd-chart">{metric === "revenue" ? "Revenue" : metric === "units" ? "Units sold" : "Page views"} by day</h3>
        <SegmentedControl label="Metric" value={metric} onValueChange={value => setMetric(value as Metric)} options={[{ value: "revenue", label: "Revenue" }, { value: "units", label: "Units" }, { value: "views", label: "Views" }]} />
      </div>
      <Chart values={series} labels={labels} format={format} metric={metric} reduce={ctx.reduce} />
    </section>
    <div className={styles.split}>
      <section className={styles.card} aria-labelledby="pd-sources">
        <div className={styles.cardHead}><h3 id="pd-sources">Traffic sources</h3><span className={styles.cardNote}>Visits and orders</span></div>
        <ul className={styles.sources}>
          {sources.map(source => {
            const meta = sourceMeta[source.id];
            return <li key={source.id} className={styles.source}>
              <span className={styles.channelMark} style={{ color: meta.tone }}><meta.Mark size={16} /></span>
              <span className={styles.sourceMain}>
                <span className={styles.sourceTop}><span>{source.label}</span><span className={styles.num}>{source.visits.toLocaleString(locale)}</span></span>
                <span className={styles.meter} aria-hidden="true"><motion.span className={styles.meterFill} data-level="in" initial={false} animate={{ scaleX: source.visits / maxVisits }} transition={ctx.reduce ? { duration: 0 } : motionTokens.spring.smooth} /></span>
              </span>
              <span className={cx(styles.sourceOrders, styles.num)}>{source.orders}<span> orders</span></span>
            </li>;
          })}
        </ul>
      </section>
      <RecentOrders ctx={ctx} />
    </div>
  </div>;
}

/* ------------------------------------------------------------------ Variant panel */

export function VariantPanel({ ctx }: { ctx: DetailCtx }) {
  const { draft, product, locations, keys, money } = ctx;
  const key = ctx.selected;
  const variant = draft.variants[key];
  const flag = useKeyboardFlag();
  if (!variant) return <p className={styles.panelEmpty}>Select a variant to edit it</p>;
  const size = product.sizes.find(item => item.id === variant.sizeId);
  const index = keys.indexOf(key);
  const image = ctx.variantImage(key);
  const available = ctx.available(key);
  const level = levelOf(available, variant);
  const profit = variant.price - variant.cost;
  const margin = variant.price ? Math.round((profit / variant.price) * 100) : 0;
  const totalSold = sum(Object.values(ctx.insights.sold30 ?? {})) || 1;
  const share = (ctx.insights.sold30?.[key] ?? 0) / totalSold;
  const trend = (ctx.insights.dailyUnits ?? []).slice(-30).map(value => value * share);
  const step = (dir: number) => { flag.onKeyDown(); ctx.select(keys[(index + dir + keys.length) % keys.length]); };

  return <div className={styles.panel}>
    <div className={styles.panelHead}>
      <VariantThumb image={image} size={32} />
      <div className={styles.panelTitle}><h2>{ctx.variantName(key)}</h2><p>{size?.note ?? variant.sku}</p></div>
      <div className={styles.panelNav}>
        <span className={styles.num}>{index + 1} of {keys.length}</span>
        <Tooltip content={<span className={styles.tipKey}>Previous variant <Kbd size="sm">K</Kbd></span>}><Button variant="ghost" size="sm" className={styles.panelStep} aria-label="Previous variant" aria-keyshortcuts="K" onClick={() => step(-1)}><ChevronUp size={16} strokeWidth={1.75} aria-hidden="true" /></Button></Tooltip>
        <Tooltip content={<span className={styles.tipKey}>Next variant <Kbd size="sm">J</Kbd></span>}><Button variant="ghost" size="sm" className={styles.panelStep} aria-label="Next variant" aria-keyshortcuts="J" onClick={() => step(1)}><ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" /></Button></Tooltip>
      </div>
    </div>
    <AnimatePresence initial={false} mode="popLayout">
      <motion.div key={key} className={styles.panelBody} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: ctx.reduce || flag.keyboard ? 0 : motionTokens.duration.fast }}>
        {image ? <div className={styles.panelImage}><Image src={image.src} alt={image.alt} fill sizes="320px" draggable={false} /><Badge className={styles.imageBadge} tone={levelTone(level, variant.track)} icon={<LevelIcon level={level} tracked={variant.track} size={14} />}>{levelLabel(level, variant, available)}</Badge></div> : null}

        <section className={styles.panelSection} aria-label="Pricing">
          <h3>Pricing</h3>
          <div className={styles.fieldGrid}>
            <PriceField label="Price" money={money} value={variant.price} onChange={value => ctx.patchVariant(key, { price: value ?? variant.price })} />
            <PriceField label="Compare at" money={money} value={variant.compareAt} optional placeholder="None" onChange={value => ctx.patchVariant(key, { compareAt: value })} />
            {ctx.showCost ? <PriceField label="Cost" money={money} value={variant.cost} onChange={value => ctx.patchVariant(key, { cost: value ?? variant.cost })} /> : null}
          </div>
          {ctx.showCost ? <p className={styles.margin}><span>Profit <span className={styles.num}>{money.format(profit)}</span></span><span>Margin <span className={styles.num} data-low={margin < 40 || undefined}>{margin}%</span></span></p> : null}
          {variant.compareAt != null && variant.compareAt <= variant.price ? <p className={styles.fieldError}>Compare at should be higher than the price</p> : null}
        </section>

        <section className={styles.panelSection} aria-label="Inventory">
          <div className={styles.sectionHead}><h3>Inventory</h3><span className={styles.muted}>{ctx.committed(key)} committed</span></div>
          <div className={styles.locList}>
            {locations.map(location => <NumberField key={location.id} size="sm" label={location.name} min={0} max={999} limitHint={false}
              value={ctx.stock[key]?.[location.id] ?? 0} onValueChange={value => ctx.setUnits(key, location.id, value)} />)}
          </div>
          <div className={styles.switchRow}><span><span id="pd-track">Track quantity</span><span>Shows sold out at zero</span></span><Switch checked={variant.track} onCheckedChange={track => ctx.patchVariant(key, { track })} aria-labelledby="pd-track" /></div>
          <div className={styles.switchRow}><span><span id="pd-oversell">Sell when out of stock</span><span>Orders wait for the next batch</span></span><Switch checked={variant.oversell} disabled={!variant.track} onCheckedChange={oversell => ctx.patchVariant(key, { oversell })} aria-labelledby="pd-oversell" /></div>
        </section>

        <section className={styles.panelSection} aria-label="Identifiers">
          <h3>Identifiers</h3>
          <div className={styles.fieldGrid} data-wide="">
            <Input label="SKU" value={variant.sku} spellCheck={false} onChange={event => ctx.patchVariant(key, { sku: event.target.value.toUpperCase() })} />
            <Input label="Barcode" value={variant.barcode} inputMode="numeric" onChange={event => ctx.patchVariant(key, { barcode: event.target.value.replace(/\D/g, "").slice(0, 13) })} />
          </div>
        </section>

        <section className={styles.panelSection} aria-label="Sales">
          <div className={styles.sectionHead}><h3>Sales, 30 days</h3><span className={styles.num}>{ctx.insights.sold30?.[key] ?? 0} sold</span></div>
          <Sparkline values={trend} className={styles.panelSpark} />
          <p className={styles.muted}>{Math.round(share * 100)}% of this product&apos;s units</p>
        </section>
      </motion.div>
    </AnimatePresence>
  </div>;
}
