import { photo } from "../../lib/media";
import type { PersonId, PhotoId } from "../../lib/media";

/** Sample product for the product detail screen: Fernhill, a small home goods store, in November 2026. Replace with your own. */

export interface DetailImage { src: string; alt: string }
export interface DetailFinish { id: string; name: string; swatch: string; images: DetailImage[] }
export interface DetailSize {
  id: string;
  name: string;
  /** Price in whole currency units. */
  price: number;
  /** Finish ids in which this size is out of stock. Used for stock when `insights.stock` leaves a variant out. */
  soldOutIn?: string[];
  note?: string;
}
export interface DetailSection { id: string; title: string; body: string[] }

export interface DetailProduct {
  id: string;
  name: string;
  collection: string;
  summary: string;
  finishes: DetailFinish[];
  sizes: DetailSize[];
  rating: number;
  reviewCount: number;
  /** Review counts for 5, 4, 3, 2 and 1 stars. */
  distribution: [number, number, number, number, number];
  shipping: { title: string; text: string }[];
  sections: DetailSection[];
}

export type DetailStatus = "active" | "draft" | "archived";
export type DetailChannelId = "online" | "instagram" | "tiktok" | "amazon";
export type DetailSourceId = "instagram" | "google" | "tiktok" | "direct" | "email";

export interface DetailLocation { id: string; name: string; detail?: string }
export interface DetailOrder {
  id: string;
  customer: PersonId;
  /** Variant key, `${finishId}:${sizeId}`. */
  variant: string;
  quantity: number;
  total: number;
  when: string;
  status: "Paid" | "Fulfilled" | "Refunded";
}
export interface DetailActivity { id: string; person: PersonId; text: string; when: string }
export interface DetailSource { id: DetailSourceId; label: string; visits: number; orders: number }
export interface DetailTransfer { id: string; from: string; to: string; items: Record<string, number>; eta: string }

/** Admin data around the product: stock per location, sales, traffic and history. Every field is optional. */
export interface DetailInsights {
  /** Product SKU prefix. Variant SKUs add the finish and size. */
  sku?: string;
  vendor?: string;
  type?: string;
  tags?: string[];
  status?: DetailStatus;
  created?: string;
  updated?: string;
  locations?: DetailLocation[];
  /** Units on hand per variant key and location id. */
  stock?: Record<string, Record<string, number>>;
  /** Units in unfulfilled orders per variant key. */
  committed?: Record<string, number>;
  /** Units sold in the last 30 days per variant key. */
  sold30?: Record<string, number>;
  /** Unit cost per size id. */
  cost?: Record<string, number>;
  /** Units sold per day, oldest first; the last entry is `lastDay`. */
  dailyUnits?: number[];
  /** Product page views per day, aligned with dailyUnits. */
  dailyViews?: number[];
  /** The date of the last daily entry, as YYYY-MM-DD. */
  lastDay?: string;
  sources?: DetailSource[];
  channels?: DetailChannelId[];
  orders?: DetailOrder[];
  activity?: DetailActivity[];
  transfer?: DetailTransfer;
}

const img = (id: PhotoId): DetailImage => ({ src: photo(id).src, alt: photo(id).alt });

export const sampleProduct: DetailProduct = {
  id: "arch-lamp",
  name: "Arch ceramic lamp",
  collection: "Lighting",
  summary: "A hand thrown stoneware base under a washed linen shade. Warm, even light for a side table or a sideboard.",
  finishes: [
    { id: "clay", name: "Clay", swatch: "#b56a4c", images: [img("ceramic-lamp"), img("living-room"), img("home-office"), img("stacked-bowls")] },
    { id: "oat", name: "Oat", swatch: "#d8cbb3", images: [img("table-lamp"), img("sunroom"), img("bedroom"), img("linen-throw")] },
    { id: "charcoal", name: "Charcoal", swatch: "#3b3a38", images: [img("home-office"), img("ceramic-lamp"), img("reading-chair"), img("stoneware-cups")] },
  ],
  sizes: [
    { id: "small", name: "Small", price: 180, note: "38 cm tall" },
    { id: "large", name: "Large", price: 240, note: "52 cm tall", soldOutIn: ["charcoal"] },
  ],
  rating: 4.7,
  reviewCount: 128,
  distribution: [98, 20, 6, 3, 1],
  shipping: [
    { title: "Free delivery", text: "Arrives Nov 17 to Nov 19" },
    { title: "30 day returns", text: "Free pickup from your door" },
    { title: "Two year warranty", text: "Covers the wiring and the base" },
  ],
  sections: [
    { id: "details", title: "Details", body: ["Each base is thrown and glazed by hand in Porto, so the glaze pools a little differently on every lamp.", "Dimmable E27 socket, 2 m braided cable with an inline switch."] },
    { id: "dimensions", title: "Materials and dimensions", body: ["Base: glazed stoneware. Shade: stonewashed linen on a steel frame.", "Small: 38 cm tall, 26 cm shade. Large: 52 cm tall, 34 cm shade."] },
    { id: "care", title: "Care", body: ["Dust the base with a dry cloth. Spot clean the shade with a damp cloth and let it air dry.", "Use a bulb up to 40 W, or a warm 2700 K LED."] },
  ],
};

