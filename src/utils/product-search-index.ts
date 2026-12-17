import type { SearchTypes } from "@medusajs/framework/types";
import {
  graphConsume,
  graphSeed,
  MedusaError,
  search,
  SearchFieldsSchema,
} from "@medusajs/framework/utils";
import { PRODUCT_SEARCH_EVENTS } from "./events";
import {
  PRODUCT_SEARCH_GRAPH_FIELDS,
  ProductSearchFields,
  ProductSearchRow,
  productSearchFields,
  toProductDocument,
} from "./product-document";
import {
  loadPricing,
  mergePricingRows,
  PriceFields,
  priceFields,
  toProductPricing,
} from "./pricing";
import { resolveProductIds } from "./resolve-product-ids";
import type { TaxContext } from "./tax";

export type ProductSearchIndexOptions<
  Currency extends string,
  Extra extends SearchTypes.SearchSchema,
  Row extends ProductSearchRow = ProductSearchRow,
> = {
  /**
   * The currencies to index prices in, lowercase (`["eur", "usd"]`). Each gets
   * `min_price_`, `max_price_`, `original_price_` and `on_sale_` fields.
   */
  currencies: readonly Currency[];
  /**
   * The index name, which `query.search({ entity })` and `/store/search`
   * resolve. The plugin opens `product` on `/store/search`; open any other
   * name with `configureStoreSearch` yourself.
   *
   * @default "product"
   */
  name?: string;
  /** More fields, built with `search` from `@medusajs/framework/utils`. */
  fields?: Extra;
  /** More `query.graph` fields to read, for the extra fields. */
  graph_fields?: string[];
  /**
   * Builds the extra fields' values from the product row, which also holds
   * `graph_fields`: type the parameter with them
   * (`ProductSearchRow & { brand?: { name?: string | null } | null }`).
   * Returned keys overwrite base fields of the same name.
   */
  to_document?: (product: Row) => SearchTypes.InferSearchObjectValue<Extra>;
  /**
   * The products whose variants price a document: its own by default. A
   * product standing for a group (a configurable product) can return every
   * member, so its min/max price and on-sale flag cover the whole group.
   */
  pricing_ids?: (product: Row) => string[];
  /**
   * Index prices with tax, as charged at this address (`{ country_code: "es" }`),
   * when prices are stored without it but the store shows them with it. Uses
   * the store's tax regions and rules (product, product type, default rate).
   */
  tax_context?: TaxContext;
  /** More events that re-index products. Their payload `id` is read as product ids unless `resolve_ids` maps it. */
  events?: string[];
  /**
   * Maps an event to the products it affects. Return `undefined` to fall back
   * to the plugin's mapping (products, variants, options, tags, categories,
   * sales channels).
   */
  resolve_ids?: (
    event: { name: string; data: unknown },
    context: SearchTypes.SearchIngestionContext,
  ) => Promise<string[] | undefined> | string[] | undefined;
  /**
   * The index settings.
   *
   * @default { typo_tolerance: { enabled: true } }
   */
  settings?: SearchTypes.SearchIndexSettings;
};

type ProductSearchSchema<
  Currency extends string,
  Extra extends SearchTypes.SearchSchema,
> = ProductSearchFields & PriceFields<Currency> & Extra;

/**
 * A product search index definition, to pass to `defineSearchIndex` in a file
 * under the project's `src/search/`.
 *
 * @example
 * // src/search/product.ts
 * import { defineSearchIndex } from "@medusajs/framework/utils"
 * import { createProductSearchIndex } from "@topo-js/medusa-plugin-product-search/utils"
 *
 * export default defineSearchIndex(
 *   createProductSearchIndex({ currencies: ["eur"] })
 * )
 */
export function createProductSearchIndex<
  Currency extends string,
  Extra extends SearchTypes.SearchSchema = Record<never, never>,
  Row extends ProductSearchRow = ProductSearchRow,
>(
  options: ProductSearchIndexOptions<Currency, Extra, Row>,
): SearchTypes.SearchIndexDefinitionInput<
  SearchFieldsSchema<ProductSearchSchema<Currency, Extra>>
> {
  const { currencies } = options;
  const name = options.name ?? "product";

  if (!currencies.length) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "createProductSearchIndex needs at least one currency in `currencies`",
    );
  }

  const fields = search.define({
    ...productSearchFields,
    ...priceFields(currencies),
    ...(options.fields ?? {}),
  } as ProductSearchSchema<Currency, Extra>);

  type Document = SearchTypes.InferSearchDocumentType<typeof fields>;

  const source = {
    fields: [
      ...new Set([
        ...PRODUCT_SEARCH_GRAPH_FIELDS,
        ...(options.graph_fields ?? []),
      ]),
    ],
    transform: async (
      rows: Row[],
      context: SearchTypes.SearchIngestionContext,
    ): Promise<Document[]> => {
      const pricingIds = new Map(
        rows.map((row) => [row.id, options.pricing_ids?.(row) ?? [row.id]]),
      );

      const pricing = await loadPricing(
        currencies,
        [...new Set([...pricingIds.values()].flat())],
        context,
        options.tax_context,
      );

      return rows.map(
        (row) =>
          ({
            ...toProductDocument(row),
            ...toProductPricing(
              currencies,
              mergePricingRows(
                currencies,
                pricingIds.get(row.id)!.map((id) => pricing.get(id)),
              ),
            ),
            ...(options.to_document?.(row) ?? {}),
          }) as Document,
      );
    },
  };

  return {
    name,
    entity: "product",
    primary_key: "id",
    fields,
    settings: options.settings ?? { typo_tolerance: { enabled: true } },
    events: [...new Set([...PRODUCT_SEARCH_EVENTS, ...(options.events ?? [])])],
    consume: graphConsume<typeof fields, Row>({
      ...source,
      resolve_ids: async (event, context) =>
        (await options.resolve_ids?.(event, context)) ??
        resolveProductIds(event, context, name),
      is_delete: (event) => event.name === "product.deleted",
    }),
    seed: graphSeed<typeof fields, Row>(source),
  };
}
