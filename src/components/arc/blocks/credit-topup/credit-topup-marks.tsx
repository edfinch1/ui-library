import { useId } from "react";

/**
 * Card brand marks for the payment row, from Simple Icons (CC0) with each brand's own colors.
 * The chip keeps a white face in both themes, the way card marks appear at every real checkout.
 */

export type CardBrand = "visa" | "mastercard";

const VISA = "M9.112 8.262L5.97 15.758H3.92L2.374 9.775c-.094-.368-.175-.503-.461-.658C1.447 8.864.677 8.627 0 8.479l.046-.217h3.3a.904.904 0 01.894.764l.817 4.338 2.018-5.102zm8.033 5.049c.008-1.979-2.736-2.088-2.717-2.972.006-.269.262-.555.822-.628a3.66 3.66 0 011.913.336l.34-1.59a5.207 5.207 0 00-1.814-.333c-1.917 0-3.266 1.02-3.278 2.479-.012 1.079.963 1.68 1.698 2.04.756.367 1.01.603 1.006.931-.005.504-.602.725-1.16.734-.975.015-1.54-.263-1.992-.473l-.351 1.642c.453.208 1.289.39 2.156.398 2.037 0 3.37-1.006 3.377-2.564m5.061 2.447H24l-1.565-7.496h-1.656a.883.883 0 00-.826.55l-2.909 6.946h2.036l.405-1.12h2.488zm-2.163-2.656l1.02-2.815.588 2.815zm-8.16-4.84l-1.603 7.496H8.34l1.605-7.496z";

export const cardBrandNames: Record<CardBrand, string> = { visa: "Visa", mastercard: "Mastercard" };

/** A 34 × 22 card chip with the brand mark on a white face. */
export function CardChip({ brand, className }: { brand: CardBrand; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <svg className={className} width={34} height={22} viewBox="0 0 34 22" role="img" aria-label={cardBrandNames[brand]}>
      <rect x=".5" y=".5" width="33" height="21" rx="4.5" fill="#fff" stroke="#d9d3ca" />
      {brand === "visa" ? (
        <svg x="5" y="3" width="24" height="16" viewBox="0 6 24 12"><path d={VISA} fill="#1a1f71" /></svg>
      ) : (
        <g>
          <defs><clipPath id={`${id}-l`}><circle cx={13.4} cy={11} r={5.8} /></clipPath></defs>
          <circle cx={13.4} cy={11} r={5.8} fill="#eb001b" />
          <circle cx={20.6} cy={11} r={5.8} fill="#f79e1b" />
          <circle cx={20.6} cy={11} r={5.8} fill="#ff5f00" clipPath={`url(#${id}-l)`} />
        </g>
      )}
    </svg>
  );
}
