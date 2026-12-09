import { toProductDocument } from "../product-document";

describe("toProductDocument", () => {
  it("builds the base document", () => {
    expect(
      toProductDocument({
        id: "prod_1",
        title: "Shirt",
        subtitle: null,
        description: "Cotton",
        handle: "shirt",
        thumbnail: "https://cdn/shirt.png",
        status: "published",
        created_at: "2026-12-01T00:00:00.000Z",
        collection_id: "pcol_1",
        type_id: null,
        sales_channels: [{ id: "sc_1" }, null, { id: " " }],
        categories: [
          {
            id: "pcat_child",
            name: " Shirts ",
            handle: "shirts",
            parent_category_id: "pcat_parent",
          },
          {
            id: "pcat_parent",
            name: "Clothes",
            handle: "clothes",
            parent_category_id: null,
          },
          null,
        ],
        variants: [{ id: "variant_1", sku: " SKU-1 " }],
        tags: [{ value: "new" }, { value: "" }],
        options: [{ title: "Size", values: [{ value: "M" }] }],
      }),
    ).toEqual({
      id: "prod_1",
      status: "published",
      sales_channel_ids: ["sc_1"],
      title: "Shirt",
      subtitle: null,
      description: "Cotton",
      handle: "shirt",
      thumbnail: "https://cdn/shirt.png",
      created_at: "2026-12-01T00:00:00.000Z",
      collection_id: "pcol_1",
      type_id: null,
      category_names: ["Shirts", "Clothes"],
      category_ids: ["pcat_child", "pcat_parent"],
      category_handles: ["shirts", "clothes"],
      skus: ["SKU-1"],
      variant_id: "variant_1",
      tags: ["new"],
      option_values: ["Size:M"],
    });
  });

  it("sets variant_id only for single-variant products", () => {
    const document = toProductDocument({
      id: "prod_1",
      variants: [{ id: "variant_1", sku: null }, { id: "variant_2" }],
    });

    expect(document.variant_id).toBeNull();
    expect(document.skus).toEqual([]);
    expect(document.category_ids).toEqual([]);
  });
});
