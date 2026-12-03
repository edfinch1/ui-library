"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronLeft, ChevronRight, FileCode2, Pause, Play } from "lucide-react";
import { motionTokens } from "../lib/motion-tokens";
import styles from "./code-magic-move.module.css";

export interface CodeMagicMoveStep {
  /** Source for this step. Tabs become two spaces. */
  code: string;
  /** Short name for the change, such as "Track the pending state". */
  title: string;
  /** Optional line under the title. */
  description?: string;
  /** File name for this step. Falls back to the filename prop. */
  filename?: string;
}

export interface CodeMagicMoveProps {
  /** The versions of the snippet, in order. Each move animates from one step to the next. */
  steps?: CodeMagicMoveStep[];
  /** Used for lightweight syntax highlighting. */
  language?: string;
  /** File name in the header when a step has none. */
  filename?: string;
  /** Index of the shown step. Leave it out for uncontrolled use. */
  value?: number;
  defaultValue?: number;
  /** Called when a move starts toward a different step, or a drag commits to one. */
  onValueChange?: (index: number) => void;
  /** Walk through the steps on its own, looping back to the first. Stops once someone takes over. */
  autoPlay?: boolean;
  /** Seconds each step rests before autoplay moves on. */
  interval?: number;
  /** Multiplies the pace of every move. */
  speed?: number;
  /** Holds autoplay where it is. Manual steps still animate. */
  paused?: boolean;
  /** Color of the caret, the changed line marks, and the active step. Defaults to the accent token. */
  accent?: string;
  /** Accessible name for the walkthrough. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

/* ------------------------------------------------------------------ */
/* Tokens                                                              */
/* ------------------------------------------------------------------ */

type Kind = "comment" | "string" | "number" | "keyword" | "type" | "function" | "property" | "tag" | "punctuation" | "plain";
interface Token { text: string; kind: Kind; line: number; col: number }
interface Prepared { code: string; tokens: Token[]; lines: number; cols: number; marks: [number, number][]; added: number; removed: number }

const keywordPattern = /^(?:abstract|as|async|await|break|case|catch|class|const|continue|default|delete|do|else|enum|export|extends|finally|for|from|function|get|if|implements|import|in|instanceof|interface|let|new|of|private|protected|public|readonly|return|set|static|switch|throw|try|type|typeof|var|void|while|with|yield|true|false|null|undefined|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE)$/;
const typePattern = /^(?:Array|Boolean|Date|Error|Map|Number|Promise|Record|Set|String|ReactNode|HTMLElement|Event|unknown|never|any|boolean|number|string|object)$/;
const tokenPattern = /\/\/.*|\/\*.*?\*\/|`(?:\\.|[^`\\])*`?|"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|\d+(?:\.\d+)?|[A-Za-z_$][\w$]*|=>|===|!==|==|\.\.\.|&&|\|\||\?\?|\S/g;
const markup = new Set(["tsx", "jsx", "html", "vue", "svelte"]);

function kindOf(value: string, line: string, index: number, language: string): Kind {
  if (value.startsWith("//") || value.startsWith("/*")) return "comment";
  const before = line.slice(0, index), after = line.slice(index + value.length);
  if (/^["'`]/.test(value)) return language === "json" && /^\s*:/.test(after) ? "property" : "string";
  if (/^\d/.test(value)) return "number";
  if (!/^[\w$]/.test(value)) return "punctuation";
  if (keywordPattern.test(value)) return "keyword";
  if (typePattern.test(value)) return "type";
  if (markup.has(language) && /<\/?$/.test(before)) return "tag";
  if (/^\s*\(/.test(after)) return "function";
  if (/^=(?![=>])/.test(after) && /<[^>]*$/.test(before)) return "property";
  if (/^\s*\??:(?!:)/.test(after) && !/\?\s*$/.test(before)) return "property";
  return "plain";
}

function tokenize(code: string, language: string): Token[] {
  const tokens: Token[] = [];
  code.replace(/\t/g, "  ").split("\n").forEach((line, row) => {
    for (const match of line.matchAll(tokenPattern)) {
      const index = match.index ?? 0;
      tokens.push({ text: match[0], kind: kindOf(match[0], line, index, language), line: row, col: index });
    }
  });
  return tokens;
}

const same = (a: Token, b: Token) => a.text === b.text && a.kind === b.kind;

/**
 * Pairs tokens across two versions: a longest common subsequence keeps the reading order, then leftover words with the same text
 * pair up by distance, so a line that moved as a whole glides instead of retyping. For each token of b, the index in a or -1.
 */
function pair(a: Token[], b: Token[]): Int32Array {
  const n = a.length, m = b.length, w = m + 1;
  const table = new Uint16Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    table[i * w + j] = same(a[i], b[j]) ? table[(i + 1) * w + j + 1] + 1 : Math.max(table[(i + 1) * w + j], table[i * w + j + 1]);
  }
  const out = new Int32Array(m).fill(-1);
  const used = new Uint8Array(n);
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (same(a[i], b[j])) { out[j] = i; used[i] = 1; i++; j++; }
    else if (table[(i + 1) * w + j] >= table[i * w + j + 1]) i++;
    else j++;
  }
  for (let k = 0; k < m; k++) {
    if (out[k] >= 0 || b[k].text.length < 2) continue;
    let best = -1, cost = Infinity;
    for (let q = 0; q < n; q++) {
      if (used[q] || !same(a[q], b[k])) continue;
      const c = Math.abs(a[q].line - b[k].line) * 4 + Math.abs(a[q].col - b[k].col) * .1;
      if (c < cost) { cost = c; best = q; }
    }
    if (best >= 0) { out[k] = best; used[best] = 1; }
  }
  return out;
}

