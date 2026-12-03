import type { ListingActivity, ListingChannel, ListingProduct, ListingStatus } from "./product-listing-data";

/** A product with every optional field filled in, so the screen never branches on missing data. */
export type Product = ListingProduct & {
  sku: string;
  category: string;
  status: ListingStatus;
  stock: Record<string, number>;
  sold30: number;
  sales14: number[];
  channels: ListingChannel[];
  updated: string;
  activity: ListingActivity[];
};

/** At or below this many units a product counts as low stock. */
export const LOW_STOCK = 10;

export function normalize(product: ListingProduct): Product {
  const stock = product.stock ?? Object.fromEntries(product.sizes.map(size => [size, product.inStock ? 12 : 0]));
  return {
    ...product,
    sku: product.sku ?? product.id.toUpperCase(),
    category: product.category ?? "Uncategorized",
    status: product.status ?? "active",
    stock,
    sold30: product.sold30 ?? 0,
    sales14: product.sales14 ?? Array.from({ length: 14 }, () => 0),
    channels: product.channels ?? ["online"],
    updated: product.updated ?? "Nov 12",
    activity: product.activity ?? [],
  };
}

export const stockTotal = (product: Product) => product.sizes.reduce((sum, size) => sum + (product.stock[size] ?? 0), 0);

export function stockState(product: Product): "out" | "low" | "ok" {
  const total = stockTotal(product);
  return total === 0 ? "out" : total <= LOW_STOCK ? "low" : "ok";
}
