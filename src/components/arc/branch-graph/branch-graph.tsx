"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { GitBranch, GitCommitHorizontal, GitMerge } from "lucide-react";
import styles from "./branch-graph.module.css";

export interface BranchGraphAuthor {
  /** Full name, shown in the commit card. */
  name: string;
  /** Portrait URL. Initials are shown when left out. */
  avatar?: string;
}

export interface BranchGraphCommit {
  /** Stable key that parents point to. */
  id: string;
  /** Short hash, such as 9f2c1ab. */
  hash: string;
  /** First line of the commit message. */
  message: string;
  /** Optional longer description, shown in the commit card. */
  body?: string;
  /** Name of the branch the commit was made on. Decides the lane and color. */
  branch: string;
  /** Ids of the parent commits. The first is the parent on the same line; a second one makes a merge commit. */
  parents?: readonly string[];
  author: BranchGraphAuthor;
  /** Display date, such as "2 hours ago". Kept as text so server and client agree. */
  date: string;
  /** Lines added. */
  additions?: number;
  /** Lines removed. */
  deletions?: number;
  /** Files changed. */
  files?: number;
}

export interface BranchGraphBranch {
  /** Branch name, such as main or feat/checkout. */
  name: string;
  /** Any CSS color for the lane. Defaults to the chart series palette; the first branch follows the accent. */
  color?: string;
}

export interface BranchGraphPullRequest {
  /** Pull request number. */
  number: number;
  /** Pull request title, used for the squashed commit. */
  title: string;
  /** Name of the branch that is merged. Its commits are the ones that merge, rebase, or squash. */
  branch: string;
}

export type BranchGraphStrategy = "open" | "merge" | "rebase" | "squash";

/**
 * An interactive commit graph with a merge preview. Branches draw in as colored lanes, merge commits join their lines,
 * and the strategy control replays the pull request as a merge commit, a rebase that lifts the commits and replays them
 * on top of the base branch, or a squash that folds them into one commit. Hovering or arrowing to a commit shows its
 * message, author, and diff stats.
 */
export interface BranchGraphProps {
  /** Commits, newest first. */
  commits?: readonly BranchGraphCommit[];
  /** Branches in lane order. The first is the base branch the pull request merges into. */
  branches?: readonly BranchGraphBranch[];
  /** The pull request being previewed. */
  pullRequest?: BranchGraphPullRequest;
  /** Controlled strategy. Pair with onStrategyChange. */
  strategy?: BranchGraphStrategy;
  /** Starting strategy when uncontrolled. */
  defaultStrategy?: BranchGraphStrategy;
  /** Called when a strategy is picked. */
  onStrategyChange?: (strategy: BranchGraphStrategy) => void;
  /** Strategies offered in the control, in order. */
  strategies?: readonly BranchGraphStrategy[];
  /** Visible title. Defaults to the pull request title. Pass an empty string to hide it. */
  title?: string;
  /** Cycles through the strategies while nobody interacts. Stops for good at the first pick. */
  autoplay?: boolean;
  /** Multiplies the pace of every animation. 0 jumps straight to each state. */
  speed?: number;
  /** Holds the autoplay where it is. */
  paused?: boolean;
  /** Any CSS color for the base lane and the selected strategy. Defaults to the first chart series, which follows the accent. */
  accent?: string;
  /** Accessible name of the whole component. */
  label?: string;
  className?: string;
  style?: CSSProperties;
}

const portrait = (slug: string) => `/media/people/portrait/${slug}.svg`;
const CHLOE = { name: "Chloe Nguyen", avatar: portrait("chloe-nguyen") };
const DANIEL = { name: "Daniel Kim", avatar: portrait("daniel-kim") };
const SOFIA = { name: "Sofia Ramirez", avatar: portrait("sofia-ramirez") };
const MARCUS = { name: "Marcus Johnson", avatar: portrait("marcus-johnson") };

const DEFAULT_BRANCHES: BranchGraphBranch[] = [{ name: "main" }, { name: "feat/checkout" }, { name: "fix/rounding" }];

/** A checkout redesign branch that is three commits ahead of main while a rounding fix already merged. Sample data. */
const DEFAULT_COMMITS: BranchGraphCommit[] = [
  { id: "f3", hash: "9f2c1ab", message: "Save cards for returning customers", body: "Stores a customer id on the first purchase and offers saved cards on the next visit.", branch: "feat/checkout", parents: ["f2"], author: CHLOE, date: "2 hours ago", additions: 184, deletions: 32, files: 6 },
  { id: "m4", hash: "4e81d07", message: "Bump stripe-js to 4.2", body: "Picks up the new payment element and drops a deprecated option.", branch: "main", parents: ["m3"], author: DANIEL, date: "5 hours ago", additions: 12, deletions: 12, files: 2 },
  { id: "f2", hash: "c7a3e52", message: "Add Apple Pay button", body: "Shows the Apple Pay sheet when the browser supports it and falls back to the card form.", branch: "feat/checkout", parents: ["f1"], author: CHLOE, date: "Yesterday", additions: 96, deletions: 8, files: 4 },
  { id: "m3", hash: "2d9b6f4", message: "Merge branch fix/rounding", branch: "main", parents: ["m2", "x1"], author: SOFIA, date: "Yesterday", additions: 18, deletions: 6, files: 3 },
  { id: "x1", hash: "a15e3c9", message: "Round tax per line item", body: "Totals now match the invoice when a cart mixes tax rates.", branch: "fix/rounding", parents: ["m2"], author: SOFIA, date: "2 days ago", additions: 18, deletions: 6, files: 3 },
  { id: "f1", hash: "6b04d8e", message: "Move payment into its own step", body: "Splits the single checkout page into address, payment, and review steps.", branch: "feat/checkout", parents: ["m2"], author: CHLOE, date: "2 days ago", additions: 241, deletions: 117, files: 9 },
  { id: "m2", hash: "e3c72a0", message: "Add order summary", branch: "main", parents: ["m1"], author: MARCUS, date: "3 days ago", additions: 132, deletions: 14, files: 5 },
  { id: "m1", hash: "0f5d9b3", message: "Ship checkout v1", branch: "main", parents: [], author: MARCUS, date: "4 days ago", additions: 410, deletions: 0, files: 12 },
];

