import { avatar, photo } from "../../lib/media";
import type { PersonId } from "../../lib/media";

/** Sample catalog for the product listing screen: Oakmere, a small home goods store, in November 2026. Replace with your own. */

export interface ListingColor { id: string; name: string; swatch: string }

export type ListingStatus = "active" | "draft" | "archived";
export type ListingChannel = "online" | "instagram" | "tiktok" | "amazon";

export interface ListingActivity {
  id: string;
  /** A person id from lib/media, drawn as a seeded gradient avatar. */
  person: PersonId;
  text: string;
  /** Short date, such as "Nov 11". */
  when: string;
}

export interface ListingProduct {
  id: string;
  name: string;
  /** Short line under the name, such as the material. */
  detail: string;
  /** Price in whole currency units. */
  price: number;
  /** Previous price when the item is on sale. */
  compareAt?: number;
  /** Main photo. Leave it empty for a product without a photo yet. */
  image: string;
  /** A second photo, shown as the other thumbnail in the details panel. */
  hoverImage?: string;
  alt: string;
  colors: string[];
  sizes: string[];
  /** Used when `stock` is left out: true gives each size 12 units, false gives 0. */
  inStock: boolean;
  /** Short status text, such as New. */
  badge?: string;
  /** Higher is newer, for the newest sort. */
  added: number;
  /** Lower is earlier, for the featured sort and the manual order. */
  rank: number;
  /** Stock keeping unit. Defaults to the id in capitals. */
  sku?: string;
  /** Collection, such as Lighting. Defaults to "Uncategorized". */
  category?: string;
  /** Default "active". Drafts and archived products are hidden from the storefront. */
  status?: ListingStatus;
  /** Units on hand per size. Overrides `inStock`. */
  stock?: Record<string, number>;
  /** Units sold in the last 30 days. */
  sold30?: number;
  /** Units sold per day over the last 14 days, oldest first. */
  sales14?: number[];
  /** Where the product is listed. Default ["online"]. */
  channels?: ListingChannel[];
  /** Short date of the last change, such as "Nov 11". */
  updated?: string;
  activity?: ListingActivity[];
}

export const sampleColors: ListingColor[] = [
  { id: "oat", name: "Oat", swatch: "#d8cbb3" },
  { id: "clay", name: "Clay", swatch: "#b56a4c" },
  { id: "sage", name: "Sage", swatch: "#98a58a" },
  { id: "charcoal", name: "Charcoal", swatch: "#3b3a38" },
  { id: "chalk", name: "Chalk", swatch: "#f1eee7" },
];

export const sampleSizes = ["S", "M", "L"];

/** Collection names in sidebar order. */
export const sampleCategories = ["Seating", "Lighting", "Textiles", "Tableware", "Furniture"];

export const channelNames: Record<ListingChannel, string> = { online: "Online store", instagram: "Instagram", tiktok: "TikTok Shop", amazon: "Amazon" };
export const channelOrder: ListingChannel[] = ["online", "instagram", "tiktok", "amazon"];

/** Sync state per sales channel, shown under each channel in the sidebar. `issue` marks a channel that needs attention. */
export interface ListingChannelSync { text: string; issue?: boolean }
export const channelSync: Record<ListingChannel, ListingChannelSync> = {
  online: { text: "Live at oakmere.co" },
  instagram: { text: "Synced 4 min ago" },
  tiktok: { text: "Synced 12 min ago" },
  amazon: { text: "1 listing needs review", issue: true },
};

export const viewer = { id: "sofia-ramirez" as PersonId, name: "Sofia Ramirez", email: "sofia@oakmere.co", photo: avatar("sofia-ramirez") };

const src = (id: Parameters<typeof photo>[0]) => photo(id).src;

