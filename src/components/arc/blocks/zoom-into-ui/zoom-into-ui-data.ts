/**
 * Sample content for the zoom into UI section: the product screen and the caption for each zoom level. Tidal is a made-up analytics
 * product; replace the copy and the screen with your own product.
 */
export type ZoomTarget = "screen" | "chart" | "peak" | "insight";

export interface ZoomLevel {
  id: string;
  /** The part of the screen the camera frames. */
  target: ZoomTarget;
  title: string;
  body: string;
}

export const sampleLevels: ZoomLevel[] = [
  { id: "overview", target: "screen", title: "Your whole business on one screen", body: "Revenue, users and churn, updated the moment they change." },
  { id: "chart", target: "chart", title: "Every number opens up", body: "Zoom into any metric to see the days behind it." },
  { id: "peak", target: "peak", title: "Find the day it moved", body: "Tidal marks the jump and tells you what caused it." },
  { id: "insight", target: "insight", title: "Talk about it where it happened", body: "Mention a teammate and they land on this exact point." },
];

/** Daily revenue in thousands for the last 30 days. The pricing page launched on day 19. */
export const revenueDays: number[] = [
  13.8, 14.2, 13.6, 14.9, 15.1, 14.4, 13.9, 14.8, 15.6, 15.2, 14.7, 15.9, 16.1, 15.4, 15.8, 16.4, 15.9, 16.6, 16.2, 22.4,
  21.1, 20.6, 21.8, 22.3, 21.7, 22.9, 23.4, 22.8, 23.9, 24.6,
];
export const peakIndex = 19;

export const kpis = [
  { label: "Revenue", value: "$482,190", delta: "+12.4%", up: true },
  { label: "Active users", value: "38,214", delta: "+6.1%", up: true },
  { label: "Conversion", value: "4.8%", delta: "+0.9 pt", up: true },
  { label: "Churn", value: "1.9%", delta: "-0.3 pt", up: true },
];

export const accounts = [
  { name: "Northwind Labs", plan: "Scale", mrr: "$12,400", change: "+18%" },
  { name: "Juniper Health", plan: "Growth", mrr: "$8,150", change: "+9%" },
  { name: "Atlas Freight", plan: "Scale", mrr: "$7,920", change: "+4%" },
  { name: "Harbor Studio", plan: "Growth", mrr: "$6,480", change: "+11%" },
];

export const nav = ["Overview", "Reports", "Customers", "Experiments", "Settings"];

export const people = {
  you: { name: "Emma Collins", photo: "/media/people/emma-collins.svg" },
  maya: { name: "Sofia Ramirez", photo: "/media/people/sofia-ramirez.svg" },
  team: [
    { name: "Marcus Johnson", photo: "/media/people/marcus-johnson.svg" },
    { name: "Chloe Nguyen", photo: "/media/people/chloe-nguyen.svg" },
    { name: "Daniel Kim", photo: "/media/people/daniel-kim.svg" },
  ],
};

/** The thread under the insight, oldest first. `who` is an index into people.team. */
export const thread = [
  { who: 1, time: "2h", text: "Annual upgrades doubled overnight." },
  { who: 0, time: "1h", text: "Mostly Scale teams moving to yearly." },
];

export const composerText = "@Sofia can we keep this pricing through Q4?";
