"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import { Check } from "lucide-react";
import styles from "./celebrate-button.module.css";
import { motionTokens } from "../lib/motion-tokens";

export type CelebrateStatus = "idle" | "pending" | "success" | "error";

/**
 * A button that celebrates a finished action. On success a small burst of confetti leaves the button's own edges, tumbles
 * under light gravity, and fades, while the label morphs to "Done" and the button settles into its new width. Pass an async
 * onAction and the button waits for it, then celebrates or shows the error label. Bursts are rate limited so a busy finger
 * gets one tidy celebration, and reduced motion shows the check without particles.
 */
export interface CelebrateButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "children" | "onAnimationStart" | "onDrag" | "onDragStart" | "onDragEnd"> {
  /** The resting label. */
  children: ReactNode;
  /** Runs on press. Return a promise to show a pending state; a rejection shows the error label and skips the burst. */
  onAction?: () => void | Promise<unknown>;
  /** Controlled status, for when the action lives elsewhere. Moving to "success" plays the burst. */
  status?: CelebrateStatus;
  onStatusChange?: (status: CelebrateStatus) => void;
  /** Label after success. Defaults to "Done". */
  successLabel?: ReactNode;
  /** Label while the action runs. Defaults to the resting label. */
  pendingLabel?: ReactNode;
  /** Label after a failure. Defaults to "Try again". */
  errorLabel?: ReactNode;
  /** Milliseconds before the button returns to rest. Set 0 to stay done. Defaults to 2400. */
  resetAfter?: number;
  /** Shortest time in ms between two bursts. Defaults to 1200. */
  cooldown?: number;
  /** Confetti colours. Defaults to the accent in three tones, a sunny yellow, and a piece of ink. */
  colors?: string[];
  /** Number of pieces per burst. Defaults to 44. */
  particles?: number;
  className?: string;
  style?: CSSProperties;
}

const subscribe = () => () => {};
function useReducedFlag() {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}

/** Default stock: mostly the accent in three tones, one supporting yellow, and a little ink. Resolved at burst time so it follows the theme and accent. */
const PALETTE = [
  "var(--accent)", "var(--accent)", "var(--accent)", "var(--accent-strong)",
  "color-mix(in oklab, var(--accent) 45%, oklch(100% 0 0))", "color-mix(in oklab, var(--accent) 45%, oklch(100% 0 0))",
  "oklch(86% .16 92)", "oklch(86% .16 92)", "var(--foreground)",
];
function tokenColors(node: HTMLElement) {
  // A probe resolves var() and color-mix() into a color the canvas can paint.
  const probe = document.createElement("span");
  probe.style.display = "none";
  node.appendChild(probe);
  const colors = PALETTE.map(value => { probe.style.color = value; return getComputedStyle(probe).color; }).filter(Boolean);
  probe.remove();
  return colors;
}
const LABEL = { ...motionTokens.spring.snappy };
const WIDTH = { ...motionTokens.spring.morph };
/** Space the canvas reaches beyond the button on each side. */
const REACH = { x: 150, top: 190, bottom: 110 };

type Shape = "ribbon" | "square" | "circle" | "triangle";
interface Piece {
  x: number; y: number; vx: number; vy: number; rotation: number; spin: number; flip: number; flipSpeed: number;
  size: number; color: string; shape: Shape; life: number; ttl: number; wobble: number;
}

/** A point on the rounded outline of the button, with its outward normal. */
function edgePoint(width: number, height: number) {
  const r = height / 2, straight = Math.max(0, width - 2 * r);
  const total = 2 * straight + 2 * Math.PI * r;
  let d = Math.random() * total;
  if (d < straight) return { x: r + d, y: 0, nx: 0, ny: -1 };
  d -= straight;
  if (d < Math.PI * r) { const a = -Math.PI / 2 + d / r; return { x: width - r + Math.cos(a) * r, y: r + Math.sin(a) * r, nx: Math.cos(a), ny: Math.sin(a) }; }
  d -= Math.PI * r;
  if (d < straight) return { x: width - r - d, y: height, nx: 0, ny: 1 };
  d -= straight;
  const a = Math.PI / 2 + d / r;
  return { x: r + Math.cos(a) * r, y: r + Math.sin(a) * r, nx: Math.cos(a), ny: Math.sin(a) };
}