const DEFAULT_PR: BranchGraphPullRequest = { number: 482, title: "Checkout redesign", branch: "feat/checkout" };
const ALL_STRATEGIES: readonly BranchGraphStrategy[] = ["open", "merge", "rebase", "squash"];
const STRATEGY_LABEL: Record<BranchGraphStrategy, string> = { open: "Before", merge: "Merge", rebase: "Rebase", squash: "Squash" };
const AUTOPLAY_ORDER: readonly BranchGraphStrategy[] = ["open", "rebase", "merge", "squash"];

const MERGE_ID = "__merge";
const SQUASH_ID = "__squash";
const LANE_COLORS = ["var(--bg-base)", "var(--series-2)", "var(--series-4)", "var(--series-3)"];

/* Geometry in real pixels */
const ROW = 44;
const PAD_Y = 6;
const PAD_L = 22;
const LANE = 18;

/* Timing in seconds at speed 1 */
const STAGGER = .15;
const FLIGHT = 1.1;
const DWELL = 2.6;

/** Follows the reduced motion setting live. False on the server. */
const REDUCE = "(prefers-reduced-motion: reduce)";
const subscribeReduced = (onChange: () => void) => {
  const query = window.matchMedia(REDUCE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const useReducedFlag = () => useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCE).matches, () => false);

function bezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  return (t: number) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let u = t;
    for (let k = 0; k < 6; k++) {
      const x = ((ax * u + bx) * u + cx) * u - t;
      const d = (3 * ax * u + 2 * bx) * u + cx;
      if (Math.abs(x) < 1e-5 || Math.abs(d) < 1e-6) break;
      u -= x / d;
    }
    return ((ay * u + by) * u + cy) * u;
  };
}
/* Starts from rest and settles softly, so a row that begins to move never jolts */
const easeSettle = bezier(.45, 0, .15, 1);
const easeEnter = bezier(.16, 1, .3, 1);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const inOutCubic = (u: number) => (u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
/* Quintic smootherstep: zero velocity and acceleration at both ends, no jerk in the middle */
const smoother = (u: number) => u * u * u * (u * (u * 6 - 15) + 10);
const r2 = (v: number) => Math.round(v * 100) / 100;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A new hash for a rewritten commit, derived from the old one so it is stable across renders. */
function rewriteHash(hash: string, salt: number) {
  const hex = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < hash.length; i++) {
    const v = hex.indexOf(hash[hash.length - 1 - i].toLowerCase());
    out += hex[((v < 0 ? i : v) * 7 + salt + i * 5) & 15];
  }
  return out;
}

interface Tag { name: string; color: string }
interface Place { row: number; lane: number; vis: boolean }
interface Layout {
  order: string[];
  place: Record<string, Place>;
  hash: Record<string, string>;
  tags: Record<string, Tag[]>;
  edges: Set<string>;
  summary: string;
}
interface EdgeDef { key: string; child: string; parent: string; merge: boolean; color: string }
interface Model {
  commits: Record<string, BranchGraphCommit>;
  ids: string[];
  heads: Set<string>;
  lanes: number;
  colorOf: Record<string, string>;
  layouts: Record<BranchGraphStrategy, Layout>;
  edges: EdgeDef[];
  available: BranchGraphStrategy[];
  base: string;
  head: string;
  initial: string[];
}