function prepare(steps: CodeMagicMoveStep[], language: string): Prepared[] {
  const lang = language.toLowerCase().replace(/^\./, "");
  const list = steps.map(step => {
    const code = step.code.replace(/\t/g, "  ").replace(/\s+$/, "");
    const rows = code.split("\n");
    return { code, tokens: tokenize(code, lang), lines: rows.length, cols: Math.max(1, ...rows.map(r => r.length)), marks: [] as [number, number][], added: 0, removed: 0 };
  });
  for (let s = 1; s < list.length; s++) {
    const prev = list[s - 1], next = list[s];
    const map = pair(prev.tokens, next.tokens);
    // Changed lines, merged into runs so neighbouring marks read as one band.
    const changed = [...new Set(next.tokens.filter((_, k) => map[k] < 0).map(t => t.line))].sort((x, y) => x - y);
    for (const line of changed) {
      const run = next.marks[next.marks.length - 1];
      if (run && run[0] + run[1] === line) run[1]++; else next.marks.push([line, 1]);
    }
    // Line counts for the header, compared as trimmed text so a re-indented line is not a change.
    const pool = new Map<string, number>();
    prev.code.split("\n").map(l => l.trim()).filter(Boolean).forEach(l => pool.set(l, (pool.get(l) ?? 0) + 1));
    for (const l of next.code.split("\n").map(r => r.trim()).filter(Boolean)) {
      const left = pool.get(l) ?? 0;
      if (left > 0) pool.set(l, left - 1); else next.added++;
    }
    for (const left of pool.values()) next.removed += left;
  }
  return list;
}

/* ------------------------------------------------------------------ */
/* Motion                                                              */
/* ------------------------------------------------------------------ */

/** Line height in em. Token positions are written in ch and em, so they follow the fitted font size without measuring. */
const LH = 1.7;
const clamp01 = (v: number) => v < 0 ? 0 : v > 1 ? 1 : v;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function bezier(x1: number, y1: number, x2: number, y2: number) {
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const u = 1 - t;
      const fx = 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t - x;
      const dx = 3 * u * u * x1 + 6 * u * t * (x2 - x1) + 3 * t * t * (1 - x2);
      if (Math.abs(fx) < 1e-5 || Math.abs(dx) < 1e-6) break;
      t = clamp01(t - fx / dx);
    }
    const u = 1 - t;
    return 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t;
  };
}
const glide = bezier(...(motionTokens.ease.inOut as unknown as [number, number, number, number]));
const leave = bezier(...(motionTokens.ease.standard as unknown as [number, number, number, number]));

interface Pose { x: number; y: number; o: number; c: number }
interface LiveToken {
  el: HTMLSpanElement;
  tok: Token;
  pose: Pose;
  a: Pose | null;
  b: Pose | null;
  next: Token | null;
  ia: number;
  ib: number;
  moveAt: number;
  typeAt: number;
  typeLen: number;
  w: [string, string, string];
}
interface Mark { el: HTMLDivElement; line: number; span: number; from: number; to: number; at: number; o: string }
interface Orphan { el: HTMLElement; pose: Pose; age: number; mark: boolean }
interface Move {
  from: number;
  to: number;
  T: number;
  p: number;
  target: 0 | 1;
  scrub: boolean;
  nodes: LiveToken[];
  before: LiveToken[];
  typed: LiveToken[];
  oldMarks: Mark[];
  newMarks: Mark[];
  linesA: number;
  linesB: number;
  moveAt: number;
  moveDur: number;
  removeDur: number;
  typeStart: number;
  typeEnd: number;
}

interface EngineEnv {
  data: Prepared[];
  start: number;
  text: HTMLDivElement;
  live: HTMLDivElement;
  marks: HTMLDivElement;
  code: HTMLDivElement;
  caret: HTMLSpanElement;
  numbers: HTMLElement[];
  fills: () => (HTMLSpanElement | null)[];
  classFor: (kind: Kind) => string;
  markClass: string;
  settings: () => { speed: number; interval: number; autoplay: boolean; hold: boolean; reduced: boolean };
  onStep: (index: number, source: "user" | "auto" | "prop") => void;
}

const rest = (t: Token): Pose => ({ x: t.col, y: t.line, o: 1, c: 1 });
const band = (d: number) => Math.sign(d) * (1 - 1 / (1 + Math.abs(d) * .012)) * 40;

