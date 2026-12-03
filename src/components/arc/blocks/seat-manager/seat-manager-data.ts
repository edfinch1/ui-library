/** Types, sample data and the proration math for the seat manager. */

export interface SeatMember {
  id: string;
  name: string;
  /** Portrait URL. Initials show when it is missing. */
  avatar?: string;
}

export interface SeatInvite {
  id: string;
  email: string;
  /** Who sent the invite, shown as "Invited by {invitedBy}". */
  invitedBy?: string;
  /** Short muted note after the inviter, such as "2 days ago" or "expires Oct 29". */
  note?: string;
}

export interface SeatPlan {
  /** Shown in the plan badge, such as "Pro". */
  name: string;
  /** Price of one seat for one billing interval, in major units (16 means $16.00). */
  pricePerSeat: number;
  /** Billing interval. Defaults to "month". */
  interval?: "month" | "year";
  /** ISO 4217 currency code. Defaults to "USD". */
  currency?: string;
  /** Most seats the plan allows. The plus button stops here and explains why. */
  maxSeats?: number;
}

export interface SeatPeriod {
  /** Start of the current billing period. */
  start: Date | string;
  /** End of the period, when the next invoice is issued. */
  end: Date | string;
}

export interface SeatPaymentMethod {
  /** Card brand or method name, such as "Visa". */
  brand: string;
  last4: string;
}

/** What a seat change costs, computed live as the stepper moves. */
export interface SeatQuote {
  /** Seats paid for today. */
  current: number;
  /** Seats after the change. */
  target: number;
  /** target - current. */
  delta: number;
  /** Prorated amount charged now for added seats. 0 for removals, which apply at renewal. */
  dueToday: number;
  /** Recurring total per interval from the next renewal. */
  nextTotal: number;
  /** Days left in the period, and its length, used for proration. */
  daysLeft: number;
  periodDays: number;
  /** When the next total starts. */
  renewsOn: Date;
}

const DAY = 86_400_000;
const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d));

export const toDate = (value: Date | string) => (value instanceof Date ? value : new Date(value));

export function buildQuote(current: number, target: number, plan: SeatPlan, period: SeatPeriod, now: Date): SeatQuote {
  const start = toDate(period.start), end = toDate(period.end);
  const periodDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / DAY));
  const daysLeft = Math.min(periodDays, Math.max(0, Math.ceil((end.getTime() - now.getTime()) / DAY)));
  const delta = target - current;
  const dueToday = delta > 0 ? Math.round(delta * plan.pricePerSeat * (daysLeft / periodDays) * 100) / 100 : 0;
  return { current, target, delta, dueToday, nextTotal: Math.round(target * plan.pricePerSeat * 100) / 100, daysLeft, periodDays, renewsOn: end };
}

export const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); }, { once: true });
});

export const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

/* Sample workspace: Halcyon on Pro, monthly, period Oct 18 to Nov 18 2026, viewed on Oct 27.
   12 seats bought, 10 members and 2 pending invites, so the seat limit is reached. +3 seats is 3 x $16 x 22/31 = $34.06 today. */
export const DEFAULT_PLAN: SeatPlan = { name: "Pro", pricePerSeat: 16, interval: "month", currency: "USD", maxSeats: 25 };
export const DEFAULT_PERIOD: SeatPeriod = { start: utc(2026, 10, 18), end: utc(2026, 11, 18) };
export const DEFAULT_NOW = utc(2026, 10, 27);
export const DEFAULT_PURCHASED = 12;
export const DEFAULT_WORKSPACE = "Halcyon";
export const DEFAULT_PAYMENT: SeatPaymentMethod = { brand: "Visa", last4: "4242" };
export const DEFAULT_RECEIPT_EMAIL = "billing@halcyon.so";

export const DEFAULT_MEMBERS: SeatMember[] = [
  { id: "emma-collins", name: "Emma Collins", avatar: "/media/people/emma-collins.svg" },
  { id: "nathan-cole", name: "Nathan Cole", avatar: "/media/people/nathan-cole.svg" },
  { id: "jasmine-brooks", name: "Jasmine Brooks", avatar: "/media/people/jasmine-brooks.svg" },
  { id: "daniel-kim", name: "Daniel Kim", avatar: "/media/people/daniel-kim.svg" },
  { id: "olivia-bennett", name: "Olivia Bennett", avatar: "/media/people/olivia-bennett.svg" },
  { id: "marcus-johnson", name: "Marcus Johnson", avatar: "/media/people/marcus-johnson.svg" },
  { id: "chloe-nguyen", name: "Chloe Nguyen", avatar: "/media/people/chloe-nguyen.svg" },
  { id: "sofia-ramirez", name: "Sofia Ramirez", avatar: "/media/people/sofia-ramirez.svg" },
  { id: "mateo-alvarez", name: "Mateo Alvarez", avatar: "/media/people/mateo-alvarez.svg" },
  { id: "hannah-walsh", name: "Hannah Walsh", avatar: "/media/people/hannah-walsh.svg" },
];

export const DEFAULT_INVITES: SeatInvite[] = [
  { id: "inv-kai", email: "kai.tanaka@halcyon.so", invitedBy: "Emma Collins", note: "2 days ago" },
  { id: "inv-priya", email: "priya.raman@halcyon.so", invitedBy: "Nathan Cole", note: "expires Oct 29" },
];
