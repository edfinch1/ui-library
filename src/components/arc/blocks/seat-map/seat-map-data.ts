import { photo } from "../../lib/media";

/** A price band. `color` is any CSS color; the demo uses the shared chart series so tiers follow the accent and theme. */
export interface SeatTier {
  id: string;
  name: string;
  /** Face value per ticket, in whole currency units. */
  price: number;
  color: string;
}

export interface SeatSection {
  id: string;
  name: string;
  /** Where the section label sits, in map units. */
  labelX: number;
  labelY: number;
}

export type SeatStatus = "available" | "held" | "sold";
export type SeatAccess = "wheelchair" | "companion";

export interface Seat {
  id: string;
  section: string;
  row: string;
  number: number;
  /** Center of the seat in map units. */
  x: number;
  y: number;
  /** Rotation in degrees, so the seat faces the stage. */
  rotate: number;
  tier: string;
  status: SeatStatus;
  access?: SeatAccess;
  /** A short fact a buyer should know, such as "Aisle" or "Restricted view". */
  note?: string;
}

export interface SeatRowLabel {
  id: string;
  row: string;
  x: number;
  y: number;
}

export interface SeatEvent {
  name: string;
  venue: string;
  /** Preformatted so server and client render the same text. */
  date: string;
  image?: { src: string; alt: string };
}

export interface SeatVenue {
  /** Width and height of the map in its own units. */
  width: number;
  height: number;
  /** SVG path of the stage, in map units. */
  stage: string;
  stageLabel: { x: number; y: number };
  sections: SeatSection[];
  seats: Seat[];
  rows: SeatRowLabel[];
}

export const seatTiers: SeatTier[] = [
  { id: "premium", name: "Premium", price: 148, color: "var(--series-1)" },
  { id: "stalls", name: "Stalls", price: 112, color: "var(--series-4)" },
  { id: "circle", name: "Circle", price: 86, color: "var(--series-2)" },
  { id: "side", name: "Side circle", price: 64, color: "var(--series-3)" },
];

export const seatEvent: SeatEvent = {
  name: "Lena Ostrova plays the Nocturnes",
  venue: "Harbour Hall, main auditorium",
  date: "Sat 14 Nov, 7:30 pm",
  image: { src: photo("concert-hall").src, alt: "" },
};

/* The auditorium is drawn as rings around a focus point above the stage, so every seat faces the stage. */
const WIDTH = 1000;
const HEIGHT = 560;
const CX = 500;
const FY = -128;
const PITCH = 20.5;
const ROW_GAP = 21.5;
const rad = (deg: number) => (deg * Math.PI) / 180;
const round = (value: number) => Math.round(value * 100) / 100;

/** Small seeded generator, so sold and held seats are the same on the server and the client. */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Block {
  id: string;
  name: string;
  from: number;
  to: number;
  rows: string[];
  radius: number;
  tier: (row: number) => string;
  /** Busier blocks sell out first. */
  demand: (row: number) => number;
  accessible?: "left" | "right";
  restricted?: "left" | "right";
}

const STALL_ROWS = ["A", "B", "C", "D", "E", "F", "G", "H", "J", "K", "L", "M"];
const CIRCLE_ROWS = ["A", "B", "C", "D", "E", "F"];
const STALLS_R = 236;
const CIRCLE_R = STALLS_R + STALL_ROWS.length * ROW_GAP + 34;

const blocks: Block[] = [
  { id: "stalls-left", name: "Stalls left", from: -41, to: -15.5, rows: STALL_ROWS, radius: STALLS_R, tier: () => "stalls", demand: row => .5 - row * .02, accessible: "left" },
  { id: "stalls-centre", name: "Stalls centre", from: -12.5, to: 12.5, rows: STALL_ROWS, radius: STALLS_R, tier: row => row < 6 ? "premium" : "stalls", demand: row => .66 - row * .025 },
  { id: "stalls-right", name: "Stalls right", from: 15.5, to: 41, rows: STALL_ROWS, radius: STALLS_R, tier: () => "stalls", demand: row => .48 - row * .02, accessible: "right" },
  { id: "circle-left", name: "Circle left", from: -44, to: -17, rows: CIRCLE_ROWS, radius: CIRCLE_R, tier: () => "side", demand: () => .22, restricted: "left" },
  { id: "circle-centre", name: "Circle centre", from: -14.5, to: 14.5, rows: CIRCLE_ROWS, radius: CIRCLE_R, tier: () => "circle", demand: row => .44 - row * .03 },
  { id: "circle-right", name: "Circle right", from: 17, to: 44, rows: CIRCLE_ROWS, radius: CIRCLE_R, tier: () => "side", demand: () => .2, restricted: "right" },
];