function createEngine(env: EngineEnv) {
  const { data, text, live, marks: markLayer, code, caret, numbers } = env;
  let step = env.start;
  let cur: LiveToken[] = [];
  let curMarks: Mark[] = [];
  let move: Move | null = null;
  let orphans: Orphan[] = [];
  let lines = data[step].lines;
  let hold = 0;
  let raf = 0;
  let last = 0;
  let onScreen = true;
  let hiddenTab = typeof document !== "undefined" && document.hidden;
  let rubber = 0, rubberV = 0, rubberHeld = false, rubberW = "";
  let scrubBase: number | null = null;
  const caretW: [string, string] = ["", ""];
  let heightW = "";
  const numberW: string[] = [];
  const fillW: string[] = [];
  const fillScale: string[] = [];

  const make = (tok: Token): LiveToken => {
    const el = document.createElement("span");
    el.className = env.classFor(tok.kind);
    el.textContent = tok.text;
    live.appendChild(el);
    return { el, tok, pose: rest(tok), a: null, b: null, next: null, ia: -1, ib: -1, moveAt: 0, typeAt: 0, typeLen: 0, w: ["", "", ""] };
  };
  const makeMark = ([line, span]: [number, number], o: number): Mark => {
    const el = document.createElement("div");
    el.className = env.markClass;
    el.style.transform = `translate3d(0, ${(line * LH).toFixed(3)}em, 0)`;
    el.style.height = `${(span * LH).toFixed(3)}em`;
    markLayer.appendChild(el);
    const mark = { el, line, span, from: o, to: o, at: 0, o: "" };
    writeMark(mark, o);
    return mark;
  };

  function write(node: LiveToken, p: Pose) {
    const tf = `translate3d(${p.x.toFixed(3)}ch, ${(p.y * LH).toFixed(3)}em, 0)`;
    const op = p.o >= .999 ? "" : p.o.toFixed(3);
    const clip = p.c >= .999 ? "" : `inset(-.4em ${((1 - p.c) * 100).toFixed(2)}% -.4em -.3em)`;
    if (tf !== node.w[0]) { node.el.style.transform = tf; node.w[0] = tf; }
    if (op !== node.w[1]) { node.el.style.opacity = op; node.w[1] = op; }
    if (clip !== node.w[2]) { node.el.style.clipPath = clip; node.w[2] = clip; }
  }
  function writeMark(mark: Mark, o: number) {
    const op = o >= .999 ? "" : o.toFixed(3);
    if (op !== mark.o) { mark.el.style.opacity = op; mark.o = op; }
  }
  function writeLines(l: number) {
    const h = `${(l * LH).toFixed(3)}em`;
    if (h !== heightW) { code.style.height = h; heightW = h; }
    numbers.forEach((el, i) => {
      const o = clamp01(l - i);
      const v = o >= .999 ? "" : o.toFixed(3);
      if (v !== numberW[i]) { el.style.opacity = v; numberW[i] = v; }
    });
  }
  function writeCaret(x: number, y: number, o: number) {
    const tf = `translate3d(${x.toFixed(3)}ch, ${(y * LH).toFixed(3)}em, 0)`;
    const op = o.toFixed(3);
    if (tf !== caretW[0]) { caret.style.transform = tf; caretW[0] = tf; }
    if (op !== caretW[1]) { caret.style.opacity = op; caretW[1] = op; }
  }
  function writeRubber() {
    const v = Math.abs(rubber) < .05 ? "" : `translate3d(${rubber.toFixed(2)}px, 0, 0)`;
    if (v !== rubberW) { text.style.transform = v; rubberW = v; }
  }
  function writeFills() {
    const s = env.settings();
    const target = move ? (move.target === 1 && !move.scrub ? move.to : move.from) : step;
    env.fills().forEach((el, i) => {
      if (!el) return;
      // A dot that stops being current keeps its fill and fades it, so the bar never snaps empty while the pip shrinks.
      const active = i === target;
      const scale = !active ? (fillScale[i] ?? "scaleX(0)") : s.autoplay && data.length > 1 ? `scaleX(${clamp01(move ? 0 : hold / Math.max(.1, s.interval)).toFixed(4)})` : "scaleX(1)";
      const v = `${scale}|${active ? 1 : 0}`;
      if (v === fillW[i]) return;
      if (scale !== fillScale[i]) el.style.transform = scale;
      el.style.opacity = active ? "" : "0";
      fillScale[i] = scale;
      fillW[i] = v;
    });
  }

  function poseAt(n: LiveToken, t: number, m: Move): Pose {
    if (n.a && n.b) {
      const k = m.moveDur > 0 ? glide(clamp01((t - n.moveAt) / m.moveDur)) : 1;
      return { x: lerp(n.a.x, n.b.x, k), y: lerp(n.a.y, n.b.y, k), o: lerp(n.a.o, 1, k), c: lerp(n.a.c, 1, k) };
    }
    if (n.a) {
      const r = leave(clamp01(t / m.removeDur));
      return { x: n.a.x, y: n.a.y - .28 * r, o: n.a.o * (1 - r), c: n.a.c };
    }
    const b = n.b!;
    const since = t - n.typeAt;
    if (since <= 0) return { x: b.x, y: b.y, o: 0, c: 0 };
    const chars = n.tok.text.length;
    const k = clamp01(since / n.typeLen);
    return { x: b.x, y: b.y, o: clamp01(since / .05), c: Math.max(1, Math.ceil(k * chars)) / chars };
  }

  function linesAt(t: number, m: Move) {
    const k = m.moveDur > 0 ? glide(clamp01((t - m.moveAt) / m.moveDur)) : 1;
    return lerp(m.linesA, m.linesB, k);
  }

  function render() {
    const m = move;
    if (!m) return;
    const t = m.p * m.T;
    for (const n of m.nodes) write(n, poseAt(n, t, m));
    for (const mk of m.oldMarks) writeMark(mk, mk.from * (1 - leave(clamp01(t / .2))));
    for (const mk of m.newMarks) writeMark(mk, clamp01((t - mk.at) / .22));
    writeLines(linesAt(t, m));
    // The caret rides the end of whatever is being typed, then fades once the step is written.
    let cx = 0, cy = 0, co = 0;
    if (m.typed.length && t > m.typeStart) {
      let current = m.typed[0];
      for (const n of m.typed) { if (n.typeAt <= t) current = n; else break; }
      const chars = current.tok.text.length;
      const k = clamp01((t - current.typeAt) / current.typeLen);
      cx = current.b!.x + (t < current.typeAt ? 0 : Math.ceil(k * chars));
      cy = current.b!.y;
      co = t <= m.typeEnd ? 1 : 1 - clamp01((t - m.typeEnd) / .3);
    }
    writeCaret(cx, cy, co);
  }

  function begin(to: number, scrub: boolean) {
    if (move) settleInPlace();
    const s = env.settings();
    const A = cur, B = data[to].tokens;
    const map = pair(A.map(n => n.tok), B);
    const taken = new Uint8Array(A.length);
    const nodes: LiveToken[] = [];
    const typed: LiveToken[] = [];
    let moved = false;
    const next: LiveToken[] = new Array(B.length);
    B.forEach((tok, j) => {
      const i = map[j];
      if (i >= 0) {
        const n = A[i];
        taken[i] = 1;
        n.a = n.pose; n.b = rest(tok); n.next = tok; n.ia = i; n.ib = j;
        if (n.a.x !== n.b.x || n.a.y !== n.b.y || n.a.o < 1 || n.a.c < 1) moved = true;
        next[j] = n;
        nodes.push(n);
      } else {
        const n = make(tok);
        n.a = null; n.b = rest(tok); n.next = tok; n.ia = -1; n.ib = j;
        write(n, { ...n.b, o: 0, c: 0 });
        next[j] = n;
        nodes.push(n);
        typed.push(n);
      }
    });
    let removed = false;
    A.forEach((n, i) => {
      if (taken[i]) return;
      n.a = n.pose; n.b = null; n.next = null; n.ia = i; n.ib = -1;
      nodes.push(n);
      removed = true;
    });

    const linesB = data[to].lines;
    const removeDur = .26;
    const moveAt = removed ? .1 : 0;
    // Long travel gets more time, so a token crossing the whole file moves at a calm pace instead of streaking.
    let travel = Math.abs(linesB - lines);
    for (const n of nodes) if (n.a && n.b) travel = Math.max(travel, Math.abs(n.b.y - n.a.y), Math.abs(n.b.x - n.a.x) / 8);
    const moveDur = moved || travel > .01 ? .62 + .4 * Math.min(1, travel / 12) : 0;
    // A soft wave down the file: lower lines leave a beat later.
    let wave = 0;
    for (const n of nodes) if (n.a && n.b) { n.moveAt = moveAt + Math.min(n.b.y, 24) * .012; wave = Math.max(wave, n.moveAt - moveAt); }
    const chars = typed.reduce((sum, n) => sum + n.tok.text.length + 1, 0);
    const typeDur = typed.length ? Math.min(1.5, Math.max(.22, chars * .028)) : 0;
    const typeStart = typed.length ? (moveDur ? moveAt + moveDur * .6 : moveAt + .06) : 0;
    let offset = 0;
    for (const n of typed) {
      const len = n.tok.text.length + 1;
      n.typeAt = typeStart + typeDur * (offset / chars);
      n.typeLen = typeDur * (n.tok.text.length / chars);
      offset += len;
    }
    const oldMarks = curMarks.map(mk => ({ ...mk, from: mk.o === "" ? 1 : Number(mk.o) }));
    const newMarks = data[to].marks.map(run => {
      const first = typed.find(n => n.b!.y >= run[0] && n.b!.y < run[0] + run[1]);
      const mk = makeMark(run, 0);
      mk.at = first ? first.typeAt : moveAt + moveDur * .55;
      return mk;
    });
    const T = Math.max(removed ? removeDur : 0, moveDur ? moveAt + wave + moveDur : 0, typed.length ? typeStart + typeDur + .3 : 0, .3);
    move = { from: step, to, T, p: 0, target: 1, scrub, nodes, before: A, typed, oldMarks, newMarks, linesA: lines, linesB, moveAt, moveDur, removeDur, typeStart, typeEnd: typeStart + typeDur };
    cur = next;
    hold = 0;
    if (s.reduced && !scrub) { move.p = 1; render(); commit(); return; }
    render();
    writeFills();
    kick();
  }

  /** A move lands. Forward keeps the new version; a cancelled drag keeps the old one. */
  function commit() {
    const m = move;
    if (!m) return;
    const forward = m.target === 1;
    for (const n of m.nodes) {
      const keep = forward ? n.b : n.a;
      if (!keep) { n.el.remove(); continue; }
      n.pose = keep;
      if (forward && n.next) n.tok = n.next;
      n.a = n.b = null;
      n.next = null;
    }
    if (forward) {
      for (const mk of m.oldMarks) mk.el.remove();
      curMarks = m.newMarks;
      step = m.to;
      lines = m.linesB;
    } else {
      for (const mk of m.newMarks) mk.el.remove();
      curMarks = m.oldMarks;
      cur = m.before;
      step = m.from;
      lines = m.linesA;
    }
    for (const n of cur) write(n, n.pose);
    for (const mk of curMarks) writeMark(mk, forward ? 1 : mk.from);
    writeLines(lines);
    writeCaret(0, 0, 0);
    move = null;
    hold = 0;
    writeFills();
  }

  /** Another step was asked for mid move: keep every token where it is and start the next move from there. */
  function settleInPlace() {
    const m = move!;
    const t = m.p * m.T;
    const forward = m.target === 1;
    for (const n of m.nodes) {
      const pose = poseAt(n, t, m);
      const keep = forward ? n.b : n.a;
      if (keep) { n.pose = pose; if (forward && n.next) n.tok = n.next; n.a = n.b = null; n.next = null; }
      else orphans.push({ el: n.el, pose, age: 0, mark: false });
    }
    const keepMarks = forward ? m.newMarks : m.oldMarks;
    const dropMarks = forward ? m.oldMarks : m.newMarks;
    for (const mk of dropMarks) orphans.push({ el: mk.el, pose: { x: 0, y: 0, o: mk.o === "" ? 1 : Number(mk.o), c: 1 }, age: 0, mark: true });
    curMarks = keepMarks;
    for (const mk of curMarks) writeMark(mk, 1);
    cur = forward ? cur : m.before;
    step = forward ? m.to : m.from;
    lines = linesAt(t, m);
    move = null;
  }

  function frame(now: number) {
    raf = 0;
    const dt = Math.min(.05, Math.max(0, (now - last) / 1000));
    last = now;
    const s = env.settings();
    let busy = false;

    if (move && !move.scrub) {
      const dir = move.target === 1 ? 1 : -1;
      move.p = clamp01(move.p + dir * dt * Math.max(.05, s.speed) * (dir < 0 ? 1.6 : 1) / move.T);
      render();
      if (move.p === move.target) commit(); else busy = true;
    } else if (move) busy = true;

    if (orphans.length) {
      orphans = orphans.filter(o => {
        o.age += dt;
        const r = leave(clamp01(o.age / .22));
        if (o.mark) o.el.style.opacity = (o.pose.o * (1 - r)).toFixed(3);
        else {
          o.el.style.opacity = (o.pose.o * (1 - r)).toFixed(3);
          o.el.style.transform = `translate3d(${o.pose.x.toFixed(3)}ch, ${((o.pose.y - .28 * r) * LH).toFixed(3)}em, 0)`;
        }
        if (r >= 1) { o.el.remove(); return false; }
        return true;
      });
      busy = true;
    }

    if (!rubberHeld && (Math.abs(rubber) > .05 || Math.abs(rubberV) > .5)) {
      // Critically damped: the text settles back without a wobble.
      const k = 520, c = 2 * Math.sqrt(k);
      rubberV += (-k * rubber - c * rubberV) * dt;
      rubber += rubberV * dt;
      writeRubber();
      busy = true;
    } else if (!rubberHeld && rubber !== 0) { rubber = 0; rubberV = 0; writeRubber(); }

    if (!move && s.autoplay && data.length > 1) {
      if (!s.hold) {
        hold += dt;
        if (hold >= s.interval) {
          const to = (step + 1) % data.length;
          writeFills();
          begin(to, false);
          env.onStep(to, "auto");
          return;
        }
        busy = true;
      }
      writeFills();
    }
    if (busy) schedule();
  }

  function schedule() {
    if (!raf && onScreen && !hiddenTab) raf = requestAnimationFrame(frame);
  }
  function kick() {
    if (raf || !onScreen || hiddenTab) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  // First paint of the live layer: the starting step at rest.
  live.textContent = "";
  markLayer.textContent = "";
  cur = data[step].tokens.map(tok => { const n = make(tok); write(n, n.pose); return n; });
  curMarks = data[step].marks.map(run => makeMark(run, 1));
  writeLines(lines);
  writeCaret(0, 0, 0);
  writeFills();

  return {
    get step() { return move ? (move.target === 1 ? move.to : move.from) : step; },
    go(to: number) {
      if (to < 0 || to >= data.length) return false;
      if (move && !move.scrub) {
        if (move.target === 1 && move.to === to) return false;
        // Reverse on the same timeline, so going straight back never jumps.
        if (move.target === 1 && move.from === to) { move.target = 0; writeFills(); kick(); return true; }
        if (move.target === 0 && move.to === to) { move.target = 1; writeFills(); kick(); return true; }
      } else if (!move && step === to) return false;
      if (move?.scrub) { move.scrub = false; }
      begin(to, false);
      return true;
    },
    /** Horizontal drag in px. Left pulls the next step in, right the previous; the move follows the finger. */
    scrub(dx: number, width: number) {
      if (move && !move.scrub) { scrubBase = null; return; }
      if (scrubBase === null) scrubBase = dx;
      const d = dx - scrubBase;
      const want = d < 0 ? 1 : -1;
      const dist = Math.min(380, Math.max(160, width * .55));
      if (move && Math.sign(move.to - move.from) !== want) { move.p = 0; move.target = 0; render(); commit(); }
      const to = (move ? move.from : step) + want;
      if (to < 0 || to >= data.length || Math.abs(d) < 1) {
        if (move) { move.p = 0; move.target = 0; render(); commit(); }
        rubberHeld = true;
        rubber = to < 0 || to >= data.length ? band(d) : 0;
        writeRubber();
        return;
      }
      rubberHeld = false;
      if (rubber) { rubber = 0; writeRubber(); }
      if (!move) begin(to, true);
      if (move) { move.p = clamp01(Math.abs(d) / dist); render(); }
    },
    /** Ends a drag: past about a third, or a flick, commits; otherwise the move rewinds. Returns the committed step or -1. */
    release(velocity: number) {
      scrubBase = null;
      let committed = -1;
      if (rubberHeld) { rubberHeld = false; rubberV = velocity * 1000 * .35; }
      if (move?.scrub) {
        const dir = move.to > move.from ? -1 : 1;
        const flick = Math.sign(velocity) === dir && Math.abs(velocity) > .45 && move.p > .04;
        move.scrub = false;
        move.target = move.p > .36 || flick ? 1 : 0;
        if (move.target === 1) committed = move.to;
      }
      writeFills();
      kick();
      return committed;
    },
    refresh() { writeFills(); kick(); },
    visible(v: boolean) { onScreen = v; if (!v && raf) { cancelAnimationFrame(raf); raf = 0; } else kick(); },
    hidden(v: boolean) { hiddenTab = v; if (v && raf) { cancelAnimationFrame(raf); raf = 0; } else kick(); },
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      live.textContent = "";
      markLayer.textContent = "";
      for (const o of orphans) o.el.remove();
    },
  };
}

