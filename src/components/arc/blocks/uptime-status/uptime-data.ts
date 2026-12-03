/** Seeded sample data and chart math for the uptime status block. Today is fixed at Sep 22, 2026 so server and client render the same page. */

export type ServiceId = "api" | "dashboard" | "webhooks" | "auth";
export type DayStatus = "operational" | "degraded" | "outage";
export type Phase = "operational" | "degraded" | "recovered";
export type Person = { name: string; src: string };
export type Update = { id: string; status: "Investigating" | "Identified" | "Monitoring" | "Resolved"; time: string; body: string };
export type Incident = { id: string; title: string; services: ServiceId[]; severity: Exclude<DayStatus, "operational">; day: number; start: string; minutes: number; updates: Update[]; lead: Person; ongoing?: boolean };
export type Service = { id: ServiceId; name: string; detail: string; base: number; spread: number; target: number };
export type Day = { status: DayStatus; minutes: number; incidents: Incident[] };
export type Series = { p50: number[]; p95: number[] };

export const DAYS = 90;
export const TODAY = DAYS - 1;
export const POINTS = 48;
export const STATUS_LABEL: Record<DayStatus, string> = { operational: "Operational", degraded: "Degraded", outage: "Major outage" };
/** Bars dip on bad days, so severity reads from shape as well as color. */
export const BAR_HEIGHT = 34;
export const DIP: Record<DayStatus, number> = { operational: 1, degraded: .64, outage: .34 };

export const SERVICES: Service[] = [
  { id: "api", name: "API", detail: "REST and GraphQL", base: 86, spread: 2.3, target: 400 },
  { id: "dashboard", name: "Dashboard", detail: "app.halden.example", base: 214, spread: 2, target: 1000 },
  { id: "webhooks", name: "Webhooks", detail: "Event delivery", base: 128, spread: 2.5, target: 750 },
  { id: "auth", name: "Auth", detail: "Sign-in, SSO and tokens", base: 58, spread: 2.1, target: 300 },
];

const PEOPLE = {
  ava: { name: "Ava Mitchell", src: "/media/people/ava-mitchell.svg" },
  marcus: { name: "Marcus Johnson", src: "/media/people/marcus-johnson.svg" },
  sofia: { name: "Sofia Ramirez", src: "/media/people/sofia-ramirez.svg" },
  jasmine: { name: "Jasmine Brooks", src: "/media/people/jasmine-brooks.svg" },
  emma: { name: "Emma Collins", src: "/media/people/emma-collins.svg" },
} satisfies Record<string, Person>;

/** Day 0 is Jun 25, 2026 and day 89 is today. */
export const INCIDENTS: Incident[] = [
  { id: "api-errors", title: "Elevated error rates on the API", services: ["api"], severity: "outage", day: 84, start: "09:12", minutes: 23, lead: PEOPLE.ava, updates: [
    { id: "r", status: "Resolved", time: "09:58", body: "Error rates have been normal for 20 minutes. Pool limits are raised on every cluster and saturation now pages on call." },
    { id: "m", status: "Monitoring", time: "09:35", body: "A fix is deployed and errors are falling. We are watching the us-east-1 cluster." },
    { id: "d", status: "Identified", time: "09:21", body: "A connection pool limit on the primary database rejected new requests during a traffic peak." },
    { id: "i", status: "Investigating", time: "09:12", body: "Some API requests in us-east-1 return 503 errors." },
  ] },
  { id: "dashboard-slow", title: "Dashboard charts loading slowly", services: ["dashboard"], severity: "degraded", day: 70, start: "14:05", minutes: 72, lead: PEOPLE.marcus, updates: [
    { id: "r", status: "Resolved", time: "15:17", body: "Chart queries are back to their usual speed after the reporting index finished rebuilding." },
    { id: "d", status: "Identified", time: "14:40", body: "A reporting index was rebuilt during business hours, which slowed chart queries." },
    { id: "i", status: "Investigating", time: "14:05", body: "Analytics charts take up to 20 seconds to load." },
  ] },
  { id: "webhook-retries", title: "Webhook retries paused", services: ["webhooks"], severity: "degraded", day: 57, start: "03:40", minutes: 38, lead: PEOPLE.sofia, updates: [
    { id: "r", status: "Resolved", time: "04:18", body: "Every queued retry has been delivered. No events were lost." },
    { id: "d", status: "Identified", time: "03:52", body: "A stuck worker stopped the retry queue. Retries resume after a restart." },
    { id: "i", status: "Investigating", time: "03:40", body: "Failed deliveries are not being retried." },
  ] },
  { id: "saml-failures", title: "SAML sign-in failures", services: ["auth"], severity: "outage", day: 42, start: "11:26", minutes: 17, lead: PEOPLE.jasmine, updates: [
    { id: "r", status: "Resolved", time: "11:43", body: "Sign-in works again for every identity provider after we rolled back a certificate change." },
    { id: "i", status: "Investigating", time: "11:26", body: "People who sign in with SAML see an invalid signature error." },
  ] },
  { id: "api-latency", title: "Increased API and webhook latency", services: ["api", "webhooks"], severity: "degraded", day: 14, start: "18:02", minutes: 46, lead: PEOPLE.emma, updates: [
    { id: "r", status: "Resolved", time: "18:48", body: "Latency is back within target. The tenant now has its own cache partition." },
    { id: "d", status: "Identified", time: "18:15", body: "One tenant saturated the shared cache in eu-west-1." },
    { id: "i", status: "Investigating", time: "18:02", body: "API responses and webhook deliveries are slower than usual." },
  ] },
];

