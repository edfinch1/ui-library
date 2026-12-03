/** Sample catalog for the live checkout. Prices are in cents, per month. Replace with your billing provider's prices. */

export type PlanId = "starter" | "team" | "business";
export type Billing = "monthly" | "yearly";

export interface Plan { id: PlanId; name: string; seat: number; blurb: string }
export interface Addon { id: string; name: string; detail: string; monthly: number }
export interface Country { code: string; name: string; rate: number; taxLabel: string; postal: RegExp; postalHint: string }
export type CouponResult = { ok: true; code: string; percent: number } | { ok: false; message: string };

export const plans: Plan[] = [
  { id: "starter", name: "Starter", seat: 1200, blurb: "Core docs and boards" },
  { id: "team", name: "Team", seat: 2400, blurb: "Automations and guests" },
  { id: "business", name: "Business", seat: 4200, blurb: "Audit, SLAs, and admin" },
];

export const addons: Addon[] = [
  { id: "support", name: "Priority support", detail: "Four hour response", monthly: 4900 },
  { id: "sso", name: "SSO and SCIM", detail: "Okta, Entra ID, Google", monthly: 9900 },
  { id: "audit", name: "Extended audit log", detail: "Two year retention", monthly: 2900 },
];

export const countries: Country[] = [
  { code: "DE", name: "Germany", rate: 0.19, taxLabel: "VAT 19%", postal: /^\d{5}$/, postalHint: "Use five digits" },
  { code: "US", name: "United States", rate: 0, taxLabel: "Sales tax", postal: /^\d{5}(-\d{4})?$/, postalHint: "Use a five digit ZIP code" },
  { code: "GB", name: "United Kingdom", rate: 0.2, taxLabel: "VAT 20%", postal: /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/i, postalHint: "Use a UK postcode like SW1A 1AA" },
  { code: "CH", name: "Switzerland", rate: 0.081, taxLabel: "VAT 8.1%", postal: /^\d{4}$/, postalHint: "Use four digits" },
  { code: "CA", name: "Canada", rate: 0.13, taxLabel: "HST 13%", postal: /^[A-Z]\d[A-Z] ?\d[A-Z]\d$/i, postalHint: "Use a postal code like M5V 2T6" },
  { code: "AU", name: "Australia", rate: 0.1, taxLabel: "GST 10%", postal: /^\d{4}$/, postalHint: "Use four digits" },
];

/** Sample coupon rules. Check codes on your server in production. */
export function sampleCoupon(code: string): CouponResult {
  const key = code.trim().toUpperCase();
  if (key === "LAUNCH20") return { ok: true, code: key, percent: 20 };
  if (key === "TEAM10") return { ok: true, code: key, percent: 10 };
  if (key === "SUMMER25") return { ok: false, message: "SUMMER25 ended on August 31" };
  return { ok: false, message: `We could not find ${key || "that code"}` };
}

export const defaults = {
  email: "emma@northwind.studio",
  name: "Emma Collins",
  address: "Torstraße 109",
  city: "Berlin",
  postal: "10119",
  country: "DE",
};

export const testCard = { number: "4242 4242 4242 4242", expiry: "08/29", cvc: "314" };