function spawn(width: number, height: number, count: number, colors: string[]): Piece[] {
  const shapes: Shape[] = ["ribbon", "ribbon", "square", "circle", "triangle"];
  return Array.from({ length: count }, () => {
    const edge = edgePoint(width, height);
    // Mostly outward and upward, like a popped seam, with some spread so it never looks like a fountain.
    const speed = 260 + Math.random() * 420;
    const angle = Math.atan2(edge.ny - .9, edge.nx * 1.2) + (Math.random() - .5) * .9;
    return {
      x: edge.x, y: edge.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      rotation: Math.random() * Math.PI * 2, spin: (Math.random() - .5) * 12, flip: Math.random() * Math.PI * 2, flipSpeed: 6 + Math.random() * 10,
      size: 5 + Math.random() * 4, color: colors[Math.floor(Math.random() * colors.length)], shape: shapes[Math.floor(Math.random() * shapes.length)],
      life: 0, ttl: 1.1 + Math.random() * .7, wobble: Math.random() * Math.PI * 2,
    };
  });
}

function drawPiece(ctx: CanvasRenderingContext2D, piece: Piece) {
  const fade = Math.min(1, (piece.ttl - piece.life) / .35);
  const grow = Math.min(1, piece.life / .08);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.translate(piece.x, piece.y);
  ctx.rotate(piece.rotation);
  // Flat pieces flip end over end: squashing one axis by the cosine reads as tumbling in 3D.
  const tumble = piece.shape === "circle" ? 1 : Math.cos(piece.flip);
  ctx.scale(grow, grow * (piece.shape === "circle" ? 1 : Math.max(.12, Math.abs(tumble))));
  ctx.fillStyle = piece.color;
  const s = piece.size;
  ctx.beginPath();
  if (piece.shape === "ribbon") ctx.roundRect(-s * .35, -s, s * .7, s * 2, s * .3);
  else if (piece.shape === "square") ctx.roundRect(-s / 2, -s / 2, s, s, 1.5);
  else if (piece.shape === "circle") ctx.arc(0, 0, s * .45, 0, Math.PI * 2);
  else { ctx.moveTo(0, -s * .6); ctx.lineTo(s * .55, s * .45); ctx.lineTo(-s * .55, s * .45); ctx.closePath(); }
  ctx.fill();
  ctx.restore();
}