/** The simulated incident grows an update when it resolves instead of being replaced. */
export function simulatedIncident(phase: Phase): Incident | null {
  if (phase === "operational") return null;
  const updates: Update[] = [{ id: "i", status: "Investigating", time: "14:32", body: "Deliveries to endpoints in eu-west-1 arrive up to 6 minutes late. No events have been dropped." }];
  if (phase === "recovered") updates.unshift({ id: "r", status: "Resolved", time: "14:51", body: "The delivery queue was scaled out and the backlog has drained. Late events arrived in order." });
  return { id: "sim-webhooks", title: "Delayed webhook deliveries", services: ["webhooks"], severity: "degraded", day: TODAY, start: "13:58", minutes: phase === "recovered" ? 53 : 34, lead: PEOPLE.emma, updates, ongoing: phase === "degraded" };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const FIRST_DAY = Date.UTC(2026, 5, 25);
const dateOf = (day: number) => new Date(FIRST_DAY + day * 86_400_000);
export const shortDate = (day: number) => { const date = dateOf(day); return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`; };
export const longDate = (day: number) => `${WEEKDAYS[dateOf(day).getUTCDay()]}, ${shortDate(day)}`;

const RANK: Record<DayStatus, number> = { operational: 0, degraded: 1, outage: 2 };
export function daysFor(id: ServiceId, incidents: Incident[]): Day[] {
  const days: Day[] = Array.from({ length: DAYS }, () => ({ status: "operational", minutes: 0, incidents: [] }));
  for (const incident of incidents) {
    if (!incident.services.includes(id)) continue;
    const day = days[incident.day];
    day.minutes += incident.minutes;
    day.incidents.push(incident);
    if (RANK[incident.severity] > RANK[day.status]) day.status = incident.severity;
  }
  return days;
}
/** Incident minutes count as downtime. Rounded to hundredths of a percent. */
export const uptimeOf = (days: Day[]) => Math.round((1 - days.reduce((total, day) => total + day.minutes, 0) / (DAYS * 1440)) * 1e4) / 100;
export const dayUptime = (day: Day) => Math.round((1 - day.minutes / 1440) * 1e4) / 100;

/** Point i is a 30 minute bucket; point 47 is 14:30 UTC today. */
export const timeAt = (index: number) => { const minutes = (900 + index * 30) % 1440; return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`; };
export const stampAt = (index: number) => `${index < 18 ? "Sep 21" : "Sep 22"}, ${timeAt(index)} UTC`;
export const X_TICKS = [6, 18, 30, 42];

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

/** Latency follows daily traffic, peaking around 15:00 UTC, with a little drift and the odd slow tail. */
function baseSeries(service: Service, seed: number): Series {
  const rand = seeded(seed);
  const p50: number[] = [], p95: number[] = [];
  let drift = 0;
  for (let index = 0; index < POINTS; index++) {
    const hour = (15 + index / 2) % 24;
    const load = Math.sin((hour - 9) / 24 * Math.PI * 2);
    drift = drift * .6 + (rand() - .5) * .1;
    const median = service.base * (1 + .14 * load + drift);
    const tail = median * (service.spread + .3 * Math.max(0, load) + (rand() - .5) * .4 + (rand() > .92 ? .6 : 0));
    p50.push(Math.round(median));
    p95.push(Math.round(tail));
  }
  return { p50, p95 };
}

const BASE = Object.fromEntries(SERVICES.map((service, index) => [service.id, baseSeries(service, 20260922 + index * 7919)])) as Record<ServiceId, Series>;
/** The simulated incident starts at 13:58, so the 14:00 and 14:30 buckets carry the slowdown. */
const SPIKED: Series = (() => {
  const p50 = [...BASE.webhooks.p50], p95 = [...BASE.webhooks.p95];
  for (const [index, median, tail] of [[46, 2.7, 4], [47, 3.4, 5.1]]) { p50[index] = Math.round(p50[index] * median); p95[index] = Math.round(p95[index] * tail); }
  return { p50, p95 };
})();
export const seriesFor = (id: ServiceId, phase: Phase) => id === "webhooks" && phase !== "operational" ? SPIKED : BASE[id];

/** Up to five intervals on round steps, so gridlines always land on readable values. */
export function niceScale(max: number) {
  const step = [50, 100, 200, 250, 500, 1000, 2000].find(candidate => max / candidate <= 5) ?? 2000;
  const top = Math.ceil(max / step) * step;
  return { top, ticks: Array.from({ length: top / step + 1 }, (_, index) => index * step) };
}

export const CHART = { height: 216, top: 12, right: 36, bottom: 30, left: 44 };
export const PLOT_H = CHART.height - CHART.top - CHART.bottom;
export const plotX = (index: number, width: number) => CHART.left + index * Math.max(40, width - CHART.left - CHART.right) / (POINTS - 1);
export const plotY = (value: number, top: number) => CHART.top + (1 - value / Math.max(1, top)) * PLOT_H;
export const mix = (from: number[], to: number[], t: number) => to.map((value, index) => from[index] + (value - from[index]) * t);

const fixed = (value: number) => Math.round(value * 100) / 100;
/** Monotone cubic tangents (the same rule as d3's monotoneX), so the curve never overshoots a sample. */
function slopes(ys: number[], step: number) {
  const n = ys.length, secant = ys.slice(1).map((value, index) => (value - ys[index]) / step), m = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i++) {
    const a = secant[i - 1], b = secant[i];
    m[i] = (Math.sign(a) + Math.sign(b)) * Math.min(Math.abs(a), Math.abs(b), .25 * Math.abs(a + b));
  }
  m[0] = (3 * secant[0] - m[1]) / 2;
  m[n - 1] = (3 * secant[n - 2] - m[n - 2]) / 2;
  return m;
}
function curve(ys: number[], m: number[], step: number, reverse: boolean, lead: "M" | "L") {
  const n = ys.length, h = step / 3, dir = reverse ? -1 : 1, x = (i: number) => CHART.left + i * step;
  const at = (k: number) => reverse ? n - 1 - k : k;
  let d = `${lead}${fixed(x(at(0)))} ${fixed(ys[at(0)])}`;
  for (let k = 1; k < n; k++) {
    const a = at(k - 1), b = at(k);
    d += `C${fixed(x(a) + dir * h)} ${fixed(ys[a] + dir * m[a] * h)} ${fixed(x(b) - dir * h)} ${fixed(ys[b] - dir * m[b] * h)} ${fixed(x(b))} ${fixed(ys[b])}`;
  }
  return d;
}

