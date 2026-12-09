import type { SearchTypes } from "@medusajs/framework/types";
import { search } from "@medusajs/framework/utils";
import { ProductOptionRow, toOptionValues } from "./option-values";

/** What `query.graph` reads for every product document. */
export const PRODUCT_SEARCH_GRAPH_FIELDS = [
  "id",
  "title",
  "subtitle",
  "description",
  "handle",
  "thumbnail",
  "status",
  "created_at",
  "collection_id",
  "type_id",
  "sales_channels.id",
  "categories.id",
  "categories.name",
  "categories.handle",
  "categories.parent_category_id",
  "variants.id",
  "variants.sku",
  "tags.value",
  "options.title",
  "options.values.value",
];

/** A product as `query.graph` returns `PRODUCT_SEARCH_GRAPH_FIELDS`. */
export type ProductSearchRow = {
  id: string;
  title?: string | null;
  subtitle?: string | null;
  description?: string | null;
  handle?: string | null;
  thumbnail?: string | null;
  status?: string | null;
  created_at?: string | Date | null;
  collection_id?: string | null;
  type_id?: string | null;
  sales_channels?: ({ id?: string | null } | null)[] | null;
  categories?:
    | ({
        id?: string | null;
        name?: string | null;
        handle?: string | null;
        parent_category_id?: string | null;
      } | null)[]
    | null;
  variants?: ({ id?: string | null; sku?: string | null } | null)[] | null;
  tags?: ({ value?: string | null } | null)[] | null;
  options?: ProductOptionRow[] | null;
};

type Keyword = ReturnType<typeof search.keyword>;

type KeywordArray = Keyword & SearchTypes.SearchArrayMarker;

type Text = ReturnType<typeof search.text>;

type DateField = ReturnType<typeof search.date>;

export type ProductSearchFields = {
  id: Keyword;
  status: Keyword;
  sales_channel_ids: KeywordArray;
  title: Text;
  subtitle: Text;
  description: Text;
  handle: Keyword;
  thumbnail: Keyword;
  created_at: DateField;
  collection_id: Keyword;
  type_id: Keyword;
  category_names: KeywordArray;
  category_ids: KeywordArray;
  category_handles: KeywordArray;
  skus: KeywordArray;
  variant_id: Keyword;
  tags: KeywordArray;
  option_values: KeywordArray;
};

/** The index's base fields, without prices. */
export const productSearchFields: ProductSearchFields = {
  id: search.keyword().filterable().retrievable(),
  // `/store/search` narrows a product index to published products and the
  // request's sales channel through these two; never returned to hits.
  status: search.keyword().filterable().retrievable(false),
  sales_channel_ids: search.keyword().array().filterable().retrievable(false),
  title: search.text().searchable({ weight: 3 }).sortable().retrievable(),
  subtitle: search.text().searchable({ weight: 2 }).retrievable(),
  description: search.text().searchable({ weight: 1 }),
  handle: search.keyword().retrievable(),
  thumbnail: search.keyword().retrievable(),
  created_at: search.date().sortable().retrievable(),
  collection_id: search.keyword().filterable().facetable().retrievable(),
  type_id: search.keyword().filterable().facetable().retrievable(),
  category_names: search
    .keyword()
    .array()
    .searchable({ weight: 1 })
    .filterable()
    .facetable()
    .retrievable(),
  // Own categories plus their parents, so filtering by a parent category
  // matches products filed under its subcategories.
  category_ids: search.keyword().array().filterable().facetable().retrievable(),
  category_handles: search.keyword().array().filterable().retrievable(),
  skus: search.keyword().array().searchable({ weight: 3 }).retrievable(),
  // Set only for single-variant products: lets listings add to cart directly.
  variant_id: search.keyword().retrievable(),
  tags: search.keyword().array().filterable().facetable().retrievable(),
  // "<option title>:<value>" entries, see `toOptionValues`.
  option_values: search
    .keyword()
    .array()
    .searchable({ weight: 2 })
    .filterable()
    .facetable()
    .retrievable(),
};

const present = <T>(value: T | null | undefined): value is T =>
  value !== null && value !== undefined && value !== "";

/** A product row's base document, without prices. */
export function toProductDocument(product: ProductSearchRow) {
  const categories = (product.categories ?? []).filter(present);

  const variants = (product.variants ?? []).filter(
    (variant): variant is NonNullable<typeof variant> => Boolean(variant?.id),
  );

  return {
    id: product.id,
    status: product.status ?? null,
    sales_channel_ids: (product.sales_channels ?? [])
      .map((salesChannel) => salesChannel?.id?.trim())
      .filter(present),
    title: product.title ?? null,
    subtitle: product.subtitle ?? null,
    description: product.description ?? null,
    handle: product.handle ?? null,
    thumbnail: product.thumbnail ?? null,
    created_at: product.created_at ?? null,
    collection_id: product.collection_id ?? null,
    type_id: product.type_id ?? null,
    category_names: categories
      .map((category) => category.name?.trim())
      .filter(present),
    category_ids: [
      ...new Set(
        categories
          .flatMap((category) => [category.id, category.parent_category_id])
          .filter(present),
      ),
    ],
    category_handles: categories
      .map((category) => category.handle)
      .filter(present),
    skus: variants.map((variant) => variant.sku?.trim()).filter(present),
    variant_id: variants.length === 1 ? variants[0].id! : null,
    tags: (product.tags ?? []).map((tag) => tag?.value?.trim()).filter(present),
    option_values: toOptionValues(product.options),
  };
}
