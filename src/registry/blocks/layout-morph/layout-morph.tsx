"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type FocusEvent, type KeyboardEvent } from "react";
import { MotionConfig, motion, useReducedMotion } from "motion/react";
import { Check, Dna, GalleryHorizontalEnd, Layers, LayoutDashboard, LayoutGrid, List, Plus, X, type LucideIcon } from "lucide-react";
import { motionTokens } from "@/lib/motion-tokens";
import { ITEMS, STAT_LABELS, SUMMARY, formatStat, money, type MorphItem } from "./morph-data";
import { MorphEngine, pileStyle, type LayoutId } from "./morph-engine";
import styles from "./layout-morph.module.css";

const VIEWS: { id: LayoutId; label: string; Icon: LucideIcon; hint: string }[] = [
  { id: "grid", label: "Grid", Icon: LayoutGrid, hint: "Click a card to open it" },
  { id: "masonry", label: "Masonry", Icon: LayoutDashboard, hint: "Every piece keeps its own proportions" },
  { id: "list", label: "List", Icon: List, hint: "Each piece with its maker and price" },
  { id: "stack", label: "Stack", Icon: Layers, hint: "Hover the fan to pull a card up" },
  { id: "carousel", label: "Carousel", Icon: GalleryHorizontalEnd, hint: "Drag or swipe, it settles on the nearest card" },
  { id: "helix", label: "Helix", Icon: Dna, hint: "Drag to spin, throw it to keep it turning" },
];
const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const N = ITEMS.length;
const PIECES = ITEMS.filter(item => item.kind !== "maker").length;
const MAKERS = N - PIECES;

type Focus = { hover: number; key: number; front: number; tag: number };
/** Hover, keyboard and front changes re-render only the panel and the tag, never the gallery. */
function createStore() {
  let state: Focus = { hover: -1, key: -1, front: -1, tag: -1 };
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch: Partial<Focus>) {
      const next = { ...state, ...patch };
      if (next.hover === state.hover && next.key === state.key && next.front === state.front && next.tag === state.tag) return;
      state = next;
      subs.forEach(fn => fn());
    },
    subscribe(fn: () => void) { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}
type Store = ReturnType<typeof createStore>;

const byLine = (item: MorphItem) => (item.kind === "maker" ? `${item.by}, ${item.meta}` : `By ${item.by}`);
const valueLine = (item: MorphItem) => (item.kind === "maker" ? `${item.stats[0]} ${item.stats[0] === 1 ? "piece" : "pieces"}` : money(item.stats[0]));
const labelFor = (item: MorphItem) => (item.kind === "maker" ? `${item.name}, ${item.by} in ${item.meta}` : `${item.name} by ${item.by}, ${money(item.stats[0])}`);

/** Digits roll on wheels keyed by place value; new wheels roll up from zero as they mount. */
function Roll({ text }: { text: string }) {
  const chars = [...text];
  return <span className={styles.roll}>
    <span className={styles.srOnly}>{text}</span>
    <span className={styles.rollVisual} aria-hidden="true">
      {chars.map((ch, i) => {
        const place = chars.length - 1 - i;
        if (ch < "0" || ch > "9") return <span key={`s${place}`} className={styles.sym}>{ch}</span>;
        return <span key={`d${place}`} className={styles.wheel}>
          <span className={styles.strip} style={{ "--d": ch, "--i": i } as CSSProperties}>{DIGITS.map(d => <span key={d}>{d}</span>)}</span>
        </span>;
      })}
    </span>
  </span>;
}

function Panel({ store, open }: { store: Store; open: number }) {
  const s = useSyncExternalStore(store.subscribe, store.get, store.get);
  const idx = open >= 0 ? open : s.hover >= 0 ? s.hover : s.key >= 0 ? s.key : s.front;
  const item = idx >= 0 ? ITEMS[idx] : null;
  const kind = item ? item.kind : "summary";
  const values = item ? item.stats : SUMMARY;
  return <div className={styles.panel}>
    <div className={styles.panelWho}>
      <span key={item?.id ?? "summary"} className={styles.swap}>
        <span className={styles.panelName}>{item ? item.name : "Autumn edit"}</span>
        <span className={styles.panelMeta}>{item ? byLine(item) : "Hover a card for its details"}</span>
      </span>
    </div>
    {STAT_LABELS[kind].map((label, k) => <div key={k} className={styles.stat}>
      <span className={styles.statLabel}><span key={label} className={styles.swap}>{label}</span></span>
      <span className={styles.statValue}><Roll text={formatStat(kind, k, values[k])} /></span>
    </div>)}
  </div>;
}

