/**
 * Sample content for the exploded view. Tally is a fictional budgeting app; the people and the wine bar are sample content.
 * Portraits and photos are local assets from public/media (see public/media/CREDITS.md).
 */

export type LayerId = "surface" | "grid" | "content" | "controls" | "floating";

export interface ExplodedLayer {
  id: LayerId;
  /** Short name drawn beside the layer in the stage. */
  name: string;
  /** A few words under the name, hidden on narrow frames. */
  note: string;
  /** One or two sentences shown in the caption while this layer is in focus. */
  body: string;
}

/** Bottom to top. The order is also the stacking order in depth. */
export const sampleLayers: ExplodedLayer[] = [
  { id: "surface", name: "Surface", note: "Semantic tokens", body: "One neutral base. Every color resolves to a semantic role, so dark mode is a token swap instead of a redesign." },
  { id: "grid", name: "Layout grid", note: "4px rhythm, 16px gutters", body: "Four columns and a 4px rhythm put every edge on the same lines, from the header to the tab bar." },
  { id: "content", name: "Content", note: "Tabular figures", body: "The balance, the weekly chart and the ledger. Figures are tabular, so a new amount never nudges its neighbours." },
  { id: "controls", name: "Controls", note: "44px targets", body: "A segmented control and the tab bar. Each target is at least 44px tall, sized for a thumb rather than a cursor." },
  { id: "floating", name: "Floating layer", note: "The only shadow", body: "Notifications sit above everything else, so this is the one layer that earns a shadow." },
];

export const sampleIntro = {
  title: "Built in layers",
  body: "Take the Tally home screen apart. Each layer has one job, and together they read as one calm surface.",
};

/** Captions before the stack separates and after it comes back together. */
export const sampleEnds = {
  start: { title: "One screen", body: "Scroll to pull it apart, one layer at a time." },
  end: { title: "Back to one screen", body: "Five layers with one job each. That is why nothing on it competes." },
};

export const screen = {
  time: "9:41",
  title: "Spending",
  month: "September",
  total: "$2,846.20",
  delta: "12% less than August",
  ranges: ["Week", "Month", "Year"] as const,
  activeRange: 1,
  /** Daily spend for the last seven days, in dollars. */
  week: [
    { day: "M", value: 84 },
    { day: "T", value: 42 },
    { day: "W", value: 118 },
    { day: "T", value: 66 },
    { day: "F", value: 164 },
    { day: "S", value: 212 },
    { day: "S", value: 58 },
  ],
  peakDay: 5,
  transactions: [
    { id: "t1", name: "Sofia Ramirez", detail: "Dinner split", amount: "+$38.00", incoming: true, photo: "/media/people/sofia-ramirez.svg" },
    { id: "t2", name: "Tavola wine bar", detail: "Food and drink", amount: "-$64.20", incoming: false, photo: "/media/photos/wine-bar.jpg" },
    { id: "t3", name: "Daniel Kim", detail: "Concert tickets", amount: "-$120.00", incoming: false, photo: "/media/people/daniel-kim.svg" },
  ],
  toast: { title: "Rent paid", body: "$2,150.00 to Parkside Lofts", time: "now" },
};
