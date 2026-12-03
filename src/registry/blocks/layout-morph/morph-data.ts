import type { StaticImageData } from "next/image";
import lamp from "@/public/media/photos/table-lamp.jpg";
import throwImage from "@/public/media/photos/linen-throw.jpg";
import chair from "@/public/media/photos/lounge-chair.jpg";
import carafe from "@/public/media/photos/glass-carafe.jpg";
import dusk from "@/public/media/photos/sea-at-dusk.jpg";
import mayaPhoto from "@/public/media/people/portrait/emma-collins.svg";
import lenaPhoto from "@/public/media/people/portrait/sofia-ramirez.svg";
import noorPhoto from "@/public/media/people/portrait/ava-mitchell.svg";
import samPhoto from "@/public/media/people/portrait/marcus-johnson.svg";
import alexPhoto from "@/public/media/people/portrait/jasmine-brooks.svg";
import jonahPhoto from "@/public/media/people/portrait/ryan-sullivan.svg";
import lucaPhoto from "@/public/media/people/portrait/daniel-kim.svg";
import irisPhoto from "@/public/media/people/portrait/chloe-nguyen.svg";
import adaPhoto from "@/public/media/people/portrait/hannah-walsh.svg";
import camilaPhoto from "@/public/media/people/portrait/olivia-bennett.svg";

/**
 * Sample content for the layout morph gallery: the fictional Kiln & Loom autumn edit.
 * Scene photos are shared library assets, portraits are the library's Unsplash portraits,
 * and nine pieces are typographic product cards. Replace ITEMS with your own catalogue.
 */
export type Kind = "photo" | "type" | "maker";

export interface MorphItem {
  id: string;
  kind: Kind;
  name: string;
  /** Maker for pieces, craft for makers. */
  by: string;
  /** Material for pieces, city for makers. */
  meta: string;
  image?: StaticImageData;
  alt: string;
  desc: string;
  /** Price, stock and rating for pieces; pieces, orders and rating for makers. */
  stats: [number, number, number];
  facts: [string, string][];
  /** Height to width ratio in the masonry view. */
  aspect: number;
}

type Piece = { kind: "photo" | "type"; id: string; name: string; by: string; meta: string; image?: StaticImageData; alt?: string; price: number; stock: number; rating: number; size: string; ships: string; desc: string; aspect: number };
type Maker = { id: string; name: string; craft: string; city: string; image: StaticImageData; orders: number; rating: number; since: number; bio: string; aspect: number };