function TagContent({ store }: { store: Store }) {
  const { tag } = useSyncExternalStore(store.subscribe, store.get, store.get);
  const item = tag >= 0 ? ITEMS[tag] : null;
  if (!item) return null;
  return <>
    <span className={styles.tagName}>{item.name}</span>
    <span className={styles.tagMeta}>{item.kind === "maker" ? `${item.by}, ${item.meta}` : `${money(item.stats[0])} · ${item.by}`}</span>
  </>;
}

/** Every text variant lives in its own layer at a fixed size, so cards resize without stretching type. */
function CardFace({ item }: { item: MorphItem }) {
  const maker = item.kind === "maker";
  return <>
    <span className={styles.media} data-part="media">
      {item.image
        ? <Image src={item.image} alt="" fill loading="eager" draggable={false} sizes={maker ? "(max-width: 720px) 90vw, 240px" : "(max-width: 720px) 90vw, 600px"} className={styles.img} data-maker={maker} />
        : <span className={styles.cover}><span className={styles.coverName}>{item.name}</span><span className={styles.coverPrice}>{money(item.stats[0])}</span></span>}
    </span>
    <span className={`${styles.cap} ${styles.capCompact}`} data-part="cap">
      <span className={styles.capTitle}>{item.name}</span>
      <span className={styles.capMeta}>{maker ? item.by : money(item.stats[0])}</span>
    </span>
    <span className={`${styles.cap} ${styles.capRow}`} data-part="cap">
      <span className={styles.rowText}>
        <span className={styles.rowTitle}>{item.name}</span>
        <span className={styles.capMeta}>{maker ? `${item.by} · ${item.meta}` : `${item.by} · ${item.meta}`}</span>
      </span>
      <span className={styles.rowValue}>{valueLine(item)}</span>
    </span>
    <span className={`${styles.cap} ${styles.capDetail}`} data-part="cap">
      <span className={styles.detailTop}><span className={styles.detailTitle}>{item.name}</span><span className={styles.detailValue}>{valueLine(item)}</span></span>
      <span className={styles.capMeta}>{byLine(item)}</span>
    </span>
    <span className={`${styles.cap} ${styles.sheet}`} data-part="cap" data-variant={item.kind === "photo" ? "hero" : "profile"}>
      <span className={styles.sheetTitle}>{item.name}</span>
      <span className={styles.sheetBy}>{maker ? `${item.by} in ${item.meta}` : `${byLine(item)} · ${item.meta}`}</span>
      <span className={styles.sheetDesc}>{item.desc}</span>
      <span className={styles.facts}>
        {item.facts.map(([k, v]) => <span key={k} className={styles.fact}><span className={styles.factKey}>{k}</span><span className={styles.factValue}>{v}</span></span>)}
      </span>
    </span>
  </>;
}

