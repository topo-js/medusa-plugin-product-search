/**
 * Everything a product document is built from, so a change to any of it
 * re-indexes the products it touches. Only `product.deleted` removes documents:
 * a deleted variant, option, tag or category means the product has to be read
 * again.
 *
 * Price lists emit nothing a product index can use: install
 * `@topo-js/medusa-plugin-price-list-product-events`, which turns their changes
 * into `product.updated`.
 *
 * Core workflows that emit nothing, so the index misses them until the product
 * changes again: `linkProductsToSalesChannelWorkflow`,
 * `batchLinkProductsToCategoryWorkflow`, and `upsertVariantPricesWorkflow` when
 * called directly.
 */
export const PRODUCT_SEARCH_EVENTS = [
  "product.created",
  "product.updated",
  "product.deleted",
  "product-variant.created",
  "product-variant.updated",
  "product-variant.deleted",
  "product-option.created",
  "product-option.updated",
  "product-option.deleted",
  "product-option-value.updated",
  "product-option-value.deleted",
  "product-tag.updated",
  "product-tag.deleted",
  "product-category.updated",
  "product-category.deleted",
  "sales-channel.deleted",
];