const PIECES: Piece[] = [
  { kind: "photo", id: "dome-lamp", name: "Opal table lamp", by: "Daniel Kim", meta: "Hand-blown glass", image: lamp, alt: "A white mushroom table lamp glowing beside books and a small vase", price: 248, stock: 14, rating: 4.8, size: "52 cm tall", ships: "2 days", desc: "A hand-blown opal glass shade on a slim base. A warm pool of light for a desk or a side table.", aspect: 1.5 },
  { kind: "photo", id: "linen-throw", name: "Oat linen throw", by: "Sofia Ramirez", meta: "Stonewashed linen", image: throwImage, alt: "Folded natural linen throws with fringed edges in soft window light", price: 186, stock: 22, rating: 4.9, size: "130 × 170 cm", ships: "3 days", desc: "Woven on a floor loom in Oaxaca and washed until soft. Frayed edges, no two quite alike.", aspect: 1.25 },
  { kind: "photo", id: "lounge-chair", name: "Oak lounge chair", by: "Ryan Sullivan", meta: "Woven seat and oak", image: chair, alt: "A woven oak lounge chair with a sheepskin and linen cushion", price: 1240, stock: 3, rating: 4.7, size: "78 × 82 × 74 cm", ships: "6 weeks", desc: "A low sling seat woven by hand and built on a solid oak frame. Made to order.", aspect: 1.35 },
  { kind: "photo", id: "night-carafe", name: "Night carafe set", by: "Ava Mitchell", meta: "Mouth-blown glass", image: carafe, alt: "Water poured from a ribbed glass carafe into tumblers", price: 64, stock: 38, rating: 4.8, size: "1 L with two tumblers", ships: "2 days", desc: "A bedside carafe with a tumbler that nests in its neck. Blown from recycled glass and annealed overnight.", aspect: 0.8 },
  { kind: "photo", id: "dusk-print", name: "Dusk at Berlenga", by: "Chloe Nguyen", meta: "Archival pigment print", image: dusk, alt: "A low island on a calm sea at dusk", price: 120, stock: 25, rating: 5, size: "50 × 50 cm", ships: "4 days", desc: "An open edition from the Portuguese coast, printed on cotton rag and signed on the back.", aspect: 1 },
  { kind: "type", id: "travertine-tray", name: "Travertine tray", by: "Jasmine Brooks", meta: "Honed travertine", price: 96, stock: 17, rating: 4.6, size: "32 × 18 cm", ships: "3 days", desc: "Cut from architectural offcuts and honed to a soft matte finish. Heavy enough to stay put.", aspect: 0.9 },
  { kind: "type", id: "mug-pair", name: "Stoneware mug pair", by: "Emma Collins", meta: "Speckled stoneware", price: 58, stock: 41, rating: 4.9, size: "350 ml each", ships: "2 days", desc: "Thrown in small batches and glazed on the inside only, so the clay stays warm to the touch.", aspect: 1.1 },
  { kind: "type", id: "serving-board", name: "Oak serving board", by: "Marcus Johnson", meta: "White oak, oiled", price: 72, stock: 26, rating: 4.7, size: "48 × 22 cm", ships: "2 days", desc: "Milled from a single fallen white oak and finished with food safe oil and beeswax.", aspect: 0.75 },
  { kind: "type", id: "floor-cushion", name: "Wool floor cushion", by: "Olivia Bennett", meta: "Felted wool", price: 134, stock: 12, rating: 4.8, size: "60 cm round", ships: "5 days", desc: "Wet-felted merino over a buckwheat core. Firm enough for reading on the floor for an hour.", aspect: 1 },
  { kind: "type", id: "taper-pair", name: "Beeswax taper pair", by: "Hannah Walsh", meta: "Pure beeswax", price: 24, stock: 96, rating: 4.9, size: "30 cm, 9 hour burn", ships: "1 day", desc: "Hand dipped in batches of forty from local beeswax. They burn clean and smell faintly of honey.", aspect: 1.4 },
  { kind: "type", id: "napkin-set", name: "Linen napkin set", by: "Sofia Ramirez", meta: "Washed linen, set of 4", price: 42, stock: 54, rating: 4.8, size: "45 × 45 cm", ships: "3 days", desc: "Offcuts from the throw loom, hemmed by hand. They soften with every wash.", aspect: 0.85 },
  { kind: "type", id: "brass-bookends", name: "Brass bookends", by: "Daniel Kim", meta: "Solid brass, pair", price: 110, stock: 9, rating: 4.7, size: "14 cm tall", ships: "2 days", desc: "Turned on the same lathe as the dome lamp. They darken slowly into a soft brown.", aspect: 1.2 },
  { kind: "type", id: "walnut-stool", name: "Walnut stool", by: "Marcus Johnson", meta: "Black walnut", price: 390, stock: 6, rating: 4.9, size: "45 cm tall", ships: "3 weeks", desc: "Three legs wedged through a thick seat, so it sits steady on any floor.", aspect: 1.3 },
  { kind: "type", id: "glaze-vase", name: "Ash glaze vase", by: "Emma Collins", meta: "Wood-fired stoneware", price: 84, stock: 7, rating: 4.9, size: "24 cm tall", ships: "2 days", desc: "Wood ash settles on the shoulder in the kiln and runs into a glaze no one can plan.", aspect: 1.15 },
];