type Engine = ReturnType<typeof createEngine>;

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

const defaultSteps: CodeMagicMoveStep[] = [
  {
    title: "Start with a button",
    description: "A plain button with a fixed label.",
    code: `export function SaveButton() {
  return <button>Save</button>;
}`,
  },
  {
    title: "Track the pending state",
    description: "Import useState and keep a busy flag.",
    code: `import { useState } from "react";

export function SaveButton() {
  const [busy, setBusy] = useState(false);
  return <button>Save</button>;
}`,
  },
  {
    title: "Save on click",
    description: "Take an onSave prop and wrap it in the busy flag.",
    code: `import { useState } from "react";

export function SaveButton({ onSave }) {
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    await onSave();
    setBusy(false);
  }
  return (
    <button onClick={save}>Save</button>
  );
}`,
  },
  {
    title: "Show progress in the label",
    description: "Disable the button while it saves and say so.",
    code: `import { useState } from "react";

export function SaveButton({ onSave }) {
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    await onSave();
    setBusy(false);
  }
  return (
    <button onClick={save} disabled={busy}>
      {busy ? "Saving" : "Save"}
    </button>
  );
}`,
  },
];

const subscribe = () => () => {};
function useReducedFlag() {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}

const kindClass = (kind: Kind) => kind === "plain" ? styles.tok : `${styles.tok} ${styles[kind]}`;

