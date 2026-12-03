export interface FooterMarqueeLink {
  label: string;
  href?: string;
  /** Opens in a new tab. */
  external?: boolean;
}

export interface FooterMarqueeColumn {
  title: string;
  links: FooterMarqueeLink[];
}

export const footerMarqueeColumns: FooterMarqueeColumn[] = [
  { title: "Product", links: [{ label: "Platform" }, { label: "Automations" }, { label: "Analytics" }, { label: "Pricing" }, { label: "Changelog" }] },
  { title: "Developers", links: [{ label: "Documentation" }, { label: "API reference" }, { label: "SDKs" }, { label: "Status" }] },
  { title: "Company", links: [{ label: "About" }, { label: "Customers" }, { label: "Careers" }, { label: "Press kit" }] },
  { title: "Social", links: [{ label: "X", external: true }, { label: "GitHub", external: true }, { label: "LinkedIn", external: true }, { label: "YouTube", external: true }] },
];

export const footerMarqueeLegal: FooterMarqueeLink[] = [{ label: "Privacy" }, { label: "Terms" }, { label: "Cookies" }];