function buildModel(commits: readonly BranchGraphCommit[], branches: readonly BranchGraphBranch[], pr: BranchGraphPullRequest): Model {
  const base = branches[0]?.name ?? "main";
  const laneOf: Record<string, number> = {};
  const colorOfBranch: Record<string, string> = {};
  branches.forEach((b, i) => {
    laneOf[b.name] = i;
    colorOfBranch[b.name] = b.color ?? LANE_COLORS[i % LANE_COLORS.length];
  });
  const branchColor = (name: string) => colorOfBranch[name] ?? LANE_COLORS[0];
  const lane = (name: string) => laneOf[name] ?? 0;
  const byId: Record<string, BranchGraphCommit> = {};
  for (const c of commits) byId[c.id] = c;

  const heads = commits.filter(c => c.branch === pr.branch && c.branch !== base);
  const headSet = new Set(heads.map(c => c.id));
  const rest = commits.filter(c => !headSet.has(c.id));
  const baseTip = rest.find(c => c.branch === base) ?? rest[0];
  const headTip = heads[0];
  const oldestHead = heads[heads.length - 1];
  const sum = (key: "additions" | "deletions" | "files") => heads.reduce((a, c) => a + (c[key] ?? 0), 0);

  if (headTip) {
    byId[MERGE_ID] = {
      id: MERGE_ID, hash: rewriteHash(headTip.hash, 3), message: `Merge pull request #${pr.number} from ${pr.branch}`,
      body: `Brings ${plural(heads.length, "commit")} from ${pr.branch} into ${base} and keeps them as they are.`,
      branch: base, parents: [baseTip?.id ?? "", headTip.id].filter(Boolean), author: headTip.author, date: "Just now",
      additions: sum("additions"), deletions: sum("deletions"), files: sum("files"),
    };
    byId[SQUASH_ID] = {
      id: SQUASH_ID, hash: rewriteHash(headTip.hash, 11), message: `${pr.title} (#${pr.number})`,
      body: heads.slice().reverse().map(c => c.message).join(". ") + ".",
      branch: pr.branch, parents: baseTip ? [baseTip.id] : [], author: headTip.author, date: "Just now",
      additions: sum("additions"), deletions: sum("deletions"), files: sum("files"),
    };
  }
  const ids = [...commits.map(c => c.id), ...(headTip ? [MERGE_ID, SQUASH_ID] : [])];
  const colorOf: Record<string, string> = {};
  for (const id of ids) colorOf[id] = branchColor(byId[id].branch);

  const edgeMap = new Map<string, EdgeDef>();
  const reach = (start: string | undefined) => {
    const seen = new Set<string>();
    const stack = start ? [start] : [];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id) || !byId[id]) continue;
      seen.add(id);
      for (const p of byId[id].parents ?? []) stack.push(p);
    }
    return seen;
  };

  const make = (strategy: BranchGraphStrategy): Layout => {
    let order: string[];
    const parents: Record<string, readonly string[]> = {};
    const hash: Record<string, string> = {};
    const laneFor: Record<string, number> = {};
    for (const id of ids) {
      parents[id] = byId[id].parents ?? [];
      hash[id] = byId[id].hash;
      laneFor[id] = lane(byId[id].branch);
    }
    laneFor[MERGE_ID] = 0;
    laneFor[SQUASH_ID] = 0;
    const tags: Record<string, Tag[]> = {};
    const tag = (id: string | undefined, name: string) => {
      if (!id) return;
      (tags[id] ??= []).push({ name, color: branchColor(name) });
    };
    const ahead = heads.length;
    let summary = "";
    if (strategy === "merge" && headTip) {
      order = [MERGE_ID, ...commits.map(c => c.id)];
      tag(MERGE_ID, base);
      tag(headTip.id, pr.branch);
      summary = `A merge commit brings ${plural(ahead, "commit")} into ${base} and keeps both lines of history.`;
    } else if (strategy === "rebase" && headTip) {
      order = [...heads.map(c => c.id), ...rest.map(c => c.id)];
      heads.forEach((c, i) => {
        laneFor[c.id] = 0;
        hash[c.id] = rewriteHash(c.hash, 5 + i);
      });
      if (oldestHead && baseTip) parents[oldestHead.id] = [baseTip.id];
      tag(headTip.id, base);
      tag(headTip.id, pr.branch);
      summary = `${plural(ahead, "commit")} replayed on top of ${base} with new hashes. History stays in one line.`;
    } else if (strategy === "squash" && headTip) {
      order = [SQUASH_ID, ...rest.map(c => c.id)];
      tag(SQUASH_ID, base);
      summary = `${plural(ahead, "commit")} squashed into one commit on ${base}.`;
    } else {
      order = commits.map(c => c.id);
      tag(baseTip?.id, base);
      if (headTip) {
        tag(headTip.id, pr.branch);
        const fromBase = reach(baseTip?.id);
        const fromHead = reach(headTip.id);
        let behind = 0;
        fromBase.forEach(id => { if (!fromHead.has(id)) behind++; });
        summary = `${pr.branch} is ${plural(ahead, "commit")} ahead of ${base} and ${behind} behind.`;
      } else {
        summary = `${plural(commits.length, "commit")} on ${base}.`;
      }
    }
    const place: Record<string, Place> = {};
    const rowOf = new Map(order.map((id, i) => [id, i]));
    for (const id of ids) {
      const row = rowOf.get(id);
      place[id] = row === undefined ? { row: 0, lane: 0, vis: false } : { row, lane: laneFor[id], vis: true };
    }
    const edges = new Set<string>();
    for (const id of order) {
      parents[id].forEach((p, i) => {
        if (!rowOf.has(p)) return;
        const key = `${id}>${p}`;
        edges.add(key);
        if (!edgeMap.has(key)) edgeMap.set(key, { key, child: id, parent: p, merge: i > 0, color: i > 0 ? colorOf[p] : colorOf[id] });
      });
    }
    return { order, place, hash, tags, edges, summary };
  };

  const layouts = { open: make("open"), merge: make("merge"), rebase: make("rebase"), squash: make("squash") };
  return {
    commits: byId, ids, heads: headSet, lanes: Math.max(1, branches.length), colorOf, layouts,
    edges: [...edgeMap.values()],
    available: headTip ? [...ALL_STRATEGIES] : ["open"],
    base, head: pr.branch, initial: commits.map(c => c.id),
  };
}

type Kind = "shift" | "flight" | "absorb" | "emit" | "appear" | "fade";
interface NodeSim {
  fx: number; fy: number; fa: number; fs: number;
  tx: number; ty: number; ta: number;
  t0: number; dur: number; kind: Kind;
  land: number; pulseAt: number; hashAt: number; hash: string; shown: string;
  hv: number;
  x: number; y: number; a: number; s: number; lift: number; ra: number;
}
interface EdgeSim { fp: number; tp: number; t0: number; dur: number; linear: boolean; p: number }

function evalNode(n: NodeSim, t: number) {
  const u = n.dur <= 0 ? 1 : clamp01((t - n.t0) / n.dur);
  let x: number, y: number, a: number, s = 1, lift = 0, ra = -1;
  if (n.kind === "flight" || n.kind === "absorb" || n.kind === "emit") {
    lift = smooth(0, .12, u) * (1 - smooth(.88, 1, u));
    const v = clamp01((u - .1) / .8);
    y = lerp(n.fy, n.ty, smoother(v));
    x = lerp(n.fx, n.tx, smoother(clamp01((v - .12) / .76)));
    if (n.kind === "absorb") {
      a = n.fa * (1 - smooth(.7, .95, u));
      s = 1 - .45 * smooth(.7, .95, u);
      ra = n.fa * (1 - smooth(.3, .62, u));
    } else if (n.kind === "emit") {
      a = n.ta * smooth(.02, .22, u);
      s = .55 + .45 * smooth(.02, .3, u);
      ra = n.ta * smooth(.35, .7, u);
    } else a = lerp(n.fa, n.ta, smooth(0, .3, u));
  } else if (n.kind === "appear") {
    const e = easeEnter(u);
    x = lerp(n.fx, n.tx, e);
    y = lerp(n.fy, n.ty, e);
    a = lerp(n.fa, n.ta, clamp01(u * 1.6));
    s = lerp(n.fs, 1, e);
  } else if (n.kind === "fade") {
    const e = clamp01(u);
    x = n.fx; y = n.fy;
    a = lerp(n.fa, n.ta, e);
    s = lerp(n.fs, .6, e);
  } else {
    const e = easeSettle(u);
    x = lerp(n.fx, n.tx, e);
    y = lerp(n.fy, n.ty, e);
    a = lerp(n.fa, n.ta, e);
    s = lerp(n.fs, 1, e);
  }
  n.x = x; n.y = y; n.a = a; n.s = s; n.lift = lift; n.ra = ra < 0 ? a : ra;
}
const endOf = (n: NodeSim) => n.t0 + n.dur;

function evalEdge(e: EdgeSim, t: number) {
  const u = e.dur <= 0 ? 1 : clamp01((t - e.t0) / e.dur);
  e.p = lerp(e.fp, e.tp, e.linear ? u : inOutCubic(u));
  return e.p;
}

