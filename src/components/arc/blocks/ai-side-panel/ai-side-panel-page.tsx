"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { AnimatePresence, animate, motion } from "motion/react";
import type { AnimationPlaybackControls } from "motion/react";
import { ClaudeMark } from "./ai-side-panel-marks";
import type { PageBlock, PanelPage, PanelSelection } from "./ai-side-panel-sample";
import styles from "./ai-side-panel.module.css";
import { motionTokens } from "../../lib/motion-tokens";

const easeOut = motionTokens.ease.standard;
const settle = { ...motionTokens.spring.smooth } as const;

/** Holds the block's height while its content is replaced, then follows the new height on a critically damped spring. Width driven reflows stay instant. */
function HeightFollow({ contentKey, reduced, children }: { contentKey: string; reduced: boolean; children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  const key = useRef(contentKey);
  const running = useRef<AnimationPlaybackControls | null>(null);

  useEffect(() => {
    const node = inner.current;
    if (!node) return;
    height.current = node.offsetHeight;
    const observer = new ResizeObserver(() => { height.current = node.offsetHeight; });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (key.current === contentKey) return;
    key.current = contentKey;
    const box = outer.current, node = inner.current;
    if (!box || !node) return;
    const from = running.current ? box.getBoundingClientRect().height : height.current + parseFloat(getComputedStyle(box).paddingTop) * 2;
    running.current?.stop();
    const to = node.offsetHeight + parseFloat(getComputedStyle(box).paddingTop) * 2;
    if (reduced || !from || Math.abs(from - to) < 1) { box.style.height = ""; running.current = null; return; }
    const controls = animate(box, { height: [`${from}px`, `${to}px`] }, settle);
    running.current = controls;
    controls.then(() => { if (running.current === controls) { box.style.height = ""; running.current = null; } });
  }, [contentKey, reduced]);

  return <div ref={outer} className={styles.blockBox}><div ref={inner} className={styles.blockInner}>{children}</div></div>;
}

function BlockContent({ block }: { block: PageBlock }) {
  if (block.kind === "heading") return <h2 className={styles.docHeading}>{block.text}</h2>;
  if (block.kind === "paragraph") return <p className={styles.docText}>{block.text}</p>;
  return <table className={styles.docTable} aria-label={block.label}>
    <thead><tr>{block.columns.map((column, index) => <th key={column} scope="col" data-numeric={index > 1 || undefined}>{column}</th>)}</tr></thead>
    <tbody>{block.rows.map(row => <tr key={row[0]}>{row.map((cell, index) => index === 0 ? <th key={index} scope="row">{cell}</th> : <td key={index} data-numeric={index > 1 || undefined}>{cell}</td>)}</tr>)}</tbody>
  </table>;
}

function Block({ block, flash, inContext, reduced }: { block: PageBlock; flash: number; inContext: boolean; reduced: boolean }) {
  const version = JSON.stringify(block);
  return <div className={styles.block} data-block={block.id} data-kind={block.kind} data-context={inContext || undefined}>
    <HeightFollow contentKey={version} reduced={reduced}>
      {flash ? <span key={flash} className={styles.sweep} aria-hidden="true" /> : null}
      <AnimatePresence initial={false} mode="popLayout">
        <motion.div
          key={version}
          className={styles.blockBody}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: reduced ? 0 : motionTokens.duration.standard, delay: reduced ? 0 : 0.08, ease: easeOut } }}
          exit={{ opacity: 0, transition: { duration: reduced ? 0 : motionTokens.duration.instant } }}
        >
          <BlockContent block={block} />
        </motion.div>
      </AnimatePresence>
    </HeightFollow>
  </div>;
}

export interface PageViewProps {
  page: PanelPage;
  flash: { blockId: string; n: number } | null;
  contextBlockId?: string;
  reduced: boolean;
  onAskSelection: (selection: PanelSelection) => void;
}

/** The page the assistant reads. Selecting text shows a small "Ask about selection" button next to the selection's end. */
export function PageView({ page, flash, contextBlockId, reduced, onAskSelection }: PageViewProps) {
  const docRef = useRef<HTMLElement>(null);
  const [ask, setAsk] = useState<{ selection: PanelSelection; x: number; y: number; n: number } | null>(null);

  const evaluate = useCallback(() => {
    const doc = docRef.current, selection = window.getSelection();
    if (!doc || !selection || !selection.rangeCount || selection.isCollapsed) { setAsk(null); return; }
    const range = selection.getRangeAt(0);
    if (!doc.contains(range.commonAncestorContainer)) { setAsk(null); return; }
    const text = selection.toString().replace(/\s+/g, " ").trim();
    if (text.length < 2) { setAsk(null); return; }
    const start = range.startContainer.nodeType === 1 ? range.startContainer as Element : range.startContainer.parentElement;
    const id = start?.closest<HTMLElement>("[data-block]")?.dataset.block;
    const block = page.blocks.find(item => item.id === id);
    const label = !block ? "Title" : block.kind === "heading" ? block.text : block.label;
    const rects = range.getClientRects();
    const rect = rects[rects.length - 1] ?? range.getBoundingClientRect();
    const box = doc.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.right - box.left - 24, box.width - 168));
    setAsk(current => ({ selection: { blockId: block?.id ?? "title", label, text: text.slice(0, 400) }, x, y: rect.bottom - box.top + 8, n: (current?.n ?? 0) + 1 }));
  }, [page]);

  useEffect(() => {
    const onChange = () => { const selection = window.getSelection(); if (!selection || selection.isCollapsed) setAsk(null); };
    document.addEventListener("selectionchange", onChange);
    return () => document.removeEventListener("selectionchange", onChange);
  }, []);

  return <article ref={docRef} className={styles.doc} onPointerUp={() => requestAnimationFrame(evaluate)} onKeyUp={event => { if (event.shiftKey) evaluate(); }}>
    <header className={styles.docHead}>
      <h1 className={styles.docTitle}>{page.title}</h1>
      {page.meta ? <p className={styles.docMeta}>{page.meta}</p> : null}
    </header>
    {page.blocks.map(block => <Block key={block.id} block={block} flash={flash?.blockId === block.id ? flash.n : 0} inContext={contextBlockId === block.id} reduced={reduced} />)}
    <AnimatePresence>
      {ask ? <motion.button
        key={ask.n}
        type="button"
        className={styles.askSelection}
        style={{ left: ask.x, top: ask.y }}
        initial={{ opacity: 0, y: reduced ? 0 : 3 }}
        animate={{ opacity: 1, y: 0, transition: { duration: motionTokens.duration.fast, ease: easeOut } }}
        exit={{ opacity: 0, transition: { duration: motionTokens.duration.instant } }}
        onPointerDown={event => event.preventDefault()}
        onClick={() => { onAskSelection(ask.selection); window.getSelection()?.removeAllRanges(); setAsk(null); }}
      >
        <ClaudeMark className={styles.mark} aria-hidden="true" title="" /> Ask about selection
      </motion.button> : null}
    </AnimatePresence>
  </article>;
}
