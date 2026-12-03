"use client";

import { useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import Image from "next/image";
import { AnimatePresence, motion, Reorder } from "motion/react";
import { ImagePlus, Star, Trash2 } from "lucide-react";
import { motionTokens } from "../../lib/motion-tokens";
import { Input } from "../../input/input";
import { Textarea } from "../../textarea/textarea";
import { TagInput } from "../../tag-input/tag-input";
import SegmentedControl from "../../segmented-control/segmented-control";
import { Switch } from "../../switch/switch";
import { Tooltip } from "../../tooltip/tooltip";
import type { DetailStatus } from "./product-detail-data";
import { spareImages } from "./product-detail-data";
import { cx, levelLabel, levelOf } from "./product-detail-model";
import { LevelMark, VariantThumb, channelMeta, channelOrder, useEdgeFade, useKeyboardFlag } from "./product-detail-parts";
import type { DetailCtx } from "./product-detail-context";
import styles from "./product-detail.module.css";

const MAX_IMAGES = 8;

/* ------------------------------------------------------------------ Media: pick, reorder by drag or Alt+arrows, add, remove */

function MediaEditor({ ctx }: { ctx: DetailCtx }) {
  const { draft, reduce } = ctx;
  const images = draft.images;
  const [activeSrc, setActiveSrc] = useState(images[0]?.src ?? "");
  const active = images.find(image => image.src === activeSrc) ?? images[0];
  const activeIndex = Math.max(0, images.findIndex(image => image.src === active?.src));
  const listRef = useEdgeFade<HTMLUListElement>("x");

  const setImages = (next: typeof images) => ctx.patchDraft({ images: next });
  const move = (from: number, to: number) => {
    if (to < 0 || to >= images.length) return;
    const next = [...images];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    setImages(next);
  };
  const remove = (src: string) => {
    if (images.length <= 1) { ctx.notify("A product needs at least one photo"); return; }
    const index = images.findIndex(image => image.src === src);
    const next = images.filter(image => image.src !== src);
    setImages(next);
    setActiveSrc(next[Math.min(index, next.length - 1)].src);
    ctx.notify("Photo removed");
  };
  const add = () => {
    const spare = spareImages.find(image => !images.some(item => item.src === image.src));
    if (!spare || images.length >= MAX_IMAGES) { ctx.notify(`Up to ${MAX_IMAGES} photos in this preview`); return; }
    setImages([...images, spare]);
    setActiveSrc(spare.src);
  };
  const focusThumb = (src: string) => requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-thumb="${CSS.escape(src)}"]`)?.focus());

  const onThumbKey = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const dir = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (dir && event.altKey) { event.preventDefault(); move(index, index + dir); focusThumb(images[index].src); }
    else if (dir) { event.preventDefault(); const next = images[Math.max(0, Math.min(images.length - 1, index + dir))]; setActiveSrc(next.src); focusThumb(next.src); }
    else if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); remove(images[index].src); }
  };

  return <section className={styles.media} aria-label="Photos">
    <div className={styles.stage}>
      <AnimatePresence initial={false}>
        {active ? <motion.div key={active.src} className={styles.stageImage} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduce ? 0 : motionTokens.duration.standard, ease: [...motionTokens.ease.standard] }}>
          <Image src={active.src} alt={active.alt} fill sizes="320px" draggable={false} priority />
        </motion.div> : null}
      </AnimatePresence>
      <div className={styles.stageBar}>
        {activeIndex === 0 ? <span className={styles.stageTag}>Cover</span> : <button type="button" className={styles.stageButton} onClick={() => { move(activeIndex, 0); ctx.notify("Set as cover photo"); }}>Make cover</button>}
        <Tooltip content="Remove photo"><button type="button" className={cx(styles.stageButton, styles.stageIcon)} aria-label="Remove this photo" onClick={() => active && remove(active.src)}><Trash2 size={16} strokeWidth={1.75} aria-hidden="true" /></button></Tooltip>
      </div>
    </div>
    <div className={styles.thumbRow}>
      <Reorder.Group as="ul" ref={listRef} axis="x" values={images} onReorder={setImages} className={styles.thumbs} aria-label="Photo order. Alt and arrow keys move a photo.">
        {images.map((image, index) => <Reorder.Item as="li" key={image.src} value={image} className={styles.thumbItem} transition={reduce ? { duration: 0 } : motionTokens.spring.smooth} whileDrag={{ scale: 1.04, zIndex: 2 }}>
          <button type="button" data-thumb={image.src} className={styles.thumb} aria-current={image.src === active?.src || undefined} aria-label={`Photo ${index + 1} of ${images.length}${index === 0 ? ", cover" : ""}`} onClick={() => setActiveSrc(image.src)} onKeyDown={event => onThumbKey(event, index)}>
            <Image src={image.src} alt="" fill sizes="56px" draggable={false} />
          </button>
        </Reorder.Item>)}
      </Reorder.Group>
      <Tooltip content="Add photo"><button type="button" className={styles.thumbAdd} aria-label="Add photo" onClick={add} disabled={images.length >= MAX_IMAGES}><ImagePlus size={16} strokeWidth={1.75} aria-hidden="true" /></button></Tooltip>
    </div>
    <p className={styles.caption}>{images.length} photos. Drag to reorder; the first is the cover.</p>
  </section>;
}

/* ------------------------------------------------------------------ Details: title, status, description, tags, facts */

const statusOptions: { value: DetailStatus; label: string }[] = [{ value: "active", label: "Active" }, { value: "draft", label: "Draft" }, { value: "archived", label: "Archived" }];

function DetailsCard({ ctx }: { ctx: DetailCtx }) {
  const { draft, product, insights } = ctx;
  const statusNote = draft.status === "active" ? `Live on ${draft.channels.length} ${draft.channels.length === 1 ? "channel" : "channels"}` : draft.status === "draft" ? "Hidden from every channel" : "Archived products stay in old orders";
  return <section className={styles.details} aria-label="Product details">
    <Input label="Title" value={draft.name} spellCheck={false} onChange={event => ctx.patchDraft({ name: event.target.value })} onBlur={event => { if (!event.target.value.trim()) ctx.patchDraft({ name: product.name }); }} />
    <div className={styles.statusField} role="group" aria-labelledby="pd-status">
      <span id="pd-status" className={styles.fieldLabel}>Status</span>
      <div className={styles.statusRow}>
        <SegmentedControl label="Status" options={statusOptions} value={draft.status} onValueChange={status => ctx.patchDraft({ status: status as DetailStatus })} />
        <span className={styles.statusNote}>{statusNote}</span>
      </div>
    </div>
    <Textarea label="Description" rows={3} value={draft.summary} className={styles.summary} onChange={event => ctx.patchDraft({ summary: event.target.value })}
      description={`${draft.summary.length} characters${draft.summary.length < 80 ? ", aim for 80 or more" : ""}`} />
    <TagInput label="Tags" value={draft.tags} placeholder="Add a tag" onValueChange={tags => ctx.patchDraft({ tags: tags.map(tag => tag ? tag[0].toUpperCase() + tag.slice(1) : tag) })} />
    <dl className={styles.facts}>
      <div><dt>Collection</dt><dd>{product.collection}</dd></div>
      <div><dt>Vendor</dt><dd>{insights.vendor ?? "Fernhill"}</dd></div>
      <div><dt>Type</dt><dd>{insights.type ?? "Product"}</dd></div>
      <div><dt>Rating</dt><dd className={styles.rating}><Star size={16} strokeWidth={1.75} aria-hidden="true" />{product.rating.toFixed(1)}<span>{product.reviewCount} reviews</span></dd></div>
    </dl>
  </section>;
}

/* ------------------------------------------------------------------ Variants: a listbox; arrows and J/K move the selection */

export function VariantRows({ ctx, compactHead }: { ctx: DetailCtx; compactHead?: boolean }) {
  const { product, draft, money } = ctx;
  const [finish, setFinish] = useState<string>("all");
  const [lowOnly, setLowOnly] = useState(false);
  const flag = useKeyboardFlag();
  const rows = ctx.keys.filter(key => (finish === "all" || draft.variants[key].finishId === finish) && (!lowOnly || levelOf(ctx.available(key), draft.variants[key]) !== "in"));
  const maxUnits = Math.max(12, ...ctx.keys.map(key => ctx.onHand(key)));
  const onKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const dir = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (dir && rows.length) {
      event.preventDefault();
      flag.onKeyDown();
      const index = rows.indexOf(ctx.selected);
      ctx.select(rows[index < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, index + dir))]);
    } else if (event.key === "Enter") { event.preventDefault(); ctx.select(ctx.selected, { open: true }); }
    else if (event.key === "Home" && rows.length) { event.preventDefault(); ctx.select(rows[0]); }
    else if (event.key === "End" && rows.length) { event.preventDefault(); ctx.select(rows[rows.length - 1]); }
  };
  return <section className={styles.card} aria-labelledby="pd-variants">
    <div className={styles.cardHead}>
      <h3 id="pd-variants">Variants <span className={styles.count}>{ctx.keys.length}</span></h3>
      <div className={styles.cardTools}>
        {!compactHead ? <SegmentedControl label="Finish" value={finish} onValueChange={setFinish} options={[{ value: "all", label: "All" }, ...product.finishes.map(item => ({ value: item.id, label: item.name }))]} /> : null}
        <Switch label="Low stock" checked={lowOnly} onCheckedChange={setLowOnly} className={styles.lowSwitch} />
      </div>
    </div>
    <div className={styles.vHead} aria-hidden="true"><span>Variant</span><span>Price</span><span>Available</span><span className={styles.vSold}>Sold, 30d</span><span>Status</span></div>
    <div className={styles.vList} role="listbox" aria-label="Variants" tabIndex={0} aria-activedescendant={rows.includes(ctx.selected) ? `pd-v-${ctx.selected}` : undefined} onKeyDown={onKey} onPointerDown={flag.onPointerDown}>
      {rows.length === 0 ? <p className={styles.empty}>No variants are low on stock</p> : rows.map(key => {
        const variant = draft.variants[key];
        const available = ctx.available(key);
        const level = levelOf(available, variant);
        const units = ctx.onHand(key);
        return <div key={key} id={`pd-v-${key}`} role="option" aria-selected={key === ctx.selected} className={styles.vRow} data-variant={key} onClick={() => ctx.select(key, { open: true })}>
          <span className={styles.vName}>
            <VariantThumb image={ctx.variantImage(key)} />
            <span className={styles.vText}><span>{ctx.variantName(key)}</span><span className={styles.vSku}>{variant.sku}</span></span>
          </span>
          <span className={styles.vPrice}>{money.format(variant.price)}{variant.compareAt && variant.compareAt > variant.price ? <s>{money.format(variant.compareAt)}</s> : null}</span>
          <span className={styles.vStock}>
            <span className={styles.vUnits}>{variant.track ? available : "Not tracked"}</span>
            {variant.track ? <span className={styles.meter} aria-hidden="true"><motion.span className={styles.meterFill} data-level={level} initial={false} animate={{ scaleX: Math.min(1, units / maxUnits) }} transition={ctx.reduce ? { duration: 0 } : motionTokens.spring.snappy} /></span> : null}
          </span>
          <span className={cx(styles.vSold, styles.num)}>{ctx.insights.sold30?.[key] ?? 0}</span>
          <LevelMark level={level} tracked={variant.track}>{levelLabel(level, variant, available)}</LevelMark>
        </div>;
      })}
    </div>
  </section>;
}

/* ------------------------------------------------------------------ Sales channels */

function Channels({ ctx }: { ctx: DetailCtx }) {
  const { draft } = ctx;
  const toggle = (id: typeof channelOrder[number], on: boolean) => {
    ctx.patchDraft({ channels: on ? channelOrder.filter(entry => entry === id || draft.channels.includes(entry)) : draft.channels.filter(entry => entry !== id) });
  };
  return <section className={styles.card} aria-labelledby="pd-channels">
    <div className={styles.cardHead}><h3 id="pd-channels">Sales channels <span className={styles.count}>{draft.channels.length} of {channelOrder.length}</span></h3></div>
    <ul className={styles.channelList}>
      {channelOrder.map(id => {
        const meta = channelMeta[id];
        const on = draft.channels.includes(id);
        return <li key={id} className={styles.channel}>
          <span className={styles.channelMark} style={{ color: meta.tone }}><meta.Mark size={16} /></span>
          <span className={styles.channelText}><span>{meta.name}</span><span>{on ? (draft.status === "active" ? meta.detail : "Waiting for the product to be active") : "Not listed"}</span></span>
          <Switch checked={on} onCheckedChange={next => toggle(id, next)} aria-label={`List on ${meta.name}`} />
        </li>;
      })}
    </ul>
  </section>;
}

export function OverviewView({ ctx }: { ctx: DetailCtx }) {
  return <div className={styles.overview}>
    <div className={styles.hero}>
      <MediaEditor ctx={ctx} />
      <DetailsCard ctx={ctx} />
    </div>
    <VariantRows ctx={ctx} />
    <Channels ctx={ctx} />
  </div>;
}