/** Draws from the parent up to the child. A branch bends near its parent, a merge near its child. */
function edgePath(px: number, py: number, cx: number, cy: number, merge: boolean) {
  const dy = py - cy;
  /* A lane next door turns tighter than one further out, so lines leaving the same commit fan apart instead of bundling */
  const lanes = Math.abs(cx - px) / LANE;
  const R = Math.max(0, Math.min(ROW * (.56 + .26 * clamp01(lanes - 1)), dy));
  const k = R * .56;
  if (!merge) return `M${r2(px)} ${r2(py)}C${r2(px)} ${r2(py - k)} ${r2(cx)} ${r2(py - R + k)} ${r2(cx)} ${r2(py - R)}L${r2(cx)} ${r2(cy)}`;
  return `M${r2(px)} ${r2(py)}L${r2(px)} ${r2(cy + R)}C${r2(px)} ${r2(cy + R - k)} ${r2(cx)} ${r2(cy + k)} ${r2(cx)} ${r2(cy)}`;
}

const laneX = (lane: number) => PAD_L + lane * LANE;
const rowY = (row: number) => PAD_Y + (row + .5) * ROW;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join("").toUpperCase();

function DiffBlocks({ add, del }: { add: number; del: number }) {
  const total = add + del;
  const green = total ? Math.round(add / total * 5) : 0;
  const red = total ? Math.min(5 - green, Math.round(del / total * 5)) : 0;
  return <span className={styles.blocks} aria-hidden="true">
    {[0, 1, 2, 3, 4].map(i => <span key={i} data-kind={i < green ? "add" : i < green + red ? "del" : undefined} />)}
  </span>;
}

