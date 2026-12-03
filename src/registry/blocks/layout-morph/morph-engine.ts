import { motionTokens } from "@/lib/motion-tokens";
import type { Kind } from "./morph-data";

/**
 * A small spatial engine for the layout morph gallery. Every card carries twenty spring channels
 * (position, depth, size, rotation, radius, media rect, opacity, caption fades and lift) that one
 * requestAnimationFrame loop integrates and writes straight to the DOM. Ring layouts (carousel and
 * helix) spin a camera instead of the cards, so dragging moves one transform per frame.
 */
export type LayoutId = "grid" | "masonry" | "list" | "stack" | "carousel" | "helix";
export const LAYOUTS: LayoutId[] = ["grid", "masonry", "list", "stack", "carousel", "helix"];

const X = 0, Y = 1, Z = 2, W = 3, H = 4, RX = 5, RY = 6, RZ = 7, R = 8, MX = 9, MY = 10, MW = 11, MH = 12, MR = 13, O = 14, C0 = 15, LIFT = 19;
const NC = 20;
const PHI = 0, TILT = 1, SYOFF = 2, PANX = 3, PANY = 4, DOLLY = 5;

type Spring = { k: number; c: number };
/** Same conversion motion uses for visualDuration and bounce, so the feel matches the tokens. */
function toSpring(visualDuration: number, bounce: number): Spring {
  const root = (2 * Math.PI) / (visualDuration * 1.2);
  const k = root * root;
  return { k, c: 2 * Math.min(1, Math.max(0.05, 1 - bounce)) * Math.sqrt(k) };
}
const { morph, smooth, snappy, responsive } = motionTokens.spring;
const FLY = toSpring(morph.visualDuration * 1.3, morph.bounce);
const FADE = toSpring(0.22, 0);
const LIFTS = toSpring(snappy.visualDuration, snappy.bounce);
const CAM = toSpring(smooth.visualDuration * 1.35, 0.04);
const SNAP = toSpring(morph.visualDuration * 1.25, 0.1);
const GLIDE: Spring = { k: responsive.stiffness, c: responsive.damping };
const STAGGER = motionTokens.stagger.item * 9;
const DOLLY_DEPTH = 360;
const EPS = [0.08, 0.08, 0.08, 0.08, 0.08, 6e-4, 6e-4, 6e-4, 0.05, 0.08, 0.08, 0.08, 0.08, 0.05, 2e-3, 2e-3, 2e-3, 2e-3, 2e-3, 2e-3];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smoothstep = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrapPi = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
const rb = (over: number, dim: number) => (1 - 1 / ((over * 0.55) / dim + 1)) * dim;
const rubber = (v: number, lo: number, hi: number, dim: number) => (v < lo ? lo - rb(lo - v, dim) : v > hi ? hi + rb(v - hi, dim) : v);
const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