function buildVenue(): SeatVenue {
  const random = seeded(1411);
  const seats: Seat[] = [];
  const rows: SeatRowLabel[] = [];
  const sections: SeatSection[] = [];

  for (const block of blocks) {
    const mid = (block.from + block.to) / 2;
    const backRadius = block.radius + (block.rows.length - 1) * ROW_GAP + 30;
    sections.push({ id: block.id, name: block.name, labelX: round(CX + backRadius * Math.sin(rad(mid))), labelY: round(FY + backRadius * Math.cos(rad(mid))) });

    block.rows.forEach((row, rowIndex) => {
      const radius = block.radius + rowIndex * ROW_GAP;
      const span = rad(block.to - block.from);
      const count = Math.floor((radius * span) / PITCH);
      const step = PITCH / radius;
      const start = rad(mid) - (step * (count - 1)) / 2;
      const lastRow = rowIndex === block.rows.length - 1;
      let soldRun = false;
      let heldLeft = 0;

      for (let index = 0; index < count; index++) {
        const angle = start + index * step;
        const number = index + 1;
        let access: SeatAccess | undefined;
        if (lastRow && block.accessible) {
          const fromAisle = block.accessible === "right" ? index : count - 1 - index;
          if (fromAisle < 2) access = "wheelchair";
          else if (fromAisle === 2) access = "companion";
        }
        // Sold seats come in runs, like groups that booked together.
        const demand = block.demand(rowIndex);
        soldRun = soldRun ? random() < .74 : random() < demand * .55;
        let status: SeatStatus = soldRun ? "sold" : "available";
        if (!soldRun && heldLeft === 0 && random() < .035) heldLeft = 2 + Math.floor(random() * 3);
        if (heldLeft > 0 && !soldRun) { status = "held"; heldLeft--; }
        if (access && status === "sold" && random() < .6) status = "available";

        const edge = index === 0 || index === count - 1;
        const outer = block.restricted === "left" ? index < 2 : block.restricted === "right" ? index > count - 3 : false;
        const note = access === "wheelchair" ? "Wheelchair space, step free from the foyer"
          : access === "companion" ? "Companion seat next to a wheelchair space"
            : outer ? "Restricted view of the stage edge"
              : edge ? "Aisle seat" : undefined;

        seats.push({
          id: `${block.id}-${row}-${number}`,
          section: block.id,
          row,
          number,
          x: round(CX + radius * Math.sin(angle)),
          y: round(FY + radius * Math.cos(angle)),
          rotate: round((-angle * 180) / Math.PI),
          tier: block.tier(rowIndex),
          status,
          access,
          note,
        });
      }

      // Row letters sit just outside the outer aisles.
      if (block.id.endsWith("-left") || block.id.endsWith("-right")) {
        const outside = block.id.endsWith("-left") ? rad(block.from) - 14 / radius : rad(block.to) + 14 / radius;
        rows.push({ id: `${block.id}-${row}`, row, x: round(CX + radius * Math.sin(outside)), y: round(FY + radius * Math.cos(outside)) });
      }
    });
  }

  // The stage is a shallow arc that shares the seating focus.
  const inner = 150, outer = 204, spread = rad(27);
  const point = (r: number, a: number) => `${round(CX + r * Math.sin(a))} ${round(FY + r * Math.cos(a))}`;
  const stage = `M ${point(outer, -spread)} A ${outer} ${outer} 0 0 0 ${point(outer, spread)} L ${point(inner, spread)} A ${inner} ${inner} 0 0 1 ${point(inner, -spread)} Z`;

  return { width: WIDTH, height: HEIGHT, stage, stageLabel: { x: CX, y: round(FY + (inner + outer) / 2) }, sections, seats, rows };
}

export const seatVenue: SeatVenue = buildVenue();

/** Two seats together in the premium block, preselected in the demo so the summary has something to show. */
export const seatDefaultSelection: string[] = (() => {
  const row = seatVenue.seats.filter(seat => seat.section === "stalls-centre" && seat.row === "G");
  for (let index = Math.floor(row.length / 2); index < row.length - 1; index++) {
    if (row[index].status === "available" && row[index + 1].status === "available") return [row[index].id, row[index + 1].id];
  }
  return [];
})();