export function CelebrateButton({ children, onAction, status: statusProp, onStatusChange, successLabel = "Done", pendingLabel, errorLabel = "Try again", resetAfter = 2400, cooldown = 1200, colors, particles = 44, className, style, disabled, ...rest }: CelebrateButtonProps) {
  const reduced = useReducedFlag();
  const [localStatus, setLocalStatus] = useState<CelebrateStatus>("idle");
  const status = statusProp ?? localStatus;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const pieces = useRef<Piece[]>([]);
  const frame = useRef(0);
  const lastBurst = useRef(-Infinity);
  const resetTimer = useRef(0);
  const [bursting, setBursting] = useState(false);
  const popRef = useRef<HTMLSpanElement>(null);
  const [width, setWidth] = useState<number | null>(null);

  const setStatus = (next: CelebrateStatus) => {
    if (statusProp === undefined) setLocalStatus(next);
    onStatusChange?.(next);
  };
  const setStatusRef = useRef(setStatus);
  useEffect(() => { setStatusRef.current = setStatus; });

  // The button springs to the width of each label, measured from an invisible copy, so it never resizes in one frame.
  useLayoutEffect(() => {
    const node = measureRef.current;
    if (!node) return;
    const update = () => setWidth(node.offsetWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const burst = () => {
    const now = performance.now();
    if (reduced || now - lastBurst.current < cooldown) return;
    lastBurst.current = now;
    const button = buttonRef.current;
    if (!button) return;
    const cap = 180;
    pieces.current = [...pieces.current, ...spawn(button.offsetWidth, button.offsetHeight, particles, colors?.length ? colors : tokenColors(button))].slice(-cap);
    // The button gives a small kick as the confetti leaves it.
    // motion: the celebratory kick is a physical effect and keeps its own keyframe timing.
    if (popRef.current) animate(popRef.current, { scale: [1, 1.07, 1] }, { duration: .46, times: [0, .28, 1], ease: [...motionTokens.ease.standard] });
    setBursting(true);
  };

  // Play the burst whenever the status becomes success, whether it came from onAction or from a controlled prop.
  const previous = useRef(status);
  useEffect(() => {
    const was = previous.current;
    previous.current = status;
    window.clearTimeout(resetTimer.current);
    if (status === "success" && was !== "success") burst();
    if ((status === "success" || status === "error") && resetAfter > 0) {
      resetTimer.current = window.setTimeout(() => setStatusRef.current("idle"), status === "error" ? Math.max(resetAfter, 2400) : resetAfter);
    }
    return () => window.clearTimeout(resetTimer.current);
    // burst reads refs and props that should not restart the reset timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, resetAfter]);

  // Physics runs on one canvas that only exists during a burst, with light gravity, air drag, and a sideways flutter.
  useEffect(() => {
    if (!bursting) return;
    const canvas = canvasRef.current, button = buttonRef.current;
    if (!canvas || !button) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssWidth = button.offsetWidth + REACH.x * 2, cssHeight = button.offsetHeight + REACH.top + REACH.bottom;
    canvas.width = Math.round(cssWidth * dpr); canvas.height = Math.round(cssHeight * dpr);
    canvas.style.width = `${cssWidth}px`; canvas.style.height = `${cssHeight}px`;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(.033, (now - last) / 1000);
      last = now;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssWidth, cssHeight);
      ctx.translate(REACH.x, REACH.top);
      const drag = Math.pow(.12, dt);
      pieces.current = pieces.current.filter(piece => (piece.life += dt) < piece.ttl);
      for (const piece of pieces.current) {
        piece.vx *= drag; piece.vy = piece.vy * drag + 900 * dt;
        piece.wobble += dt * 7;
        piece.x += (piece.vx + Math.sin(piece.wobble) * 26) * dt; piece.y += piece.vy * dt;
        piece.rotation += piece.spin * dt; piece.flip += piece.flipSpeed * dt;
        drawPiece(ctx, piece);
      }
      if (pieces.current.length) frame.current = requestAnimationFrame(tick);
      else setBursting(false);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [bursting]);

  const busy = status === "pending";
  const run = async () => {
    if (status !== "idle" && status !== "error") return;
    const result = onAction?.();
    if (result && typeof (result as Promise<unknown>).then === "function") {
      setStatus("pending");
      try { await result; setStatus("success"); } catch { setStatus("error"); }
    } else setStatus("success");
  };

  const label = status === "success" ? successLabel : status === "error" ? errorLabel : status === "pending" ? pendingLabel ?? children : children;
  const icon = status === "success" ? "check" : status === "pending" ? "spinner" : null;
  const content = (withIcon: string | null, text: ReactNode) => <>
    {withIcon === "check" && <Check className={styles.icon} size={16} strokeWidth={1.75} aria-hidden="true" />}
    {withIcon === "spinner" && <span className={styles.spinner} aria-hidden="true" />}
    <span>{text}</span>
  </>;

  return <span className={[styles.root, className].filter(Boolean).join(" ")} style={style}>
    <span ref={measureRef} className={styles.measure} aria-hidden="true"><span className={styles.label}>{content(icon, label)}</span></span>
    <span ref={popRef} className={styles.pop}>
    <motion.button ref={buttonRef} type="button" {...rest} className={styles.button} data-status={status}
      disabled={disabled} aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={run}
      initial={false} animate={{ width: width ?? "auto" }} transition={{ width: reduced ? { duration: 0 } : WIDTH, scale: { duration: motionTokens.duration.instant } }}
      whileTap={reduced || busy ? undefined : { scale: .96 }}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={status} className={styles.label}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: status === "success" ? 4 : -4, filter: `blur(${motionTokens.blur.subtle}px)` }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={reduced ? { opacity: 0, transition: { duration: motionTokens.duration.instant } } : { opacity: 0, y: status === "success" ? -4 : 4, filter: `blur(${motionTokens.blur.subtle}px)`, transition: { duration: motionTokens.duration.fast } }}
          transition={reduced ? { duration: motionTokens.duration.instant } : { ...LABEL, opacity: { duration: motionTokens.duration.standard }, filter: { duration: motionTokens.duration.standard } }}>
          {content(icon, label)}
        </motion.span>
      </AnimatePresence>
    </motion.button>
    </span>
    {bursting && <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" style={{ left: -REACH.x, top: -REACH.top }} />}
    <span className={styles.srOnly} role="status" aria-live="polite">{status === "success" ? successLabel : status === "error" ? errorLabel : ""}</span>
  </span>;
}