export type Geometry = { p50: string; p95: string; band: string; hoverX: number; dot50: number; dot95: number; label50: number; label95: number; targetY: number };
/** Every path, dot and label for one frame. `values` holds p50 then p95; `hover` is -1 when nothing is inspected. */
export function geometry(values: number[], top: number, width: number, hover: number, target: number): Geometry {
  const step = Math.max(40, width - CHART.left - CHART.right) / (POINTS - 1);
  const p50 = values.slice(0, POINTS).map(value => plotY(value, top)), p95 = values.slice(POINTS).map(value => plotY(value, top));
  const m50 = slopes(p50, step), m95 = slopes(p95, step);
  const line95 = curve(p95, m95, step, false, "M");
  const i = Math.max(0, Math.min(POINTS - 1, Math.round(hover)));
  // End labels keep 14px apart so p50 and p95 never collide when the lines converge.
  let label95 = p95[POINTS - 1], label50 = p50[POINTS - 1];
  if (label50 - label95 < 14) { const mid = (label50 + label95) / 2; label95 = mid - 7; label50 = mid + 7; }
  const floor = CHART.top + PLOT_H;
  if (label50 > floor - 2) { label95 -= label50 - floor + 2; label50 = floor - 2; }
  return {
    p50: curve(p50, m50, step, false, "M"), p95: line95, band: `${line95}${curve(p50, m50, step, true, "L")}Z`,
    hoverX: Math.round(CHART.left + i * step) + .5, dot50: p50[i], dot95: p95[i], label50, label95,
    targetY: Math.round(plotY(target, top)) + .5,
  };
}
