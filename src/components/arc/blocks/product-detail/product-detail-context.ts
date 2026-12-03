import type { DetailActivity, DetailImage, DetailInsights, DetailLocation, DetailProduct } from "./product-detail-data";
import type { DetailDraft, DetailStock, DetailVariant, DetailView } from "./product-detail-model";

/** Everything the views read and change, passed down as one object so each view stays a plain function of it. */
export interface DetailCtx {
  product: DetailProduct;
  insights: DetailInsights;
  locations: DetailLocation[];
  draft: DetailDraft;
  stock: DetailStock;
  keys: string[];
  money: Intl.NumberFormat;
  symbol: string;
  locale: string;
  reduce: boolean;
  /** Average selling price across variants, for revenue estimates. */
  averagePrice: number;
  selected: string;
  /** Selects a variant. `open` also opens the details sheet on narrow frames. */
  select: (key: string, options?: { open?: boolean }) => void;
  patchDraft: (change: Partial<DetailDraft>) => void;
  patchVariant: (key: string, change: Partial<DetailVariant>) => void;
  /** Sets units on hand at one location. Inventory changes apply right away and are logged. */
  setUnits: (key: string, location: string, value: number) => void;
  onHand: (key: string) => number;
  committed: (key: string) => number;
  available: (key: string) => number;
  variantName: (key: string) => string;
  /** The first photo of a variant's finish, in the editor's order. */
  variantImage: (key: string) => DetailImage | undefined;
  activity: DetailActivity[];
  transferReceived: boolean;
  receiveTransfer: () => void;
  showCost: boolean;
  notify: (text: string) => void;
  setView: (view: DetailView) => void;
}
