# @topo-js/medusa-plugin-product-search

Medusa 2 plugin with a ready-made **product search index** for Medusa's Search Module: free-text search, filters, facets and sorting on calculated prices per currency, categories (with their parents), options, SKUs, tags, collections and types, kept up to date by product events, and open on `POST /store/search`.

The index is not registered by installing the plugin. You declare it in your project with one call, so you choose the currencies and can add your own fields (a brand, a rating, a custom attribute) to the same index:

```ts
// src/search/product.ts
import { defineSearchIndex } from "@medusajs/framework/utils";
import { createProductSearchIndex } from "@topo-js/medusa-plugin-product-search/utils";

export default defineSearchIndex(
  createProductSearchIndex({ currencies: ["eur", "usd"] }),
);
```

Why a factory and not an index file in the plugin: Medusa loads `search/` from plugins too, but an index name can be defined only once (a second `product` fails at boot with _"Search index "product" is defined twice"_), definitions can't be merged, and a plugin's options never reach them. With the factory the index lives in your project, where Medusa expects it, and the plugin keeps the code.

## Install

Needs Medusa 2.23 or later with the Search Module (part of the default modules, Postgres provider).

```bash
npm install @topo-js/medusa-plugin-product-search
```

```ts
// medusa-config.ts
module.exports = defineConfig({
  // ...
  plugins: ["@topo-js/medusa-plugin-product-search"],
});
```

Then add `src/search/product.ts` as above and run `npx medusa db:migrate`, which creates the search index (`db:migrate:search`). The next boot seeds it with every product. The plugin has no tables of its own.

