import type {
  ProductTypes,
  RemoteQueryFunction,
  SearchTypes,
} from "@medusajs/framework/types";

// The fields `relatedProductIds` reads per entity: `product_id` of a variant or
// an option (a column the option DTO doesn't declare), an option value's
// option, the products of a tag or a category. Relations can come back null.
type ProductIdRow = { product_id?: string | null };

type ProductOptionValueRow = { option?: ProductIdRow | null };

type ProductsRow = {
  products?: (Pick<ProductTypes.ProductDTO, "id"> | null)[] | null;
};

const productsOf = (row: ProductsRow) =>
  (row.products ?? []).map((product) => product?.id);

const RESOLVE_BATCH_SIZE = 200;

// Core emits either a single `{ id }` or a batch of them; some projects emit one
// `{ id: [...] }` for several products.
function payloadIds(data: unknown): string[] {
  return (Array.isArray(data) ? data : [data])
    .flatMap(
      (entry) => (entry as { id?: string | string[] } | undefined)?.id ?? [],
    )
    .filter((id): id is string => Boolean(id));
}

/**
 * The products behind rows of another entity, read through `query.graph`.
 * Deleted rows are soft-deleted, so they're still readable with `withDeleted`,
 * which is how a deleted variant or category still leads back to its products.
 */
async function relatedProductIds<Row extends object>(
  query: RemoteQueryFunction,
  entity: string,
  fields: string[],
  ids: string[],
  pick: (row: Row) => (string | null | undefined)[],
  withDeleted: boolean,
): Promise<string[]> {
  const { data } = await query.graph({
    entity,
    fields,
    filters: { id: ids },
    withDeleted,
  });

  // A row whose product was deleted with it can come back as null; the
  // product's own `product.deleted` removes its document.
  return (data as (Row | null)[])
    .filter((row): row is Row => Boolean(row))
    .flatMap(pick)
    .filter((id): id is string => Boolean(id));
}

/**
 * Deleting a sales channel removes its product links, so the products can no
 * longer be found through `query.graph`. The index still holds the channel on
 * each document, which is what's searched here.
 */
async function productIdsInSalesChannels(
  query: RemoteQueryFunction,
  salesChannelIds: string[],
  indexName: string,
): Promise<string[]> {
  const ids: string[] = [];
  let skip = 0;

  while (true) {
    const { search_result: result } = await query.search({
      entity: indexName,
      fields: ["id"],
      filters: { sales_channel_ids: salesChannelIds },
      pagination: { skip, take: RESOLVE_BATCH_SIZE },
    });

    ids.push(...result.hits.map((hit) => hit.id));

    if (result.hits.length < RESOLVE_BATCH_SIZE) {
      return ids;
    }

    skip += RESOLVE_BATCH_SIZE;
  }
}

/**
 * The products an event affects. A product event carries them directly; an
 * event about a variant, option, tag, category or sales channel is mapped to
 * the products behind it. `indexName` is the product index, read to find the
 * products of a deleted sales channel.
 */
export async function resolveProductIds(
  event: { name: string; data: unknown },
  { container: { query } }: SearchTypes.SearchIngestionContext,
  indexName = "product",
): Promise<string[]> {
  const ids = payloadIds(event.data);

  if (!ids.length) {
    return [];
  }

  const [entity] = event.name.split(".");
  const deleted = event.name.endsWith(".deleted");

  switch (entity) {
    case "product":
      return ids;
    case "product-variant":
      return relatedProductIds(
        query,
        "product_variant",
        ["product_id"],
        ids,
        (row: ProductIdRow) => [row.product_id],
        deleted,
      );
    case "product-option":
      return relatedProductIds(
        query,
        "product_option",
        ["product_id"],
        ids,
        (row: ProductIdRow) => [row.product_id],
        deleted,
      );
    case "product-option-value":
      return relatedProductIds(
        query,
        "product_option_value",
        ["option.product_id"],
        ids,
        (row: ProductOptionValueRow) => [row.option?.product_id],
        deleted,
      );
    case "product-tag":
      return relatedProductIds(
        query,
        "product_tag",
        ["products.id"],
        ids,
        productsOf,
        deleted,
      );
    case "product-category":
      return relatedProductIds(
        query,
        "product_category",
        ["products.id"],
        ids,
        productsOf,
        deleted,
      );
    case "sales-channel":
      return productIdsInSalesChannels(query, ids, indexName);
    default:
      return [];
  }
}