const MAKERS: Maker[] = [
  { id: "emma-collins", name: "Emma Collins", craft: "Ceramicist", city: "Portland", image: mayaPhoto, orders: 2140, rating: 4.9, since: 2016, bio: "Throws small batches of tableware in a converted garage studio and fires twice a month.", aspect: 1.3 },
  { id: "sofia-ramirez", name: "Sofia Ramirez", craft: "Weaver", city: "Oaxaca", image: lenaPhoto, orders: 1386, rating: 4.9, since: 2018, bio: "Works with a cooperative of four looms and dyes linen with cochineal and indigo.", aspect: 1.45 },
  { id: "ava-mitchell", name: "Ava Mitchell", craft: "Glassblower", city: "Leeds", image: noorPhoto, orders: 964, rating: 4.8, since: 2017, bio: "Blows every piece from recycled cullet and anneals it overnight in a small electric kiln.", aspect: 1.2 },
  { id: "marcus-johnson", name: "Marcus Johnson", craft: "Woodworker", city: "Asheville", image: samPhoto, orders: 1057, rating: 4.8, since: 2015, bio: "Mills fallen hardwood from the Blue Ridge and finishes everything with oil and wax.", aspect: 1.5 },
  { id: "jasmine-brooks", name: "Jasmine Brooks", craft: "Stonemason", city: "Glasgow", image: alexPhoto, orders: 402, rating: 4.6, since: 2021, bio: "Turns offcuts from architectural projects into trays, coasters and small tables.", aspect: 1.25 },
  { id: "ryan-sullivan", name: "Ryan Sullivan", craft: "Upholsterer", city: "Copenhagen", image: jonahPhoto, orders: 312, rating: 4.7, since: 2019, bio: "Builds each frame from Danish oak and upholsters it by hand in a two person workshop.", aspect: 1 },
  { id: "daniel-kim", name: "Daniel Kim", craft: "Metalworker", city: "Milan", image: lucaPhoto, orders: 781, rating: 4.8, since: 2014, bio: "Spins and brushes steel and brass on a lathe his grandfather bought in 1962.", aspect: 1.1 },
  { id: "chloe-nguyen", name: "Chloe Nguyen", craft: "Photographer", city: "Lisbon", image: irisPhoto, orders: 528, rating: 5, since: 2020, bio: "Photographs the Atlantic coast at first and last light and prints in open editions.", aspect: 1.2 },
  { id: "hannah-walsh", name: "Hannah Walsh", craft: "Chandler", city: "Lagos", image: adaPhoto, orders: 2690, rating: 4.9, since: 2019, bio: "Pours and dips tapers from local beeswax in a shared kitchen studio.", aspect: 1 },
  { id: "olivia-bennett", name: "Olivia Bennett", craft: "Felter", city: "Mexico City", image: camilaPhoto, orders: 645, rating: 4.8, since: 2018, bio: "Wet-felts merino and local wool into cushions, rugs and soft objects.", aspect: 1.35 },
];

const money = (n: number) => `$${n.toLocaleString("en-US")}`;

function pieceItem(p: Piece): MorphItem {
  return {
    id: p.id, kind: p.kind, name: p.name, by: p.by, meta: p.meta, image: p.image, alt: p.alt ?? "", desc: p.desc,
    stats: [p.price, p.stock, p.rating], aspect: p.aspect,
    facts: [["Price", money(p.price)], ["Size", p.size], ["In stock", String(p.stock)], ["Ships in", p.ships]],
  };
}

function makerItem(m: Maker): MorphItem {
  const pieces = PIECES.filter(p => p.by === m.name).length;
  return {
    id: m.id, kind: "maker", name: m.name, by: m.craft, meta: m.city, image: m.image, alt: `Portrait of ${m.name}`, desc: m.bio,
    stats: [pieces, m.orders, m.rating], aspect: m.aspect,
    facts: [["Pieces here", String(pieces)], ["Orders", m.orders.toLocaleString("en-US")], ["Rating", m.rating.toFixed(1)], ["Since", String(m.since)]],
  };
}

/** Grid order: photos, portraits and type cards interleave so every view keeps a steady rhythm. */
const ORDER = [
  "travertine-tray", "emma-collins", "dome-lamp", "sofia-ramirez", "mug-pair", "ava-mitchell", "floor-cushion", "linen-throw",
  "marcus-johnson", "serving-board", "jasmine-brooks", "lounge-chair", "ryan-sullivan", "taper-pair", "daniel-kim", "napkin-set",
  "night-carafe", "chloe-nguyen", "brass-bookends", "hannah-walsh", "walnut-stool", "dusk-print", "olivia-bennett", "glaze-vase",
];

const ALL = new Map<string, MorphItem>([...PIECES.map(pieceItem), ...MAKERS.map(makerItem)].map(item => [item.id, item]));
export const ITEMS: MorphItem[] = ORDER.map(id => ALL.get(id)!);

export const STAT_LABELS: Record<Kind | "summary", [string, string, string]> = {
  photo: ["Price", "In stock", "Rating"],
  type: ["Price", "In stock", "Rating"],
  maker: ["Pieces", "Orders", "Rating"],
  summary: ["Pieces", "Makers", "Avg rating"],
};

const pieceRatings = PIECES.map(p => p.rating);
export const SUMMARY: [number, number, number] = [
  PIECES.length,
  MAKERS.length,
  Math.round((pieceRatings.reduce((a, b) => a + b, 0) / pieceRatings.length) * 10) / 10,
];

export function formatStat(kind: Kind | "summary", index: number, value: number) {
  if (index === 2) return value.toFixed(1);
  if (index === 0 && (kind === "photo" || kind === "type")) return money(value);
  return value.toLocaleString("en-US");
}

export { money };