/**
 * A code block that moves between versions of a snippet. Words that stay glide to their new line and column, removed words lift
 * away, and new code types in behind a caret. Step through with the dots, the arrow keys, or by dragging the code sideways.
 */
export function CodeMagicMove({
  steps = defaultSteps,
  language = "tsx",
  filename = "save-button.tsx",
  value,
  defaultValue,
  onValueChange,
  autoPlay = true,
  interval = 3.2,
  speed = 1,
  paused = false,
  accent,
  label = "Code walkthrough",
  className,
  style,
}: CodeMagicMoveProps) {
  const uid = useId();
  const reduced = useReducedFlag();
  const data = useMemo(() => prepare(steps.length ? steps : defaultSteps, language), [steps, language]);
  const list = steps.length ? steps : defaultSteps;
  const count = data.length;
  const clampIndex = (i: number) => Math.min(count - 1, Math.max(0, Math.round(i)));
  const [initial] = useState(() => clampIndex(value ?? defaultValue ?? 0));
  const [index, setIndex] = useState(initial);
  const [playing, setPlaying] = useState(autoPlay);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState("");
  const [live, setLive] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const codeRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<HTMLDivElement>(null);
  const marksRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<HTMLSpanElement>(null);
  const numbersRef = useRef<HTMLDivElement>(null);
  const fillsRef = useRef<(HTMLSpanElement | null)[]>([]);
  const engineRef = useRef<Engine | null>(null);
  const hoverRef = useRef(false);

  const settingsRef = useRef({ speed, interval, autoplay: playing && !paused, hold: false, reduced });
  const callbacks = useRef({ onValueChange, list, count });
  useEffect(() => {
    settingsRef.current = { speed, interval, autoplay: playing && !paused && !reduced, hold: hoverRef.current, reduced };
    callbacks.current = { onValueChange, list, count };
    engineRef.current?.refresh();
  });

  function describe(i: number) {
    const step = callbacks.current.list[i];
    const d = data[i];
    const diff = i > 0 ? ` ${d.added} ${d.added === 1 ? "line" : "lines"} added, ${d.removed} removed.` : "";
    return `Step ${i + 1} of ${callbacks.current.count}: ${step?.title ?? ""}.${diff}`;
  }

  // The engine owns the animated layer; React only hears about steps.
  useEffect(() => {
    const text = textRef.current, liveLayer = liveRef.current, marks = marksRef.current, code = codeRef.current, caret = caretRef.current, nums = numbersRef.current;
    if (!text || !liveLayer || !marks || !code || !caret || !nums) return;
    const start = clampIndex(engineRef.current?.step ?? initial);
    const engine = createEngine({
      data,
      start,
      text,
      live: liveLayer,
      marks,
      code,
      caret,
      numbers: Array.from(nums.children) as HTMLElement[],
      fills: () => fillsRef.current,
      classFor: kindClass,
      markClass: styles.mark,
      settings: () => settingsRef.current,
      onStep: (i, source) => {
        setIndex(i);
        if (source !== "prop") callbacks.current.onValueChange?.(i);
        if (source === "user") setStatus(describe(i));
      },
    });
    engineRef.current = engine;
    setIndex(start);
    setLive(true);

    const root = rootRef.current;
    let observer: IntersectionObserver | undefined;
    if (root && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(([entry]) => engine.visible(entry.isIntersecting), { rootMargin: "80px" });
      observer.observe(root);
    }
    const onVisibility = () => engine.hidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    engine.refresh();
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      engine.destroy();
      if (engineRef.current === engine) engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  // A controlled value that changes from outside moves to its step.
  useEffect(() => {
    if (value === undefined) return;
    const engine = engineRef.current;
    const to = clampIndex(value);
    if (engine && engine.step !== to && engine.go(to)) setIndex(to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  function go(to: number) {
    const engine = engineRef.current;
    setPlaying(false);
    if (!engine) return;
    const target = clampIndex(to);
    if (engine.go(target)) {
      setIndex(target);
      onValueChange?.(target);
      setStatus(describe(target));
    }
  }
  const current = () => engineRef.current?.step ?? index;

  function onKeyDown(event: ReactKeyboardEvent) {
    const key = event.key;
    if (key === "ArrowRight" || key === "ArrowDown") { event.preventDefault(); go(current() + 1); }
    else if (key === "ArrowLeft" || key === "ArrowUp") { event.preventDefault(); go(current() - 1); }
    else if (key === "Home") { event.preventDefault(); go(0); }
    else if (key === "End") { event.preventDefault(); go(count - 1); }
  }

  // Drag sideways on the code to scrub the move itself: the tokens follow the finger, then commit or rewind on release.
  const drag = useRef<{ id: number; x: number; y: number; width: number; started: boolean; samples: { x: number; at: number }[] } | null>(null);
  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || drag.current || count < 2) return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, width: event.currentTarget.clientWidth, started: false, samples: [{ x: event.clientX, at: event.timeStamp }] };
  }
  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    const dx = event.clientX - d.x, dy = event.clientY - d.y;
    if (!d.started) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag.current = null; return; }
      if (Math.abs(dx) < 8) return;
      d.started = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDragging(true);
      setPlaying(false);
    }
    d.samples.push({ x: event.clientX, at: event.timeStamp });
    if (d.samples.length > 6) d.samples.shift();
    if (!reduced) engineRef.current?.scrub(dx, d.width);
  }
  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    drag.current = null;
    if (!d.started) return;
    setDragging(false);
    const first = d.samples[0], end = d.samples[d.samples.length - 1];
    const velocity = (end.x - first.x) / Math.max(1, end.at - first.at);
    const dx = event.clientX - d.x;
    if (reduced) { if (Math.abs(dx) > 48) go(current() + (dx < 0 ? 1 : -1)); return; }
    const committed = engineRef.current?.release(velocity) ?? -1;
    if (committed >= 0) { setIndex(committed); onValueChange?.(committed); setStatus(describe(committed)); }
  }

  // The header keeps the last step's counts while it fades out on the first step, instead of popping away.
  const [diffIndex, setDiffIndex] = useState(index);
  if (index > 0 && diffIndex !== index) setDiffIndex(index);
  const step = list[index] ?? list[0];
  const info = data[diffIndex] ?? data[0];
  const showDiff = index > 0 && (info.added > 0 || info.removed > 0);
  const maxLines = Math.max(...data.map(d => d.lines));
  const maxCols = Math.max(...data.map(d => d.cols));
  const digits = String(maxLines).length;
  const first = data[initial];
  const name = step.filename ?? filename;
  const rootStyle = {
    ...style,
    "--cmm-cols": maxCols,
    "--cmm-digits": digits,
    ...(accent ? { "--cmm-accent": accent } : null),
  } as CSSProperties;
  const blur = `blur(${motionTokens.blur.subtle}px)`;
  const exitEase = [...motionTokens.ease.exit] as [number, number, number, number];
  const enterEase = [...motionTokens.ease.enter] as [number, number, number, number];

  return (
    <section ref={rootRef} className={[styles.root, className].filter(Boolean).join(" ")} style={rootStyle} aria-label={label}
      data-live={live || undefined} data-dragging={dragging || undefined}
      onPointerEnter={event => { if (event.pointerType === "mouse") { hoverRef.current = true; settingsRef.current.hold = true; engineRef.current?.refresh(); } }}
      onPointerLeave={() => { hoverRef.current = false; settingsRef.current.hold = false; engineRef.current?.refresh(); }}>
      <header className={styles.header}>
        <span className={styles.file}>
          <FileCode2 size={16} strokeWidth={1.75} aria-hidden="true" />
          <span className={styles.filename}>{name}</span>
        </span>
        <span className={styles.meta}>
          {count > 1 ? (
            <span className={styles.diff} data-hidden={showDiff ? undefined : ""}>
              <span className={styles.plus} aria-hidden="true">+{info.added}</span>
              <span className={styles.minus} aria-hidden="true">{"\u2212"}{info.removed}</span>
              {showDiff ? <span className={styles.srOnly}>{`${info.added} ${info.added === 1 ? "line" : "lines"} added, ${info.removed} removed`}</span> : null}
            </span>
          ) : null}
          {count > 1 && (
            <button type="button" className={styles.iconButton} onClick={() => setPlaying(p => !p)}
              aria-label={playing ? "Pause walkthrough" : "Play walkthrough"}>
              {playing && !paused ? <Pause size={16} strokeWidth={1.75} aria-hidden="true" /> : <Play size={16} strokeWidth={1.75} aria-hidden="true" />}
            </button>
          )}
        </span>
      </header>

      <div ref={viewportRef} className={styles.viewport} tabIndex={0} role="group"
        aria-label={`${label}, step ${index + 1} of ${count}`} aria-describedby={`${uid}-hint`}
        onKeyDown={onKeyDown} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <div ref={codeRef} className={styles.code} style={{ height: `${(first.lines * LH).toFixed(3)}em` }} aria-hidden="true">
          <div ref={marksRef} className={styles.marks} />
          <div ref={numbersRef} className={styles.numbers}>
            {Array.from({ length: maxLines }, (_, i) => (
              <span key={i} className={styles.lineNumber} style={{ transform: `translate3d(0, ${(i * LH).toFixed(3)}em, 0)`, opacity: i < first.lines ? undefined : 0 }}>{i + 1}</span>
            ))}
          </div>
          <div ref={textRef} className={styles.text}>
            {/* Server render of the first step, swapped for the live layer once it mounts. */}
            <div className={styles.static}>
              {first.tokens.map((tok, k) => (
                <span key={k} className={kindClass(tok.kind)} style={{ transform: `translate3d(${tok.col}ch, ${(tok.line * LH).toFixed(3)}em, 0)` }}>{tok.text}</span>
              ))}
            </div>
            <div ref={liveRef} className={styles.live} />
            <span ref={caretRef} className={styles.caret} />
          </div>
        </div>
        <pre className={styles.srOnly}>{data[index]?.code}</pre>
      </div>

      <footer className={styles.footer}>
        <div className={styles.caption} aria-hidden="true">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={index} className={styles.captionText}
              initial={reduced ? { opacity: 0 } : { opacity: 0, y: 6, filter: blur }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -6, filter: blur, transition: { duration: motionTokens.duration.exit, ease: exitEase } }}
              transition={reduced ? { duration: 0 } : { duration: motionTokens.duration.standard, ease: enterEase }}>
              <span className={styles.title}>{step.title}</span>
              {step.description ? <span className={styles.description}>{step.description}</span> : null}
            </motion.span>
          </AnimatePresence>
        </div>
        {count > 1 && (
          <div className={styles.controls}>
            <button type="button" className={styles.iconButton} onClick={() => go(current() - 1)} disabled={index === 0} aria-label="Previous step">
              <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <div className={styles.dots} role="group" aria-label="Steps">
              {list.map((s, i) => (
                <button key={i} type="button" className={styles.dot} onClick={() => go(i)} aria-label={`Step ${i + 1}: ${s.title}`}
                  aria-current={i === index ? "step" : undefined}>
                  <span className={styles.pip}>
                    <span ref={el => { fillsRef.current[i] = el; }} className={styles.fill} />
                  </span>
                </button>
              ))}
            </div>
            <button type="button" className={styles.iconButton} onClick={() => go(current() + 1)} disabled={index === count - 1} aria-label="Next step">
              <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        )}
      </footer>
      <span id={`${uid}-hint`} className={styles.srOnly}>Use the left and right arrow keys to move between steps.</span>
      <span className={styles.srOnly} role="status" aria-live="polite">{status}</span>
    </section>
  );
}
