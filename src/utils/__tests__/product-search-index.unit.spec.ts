import { search } from "@medusajs/framework/utils";
import { PRODUCT_SEARCH_EVENTS } from "../events";
import { ProductSearchRow } from "../product-document";
import { createProductSearchIndex } from "../product-search-index";

describe("createProductSearchIndex", () => {
  it("builds a product index with base and price fields", () => {
    const definition = createProductSearchIndex({ currencies: ["eur", "usd"] });
    const fields = definition.fields.toFields();

    expect(definition).toMatchObject({
      name: "product",
      entity: "product",
      primary_key: "id",
      settings: { typo_tolerance: { enabled: true } },
      events: PRODUCT_SEARCH_EVENTS,
    });
    expect(Object.keys(fields)).toEqual(
      expect.arrayContaining([
        "title",
        "category_ids",
        "option_values",
        "skus",
        "min_price_eur",
        "on_sale_usd",
      ]),
    );
    expect(fields.status.retrievable).toBe(false);
    expect(typeof definition.seed).toBe("function");
    expect(typeof definition.consume).toBe("function");
  });

  it("adds extra fields, events and a custom name", () => {
    const definition = createProductSearchIndex({
      currencies: ["eur"],
      name: "catalog",
      fields: { brand: search.keyword().filterable().facetable() },
      graph_fields: ["brand.name"],
      events: ["brand.updated", "product.updated"],
      to_document: (
        product: ProductSearchRow & { brand?: { name?: string | null } | null },
      ) => ({ brand: product.brand?.name ?? null }),
    });

    expect(definition.name).toBe("catalog");
    expect(definition.fields.toFields().brand).toMatchObject({
      filterable: true,
    });
    expect(definition.events).toEqual([
      ...PRODUCT_SEARCH_EVENTS,
      "brand.updated",
    ]);
  });

  it("needs at least one currency", () => {
    expect(() => createProductSearchIndex({ currencies: [] })).toThrow(
      "at least one currency",
    );
  });
});