/* Ninety days of sales ending Nov 11, 2026: a slow summer, a lift in October and the start of holiday buying. Deterministic. */
const dailyUnits = Array.from({ length: 90 }, (_, day) => {
  const trend = 1.3 + (day / 89) * 2.1;
  const weekly = [0.7, 0.9, 1, 1, 1.1, 1.5, 1.35][day % 7];
  const wobble = ((day * 37 + 11) % 9) / 9 - 0.42;
  return Math.max(0, Math.round(trend * weekly + wobble * 1.6));
});
const dailyViews = dailyUnits.map((units, day) => Math.round(92 + units * 24 + ((day * 53) % 41) + day * 0.9));

export const sampleInsights: DetailInsights = {
  sku: "FH-LGT-021",
  vendor: "Atelier Barro",
  type: "Table lamp",
  tags: ["Handmade", "Stoneware", "Holiday 2026"],
  status: "active",
  created: "Mar 4, 2026",
  updated: "Nov 11",
  locations: [
    { id: "porto", name: "Porto studio", detail: "Rua do Almada 212" },
    { id: "brooklyn", name: "Brooklyn warehouse", detail: "Industry City, NY" },
  ],
  stock: {
    "clay:small": { porto: 14, brooklyn: 22 },
    "clay:large": { porto: 6, brooklyn: 3 },
    "oat:small": { porto: 8, brooklyn: 11 },
    "oat:large": { porto: 2, brooklyn: 0 },
    "charcoal:small": { porto: 5, brooklyn: 4 },
    "charcoal:large": { porto: 0, brooklyn: 0 },
  },
  committed: { "clay:small": 3, "clay:large": 1, "oat:small": 2, "oat:large": 1, "charcoal:small": 2 },
  sold30: { "clay:small": 37, "clay:large": 14, "oat:small": 21, "oat:large": 11, "charcoal:small": 13, "charcoal:large": 6 },
  cost: { small: 64, large: 88 },
  dailyUnits,
  dailyViews,
  lastDay: "2026-11-11",
  sources: [
    { id: "instagram", label: "Instagram", visits: 3412, orders: 27 },
    { id: "google", label: "Google search", visits: 2286, orders: 21 },
    { id: "direct", label: "Direct", visits: 1388, orders: 14 },
    { id: "tiktok", label: "TikTok", visits: 1540, orders: 9 },
    { id: "email", label: "Newsletter", visits: 1214, orders: 8 },
  ],
  channels: ["online", "instagram"],
  orders: [
    { id: "F-10482", customer: "hannah-walsh", variant: "clay:small", quantity: 1, total: 180, when: "Nov 11, 4:12 pm", status: "Paid" },
    { id: "F-10479", customer: "daniel-kim", variant: "oat:large", quantity: 1, total: 240, when: "Nov 11, 9:40 am", status: "Paid" },
    { id: "F-10471", customer: "ava-mitchell", variant: "clay:large", quantity: 2, total: 480, when: "Nov 10, 6:05 pm", status: "Fulfilled" },
    { id: "F-10466", customer: "jordan-reyes", variant: "charcoal:small", quantity: 1, total: 180, when: "Nov 10, 11:18 am", status: "Fulfilled" },
    { id: "F-10458", customer: "olivia-bennett", variant: "oat:small", quantity: 1, total: 180, when: "Nov 9, 2:51 pm", status: "Refunded" },
    { id: "F-10452", customer: "tyler-hayes", variant: "clay:small", quantity: 1, total: 180, when: "Nov 9, 10:02 am", status: "Fulfilled" },
  ],
  activity: [
    { id: "a1", person: "sofia-ramirez", text: "changed the price of Large to $240", when: "Nov 11, 3:20 pm" },
    { id: "a2", person: "mateo-alvarez", text: "received transfer T-0188, 18 units at Brooklyn warehouse", when: "Nov 8, 10:45 am" },
    { id: "a3", person: "chloe-nguyen", text: "added 2 photos of the Oat finish", when: "Nov 6, 1:10 pm" },
    { id: "a4", person: "sofia-ramirez", text: "listed the lamp on Instagram", when: "Oct 29, 9:30 am" },
  ],
  transfer: { id: "T-0193", from: "Atelier Barro", to: "brooklyn", items: { "oat:large": 12, "charcoal:large": 8 }, eta: "Nov 18" },
};

/** A product in the sidebar's recently edited list: a photo, a name and where its stock stands. */
export interface DetailRecentProduct {
  id: string;
  name: string;
  image: DetailImage;
  status: DetailStatus;
  /** Units available across locations. Leave it out for products that do not track stock. */
  available?: number;
}

/** Other products the team touched this week, for hopping between product pages. The current product is drawn from the draft. */
export const sampleRecent: DetailRecentProduct[] = [
  { id: "dome-lamp", name: "Dome table lamp", image: img("table-lamp"), status: "active", available: 24 },
  { id: "rattan-pendant", name: "Rattan pendant", image: img("restaurant"), status: "active", available: 3 },
  { id: "oak-lounge-chair", name: "Oak lounge chair", image: img("lounge-chair"), status: "active", available: 7 },
  { id: "linen-throw", name: "Washed linen throw", image: img("linen-throw"), status: "draft", available: 40 },
  { id: "speckled-cups", name: "Speckled cup set", image: img("stoneware-cups"), status: "active", available: 0 },
];

/** Photos that "Add photo" draws from in the preview. */
export const spareImages: DetailImage[] = [img("sunroom"), img("reading-chair"), img("linen-throw"), img("stoneware-cups"), img("glass-carafe")];

export const viewer = { id: "sofia-ramirez" as PersonId, name: "Sofia Ramirez", email: "sofia@fernhill.co" };