Recommended: [`@topo-js/medusa-plugin-price-list-product-events`](https://github.com/topo-js/medusa-plugin-price-list-product-events). Medusa emits no product event when a price list changes or when its dates start or end, so without it sale prices (`on_sale_*`, `min_price_*`) stay stale until the product changes again.

## The index

One document per product, including drafts and products in any sales channel: `/store/search` narrows the index to published products in the publishable key's sales channels through `status` and `sales_channel_ids`, which are never returned.

| Field                                | Type                                                                                                           | Search   | Filter | Facet | Sort | Returned |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------- | -------- | ------ | ----- | ---- | -------- |
| `id`                                 | keyword                                                                                                        |          | ✓      |       |      | ✓        |
| `status`, `sales_channel_ids`        | keyword                                                                                                        |          | ✓      |       |      |          |
| `title`                              | text                                                                                                           | weight 3 |        |       | ✓    | ✓        |
| `subtitle`                           | text                                                                                                           | weight 2 |        |       |      | ✓        |
| `description`                        | text                                                                                                           | weight 1 |        |       |      |          |
| `handle`, `thumbnail`                | keyword                                                                                                        |          |        |       |      | ✓        |
| `created_at`                         | date                                                                                                           |          |        |       | ✓    | ✓        |
| `collection_id`, `type_id`           | keyword                                                                                                        |          | ✓      | ✓     |      | ✓        |
| `category_names`                     | keyword[]                                                                                                      | weight 1 | ✓      | ✓     |      | ✓        |
| `category_ids`                       | keyword[] — own categories **and their parents**, so filtering by a parent finds products in its subcategories |          | ✓      | ✓     |      | ✓        |
| `category_handles`                   | keyword[]                                                                                                      |          | ✓      |       |      | ✓        |
| `skus`                               | keyword[]                                                                                                      | weight 3 |        |       |      | ✓        |
| `variant_id`                         | keyword — only for single-variant products, so a listing can add to cart directly                              |          |        |       |      | ✓        |
| `tags`                               | keyword[] (tag values)                                                                                         |          | ✓      | ✓     |      | ✓        |
| `option_values`                      | keyword[] — `"<option title>:<value>"`, e.g. `"Size:M"`; split on the first `:` to group the facet             | weight 2 | ✓      | ✓     |      | ✓        |
| `min_price_<cur>`, `max_price_<cur>` | float                                                                                                          |          | ✓      | stats | ✓    | ✓        |
| `original_price_<cur>`               | float                                                                                                          |          |        |       |      | ✓        |
| `on_sale_<cur>`                      | boolean                                                                                                        |          | ✓      | ✓     |      | ✓        |

Prices are the calculated prices for the currency (price lists included, no region or customer group context). `min_price` and `original_price` come from the cheapest variant, so the discount describes a real variant; `max_price` from the most expensive one; `on_sale` is `original > calculated` and is written as `false` too, so "not on sale" is a facet bucket. A product without a price in a currency has none of that currency's fields and drops out of its price filters and sorts. Adding a currency, or a field, changes the schema: run `npx medusa db:migrate` again and the next boot reseeds the index.

### What re-indexes a product

`product.*`, `product-variant.*`, `product-option.*`, `product-option-value.updated|deleted`, `product-tag.updated|deleted`, `product-category.updated|deleted` and `sales-channel.deleted` (exported as `PRODUCT_SEARCH_EVENTS`). Variant, option, tag and category events are mapped to their products through Query, reading soft-deleted rows for deletes; a deleted sales channel's products are found in the index itself.

Known gaps, from core workflows that emit nothing: `linkProductsToSalesChannelWorkflow`, `batchLinkProductsToCategoryWorkflow` and `upsertVariantPricesWorkflow` when called on its own. Those products are fixed by their next change, or by `searchModuleService.reindex({ index: "product" })`.

## Store API

The plugin opens the `product` index on `POST /store/search` with `configureStoreSearch`, so a storefront (or an InstantSearch client) can query it with a publishable key:

```ts
const { results } = await sdk.client.fetch("/store/search", {
  method: "POST",
  body: {
    entity: "product",
    fields: [
      "id",
      "title",
      "handle",
      "thumbnail",
      "min_price_eur",
      "on_sale_eur",
    ],
    filters: {
      q: "shirt",
      on_sale_eur: true,
      category_ids: { $contains: "pcat_123" },
    },
    pagination: { take: 24, order: { min_price_eur: "asc" } },
    search_options: { facets: ["category_ids", "option_values"] },
  },
});
// results[0].hits: [{ id, document: { id, title, ... } }], plus facets and metadata
```

Your project's own `configureStoreSearch` on `/store/search` runs after the plugin's and wins for the same index: pass `product: { filters: (req) => ({ ... }) }` to narrow it further, or `product: false` to close it. An index with another `name` is not opened by the plugin; open it yourself.

## Options

`createProductSearchIndex(options)`:

| Option         | Default                                 | What                                                                                                                                  |
| -------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `currencies`   | required                                | lowercase currency codes to index prices in, at least one                                                                             |
| `name`         | `"product"`                             | the index name (`query.search({ entity })`, `/store/search`)                                                                          |
| `fields`       |                                         | extra fields, built with `search` from `@medusajs/framework/utils`                                                                    |
| `graph_fields` |                                         | extra `query.graph` fields to read for them                                                                                           |
| `to_document`  |                                         | `(product: Row) => ({ ...extra values })`, from the row (which holds `graph_fields`; type it as `ProductSearchRow & { ...those fields }`); returned keys overwrite base fields of the same name |
| `events`       |                                         | more events that re-index products                                                                                                    |
| `resolve_ids`  |                                         | `(event, context) => product ids`; return `undefined` to fall back to the plugin's mapping                                            |
| `pricing_ids`  |                                         | `(product: Row) => product ids` whose variants price the document (default: its own), e.g. every product of a group shown as one |
| `tax_context`  |                                         | `{ country_code, province_code? }`: index prices with the tax charged at that address (product rule, product type rule, default rate), for stores that keep prices without tax but show them with it |
| `settings`     | `{ typo_tolerance: { enabled: true } }` | the index settings                                                                                                                    |

The plugin itself has no options.

## Extend

Add a field from a linked module, for example a brand, and re-index when a brand changes:

```ts
// src/search/product.ts
import { defineSearchIndex, search } from "@medusajs/framework/utils";
import {
  createProductSearchIndex,
  ProductSearchRow,
  resolveProductIds,
} from "@topo-js/medusa-plugin-product-search/utils";

export default defineSearchIndex(
  createProductSearchIndex({
    currencies: ["eur"],
    fields: {
      brand: search
        .keyword()
        .searchable({ weight: 2 })
        .filterable()
        .facetable()
        .retrievable(),
    },
    graph_fields: ["brand.name"],
    to_document: (product: ProductSearchRow & { brand?: { name?: string | null } | null }) => ({
      brand: product.brand?.name?.trim() || null,
    }),
    events: ["brand.updated"],
    resolve_ids: async (event, { container: { query } }) => {
      if (event.name !== "brand.updated") {
        return undefined;
      }
      const { data } = await query.graph({
        entity: "brand",
        fields: ["products.id"],
        filters: { id: (event.data as { id: string }).id },
      });
      return data.flatMap((brand) => brand.products.map((p) => p.id));
    },
  }),
);
```

The building blocks are exported too, for an index of your own: `productSearchFields`, `priceFields(currencies)`, `toProductDocument(row)`, `toProductPricing(currencies, rows)`, `loadPricing(currencies, ids, context)`, `toOptionValues(options)`, `resolveProductIds(event, context, indexName)`, `PRODUCT_SEARCH_GRAPH_FIELDS` and `PRODUCT_SEARCH_EVENTS`.

## Development

```bash
npm install
npm run build                       # medusa plugin:build, into .medusa/server
npm run lint
npm run typecheck
npm run test:unit
npm run test:integration:http       # needs Postgres and a build; CI runs it on every push
```

The HTTP integration tests boot a bare Medusa app (`integration-tests/app`) that loads the plugin from its build and declares the index in `src/search/product.ts`, create products through the admin API and search them on `/store/search`. Run `npm run build` first. They create their own database with `DB_HOST`, `DB_PORT`, `DB_USERNAME` and `DB_PASSWORD`.

To try it in a Medusa app while developing, run `npx medusa plugin:publish` here and `npx medusa plugin:add @topo-js/medusa-plugin-product-search` in the app, then `npm run dev` here to rebuild on change.

## Release

```bash
npm version minor        # or patch / major
git push --follow-tags   # the Release workflow publishes the tag to npm
```

The workflow publishes with npm [Trusted Publishing](https://docs.npmjs.com/trusted-publishers), no token: the package's settings on npmjs.com trust this repository and `release.yml`.

## License

MIT