export function BranchGraph({
  commits = DEFAULT_COMMITS,
  branches = DEFAULT_BRANCHES,
  pullRequest = DEFAULT_PR,
  strategy: strategyProp,
  defaultStrategy = "open",
  onStrategyChange,
  strategies = ALL_STRATEGIES,
  title,
  autoplay = true,
  speed = 1,
  paused = false,
  accent,
  label,
  className,
  style,
}: BranchGraphProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const reduced = useReducedFlag();
  const model = useMemo(() => buildModel(commits, branches, pullRequest), [commits, branches, pullRequest]);
  const offered = useMemo(() => strategies.filter(s => model.available.includes(s)), [strategies, model]);

  const [internal, setInternal] = useState<BranchGraphStrategy>(defaultStrategy);
  const controlled = strategyProp !== undefined;
  const requested = controlled ? strategyProp : internal;
  const strategy: BranchGraphStrategy = model.available.includes(requested) ? requested : "open";
  const layout = model.layouts[strategy];

  const [active, setActive] = useState<string | null>(null);
  const [announce, setAnnounce] = useState("");
  const [cardAbove, setCardAbove] = useState(false);
  const activeId = active && layout.place[active]?.vis ? active : null;

  const rootRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const segRef = useRef<HTMLDivElement>(null);
  const rowEls = useRef(new Map<string, HTMLDivElement>());
  const hashEls = useRef(new Map<string, HTMLSpanElement>());
  const nodeEls = useRef(new Map<string, SVGGElement>());
  const ringEls = useRef(new Map<string, SVGCircleElement>());
  const edgeEls = useRef(new Map<string, SVGPathElement>());
  const cache = useRef(new WeakMap<Element, Record<string, string>>());

  /* Simulation state lives in refs; the loop writes the DOM and never renders React */
  const sim = useRef({
    clock: 0,
    nodes: new Map<string, NodeSim>(),
    edges: new Map<string, EdgeSim>(),
    height: { from: 0, to: 0, t0: 0, dur: 0, v: 0 },
    busyUntil: 0,
    introduced: false,
    shown: null as BranchGraphStrategy | null,
    model: null as Model | null,
    visible: false,
    raf: 0,
    last: 0,
    hovering: false,
    touched: false,
    card: { y: 0, open: false, h: 0 },
    active: null as string | null,
  });

  const frameRef = useRef<(now: number) => void>(() => {});
  const live = useRef({ speed, reduced, paused, autoplay, controlled, strategy, offered });
  useLayoutEffect(() => {
    live.current = { speed, reduced, paused, autoplay, controlled, strategy, offered };
  });

  const write = useCallback((el: Element, key: string, value: string, attr = true) => {
    let c = cache.current.get(el);
    if (!c) cache.current.set(el, (c = {}));
    if (c[key] === value) return;
    c[key] = value;
    if (attr) el.setAttribute(key, value);
    else (el as HTMLElement).style.setProperty(key, value);
  }, []);

  /** Resets every node and edge to a model, all hidden until the entrance runs. */
  const ensureModel = useCallback((m: Model) => {
    const s = sim.current;
    if (s.model === m) return;
    s.model = m;
    s.nodes.clear();
    s.edges.clear();
    const L = m.layouts.open;
    for (const id of m.ids) {
      const p = L.place[id];
      const x = p.lane, y = p.row;
      s.nodes.set(id, { fx: x, fy: y, fa: 0, fs: .35, tx: x, ty: y, ta: 0, t0: 0, dur: 0, kind: "shift", land: 0, pulseAt: -9, hashAt: 0, hash: L.hash[id], shown: "", hv: 0, x, y, a: 0, s: .35, lift: 0, ra: 0 });
    }
    for (const e of m.edges) s.edges.set(e.key, { fp: 0, tp: 0, t0: 0, dur: 0, linear: false, p: 0 });
    s.height = { from: L.order.length, to: L.order.length, t0: 0, dur: 0, v: L.order.length };
    s.introduced = false;
    s.shown = null;
  }, []);

  /** Plans every node and edge from where it is now toward a layout. */
  const plan = useCallback((m: Model, to: BranchGraphStrategy, instant: boolean) => {
    const s = sim.current;
    const T = s.clock;
    const LB = m.layouts[to];
    const from = s.shown;
    const intro = !s.introduced;
    for (const n of s.nodes.values()) evalNode(n, T);
    for (const e of s.edges.values()) evalEdge(e, T);

    if (instant) {
      for (const id of m.ids) {
        const n = s.nodes.get(id)!, p = LB.place[id];
        Object.assign(n, { fx: p.lane, fy: p.row, fa: p.vis ? 1 : 0, fs: 1, tx: p.lane, ty: p.row, ta: p.vis ? 1 : 0, t0: T, dur: 0, kind: "shift" as Kind, land: T, pulseAt: -9, hashAt: T, hash: LB.hash[id] });
      }
      for (const [key, e] of s.edges) Object.assign(e, { fp: LB.edges.has(key) ? 1 : 0, tp: LB.edges.has(key) ? 1 : 0, t0: T, dur: 0 });
      s.height = { from: LB.order.length, to: LB.order.length, t0: T, dur: 0, v: LB.order.length };
      s.busyUntil = T;
      s.introduced = true;
    } else if (intro || from === null) {
      /* The entrance: lines draw up from the oldest commit and each commit lands as its line reaches it */
      const n = LB.order.length;
      const STEP = .085;
      const at = (row: number) => T + (n - 1 - row) * STEP;
      for (const id of m.ids) {
        const node = s.nodes.get(id)!, p = LB.place[id];
        Object.assign(node, { fx: p.lane, fy: p.row, fa: 0, fs: .35, tx: p.lane, ty: p.row, ta: p.vis ? 1 : 0, t0: at(p.row), dur: .5, kind: "appear" as Kind, land: at(p.row), pulseAt: -9, hashAt: T, hash: LB.hash[id] });
      }
      for (const d of m.edges) {
        const e = s.edges.get(d.key)!;
        if (!LB.edges.has(d.key)) { Object.assign(e, { fp: 0, tp: 0, t0: T, dur: 0 }); continue; }
        const pr = LB.place[d.parent].row, cr = LB.place[d.child].row;
        Object.assign(e, { fp: 0, tp: 1, t0: at(pr) + .04, dur: Math.max(.05, (pr - cr) * STEP), linear: true });
      }
      s.height = { from: n, to: n, t0: T, dur: 0, v: n };
      s.busyUntil = T + n * STEP + .5;
      s.introduced = true;
    } else {
      const LA = m.layouts[from];
      const moves: { id: string; kind: Kind; sortRow: number }[] = [];
      for (const id of m.ids) {
        const a = LA.place[id], b = LB.place[id];
        if (a.vis && b.vis && a.lane !== b.lane) moves.push({ id, kind: "flight", sortRow: a.row });
        else if (a.vis && !b.vis && m.heads.has(id) && to === "squash") moves.push({ id, kind: "absorb", sortRow: a.row });
        else if (!a.vis && b.vis && m.heads.has(id) && from === "squash") moves.push({ id, kind: "emit", sortRow: b.row + 100 });
      }
      moves.sort((p, q) => q.sortRow - p.sortRow);
      const moveKind = new Map(moves.map((mv, k) => [mv.id, { kind: mv.kind, k }]));
      const flightsEnd = moves.length ? T + (moves.length - 1) * STAGGER + FLIGHT : T;
      for (const id of m.ids) {
        const n = s.nodes.get(id)!, a = LA.place[id], b = LB.place[id];
        const base = { fx: n.x, fy: n.y, fa: n.a, fs: n.s, tx: b.lane, ty: b.row, ta: b.vis ? 1 : 0, hash: LB.hash[id] };
        const mv = moveKind.get(id);
        if (mv) {
          const t0 = T + mv.k * STAGGER;
          Object.assign(n, base, { t0, dur: FLIGHT, kind: mv.kind, land: t0 + FLIGHT * .86, pulseAt: mv.kind === "absorb" ? -9 : t0 + FLIGHT * .86, hashAt: t0 + FLIGHT * .8 });
          if (mv.kind === "emit") n.fa = 0;
        } else if (!a.vis && b.vis) {
          const t0 = moves.length ? flightsEnd - .26 : T + .16;
          Object.assign(n, base, { fx: b.lane, fy: b.row, fa: 0, fs: .35, t0, dur: .5, kind: "appear" as Kind, land: t0 + .22, pulseAt: t0 + .2, hashAt: t0 });
        } else if (a.vis && !b.vis) {
          Object.assign(n, base, { tx: n.x, ty: n.y, t0: T, dur: .24, kind: "fade" as Kind, land: T, pulseAt: -9, hashAt: T });
        } else if (!a.vis && !b.vis) {
          Object.assign(n, base, { fx: b.lane, fy: b.row, fa: 0, t0: T, dur: 0, kind: "shift" as Kind, land: T, pulseAt: -9, hashAt: T });
        } else {
          const t0 = T + (moves.length ? .08 : 0);
          /* Longer moves take a little longer so every row travels at a calm, similar pace */
          const dur = .6 + .1 * Math.min(3, Math.abs(b.row - n.y));
          Object.assign(n, base, { t0, dur, kind: "shift" as Kind, land: t0 + dur * .6, hashAt: t0 });
        }
      }
      let end = flightsEnd;
      for (const d of m.edges) {
        const e = s.edges.get(d.key)!;
        const inA = LA.edges.has(d.key), inB = LB.edges.has(d.key);
        if (inB) {
          if (inA && e.p > .999) { Object.assign(e, { fp: 1, tp: 1, t0: T, dur: 0, linear: false }); continue; }
          const start = inA ? T : Math.max(s.nodes.get(d.child)!.land, s.nodes.get(d.parent)!.land);
          Object.assign(e, { fp: e.p, tp: 1, t0: start, dur: .36, linear: false });
          end = Math.max(end, start + .36);
        } else {
          Object.assign(e, { fp: e.p, tp: 0, t0: T, dur: .22, linear: false });
        }
      }
      for (const n of s.nodes.values()) end = Math.max(end, endOf(n), n.pulseAt + .6);
      const grow = LB.order.length >= s.height.v;
      s.height = { from: s.height.v, to: LB.order.length, t0: grow ? T : Math.max(T, flightsEnd - .45), dur: .55, v: s.height.v };
      s.busyUntil = Math.max(end, s.height.t0 + .55);
    }
    s.shown = to;
  }, []);

  /* The frame loop: advances the clock, evaluates, and writes only what changed */
  useLayoutEffect(() => {
    frameRef.current = (now: number) => {
      const s = sim.current;
      s.raf = 0;
      const m = s.model;
      if (!m || !s.visible || document.hidden) return;
      const L = live.current;
      const dt = Math.min(.05, s.last ? (now - s.last) / 1000 : 0);
      s.last = now;
      s.clock += dt * Math.max(0, L.speed);
      const t = s.clock;

      /* Height of the list */
      const h = s.height;
      const hu = h.dur <= 0 ? 1 : clamp01((t - h.t0) / h.dur);
      h.v = lerp(h.from, h.to, inOutCubic(hu));
      const stage = stageRef.current;
      if (stage) write(stage, "height", `${r2(h.v * ROW + PAD_Y * 2)}px`, false);

      let unsettled = t < s.busyUntil;
      for (const [id, n] of s.nodes) {
        evalNode(n, t);
        const target = s.active === id ? 1 : 0;
        const k = 1 - Math.exp(-dt * 20);
        n.hv += (target - n.hv) * k;
        if (Math.abs(target - n.hv) < .002) n.hv = target;
        else unsettled = true;
        const px = laneX(n.x), py = rowY(n.y);
        const g = nodeEls.current.get(id);
        if (g) {
          const sc = n.s * (1 + .38 * n.lift + .28 * n.hv);
          write(g, "transform", `translate(${r2(px)} ${r2(py)}) scale(${r2(sc)})`);
          write(g, "opacity", `${r2(n.a)}`);
        }
        const ring = ringEls.current.get(id);
        if (ring) {
          const pu = (t - n.pulseAt) / .6;
          const on = pu >= 0 && pu < 1;
          const e = on ? easeEnter(pu) : 0;
          write(ring, "cx", `${r2(px)}`);
          write(ring, "cy", `${r2(py)}`);
          write(ring, "r", `${r2(5 + 10 * e)}`);
          write(ring, "opacity", on ? `${r2(.5 * (1 - pu))}` : "0");
        }
        const row = rowEls.current.get(id);
        if (row) {
          write(row, "transform", `translate3d(0, ${r2(n.y * ROW)}px, 0) scale(${(1 + .008 * n.lift).toFixed(4)})`, false);
          write(row, "opacity", `${r2(n.ra)}`, false);
          write(row, "--lift", `${r2(n.lift)}`, false);
          write(row, "visibility", n.ra < .01 ? "hidden" : "visible", false);
          write(row, "z-index", n.lift > .01 ? "3" : "1", false);
        }
        const hashEl = hashEls.current.get(id);
        const want = t >= n.hashAt ? n.hash : n.shown || n.hash;
        if (hashEl && want !== n.shown) {
          const rewritten = n.shown !== "";
          n.shown = want;
          hashEl.textContent = want;
          if (rewritten) {
            hashEl.removeAttribute("data-flash");
            void hashEl.offsetWidth;
            hashEl.setAttribute("data-flash", "");
          }
        }
      }

      for (const d of m.edges) {
        const e = s.edges.get(d.key)!;
        const p = evalEdge(e, t);
        const el = edgeEls.current.get(d.key);
        if (!el) continue;
        if (p <= .001) { write(el, "opacity", "0"); continue; }
        const c = s.nodes.get(d.child)!, pa = s.nodes.get(d.parent)!;
        write(el, "d", edgePath(laneX(pa.x), rowY(pa.y), laneX(c.x), rowY(c.y), d.merge));
        write(el, "opacity", "1");
        write(el, "stroke-dasharray", p >= .999 ? "none" : `${r2(p)} 2`);
      }

      /* The commit card follows its row, gliding between rows */
      const card = cardRef.current;
      if (card && s.active) {
        const n = s.nodes.get(s.active);
        if (n) {
          const hv = h.v * ROW + PAD_Y * 2;
          const below = PAD_Y + (n.y + 1) * ROW + 4;
          const above = PAD_Y + n.y * ROW - s.card.h - 4;
          const y = below + s.card.h > hv + 24 && above > -24 ? above : below;
          if (!s.card.open) { s.card.y = y; s.card.open = true; }
          const k = 1 - Math.exp(-dt * 22);
          s.card.y += (y - s.card.y) * k;
          if (Math.abs(y - s.card.y) < .3) s.card.y = y;
          else unsettled = true;
          write(card, "transform", `translate3d(0, ${r2(s.card.y)}px, 0)`, false);
        }
      } else s.card.open = false;

      /* Autoplay walks the strategies while nobody interacts */
      const canAuto = L.autoplay && !L.controlled && !L.paused && !L.reduced && L.speed > 0 && !s.touched && !s.hovering && s.introduced && L.offered.length > 1;
      if (canAuto) {
        unsettled = true;
        if (t > s.busyUntil + DWELL) {
          const cycle = AUTOPLAY_ORDER.filter(x => L.offered.includes(x));
          const next = cycle[(cycle.indexOf(L.strategy) + 1) % cycle.length];
          s.busyUntil = t + 99;
          setInternal(next);
        }
      }
      if (unsettled) s.raf = requestAnimationFrame(frameRef.current);
    };
  }, [write]);

  const kick = useCallback(() => {
    const s = sim.current;
    if (s.raf || !s.visible || document.hidden) return;
    s.last = 0;
    s.raf = requestAnimationFrame(frameRef.current);
  }, []);

  /* Model and strategy changes plan a transition */
  useLayoutEffect(() => {
    const s = sim.current;
    ensureModel(model);
    if (s.shown === strategy && s.introduced) return;
    const instant = reduced || speed <= 0;
    if (!s.introduced && !instant) {
      if (!s.visible) return;
      plan(model, strategy, false);
    } else plan(model, strategy, instant);
    kick();
    if (instant) {
      /* Write the final state straight away, even before the loop gets a frame */
      s.last = 0;
      const wasVisible = s.visible;
      s.visible = true;
      frameRef.current(performance.now());
      s.visible = wasVisible;
      if (s.raf && !wasVisible) { cancelAnimationFrame(s.raf); s.raf = 0; }
    }
  }, [model, strategy, reduced, speed, plan, ensureModel, kick]);

  /* Runs only on screen and in a visible tab */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const s = sim.current;
    const start = () => {
      if (!s.introduced && s.model) {
        const instant = live.current.reduced || live.current.speed <= 0;
        plan(s.model, live.current.strategy, instant);
      }
      kick();
    };
    const io = new IntersectionObserver(entries => {
      s.visible = entries.some(e => e.isIntersecting);
      if (s.visible) start();
    }, { threshold: .15 });
    io.observe(root);
    const onVis = () => { if (!document.hidden) kick(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      if (s.raf) cancelAnimationFrame(s.raf);
      s.raf = 0;
    };
  }, [kick, plan]);

  /* Paused, autoplay, or speed changes may need the loop again */
  useEffect(() => { kick(); }, [paused, autoplay, speed, kick]);

  /* Keep the card height known so it can flip above its row */
  useLayoutEffect(() => {
    const s = sim.current;
    s.active = activeId;
    const card = cardRef.current;
    if (card && activeId) {
      s.card.h = card.offsetHeight;
      const n = s.nodes.get(activeId);
      const hv = s.height.v * ROW + PAD_Y * 2;
      if (n) setCardAbove(PAD_Y + (n.y + 1) * ROW + 4 + s.card.h > hv + 24);
    }
    kick();
  }, [activeId, kick]);

  const pick = useCallback((next: BranchGraphStrategy, fromUser = true) => {
    if (fromUser) sim.current.touched = true;
    if (!controlled) setInternal(next);
    onStrategyChange?.(next);
    if (fromUser) setAnnounce(model.layouts[next].summary);
  }, [controlled, onStrategyChange, model]);

  /* Segmented control thumb follows the selected option */
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const seg = segRef.current;
    if (!seg) return;
    const measure = () => {
      const btn = seg.querySelector<HTMLElement>(`[data-value="${strategy}"]`);
      if (btn) setThumb(prev => (prev && prev.x === btn.offsetLeft && prev.w === btn.offsetWidth ? prev : { x: btn.offsetLeft, w: btn.offsetWidth }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(seg);
    return () => ro.disconnect();
  }, [strategy, offered]);

  const onSegKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const i = offered.indexOf(strategy);
    let j = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") j = (i + 1) % offered.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = (i - 1 + offered.length) % offered.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = offered.length - 1;
    if (j < 0) return;
    e.preventDefault();
    pick(offered[j]);
    segRef.current?.querySelector<HTMLElement>(`[data-value="${offered[j]}"]`)?.focus();
  };

  const onListKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const order = layout.order;
    const i = activeId ? order.indexOf(activeId) : -1;
    let j = -2;
    if (e.key === "ArrowDown") j = Math.min(order.length - 1, i + 1);
    else if (e.key === "ArrowUp") j = i < 0 ? 0 : Math.max(0, i - 1);
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = order.length - 1;
    else if (e.key === "Escape" && activeId) { e.preventDefault(); setActive(null); return; }
    if (j === -2) return;
    e.preventDefault();
    sim.current.touched = true;
    setActive(order[j]);
  };

  const onRowPointer = (id: string) => (e: ReactPointerEvent) => {
    if (e.pointerType === "mouse") setActive(id);
  };
  const onRowDown = (id: string) => (e: ReactPointerEvent) => {
    sim.current.touched = true;
    if (e.pointerType !== "mouse") setActive(prev => (prev === id ? null : id));
  };

  /* A tap outside closes the pinned card on touch */
  useEffect(() => {
    if (!activeId) return;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse") return;
      if (!stageRef.current?.contains(e.target as Node)) setActive(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [activeId]);

  const heading = title ?? pullRequest.title;
  const gutter = PAD_L * 2 + (model.lanes - 1) * LANE;
  const activeCommit = activeId ? model.commits[activeId] : null;
  /* The card keeps its last commit while it fades out; each new opening replays its entrance */
  const [cardShown, setCardShown] = useState<{ id: string | null; session: number; open: boolean }>({ id: null, session: 0, open: false });
  if (activeId && (cardShown.id !== activeId || !cardShown.open)) setCardShown({ id: activeId, session: cardShown.open ? cardShown.session : cardShown.session + 1, open: true });
  else if (!activeId && cardShown.open) setCardShown({ ...cardShown, open: false });
  const cardCommit = activeCommit ?? (cardShown.id ? model.commits[cardShown.id] ?? null : null);
  const activeBranch = activeCommit?.branch;
  const rowIds = [...layout.order, ...model.ids.filter(id => !layout.place[id].vis)];
  const optionId = (id: string) => `${uid}-c-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const statsText = (c: BranchGraphCommit) => {
    const parts = [];
    if (c.additions !== undefined) parts.push(plural(c.additions, "addition"));
    if (c.deletions !== undefined) parts.push(plural(c.deletions, "deletion"));
    if (c.files !== undefined) parts.push(plural(c.files, "file"));
    return parts.join(", ");
  };

  const rootStyle = { ...style, "--bg-gutter": `${gutter}px`, ...(accent ? { "--bg-base": accent } : null) } as CSSProperties;

  return (
    <section
      ref={rootRef}
      className={[styles.root, className].filter(Boolean).join(" ")}
      style={rootStyle}
      aria-label={label ?? `${heading}, commit graph of ${model.head} and ${model.base}`}
      onPointerEnter={e => { if (e.pointerType === "mouse") sim.current.hovering = true; }}
      onPointerLeave={() => { sim.current.hovering = false; kick(); }}
    >
      <div className={styles.header}>
        {heading ? <div className={styles.heading}>
          <GitBranch className={styles.headIcon} size={16} strokeWidth={1.75} aria-hidden="true" />
          <span className={styles.title}>{heading}</span>
          <span className={styles.number}>#{pullRequest.number}</span>
        </div> : null}
        {offered.length > 1 ? <div
          ref={segRef}
          className={styles.seg}
          role="radiogroup"
          aria-label="Merge strategy preview"
          onKeyDown={onSegKey}
        >
          <span className={styles.thumb} aria-hidden="true" data-ready={thumb ? "" : undefined} style={thumb ? { transform: `translateX(${thumb.x}px)`, width: thumb.w } : undefined} />
          {offered.map(s => (
            <button
              key={s}
              type="button"
              role="radio"
              data-value={s}
              aria-checked={strategy === s}
              tabIndex={strategy === s ? 0 : -1}
              className={styles.segButton}
              onClick={() => { if (s !== strategy) pick(s); }}
            >
              {STRATEGY_LABEL[s]}
            </button>
          ))}
        </div> : null}
      </div>

      <div
        ref={stageRef}
        className={styles.stage}
        style={{ height: model.initial.length * ROW + PAD_Y * 2 }}
        onPointerLeave={e => { if (e.pointerType === "mouse" && document.activeElement !== e.currentTarget.querySelector("[role=listbox]")) setActive(null); }}
      >
        <div
          className={styles.list}
          role="listbox"
          tabIndex={0}
          aria-label={`Commits, newest first. ${layout.summary}`}
          aria-activedescendant={activeId ? optionId(activeId) : undefined}
          onKeyDown={onListKey}
          onFocus={() => { if (!activeId && layout.order.length) setActive(layout.order[0]); }}
          onBlur={() => setActive(null)}
        >
          {rowIds.map(id => {
            const c = model.commits[id];
            const vis = layout.place[id].vis;
            const tags = layout.tags[id] ?? [];
            const isMerge = id === MERGE_ID || (c.parents?.length ?? 0) > 1;
            return (
              <div
                key={id}
                ref={el => { if (el) rowEls.current.set(id, el); else rowEls.current.delete(id); }}
                id={vis ? optionId(id) : undefined}
                role={vis ? "option" : undefined}
                aria-selected={vis ? activeId === id : undefined}
                aria-hidden={vis ? undefined : true}
                aria-label={vis ? `${c.message}. ${layout.hash[id]} by ${c.author.name}, ${c.date}. ${statsText(c)}${tags.length ? `. ${tags.map(g => g.name).join(" and ")} points here` : ""}.` : undefined}
                className={styles.row}
                data-active={activeId === id ? "" : undefined}
                data-dim={activeBranch && c.branch !== activeBranch ? "" : undefined}
                onPointerEnter={onRowPointer(id)}
                onPointerDown={onRowDown(id)}
                style={{ transform: `translate3d(0, ${model.layouts.open.place[id].row * ROW}px, 0)`, opacity: 0 }}
              >
                <span className={styles.message}>
                  {isMerge ? <GitMerge className={styles.kindIcon} size={14} strokeWidth={1.75} aria-hidden="true" /> : null}
                  <span className={styles.messageText}>{c.message}</span>
                  {tags.length ? <span className={styles.tags} key={`${strategy}-${tags.map(g => g.name).join()}`}>
                    {tags.map(g => <span key={g.name} className={styles.tag} style={{ "--tag": g.color } as CSSProperties}><span className={styles.tagName}>{g.name}</span></span>)}
                  </span> : null}
                </span>
                <span className={styles.author}>
                  {c.author.avatar
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={c.author.avatar} alt="" width={20} height={20} decoding="async" draggable={false} />
                    : <span className={styles.initials}>{initials(c.author.name)}</span>}
                </span>
                <span className={styles.hash} ref={el => { if (el) hashEls.current.set(id, el); else hashEls.current.delete(id); }} />
                <span className={styles.date}>{c.date}</span>
              </div>
            );
          })}
        </div>

        <svg ref={svgRef} className={styles.svg} width={gutter} aria-hidden="true" focusable="false">
          <g className={styles.edges}>
            {model.edges.map(d => (
              <path
                key={d.key}
                ref={el => { if (el) edgeEls.current.set(d.key, el); else edgeEls.current.delete(d.key); }}
                className={styles.edge}
                data-dim={activeBranch && model.commits[d.child].branch !== activeBranch && model.commits[d.parent].branch !== activeBranch ? "" : undefined}
                style={{ stroke: d.color }}
                pathLength={1}
                opacity={0}
              />
            ))}
          </g>
          <g>
            {model.ids.map(id => (
              <circle
                key={id}
                ref={el => { if (el) ringEls.current.set(id, el); else ringEls.current.delete(id); }}
                className={styles.ring}
                style={{ stroke: model.colorOf[id] }}
                r={5}
                opacity={0}
              />
            ))}
          </g>
          <g>
            {model.ids.map(id => {
              const c = model.commits[id];
              const hollow = id === MERGE_ID || (c.parents?.length ?? 0) > 1;
              return (
                <g key={id} className={styles.nodeWrap} data-dim={activeBranch && c.branch !== activeBranch ? "" : undefined}>
                  <g ref={el => { if (el) nodeEls.current.set(id, el); else nodeEls.current.delete(id); }} opacity={0}>
                    <circle className={styles.moat} r={8} />
                    <circle className={styles.dot} r={hollow ? 4.25 : 5} strokeWidth={hollow ? 2 : 0} style={{ fill: hollow ? "var(--surface)" : model.colorOf[id], stroke: model.colorOf[id] }} />
                  </g>
                </g>
              );
            })}
          </g>
        </svg>

        <div
          ref={cardRef}
          className={styles.cardWrap}
          data-open={activeCommit ? "" : undefined}
          data-above={cardAbove ? "" : undefined}
          aria-hidden="true"
        >
          {cardCommit ? <div key={cardShown.session} className={styles.card}>
            <div className={styles.cardTitle}>{cardCommit.message}</div>
            {cardCommit.body ? <p className={styles.cardBody}>{cardCommit.body}</p> : null}
            <div className={styles.cardMeta}>
              {cardCommit.author.avatar
                // eslint-disable-next-line @next/next/no-img-element
                ? <img className={styles.cardAvatar} src={cardCommit.author.avatar} alt="" width={20} height={20} decoding="async" draggable={false} />
                : <span className={`${styles.initials} ${styles.cardAvatar}`}>{initials(cardCommit.author.name)}</span>}
              <span className={styles.cardAuthor}>{cardCommit.author.name}</span>
              <span className={styles.cardDate}>{cardCommit.date}</span>
            </div>
            <div className={styles.cardFoot}>
              <span className={styles.cardHash}>
                <GitCommitHorizontal size={14} strokeWidth={1.75} aria-hidden="true" />
                {layout.hash[cardCommit.id]}
              </span>
              <span className={styles.stats}>
                {cardCommit.additions !== undefined ? <span className={styles.add}>+{cardCommit.additions}</span> : null}
                {cardCommit.deletions !== undefined ? <span className={styles.del}>{"−"}{cardCommit.deletions}</span> : null}
                <DiffBlocks add={cardCommit.additions ?? 0} del={cardCommit.deletions ?? 0} />
              </span>
              {cardCommit.files !== undefined ? <span className={styles.files}>{plural(cardCommit.files, "file")}</span> : null}
            </div>
          </div> : null}
        </div>
      </div>

      <div className={styles.footer}>
        <span className={styles.summary}>{layout.summary}</span>
      </div>
      <div className={styles.srOnly} aria-live="polite" aria-atomic="true">{announce}</div>
    </section>
  );
}

export default BranchGraph;