export function LayoutMorph() {
  const headingId = useId();
  const dialogTitleId = useId();
  const pillId = useId();
  const reduced = useReducedMotion() ?? false;
  const [store] = useState(createStore);
  const [layout, setLayout] = useState<LayoutId>("grid");
  const [open, setOpen] = useState(-1);
  const [shown, setShown] = useState(-1);
  const [focusIndex, setFocusIndex] = useState(2);
  const [saved, setSaved] = useState<ReadonlySet<string>>(() => new Set());
  const [announce, setAnnounce] = useState("");
  const stageRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const tagRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const cardsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const segRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const engineRef = useRef<MorphEngine | null>(null);
  const backdropRef = useRef<() => void>(() => {});
  const returningRef = useRef(false);

  useEffect(() => {
    const stage = stageRef.current, world = worldRef.current;
    if (!stage || !world) return;
    const engine = new MorphEngine({
      stage, world, tag: tagRef.current,
      cards: cardsRef.current.filter((c): c is HTMLButtonElement => !!c),
      kinds: ITEMS.map(item => item.kind),
      aspects: ITEMS.map(item => item.aspect),
      onFront: i => store.set({ front: i }),
      onBackdrop: () => backdropRef.current(),
      onTag: i => store.set({ tag: i }),
    });
    engineRef.current = engine;
    return () => { engine.destroy(); engineRef.current = null; };
  }, [store]);

  useEffect(() => { engineRef.current?.setReduced(reduced); }, [reduced]);
  useEffect(() => { if (open >= 0) closeRef.current?.focus({ preventScroll: true }); }, [open]);

  const view = VIEWS.find(v => v.id === layout)!;
  const current = shown >= 0 ? ITEMS[shown] : null;
  const isSaved = current ? saved.has(current.id) : false;

  function closeItem(returnFocus: boolean) {
    if (open < 0) return;
    const i = open;
    engineRef.current?.close();
    setOpen(-1);
    setFocusIndex(i);
    setAnnounce(`${ITEMS[i].name} closed`);
    if (returnFocus) { returningRef.current = true; cardsRef.current[i]?.focus({ preventScroll: true }); returningRef.current = false; }
  }
  useEffect(() => { backdropRef.current = () => closeItem(false); });

  function changeLayout(next: LayoutId, from: { x: number; y: number } | { item: number } | null) {
    if (next === layout) return;
    const s = store.get();
    const item = s.hover >= 0 ? s.hover : s.key;
    if (open >= 0) setOpen(-1);
    setLayout(next);
    engineRef.current?.setLayout(next, item >= 0 ? { item } : from);
    setAnnounce(`${VIEWS.find(v => v.id === next)!.label} view`);
  }

  function segmentOrigin(j: number) {
    const b = segRefs.current[j]?.getBoundingClientRect(), s = stageRef.current?.getBoundingClientRect();
    if (!b || !s) return null;
    return { x: b.left + b.width / 2 - (s.left + s.width / 2), y: -s.height / 2 };
  }

  function onTabsKey(e: KeyboardEvent<HTMLDivElement>) {
    const keys = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(e.key)) return;
    e.preventDefault();
    const cur = VIEWS.findIndex(v => v.id === layout);
    const j = e.key === "Home" ? 0 : e.key === "End" ? VIEWS.length - 1 : (cur + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : VIEWS.length - 1)) % VIEWS.length;
    segRefs.current[j]?.focus();
    changeLayout(VIEWS[j].id, segmentOrigin(j));
  }

  function onStageKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape" && open >= 0) { e.preventDefault(); closeItem(true); return; }
    const target = e.target as HTMLElement;
    if (!target.dataset.card || open >= 0) return;
    const index = Number(target.dataset.index);
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const cur = VIEWS.findIndex(v => v.id === layout);
      changeLayout(VIEWS[(cur + (e.key === "ArrowRight" ? 1 : VIEWS.length - 1)) % VIEWS.length].id, { item: index });
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      const j = e.key === "Home" ? 0 : e.key === "End" ? N - 1 : Math.min(N - 1, Math.max(0, index + (e.key === "ArrowDown" ? 1 : -1)));
      cardsRef.current[j]?.focus({ preventScroll: true });
    }
  }

  function onCardClick(i: number) {
    const engine = engineRef.current;
    if (!engine || engine.takeClick() || open >= 0) return;
    if (layout === "carousel" && engine.frontIndex() !== i) { engine.toFront(i); return; }
    setFocusIndex(i);
    engine.open(i);
    setOpen(i);
    setShown(i);
    setAnnounce(`${ITEMS[i].name} opened`);
  }

  function onCardFocus(i: number, e: FocusEvent<HTMLButtonElement>) {
    setFocusIndex(i);
    const visible = e.currentTarget.matches(":focus-visible");
    store.set({ key: visible ? i : -1 });
    engineRef.current?.focusItem(i, visible, !returningRef.current);
  }

  function onCardBlur(i: number) {
    if (store.get().key === i) store.set({ key: -1 });
    engineRef.current?.blurItem(i);
  }

  function toggleSaved(item: MorphItem) {
    const has = saved.has(item.id);
    const next = new Set(saved);
    if (has) next.delete(item.id); else next.add(item.id);
    setSaved(next);
    const maker = item.kind === "maker";
    setAnnounce(maker ? (has ? `Unfollowed ${item.name}` : `Following ${item.name}`) : has ? `${item.name} removed from your bag` : `${item.name} added to your bag`);
  }

  return <section className={styles.root} aria-labelledby={headingId}>
    <header className={styles.header}>
      <h2 id={headingId} className={styles.title}>One collection, six ways to browse</h2>
      <p className={styles.lede}>The Kiln &amp; Loom autumn edit: {PIECES} pieces from {MAKERS} makers. Switch the view and every card travels to its new place.</p>
    </header>

    <div className={styles.toolbar}>
      <MotionConfig reducedMotion="user">
        <div role="radiogroup" aria-label="Gallery view" className={styles.tabs} onKeyDown={onTabsKey}>
          {VIEWS.map((v, j) => {
            const active = v.id === layout;
            return <button key={v.id} ref={el => { segRefs.current[j] = el; }} type="button" role="radio" aria-checked={active} aria-label={v.label} tabIndex={active ? 0 : -1} className={styles.tab} onClick={() => changeLayout(v.id, segmentOrigin(j))}>
              {active && <motion.span layoutId={pillId} className={styles.tabPill} transition={motionTokens.spring.snappy} />}
              <v.Icon aria-hidden="true" className={styles.tabIcon} />
              <span className={styles.tabLabel} aria-hidden="true">{v.label}</span>
            </button>;
          })}
        </div>
      </MotionConfig>
      <p className={styles.hint}><span key={layout} className={styles.swap}>{view.hint}</span></p>
    </div>

    <div
      ref={stageRef}
      className={styles.stage}
      role="group"
      aria-roledescription="gallery"
      aria-label={`Kiln & Loom autumn edit in ${view.label.toLowerCase()} view: ${N} cards, ${PIECES} pieces and ${MAKERS} makers. Left and right arrows change the view, up and down move between cards, Enter opens one.`}
      data-layout="grid"
      onKeyDown={onStageKeyDown}
    >
      <div ref={worldRef} className={styles.world}>
        {ITEMS.map((item, i) => <button
          key={item.id}
          ref={el => { cardsRef.current[i] = el; }}
          type="button"
          className={styles.card}
          style={pileStyle(i, N) as CSSProperties}
          data-card="true"
          data-index={i}
          data-kind={item.kind}
          tabIndex={open < 0 && i === focusIndex ? 0 : -1}
          aria-label={labelFor(item)}
          aria-hidden={open >= 0 ? true : undefined}
          onClick={() => onCardClick(i)}
          onPointerEnter={e => { if (e.pointerType === "mouse") { store.set({ hover: i }); engineRef.current?.hover(i); } }}
          onPointerLeave={() => { if (store.get().hover === i) store.set({ hover: -1 }); engineRef.current?.unhover(i); }}
          onFocus={e => onCardFocus(i, e)}
          onBlur={() => onCardBlur(i)}
        >
          <CardFace item={item} />
        </button>)}
      </div>

      <div ref={tagRef} className={styles.tag} aria-hidden="true"><TagContent store={store} /></div>

      <div className={styles.overlay} data-show={open >= 0} data-variant={current?.kind === "photo" ? "hero" : "profile"} role="dialog" aria-labelledby={dialogTitleId} aria-hidden={open < 0} inert={open < 0}>
        {current && <>
          <h3 id={dialogTitleId} className={styles.srOnly}>{current.name}</h3>
          <p className={styles.srOnly}>{`${byLine(current)}. ${current.desc} ${current.facts.map(([k, v]) => `${k}: ${v}`).join(", ")}.`}</p>
          <button ref={closeRef} type="button" className={styles.close} aria-label={`Close ${current.name}`} onClick={() => closeItem(true)}><X aria-hidden="true" /></button>
          <button type="button" className={styles.action} data-done={isSaved} aria-pressed={isSaved} onClick={() => toggleSaved(current)}>
            <span key={String(isSaved)} className={styles.actionInner}>
              {isSaved ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
              {current.kind === "maker" ? (isSaved ? "Following" : "Follow") : isSaved ? "Added to bag" : "Add to bag"}
            </span>
          </button>
        </>}
      </div>
    </div>

    <Panel store={store} open={open} />

    <div className={styles.srOnly}><table>
      <caption>Kiln &amp; Loom autumn edit</caption>
      <thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Maker or craft</th><th scope="col">Price or pieces</th><th scope="col">Details</th></tr></thead>
      <tbody>
        {ITEMS.map(item => <tr key={item.id}>
          <th scope="row">{item.name}</th>
          <td>{item.kind === "maker" ? "Maker" : "Piece"}</td>
          <td>{item.kind === "maker" ? `${item.by}, ${item.meta}` : item.by}</td>
          <td>{valueLine(item)}</td>
          <td>{item.facts.map(([k, v]) => `${k}: ${v}`).join(", ")}</td>
        </tr>)}
      </tbody>
    </table></div>
    <p className={styles.srOnly} aria-live="polite">{announce}</p>
  </section>;
}

export default LayoutMorph;