type M3 = number[];
const rotX = (a: number): M3 => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const rotY = (a: number): M3 => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
const rotZ = (a: number): M3 => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
function mul(a: M3, b: M3): M3 {
  const o = new Array<number>(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
  return o;
}
const apply = (m: M3, x: number, y: number, z: number): [number, number, number] => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
/** CSS rotateY() rotateX() rotateZ() order. */
function euler(m: M3): [number, number, number] {
  const rx = Math.asin(clamp(-m[5], -1, 1));
  if (Math.abs(m[5]) < 0.99999) return [Math.atan2(m[2], m[8]), rx, Math.atan2(m[3], m[4])];
  return [Math.atan2(-m[6], m[0]), rx, 0];
}

type Ring = { R: number; step: number; f0: number; dy: number; tilt: number; cull: boolean };
type Plan = { poses: Float32Array; caps: Int8Array; ring: Ring | null; panMinY: number; lift: [number, number]; tag: boolean };

/** The deck the server renders and the intro deals from. Values mirror the card's default CSS. */
const PILE_W = 150, PILE_H = 196;
const pileRank = (i: number) => (i === 2 ? 0 : i < 2 ? i + 1 : i);
export function pileStyle(i: number, n: number) {
  const rank = pileRank(i);
  return { "--pz": `${(n - rank) * 0.6}px`, "--pr": `${rank === 0 ? 0 : (((i * 7) % 9) - 4) * 1.1}deg` };
}

function put(out: Float32Array, i: number, x: number, y: number, w: number, h: number, r: number, m: number[], e: { z?: number; rx?: number; ry?: number; rz?: number } = {}) {
  const o = i * NC;
  out[o + X] = x; out[o + Y] = y; out[o + Z] = e.z ?? 0; out[o + W] = w; out[o + H] = h;
  out[o + RX] = e.rx ?? 0; out[o + RY] = e.ry ?? 0; out[o + RZ] = e.rz ?? 0; out[o + R] = r;
  out[o + MX] = m[0]; out[o + MY] = m[1]; out[o + MW] = m[2]; out[o + MH] = m[3]; out[o + MR] = m[4]; out[o + O] = 1;
}
const inset = (w: number, h: number, pad: number, capH: number, r: number) => [pad, pad, w - pad * 2, h - pad * 2 - capH, Math.max(r - pad, 3)];

function planLayout(layout: LayoutId, aspects: number[], sw: number, sh: number, f0: number): Plan {
  const n = aspects.length;
  const poses = new Float32Array(n * NC);
  const caps = new Int8Array(n).fill(-1);
  const small = sw < 520;
  const pad = small ? 14 : 24, gap = small ? 8 : 14;
  const aw = sw - pad * 2, ah = sh - pad * 2;
  const plan: Plan = { poses, caps, ring: null, panMinY: 0, lift: [0, 0], tag: true };

  if (layout === "grid") {
    let best = { score: -1, cols: 4, w: 60, cap: false };
    for (let cols = 3; cols <= 10; cols++) {
      const rows = Math.ceil(n / cols);
      for (const cap of [true, false]) {
        const w = Math.floor(Math.min((aw - (cols - 1) * gap) / cols, (ah - (rows - 1) * gap) / rows - (cap ? 40 : 0)));
        if (cap && w < 112) continue;
        const score = w * (cap ? 1.15 : 1);
        if (score > best.score) best = { score, cols, w, cap };
      }
    }
    const { cols, w, cap } = best;
    const h = w + (cap ? 40 : 0), rows = Math.ceil(n / cols), r = cap ? 16 : small ? 10 : 12;
    const x0 = -(cols * w + (cols - 1) * gap) / 2 + w / 2, y0 = -(rows * h + (rows - 1) * gap) / 2 + h / 2;
    for (let i = 0; i < n; i++) {
      put(poses, i, x0 + (i % cols) * (w + gap), y0 + Math.floor(i / cols) * (h + gap), w, h, r, cap ? inset(w, h, 5, 40, r) : [0, 0, w, h, r]);
      caps[i] = cap ? 0 : -1;
    }
    plan.tag = !cap;
  } else if (layout === "masonry") {
    const cols = sw >= 1000 ? 8 : sw >= 760 ? 6 : sw >= 520 ? 5 : 4;
    const cw = (aw - (cols - 1) * gap) / cols;
    const heights = new Array<number>(cols).fill(0);
    const place = aspects.map(a => {
      const col = heights.indexOf(Math.min(...heights));
      const top = heights[col], h = cw * a;
      heights[col] += h + gap;
      return { col, top, h };
    });
    const tallest = Math.max(...heights) - gap, s = Math.min(1, ah / tallest), r = small ? 10 : 12;
    const x0 = -(cols * cw + (cols - 1) * gap) / 2 + cw / 2;
    place.forEach((p, i) => {
      const h = p.h * s;
      put(poses, i, x0 + p.col * (cw + gap), -(tallest * s) / 2 + p.top * s + h / 2, cw, h, r, [0, 0, cw, h, r]);
    });
  } else if (layout === "list") {
    const rowH = 56, rgap = 8;
    const cols = clamp(Math.floor((aw + gap) / (290 + gap)), 1, 3), rows = Math.ceil(n / cols);
    const colW = (aw - (cols - 1) * gap) / cols, contentH = rows * rowH + (rows - 1) * rgap;
    const fits = contentH <= ah, top = fits ? -contentH / 2 : -sh / 2 + pad;
    for (let i = 0; i < n; i++) {
      const c = Math.floor(i / rows), row = i % rows;
      put(poses, i, -aw / 2 + c * (colW + gap) + colW / 2, top + row * (rowH + rgap) + rowH / 2, colW, rowH, 14, [6, 6, 44, 44, 9]);
      caps[i] = 1;
    }
    plan.panMinY = fits ? 0 : -(contentH - ah);
    plan.tag = false;
    plan.lift = [0, 0];
  } else if (layout === "stack") {
    const w = Math.round(clamp(sw * 0.19, 96, 200)), h = Math.round(w * 1.36);
    // Phones leave room for the tilted outer cards so the fan never runs past the stage.
    const Rf = h * 2.3, spread = small ? aw - w * 1.6 : aw - w, A = Math.min(1.3, 2 * Math.asin(Math.min(1, spread / (2 * Rf))));
    const top = -Rf - h / 2, bottom = -Rf * Math.cos(A / 2) + (h / 2) * Math.cos(A / 2) + (w / 2) * Math.sin(A / 2);
    const pivot = -(top + bottom) / 2, r = 14;
    for (let i = 0; i < n; i++) {
      const a = -A / 2 + (i * A) / (n - 1);
      put(poses, i, Rf * Math.sin(a), pivot - Rf * Math.cos(a), w, h, r, [0, 0, w, h, r], { rz: a, z: i * 0.8 });
    }
    plan.lift = [36, Math.round(h * 0.22)];
  } else {
    const helix = layout === "helix";
    const w = helix ? Math.round(clamp(sw * 0.15, 66, 160)) : Math.round(clamp(sw * 0.3, 210, 320));
    const h = helix ? Math.round(w * 1.3) : w + 76;
    const per = 10;
    const step = helix ? (2 * Math.PI) / per : (w + gap * 1.6) / Math.max(sw * 1.1, 720);
    const Rr = helix ? (w + gap) / (2 * Math.sin(step / 2)) : Math.max(sw * 1.1, 720);
    const dy = helix ? ((h + gap) * 1.5) / per : 0, r = helix ? (small ? 9 : 12) : 22;
    for (let i = 0; i < n; i++) {
      const t = (i - f0) * step;
      put(poses, i, Rr * Math.sin(t), (i - (n - 1) / 2) * dy, w, h, r, helix ? [0, 0, w, h, r] : [8, 8, w - 16, w - 16, 15], { z: Rr * Math.cos(t) - Rr, ry: t });
      caps[i] = helix ? -1 : 2;
    }
    plan.ring = { R: Rr, step, f0, dy, tilt: helix ? -0.24 : 0, cull: !helix };
    plan.tag = helix;
    plan.lift = [helix ? 28 : 0, 0];
  }
  return plan;
}

/** The opened card: a hero with a side sheet for photographed pieces, a profile for makers and type cards. */
function openPose(kind: Kind, sw: number, sh: number) {
  if (sw < 720) {
    const w = sw - 24, h = sh - 24;
    return { w, h, r: 24, m: [8, 8, w - 16, Math.round(h * 0.46), 18] };
  }
  if (kind === "photo") {
    const w = Math.min(sw - 48, 940), h = Math.min(sh - 40, 560);
    return { w, h, r: 28, m: [8, 8, w - 16 - 340, h - 16, 20] };
  }
  const w = Math.min(sw - 48, 640), h = Math.min(sh - 40, 392);
  return { w, h, r: 28, m: [20, 20, 196, 236, 16] };
}

type Drag = { id: number; x0: number; y0: number; active: boolean; phi0: number; px0: number; py0: number; t: number; v: number; vx: number; vy: number };

export interface EngineOptions {
  stage: HTMLElement;
  world: HTMLElement;
  tag: HTMLElement | null;
  cards: HTMLElement[];
  kinds: Kind[];
  aspects: number[];
  onFront: (index: number) => void;
  onBackdrop: () => void;
  /** The item the floating tag describes; it can linger on a card the pointer just left. */
  onTag: (index: number) => void;
}

export class MorphEngine {
  private o: EngineOptions;
  private n: number;
  private pos: Float32Array; private vel: Float32Array; private tgt: Float32Array; private pend: Float32Array; private home: Float32Array;
  private release: Float64Array;
  private cap: Int8Array; private pendCap: Int8Array; private homeCap: Int8Array;
  private angles: Float32Array;
  private media: HTMLElement[]; private caps: HTMLElement[][];
  private cache: string[][];
  private back: Int8Array;
  private cam = new Float64Array(6); private camV = new Float64Array(6); private camT = new Float64Array(6);
  private pz = 0;
  private ring: Ring | null = null;
  private panMinY = 0;
  private lift: [number, number] = [30, 0];
  private tagOn = false;
  private fronts: Partial<Record<LayoutId, number>> = { carousel: 2, helix: 11 };
  layout: LayoutId = "grid";
  private dealt = false;
  private sw = 0; private sh = 0; private persp = 1200;
  private hovered = -1; private keyed = -1; private opened = -1;
  private time = 0; private raf = 0; private last = 0;
  private visible = true; private shown = true;
  private reduced = false;
  private drag: Drag | null = null;
  private suppress = false;
  private backdrop = false;
  private front = -1;
  private tagP = [0, 0]; private tagV = [0, 0]; private tagShown = false; private tagIdx = -1; private tagSeen = 0;
  private wheelTimer: ReturnType<typeof setTimeout> | undefined;
  private ro: ResizeObserver; private io: IntersectionObserver;

  constructor(options: EngineOptions) {
    this.o = options;
    const n = (this.n = options.cards.length);
    this.pos = new Float32Array(n * NC); this.vel = new Float32Array(n * NC); this.tgt = new Float32Array(n * NC);
    this.pend = new Float32Array(n * NC); this.home = new Float32Array(n * NC);
    this.release = new Float64Array(n).fill(-1);
    this.cap = new Int8Array(n); this.pendCap = new Int8Array(n); this.homeCap = new Int8Array(n);
    this.angles = new Float32Array(n);
    this.back = new Int8Array(n);
    this.media = options.cards.map(c => c.querySelector<HTMLElement>('[data-part="media"]')!);
    this.caps = options.cards.map(c => Array.from(c.querySelectorAll<HTMLElement>('[data-part="cap"]')));
    this.cache = options.cards.map(() => []);
    for (let i = 0; i < n; i++) {
      const rank = pileRank(i);
      put(this.pos, i, 0, 0, PILE_W, PILE_H, 16, inset(PILE_W, PILE_H, 5, 40, 16), { z: (n - rank) * 0.6, rz: rank === 0 ? 0 : ((((i * 7) % 9) - 4) * 1.1 * Math.PI) / 180 });
      this.pos[i * NC + C0] = 1;
    }
    this.tgt.set(this.pos); this.home.set(this.pos);
    const { stage } = options;
    stage.addEventListener("pointerdown", this.onDown);
    stage.addEventListener("pointermove", this.onMove);
    stage.addEventListener("pointerup", this.onUp);
    stage.addEventListener("pointercancel", this.onUp);
    stage.addEventListener("wheel", this.onWheel, { passive: false });
    document.addEventListener("visibilitychange", this.onVisibility);
    this.ro = new ResizeObserver(entries => { const r = entries[0].contentRect; this.resize(r.width, r.height); });
    this.ro.observe(stage);
    this.io = new IntersectionObserver(entries => {
      const e = entries[entries.length - 1];
      this.visible = e.isIntersecting;
      if (e.isIntersecting && !this.dealt && e.intersectionRatio > 0.3) this.deal();
      this.kick();
    }, { threshold: [0, 0.35] });
    this.io.observe(stage);
  }

  destroy() {
    const { stage } = this.o;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.wheelTimer);
    this.ro.disconnect(); this.io.disconnect();
    stage.removeEventListener("pointerdown", this.onDown);
    stage.removeEventListener("pointermove", this.onMove);
    stage.removeEventListener("pointerup", this.onUp);
    stage.removeEventListener("pointercancel", this.onUp);
    stage.removeEventListener("wheel", this.onWheel);
    document.removeEventListener("visibilitychange", this.onVisibility);
  }

  setReduced(reduced: boolean) {
    this.reduced = reduced;
    if (reduced && !this.dealt && this.sw) this.deal();
    this.kick();
  }

  /** Called when a layout is chosen. The origin is a stage point or an item the wave radiates from. */
  setLayout(layout: LayoutId, from: { x: number; y: number } | { item: number } | null, instant = false) {
    const same = layout === this.layout && this.dealt;
    this.layout = layout;
    if (!this.dealt) { this.dealt = true; if (!this.sw) return; }
    if (same && !instant) return;
    const item = from && "item" in from ? from.item : -1;
    const origin = item >= 0 ? this.screenOf(item, false) : from && "x" in from ? [from.x, from.y] : [0, 0];
    this.apply(item, origin, instant || this.reduced, false);
  }

  private deal() {
    this.dealt = true;
    if (!this.sw) return;
    this.apply(-1, [0, 0], this.reduced, true);
  }

  private apply(item: number, origin: number[], instant: boolean, deal: boolean) {
    const { n } = this;
    const wasOpen = this.opened;
    this.opened = -1;
    this.bake();
    const ringLayout = this.layout === "carousel" || this.layout === "helix";
    const f0 = ringLayout ? (item >= 0 ? item : this.fronts[this.layout] ?? 0) : 0;
    const plan = planLayout(this.layout, this.o.aspects, this.sw, this.sh, f0);
    this.ring = plan.ring; this.panMinY = plan.panMinY; this.lift = plan.lift; this.tagOn = plan.tag;
    this.pz = plan.ring ? plan.ring.R : 0;
    const ring = plan.ring;
    this.cam[SYOFF] = ring ? (f0 - (n - 1) / 2) * ring.dy : 0;
    this.camT[TILT] = ring ? ring.tilt : 0;
    this.camT[PANY] = ring ? ring.R * Math.sin(ring.tilt) : 0;
    this.o.stage.dataset.scroll = String(plan.panMinY < 0);
    this.o.stage.dataset.layout = this.layout;

    const dist = new Float32Array(n);
    let maxD = 1;
    for (let i = 0; i < n; i++) {
      const [sx, sy] = this.screenOf(i, false);
      dist[i] = Math.hypot(sx - origin[0], sy - origin[1]);
      maxD = Math.max(maxD, dist[i]);
    }
    for (let i = 0; i < n; i++) {
      const o = i * NC;
      for (let c = 0; c <= O; c++) this.pend[o + c] = plan.poses[o + c];
      this.pend[o + RY] = this.pos[o + RY] + wrapPi(this.pend[o + RY] - this.pos[o + RY]);
      this.pend[o + RZ] = this.pos[o + RZ] + wrapPi(this.pend[o + RZ] - this.pos[o + RZ]);
      this.pendCap[i] = plan.caps[i];
      this.angles[i] = plan.poses[o + RY];
      for (let c = 0; c <= O; c++) this.home[o + c] = plan.poses[o + c];
      this.homeCap[i] = plan.caps[i];
      const delay = deal ? (pileRank(i) / (n - 1)) * STAGGER * 1.6 : (dist[i] / maxD) * STAGGER;
      this.release[i] = instant ? this.time : this.time + delay;
    }
    if (instant) {
      for (let i = 0; i < n; i++) this.releaseItem(i, false);
      this.snapAll();
    }
    if (wasOpen >= 0) { this.o.stage.dataset.open = "false"; this.o.cards.forEach(c => { c.dataset.active = "false"; }); }
    this.updateFront();
    this.kick();
  }

  /** Re-express the cards in world space and reset the camera, so a new layout starts from what is on screen. */
  private bake() {
    const c = this.cam, cv = this.camV;
    const identity = Math.abs(c[PHI]) < 1e-6 && Math.abs(c[TILT]) < 1e-6 && Math.abs(this.screw(c[PHI]) + c[SYOFF]) < 1e-3 && Math.abs(c[PANX]) < 1e-3 && Math.abs(c[PANY]) < 1e-3 && Math.abs(c[DOLLY]) < 1e-3;
    if (!identity) {
      const M = mul(rotX(c[TILT]), rotY(c[PHI]));
      const dPhi = cv[PHI] * 0.001;
      for (let i = 0; i < this.n; i++) {
        const o = i * NC;
        const arrays = this.release[i] >= 0 ? [this.pos, this.tgt, this.pend] : [this.pos, this.tgt];
        const before = this.world(this.pos[o + X], this.pos[o + Y], this.pos[o + Z]);
        const ahead = this.world(this.pos[o + X], this.pos[o + Y], this.pos[o + Z], c[PHI] + dPhi);
        for (const a of arrays) {
          const [x, y, z] = this.world(a[o + X], a[o + Y], a[o + Z]);
          const [ry, rx, rz] = euler(mul(M, mul(rotY(a[o + RY]), mul(rotX(a[o + RX]), rotZ(a[o + RZ])))));
          a[o + X] = x; a[o + Y] = y; a[o + Z] = z; a[o + RY] = ry; a[o + RX] = rx; a[o + RZ] = rz;
        }
        const [vx, vy, vz] = apply(M, this.vel[o + X], this.vel[o + Y], this.vel[o + Z]);
        const k = dPhi ? 1000 : 0;
        this.vel[o + X] = vx + (ahead[0] - before[0]) * k;
        this.vel[o + Y] = vy + (ahead[1] - before[1]) * k;
        this.vel[o + Z] = vz + (ahead[2] - before[2]) * k;
        this.vel[o + RY] += cv[PHI];
      }
    }
    this.cam.fill(0); this.camV.fill(0); this.camT.fill(0);
    this.pz = 0; this.ring = null;
  }

  private screw(phi: number) {
    const ring = this.ring;
    return ring && ring.dy ? -((ring.f0 - phi / ring.step) - (this.n - 1) / 2) * ring.dy : 0;
  }

  /** Local card space to camera space, optionally with another spin angle. */
  private world(x: number, y: number, z: number, phi = this.cam[PHI], cam: Float64Array = this.cam): [number, number, number] {
    const sy = this.screw(phi) + cam[SYOFF];
    const [a, b, c] = apply(mul(rotX(cam[TILT]), rotY(phi)), x, y + sy, z + this.pz);
    return [a + cam[PANX], b + cam[PANY], c + cam[DOLLY] - this.pz];
  }

  /** Screen position relative to the stage centre for a point on a card, with perspective. */
  private screenOf(i: number, top: boolean) {
    const o = i * NC, p = this.pos, lift = p[o + LIFT];
    const [lx, ly, lz] = top ? apply(mul(rotY(p[o + RY]), mul(rotX(p[o + RX]), rotZ(p[o + RZ]))), 0, -p[o + H] / 2 - this.lift[1] * lift, this.lift[0] * lift) : [0, 0, 0];
    const [x, y, z] = this.world(p[o + X] + lx, p[o + Y] + ly, p[o + Z] + lz);
    const s = this.persp / Math.max(1, this.persp - z);
    return [x * s, y * s];
  }

  private releaseItem(i: number, impulse: boolean) {
    const o = i * NC;
    const dx = this.pend[o + X] - this.pos[o + X], dy = this.pend[o + Y] - this.pos[o + Y];
    for (let c = 0; c <= O; c++) this.tgt[o + c] = this.pend[o + c];
    if (this.opened >= 0 && i !== this.opened) this.tgt[o + O] = 0.12;
    this.cap[i] = this.pendCap[i];
    this.release[i] = -1;
    if (impulse && !this.reduced) {
      const travel = Math.hypot(dx, dy);
      this.vel[o + Z] += Math.min(travel * 3, 2600);
      this.vel[o + RZ] += clamp(dx / 600, -1.4, 1.4) * 1.1;
    }
  }

  private snapAll() {
    this.pos.set(this.tgt); this.vel.fill(0);
    for (let i = 0; i < this.n; i++) for (let k = 0; k < 4; k++) this.pos[i * NC + C0 + k] = k === this.cap[i] ? 1 : 0;
    this.cam.set(this.camT); this.camV.fill(0);
  }

  resize(w: number, h: number) {
    if (w < 1 || h < 1 || (Math.abs(w - this.sw) < 0.5 && Math.abs(h - this.sh) < 0.5)) return;
    const first = !this.sw;
    this.sw = w; this.sh = h;
    this.persp = clamp(w * 1.15, 900, 1500);
    this.o.stage.style.perspective = `${this.persp}px`;
    this.o.stage.dataset.narrow = String(w < 720);
    if (first) { if (this.dealt) this.apply(-1, [0, 0], this.reduced, !this.reduced); return; }
    if (!this.dealt) return;
    const opened = this.opened;
    const front = this.ring ? this.front : -1;
    this.apply(front, [0, 0], true, false);
    if (opened >= 0) this.open(opened, true);
  }

  hover(i: number) { if (this.hovered !== i) { this.hovered = i; this.kick(); } }
  unhover(i: number) { if (this.hovered === i) { this.hovered = -1; this.kick(); } }
  /** Keyboard focus lifts a card like hover and brings it to the front of a ring. */
  focusItem(i: number, visible: boolean, bring = true) {
    this.keyed = visible ? i : -1;
    if (visible && bring && i >= 0 && this.ring && this.opened < 0) this.toFront(i);
    this.kick();
  }
  blurItem(i: number) { if (this.keyed === i) { this.keyed = -1; this.kick(); } }

  isRing() { return !!this.ring; }
  frontIndex() { return this.front; }
  takeClick() { const s = this.suppress; this.suppress = false; return s; }

  toFront(i: number) {
    const ring = this.ring;
    if (!ring) return;
    this.camT[PHI] = (ring.f0 - i) * ring.step;
    if (this.reduced) { this.cam[PHI] = this.camT[PHI]; this.camV[PHI] = 0; }
    this.kick();
  }

  open(i: number, instant = false) {
    if (this.drag?.active) return;
    const n = this.n;
    this.opened = i;
    this.hovered = -1; this.keyed = -1;
    const p = openPose(this.o.kinds[i], this.sw, this.sh);
    this.camT[DOLLY] = -DOLLY_DEPTH;
    const ct = this.camT;
    const phi = ct[PHI], tilt = ct[TILT];
    const sy = this.screw(phi) + ct[SYOFF];
    const inv = mul(rotY(-phi), rotX(-tilt));
    const [lx, ly, lz] = apply(inv, -ct[PANX], -ct[PANY], -(ct[DOLLY] - this.pz));
    const o = i * NC;
    this.release[i] = -1;
    const t = this.tgt;
    t[o + X] = lx; t[o + Y] = ly - sy; t[o + Z] = lz - this.pz;
    t[o + W] = p.w; t[o + H] = p.h; t[o + R] = p.r;
    t[o + RX] = -tilt;
    t[o + RY] = this.pos[o + RY] + wrapPi(-phi - this.pos[o + RY]);
    t[o + RZ] = this.pos[o + RZ] + wrapPi(-this.pos[o + RZ]);
    t[o + MX] = p.m[0]; t[o + MY] = p.m[1]; t[o + MW] = p.m[2]; t[o + MH] = p.m[3]; t[o + MR] = p.m[4]; t[o + O] = 1;
    this.cap[i] = 3;
    for (let j = 0; j < n; j++) if (j !== i) { this.tgt[j * NC + O] = 0.12; if (this.release[j] >= 0) this.pend[j * NC + O] = 1; }
    if (!this.reduced && !instant) this.vel[o + Z] += 900;
    if (this.reduced || instant) { this.cam[DOLLY] = ct[DOLLY]; this.pos.set(this.tgt.subarray(o, o + O + 1), o); this.vel.fill(0, o, o + NC); }
    this.o.stage.dataset.open = "true";
    this.o.cards.forEach((c, j) => { c.dataset.active = String(j === i); });
    this.kick();
  }

  close() {
    const i = this.opened;
    if (i < 0) return;
    this.opened = -1;
    const o = i * NC;
    for (let c = 0; c <= O; c++) this.tgt[o + c] = this.home[o + c];
    this.tgt[o + RY] = this.pos[o + RY] + wrapPi(this.home[o + RY] - this.pos[o + RY]);
    this.tgt[o + RZ] = this.pos[o + RZ] + wrapPi(this.home[o + RZ] - this.pos[o + RZ]);
    this.cap[i] = this.homeCap[i];
    for (let j = 0; j < this.n; j++) if (j !== i && this.release[j] < 0) this.tgt[j * NC + O] = this.home[j * NC + O];
    this.camT[DOLLY] = 0;
    if (this.reduced) { this.cam[DOLLY] = 0; this.pos.set(this.tgt.subarray(o, o + O + 1), o); this.vel.fill(0, o, o + NC); }
    this.o.stage.dataset.open = "false";
    this.o.cards.forEach(c => { c.dataset.active = "false"; });
    this.kick();
  }

  private phiBounds(): [number, number] {
    const ring = this.ring!;
    return [(ring.f0 - (this.n - 1)) * ring.step, ring.f0 * ring.step];
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    if (this.opened >= 0) {
      const card = this.o.cards[this.opened];
      const t = e.target as Node;
      this.backdrop = !card.contains(t) && !(t instanceof Element && t.closest("button"));
      return;
    }
    this.suppress = false;
    this.drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, active: false, phi0: this.cam[PHI], px0: this.cam[PANX], py0: this.cam[PANY], t: e.timeStamp, v: 0, vx: 0, vy: 0 };
  };

  private onMove = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
    if (!d.active) {
      if (Math.hypot(dx, dy) < 6) return;
      if (e.pointerType !== "mouse" && Math.abs(dy) > Math.abs(dx) && !(this.panMinY < 0 && !this.ring)) { this.drag = null; return; }
      d.active = true;
      d.phi0 = this.cam[PHI]; d.px0 = this.cam[PANX]; d.py0 = this.cam[PANY];
      d.x0 = e.clientX; d.y0 = e.clientY;
      this.o.stage.setPointerCapture(e.pointerId);
      this.o.stage.dataset.dragging = "true";
      return;
    }
    const dt = Math.max(1, e.timeStamp - d.t) / 1000;
    d.t = e.timeStamp;
    if (this.ring) {
      const R = this.ring.R, [lo, hi] = this.phiBounds();
      const phi = rubber((d.phi0 + dx / R) * R, lo * R, hi * R, this.sw * 0.5) / R;
      d.v = 0.75 * ((phi - this.cam[PHI]) / dt) + 0.25 * d.v;
      this.cam[PHI] = this.camT[PHI] = phi; this.camV[PHI] = 0;
    } else {
      const x = rubber(d.px0 + dx, 0, 0, this.sw * 0.6), y = rubber(d.py0 + dy, this.panMinY, 0, this.sh * 0.6);
      d.vx = 0.75 * ((x - this.cam[PANX]) / dt) + 0.25 * d.vx;
      d.vy = 0.75 * ((y - this.cam[PANY]) / dt) + 0.25 * d.vy;
      this.cam[PANX] = this.camT[PANX] = x; this.cam[PANY] = this.camT[PANY] = y;
      this.camV[PANX] = this.camV[PANY] = 0;
    }
    this.kick();
  };

  private onUp = (e: PointerEvent) => {
    if (this.opened >= 0) {
      if (this.backdrop && e.type === "pointerup") this.o.onBackdrop();
      this.backdrop = false;
      return;
    }
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    if (!d.active) return;
    this.suppress = true;
    if (this.o.stage.hasPointerCapture(e.pointerId)) this.o.stage.releasePointerCapture(e.pointerId);
    this.o.stage.dataset.dragging = "false";
    const still = e.timeStamp - d.t > 90;
    if (this.ring) {
      const ring = this.ring, v = still ? 0 : clamp(d.v, -14, 14);
      const projected = this.cam[PHI] + v * 0.3;
      const f = clamp(Math.round(ring.f0 - projected / ring.step), 0, this.n - 1);
      this.camT[PHI] = (ring.f0 - f) * ring.step;
      this.camV[PHI] = this.reduced ? 0 : v;
    } else {
      this.camT[PANX] = 0;
      this.camT[PANY] = clamp(this.cam[PANY] + (still ? 0 : d.vy) * 0.3, this.panMinY, 0);
      this.camV[PANX] = this.reduced || still ? 0 : d.vx;
      this.camV[PANY] = this.reduced || still ? 0 : d.vy;
    }
    if (this.reduced) this.cam.set(this.camT);
    this.kick();
  };

  private onWheel = (e: WheelEvent) => {
    if (this.opened >= 0) return;
    if (this.ring) {
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (!delta) return;
      e.preventDefault();
      const [lo, hi] = this.phiBounds();
      const phi = clamp(this.camT[PHI] - delta / this.ring.R, lo, hi);
      this.camT[PHI] = phi;
      if (this.reduced) this.cam[PHI] = phi;
      clearTimeout(this.wheelTimer);
      this.wheelTimer = setTimeout(() => {
        const ring = this.ring;
        if (!ring) return;
        const f = clamp(Math.round(ring.f0 - this.camT[PHI] / ring.step), 0, this.n - 1);
        this.toFront(f);
      }, 140);
      this.kick();
    } else if (this.panMinY < 0 && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      const next = clamp(this.camT[PANY] - e.deltaY, this.panMinY, 0);
      if (next === this.camT[PANY]) return;
      e.preventDefault();
      this.camT[PANY] = next;
      if (this.reduced) this.cam[PANY] = next;
      this.kick();
    }
  };

  private onVisibility = () => { this.shown = document.visibilityState === "visible"; this.kick(); };

  private kick() {
    if (this.raf || !this.visible || !this.shown) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    this.raf = 0;
    const dt = Math.min(1 / 30, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const busy = this.tick(dt);
    if (busy && this.visible && this.shown) this.raf = requestAnimationFrame(this.frame);
  };

  private updateFront() {
    const ring = this.ring;
    const f = ring ? clamp(Math.round(ring.f0 - this.cam[PHI] / ring.step), 0, this.n - 1) : -1;
    if (ring) this.fronts[this.layout] = f;
    if (f !== this.front) { this.front = f; this.o.onFront(f); }
  }

  private tick(dt: number) {
    const { n, pos, vel, tgt } = this;
    this.time += dt;
    let busy = !!this.drag?.active;
    for (let i = 0; i < n; i++) if (this.release[i] >= 0) { busy = true; if (this.release[i] <= this.time) this.releaseItem(i, true); }

    const lifted = this.drag?.active || this.opened >= 0 ? -2 : this.hovered >= 0 ? this.hovered : this.keyed;
    for (let i = 0; i < n; i++) {
      const o = i * NC;
      const tw = Math.max(1, tgt[o + W]), th = Math.max(1, tgt[o + H]);
      const e = Math.abs(pos[o + W] - tw) / tw + Math.abs(pos[o + H] - th) / th + Math.hypot(pos[o + X] - tgt[o + X], pos[o + Y] - tgt[o + Y]) / 500;
      const near = clamp(1 - e * 3.2, 0, 1);
      for (let k = 0; k < 4; k++) tgt[o + C0 + k] = k === this.cap[i] ? near : 0;
      tgt[o + LIFT] = i === lifted ? 1 : 0;
    }

    if (this.reduced) {
      pos.set(tgt); vel.fill(0);
      this.cam.set(this.camT); this.camV.fill(0);
    } else {
      const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps;
      for (let s = 0; s < steps; s++) {
        for (let i = 0; i < n * NC; i++) {
          const c = i % NC;
          const sp = c < O ? FLY : c < LIFT ? FADE : LIFTS;
          const a = -sp.k * (pos[i] - tgt[i]) - sp.c * vel[i];
          vel[i] += a * h; pos[i] += vel[i] * h;
        }
        for (let c = 0; c < 6; c++) {
          if (this.drag?.active && (c === PHI || c === PANX || c === PANY)) continue;
          const sp = c === PHI ? SNAP : CAM;
          const a = -sp.k * (this.cam[c] - this.camT[c]) - sp.c * this.camV[c];
          this.camV[c] += a * h; this.cam[c] += this.camV[c] * h;
        }
      }
    }
    for (let i = 0; i < n * NC; i++) {
      const eps = EPS[i % NC];
      if (Math.abs(pos[i] - tgt[i]) > eps || Math.abs(vel[i]) > eps * 10) busy = true;
      else { pos[i] = tgt[i]; vel[i] = 0; }
    }
    for (let c = 0; c < 6; c++) {
      const eps = c === PHI || c === TILT ? 2e-4 : 0.05;
      if (Math.abs(this.cam[c] - this.camT[c]) > eps || Math.abs(this.camV[c]) > eps * 10) busy = true;
      else if (!(this.drag?.active && (c === PHI || c === PANX || c === PANY))) { this.cam[c] = this.camT[c]; this.camV[c] = 0; }
    }
    this.updateFront();
    this.write();
    if (this.moveTag(dt)) busy = true;
    return busy;
  }

  private write() {
    const { n, pos, cam } = this;
    const [liftZ, liftY] = this.lift;
    const sy = this.screw(cam[PHI]) + cam[SYOFF];
    this.o.world.style.transform = `translate3d(${r2(cam[PANX])}px,${r2(cam[PANY])}px,${r2(cam[DOLLY] - this.pz)}px) rotateX(${r4(cam[TILT])}rad) rotateY(${r4(cam[PHI])}rad) translate3d(0,${r2(sy)}px,${r2(this.pz)}px)`;
    const M = mul(rotX(cam[TILT]), rotY(cam[PHI]));
    for (let i = 0; i < n; i++) {
      const o = i * NC, card = this.o.cards[i], media = this.media[i], cache = this.cache[i];
      const w = pos[o + W], h = pos[o + H], lift = pos[o + LIFT];
      let t = `translate3d(${r2(pos[o + X] - w / 2)}px,${r2(pos[o + Y] - h / 2)}px,${r2(pos[o + Z])}px) rotateY(${r4(pos[o + RY])}rad) rotateX(${r4(pos[o + RX])}rad) rotateZ(${r4(pos[o + RZ])}rad)`;
      if (lift > 0.001) t += ` translate3d(0,${r2(-lift * liftY)}px,${r2(lift * liftZ)}px)`;
      let cull = 1;
      if (this.ring?.cull && i !== this.opened) cull = 1 - smoothstep(0.8, 1.15, Math.abs(this.angles[i] + cam[PHI]));
      const [wx, wy, wz] = this.world(pos[o + X], pos[o + Y], pos[o + Z]);
      const cx = Math.cos(pos[o + RX]);
      const [nx, ny, nz] = apply(M, cx * Math.sin(pos[o + RY]), -Math.sin(pos[o + RX]), cx * Math.cos(pos[o + RY]));
      const back = nx * -wx + ny * -wy + nz * (this.persp - wz) < 0 ? 1 : 0;
      const opacity = clamp(pos[o + O] * cull * (back ? 0.72 : 1), 0, 1);
      const values = [t, `${r2(w)}px`, `${r2(h)}px`, `${r2(pos[o + R])}px`, `translate(${r2(pos[o + MX])}px,${r2(pos[o + MY])}px)`, `${r2(pos[o + MW])}px`, `${r2(pos[o + MH])}px`, `${r2(pos[o + MR])}px`, String(r4(opacity)), String(r4(lift))];
      const styles = [card.style, card.style, card.style, card.style, media.style, media.style, media.style, media.style, card.style];
      const props = ["transform", "width", "height", "borderRadius", "transform", "width", "height", "borderRadius", "opacity"] as const;
      for (let k = 0; k < props.length; k++) if (cache[k] !== values[k]) { cache[k] = values[k]; styles[k][props[k]] = values[k]; }
      if (cache[9] !== values[9]) { cache[9] = values[9]; card.style.setProperty("--lift", values[9]); }
      const ghost = opacity < 0.02 ? "none" : "";
      if (cache[10] !== ghost) { cache[10] = ghost; card.style.pointerEvents = ghost; }
      if (this.back[i] !== back) { this.back[i] = back; card.dataset.back = String(!!back); }
      for (let k = 0; k < 4; k++) {
        const v = String(r4(pos[o + C0 + k]));
        if (cache[11 + k] !== v) { cache[11 + k] = v; this.caps[i][k].style.opacity = v; }
      }
    }
  }

  /** The floating tag glides between lifted cards in layouts that hide captions; it lingers briefly across gaps. */
  private moveTag(dt: number) {
    const tag = this.o.tag;
    if (!tag) return false;
    let idx = this.hovered >= 0 ? this.hovered : this.keyed;
    if (idx >= 0) this.tagSeen = this.time;
    else if (this.tagIdx >= 0 && this.time - this.tagSeen < 0.16) idx = this.tagIdx;
    const show = this.tagOn && idx >= 0 && this.opened < 0 && !this.drag?.active && !this.back[idx] && this.release[idx] < 0;
    if (show !== this.tagShown) { this.tagShown = show; tag.dataset.show = String(show); }
    if (!show) { this.tagIdx = -1; return false; }
    const [sx, sy] = this.screenOf(idx, true);
    const tx = this.sw / 2 + sx, ty = this.sh / 2 + sy;
    if (this.tagIdx < 0 || this.reduced) { this.tagP = [tx, ty]; this.tagV = [0, 0]; }
    if (idx !== this.tagIdx) this.o.onTag(idx);
    this.tagIdx = idx;
    const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps;
    for (let s = 0; s < steps; s++) for (let k = 0; k < 2; k++) {
      const target = k ? ty : tx;
      const a = -GLIDE.k * (this.tagP[k] - target) - GLIDE.c * this.tagV[k];
      this.tagV[k] += a * h; this.tagP[k] += this.tagV[k] * h;
    }
    const x = clamp(this.tagP[0], 96, this.sw - 96), y = Math.max(56, this.tagP[1]);
    tag.style.transform = `translate3d(${r2(x)}px,${r2(y)}px,0)`;
    const holding = this.hovered < 0 && this.keyed < 0;
    return holding || Math.hypot(this.tagP[0] - tx, this.tagP[1] - ty) > 0.3 || Math.hypot(this.tagV[0], this.tagV[1]) > 3;
  }

  /** Stage point for a card centre, used as the origin of a layout wave. */
  itemOrigin(i: number) { return this.screenOf(i, false); }
}
