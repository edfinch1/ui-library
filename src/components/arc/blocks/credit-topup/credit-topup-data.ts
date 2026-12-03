import type { CardBrand } from "./credit-topup-marks";

export interface CreditUsageDay {
  /** ISO date, oldest first. */
  date: string;
  /** Credits used that day. */
  credits: number;
}

export interface CreditBonusTier {
  /** Smallest purchase, in credits, that earns this bonus. */
  min: number;
  /** Bonus credits as a percent of the purchase. */
  percent: number;
}

export interface CreditPricing {
  /** Price of one credit in `currency`. */
  unitPrice: number;
  /** ISO 4217 code, such as "USD" or "EUR". */
  currency: string;
  bonusTiers: CreditBonusTier[];
}

export interface CreditPaymentMethod {
  id: string;
  brand: CardBrand;
  last4: string;
  /** "MM/YYYY". */
  expires: string;
}

export interface CreditQuote {
  credits: number;
  bonus: number;
  /** credits + bonus. */
  total: number;
  /** What the buyer pays, in `currency`. */
  price: number;
  currency: string;
}

export const samplePricing: CreditPricing = {
  unitPrice: 0.01,
  currency: "USD",
  bonusTiers: [
    { min: 5000, percent: 10 },
    { min: 20000, percent: 15 },
  ],
};

export const samplePacks = [1000, 5000, 20000];

export const sampleRange = { min: 500, max: 30000, step: 500 };

export const sampleThresholds = [500, 1000, 2500];

/** Oct 14 to Oct 27, 2026. Today is partial. */
export const sampleUsage: CreditUsageDay[] = [356, 402, 388, 441, 297, 214, 198, 423, 468, 437, 489, 452, 471, 318].map((credits, index) => ({
  date: `2026-10-${String(14 + index).padStart(2, "0")}`,
  credits,
}));

export const samplePaymentMethods: CreditPaymentMethod[] = [
  { id: "card_visa_4242", brand: "visa", last4: "4242", expires: "08/2028" },
  { id: "card_mc_5454", brand: "mastercard", last4: "5454", expires: "03/2029" },
];

export function quoteCredits(credits: number, pricing: CreditPricing): CreditQuote {
  const tier = [...pricing.bonusTiers].sort((a, b) => b.min - a.min).find(item => credits >= item.min);
  const bonus = tier ? Math.round((credits * tier.percent) / 100) : 0;
  return { credits, bonus, total: credits + bonus, price: Math.round(credits * pricing.unitPrice * 100) / 100, currency: pricing.currency };
}