export const sampleProducts: ListingProduct[] = [
  {
    id: "p-lounge", name: "Woven lounge chair", detail: "Oak and paper cord", price: 340, image: src("lounge-chair"), hoverImage: src("living-room"), alt: photo("lounge-chair").alt,
    colors: ["oat", "charcoal"], sizes: ["M"], inStock: true, added: 9, rank: 1, sku: "OM-SEA-014", category: "Seating", stock: { M: 7 }, sold30: 18,
    sales14: [1, 0, 2, 1, 0, 1, 2, 0, 1, 1, 0, 2, 1, 1], channels: ["online", "instagram"], updated: "Nov 11",
    activity: [{ id: "a1", person: "sofia-ramirez", text: "Restocked 4 units", when: "Nov 11" }, { id: "a2", person: "hannah-walsh", text: "Answered a question about seat height", when: "Nov 8" }],
  },
  {
    id: "p-lamp", name: "Dome table lamp", detail: "Opal glass", price: 128, image: src("table-lamp"), hoverImage: src("home-office"), alt: photo("table-lamp").alt,
    colors: ["chalk", "oat"], sizes: ["S", "M"], inStock: true, added: 6, rank: 2, sku: "OM-LIG-003", category: "Lighting", stock: { S: 22, M: 31 }, sold30: 64,
    sales14: [3, 4, 2, 5, 3, 6, 4, 2, 3, 5, 4, 6, 7, 5], channels: ["online", "instagram", "tiktok", "amazon"], updated: "Nov 10",
    activity: [{ id: "a1", person: "ava-mitchell", text: "Added to the gift guide", when: "Nov 10" }, { id: "a2", person: "sofia-ramirez", text: "Listed on Amazon", when: "Nov 4" }],
  },
  {
    id: "p-throw", name: "Fringed linen throw", detail: "Stonewashed linen", price: 89, compareAt: 110, image: src("linen-throw"), hoverImage: src("bedroom"), alt: photo("linen-throw").alt,
    colors: ["oat", "sage", "clay"], sizes: ["S", "M", "L"], inStock: true, added: 4, rank: 3, sku: "OM-TEX-021", category: "Textiles", stock: { S: 40, M: 26, L: 12 }, sold30: 121,
    sales14: [6, 8, 5, 7, 9, 11, 6, 5, 7, 8, 10, 12, 9, 8], channels: ["online", "instagram", "tiktok"], updated: "Nov 12",
    activity: [{ id: "a1", person: "ava-mitchell", text: "Started the 20% off sale", when: "Nov 12" }, { id: "a2", person: "sofia-ramirez", text: "Received 60 units from Lisbon Linen Co", when: "Nov 6" }],
  },
  {
    id: "p-carafe", name: "Ribbed carafe set", detail: "Mouth blown glass", price: 64, image: src("glass-carafe"), hoverImage: src("sunroom"), alt: photo("glass-carafe").alt,
    colors: ["chalk"], sizes: ["M"], inStock: true, added: 8, rank: 4, sku: "OM-TAB-008", category: "Tableware", stock: { M: 48 }, sold30: 87,
    sales14: [4, 3, 6, 5, 4, 7, 5, 3, 4, 6, 5, 8, 6, 4], channels: ["online", "amazon"], updated: "Nov 9",
    activity: [{ id: "a1", person: "jordan-reyes", text: "Logged a chipped glass return", when: "Nov 9" }],
  },
  {
    id: "p-cups", name: "Speckled cups, pair", detail: "Glazed stoneware", price: 42, image: src("stoneware-cups"), hoverImage: src("stacked-bowls"), alt: photo("stoneware-cups").alt,
    colors: ["chalk", "clay"], sizes: ["S", "M"], inStock: false, added: 7, rank: 5, sku: "OM-TAB-011", category: "Tableware", stock: { S: 0, M: 0 }, sold30: 143,
    sales14: [9, 11, 8, 12, 10, 14, 9, 7, 6, 4, 2, 0, 0, 0], channels: ["online", "instagram", "tiktok"], updated: "Nov 9",
    activity: [{ id: "a1", person: "sofia-ramirez", text: "Reordered 120 pairs, arriving Nov 24", when: "Nov 10" }, { id: "a2", person: "hannah-walsh", text: "Sold out after the TikTok feature", when: "Nov 9" }],
  },
  {
    id: "p-bowls", name: "Stacking bowls", detail: "Glazed stoneware", price: 56, image: src("stacked-bowls"), hoverImage: src("stoneware-cups"), alt: photo("stacked-bowls").alt,
    colors: ["charcoal", "chalk"], sizes: ["S", "M", "L"], inStock: true, added: 3, rank: 6, sku: "OM-TAB-012", category: "Tableware", stock: { S: 18, M: 9, L: 4 }, sold30: 52,
    sales14: [2, 3, 4, 2, 5, 3, 4, 3, 2, 4, 5, 3, 4, 4], channels: ["online", "tiktok"], updated: "Nov 7",
    activity: [{ id: "a1", person: "daniel-kim", text: "Synced stock with the warehouse", when: "Nov 7" }],
  },
  {
    id: "p-ceramic", name: "Arch ceramic lamp", detail: "Linen shade", price: 210, image: src("ceramic-lamp"), hoverImage: src("living-room"), alt: photo("ceramic-lamp").alt,
    colors: ["clay", "oat"], sizes: ["M", "L"], inStock: true, added: 10, rank: 7, sku: "OM-LIG-009", category: "Lighting", stock: { M: 6, L: 3 }, sold30: 29, badge: "New",
    sales14: [0, 1, 2, 1, 3, 2, 1, 2, 3, 2, 4, 3, 2, 3], channels: ["online", "instagram"], updated: "Nov 11",
    activity: [{ id: "a1", person: "ava-mitchell", text: "Shot new photos in the studio", when: "Nov 11" }, { id: "a2", person: "sofia-ramirez", text: "Published", when: "Nov 2" }],
  },
  {
    id: "p-reader", name: "Reading armchair", detail: "Boucle and ash", price: 390, compareAt: 460, image: src("reading-chair"), hoverImage: src("home-office"), alt: photo("reading-chair").alt,
    colors: ["charcoal", "sage"], sizes: ["M", "L"], inStock: true, added: 2, rank: 8, sku: "OM-SEA-006", category: "Seating", stock: { M: 11, L: 5 }, sold30: 23,
    sales14: [1, 2, 1, 0, 2, 3, 1, 1, 2, 1, 2, 3, 2, 1], channels: ["online", "amazon"], updated: "Nov 5",
    activity: [{ id: "a1", person: "ryan-sullivan", text: "Quoted 12 chairs for Harbor Hotel", when: "Nov 5" }],
  },
  {
    id: "p-pillow", name: "Striped linen pillowcases", detail: "Washed linen, set of two", price: 58, image: src("bedroom"), hoverImage: src("linen-throw"), alt: photo("bedroom").alt,
    colors: ["oat", "sage"], sizes: ["S", "M", "L"], inStock: true, added: 5, rank: 9, sku: "OM-TEX-017", category: "Textiles", stock: { S: 34, M: 28, L: 0 }, sold30: 76,
    sales14: [5, 4, 6, 5, 3, 6, 7, 5, 4, 6, 5, 7, 6, 5], channels: ["online", "instagram", "amazon"], updated: "Nov 8",
    activity: [{ id: "a1", person: "jordan-reyes", text: "King size sold out", when: "Nov 8" }],
  },
  {
    id: "p-pendant", name: "Woven pendant light", detail: "Rattan, hand woven", price: 175, image: src("restaurant"), hoverImage: src("sunroom"), alt: photo("restaurant").alt,
    colors: ["oat"], sizes: ["M", "L"], inStock: true, added: 11, rank: 10, sku: "OM-LIG-014", category: "Lighting", stock: { M: 19, L: 12 }, sold30: 31, badge: "New",
    sales14: [0, 0, 1, 2, 1, 3, 2, 4, 3, 2, 3, 5, 4, 3], channels: ["online", "instagram", "tiktok"], updated: "Nov 12",
    activity: [{ id: "a1", person: "ava-mitchell", text: "Featured in the November newsletter", when: "Nov 12" }],
  },
  {
    id: "p-desk", name: "Walnut writing desk", detail: "Solid walnut, oiled", price: 940, image: src("home-office"), hoverImage: src("reading-chair"), alt: photo("home-office").alt,
    colors: ["charcoal"], sizes: ["L"], inStock: true, added: 1, rank: 11, sku: "OM-FUR-002", category: "Furniture", stock: { L: 8 }, sold30: 6,
    sales14: [0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0], channels: ["online"], updated: "Oct 30",
    activity: [{ id: "a1", person: "daniel-kim", text: "Set white glove delivery", when: "Oct 30" }],
  },
  {
    id: "p-table", name: "Round oak dining table", detail: "White oak, seats six", price: 1240, image: src("sunroom"), hoverImage: src("glass-carafe"), alt: photo("sunroom").alt,
    colors: ["oat"], sizes: ["L"], inStock: true, added: 12, rank: 12, sku: "OM-FUR-005", category: "Furniture", stock: { L: 3 }, sold30: 4,
    sales14: [0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1], channels: ["online"], updated: "Nov 3",
    activity: [{ id: "a1", person: "sofia-ramirez", text: "Lead time set to 6 weeks", when: "Nov 3" }],
  },
  {
    id: "p-sofa", name: "Cream boucle sofa", detail: "Three seat, oak legs", price: 1890, image: src("living-room"), hoverImage: src("lounge-chair"), alt: photo("living-room").alt,
    colors: ["chalk", "oat"], sizes: ["L"], inStock: true, added: 13, rank: 13, sku: "OM-FUR-009", category: "Furniture", status: "draft", stock: { L: 4 }, sold30: 0,
    sales14: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], channels: [], updated: "Nov 12",
    activity: [{ id: "a1", person: "ava-mitchell", text: "Drafted the description", when: "Nov 12" }, { id: "a2", person: "sofia-ramirez", text: "Created from the spring sample", when: "Nov 10" }],
  },
  {
    id: "p-wine", name: "Wine carafe", detail: "Recycled glass", price: 48, image: src("wine-bar"), hoverImage: src("glass-carafe"), alt: photo("wine-bar").alt,
    colors: ["chalk"], sizes: ["M"], inStock: false, added: 0, rank: 14, sku: "OM-TAB-004", category: "Tableware", status: "archived", stock: { M: 0 }, sold30: 2,
    sales14: [1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], channels: [], updated: "Oct 28",
    activity: [{ id: "a1", person: "sofia-ramirez", text: "Archived for the season", when: "Oct 28" }],
  },
];
