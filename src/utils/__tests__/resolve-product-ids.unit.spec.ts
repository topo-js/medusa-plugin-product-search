import { resolveProductIds } from "../resolve-product-ids";

const contextWith = (query: Record<string, jest.Mock>) =>
  ({ container: { query } }) as any;

describe("resolveProductIds", () => {
  it("returns a product event's ids, single or batched", async () => {
    const context = contextWith({ graph: jest.fn() });

    await expect(
      resolveProductIds(
        { name: "product.updated", data: { id: "prod_1" } },
        context,
      ),
    ).resolves.toEqual(["prod_1"]);
    await expect(
      resolveProductIds(
        {
          name: "product.updated",
          data: [{ id: "prod_1" }, { id: ["prod_2", "prod_3"] }],
        },
        context,
      ),
    ).resolves.toEqual(["prod_1", "prod_2", "prod_3"]);
  });

  it("maps a variant to its product, reading deleted rows on delete", async () => {
    const graph = jest.fn(async () => ({ data: [{ product_id: "prod_1" }] }));

    await expect(
      resolveProductIds(
        { name: "product-variant.deleted", data: { id: "variant_1" } },
        contextWith({ graph }),
      ),
    ).resolves.toEqual(["prod_1"]);
    expect(graph).toHaveBeenCalledWith({
      entity: "product_variant",
      fields: ["product_id"],
      filters: { id: ["variant_1"] },
      withDeleted: true,
    });
  });

  it("skips rows that come back empty", async () => {
    const graph = jest.fn(async () => ({ data: [null] }));

    await expect(
      resolveProductIds(
        { name: "product-option.deleted", data: { id: "opt_1" } },
        contextWith({ graph }),
      ),
    ).resolves.toEqual([]);
  });

  it("maps a category to its products", async () => {
    const graph = jest.fn(async () => ({
      data: [{ products: [{ id: "prod_1" }, { id: "prod_2" }] }],
    }));

    await expect(
      resolveProductIds(
        { name: "product-category.updated", data: { id: "pcat_1" } },
        contextWith({ graph }),
      ),
    ).resolves.toEqual(["prod_1", "prod_2"]);
    expect(graph.mock.calls[0][0]).toMatchObject({
      entity: "product_category",
      withDeleted: false,
    });
  });

  it("finds a deleted sales channel's products in the index, page by page", async () => {
    const page = (count: number, from: number) =>
      Array.from({ length: count }, (_, i) => ({ id: `prod_${from + i}` }));
    const searchFn = jest
      .fn()
      .mockResolvedValueOnce({ search_result: { hits: page(200, 0) } })
      .mockResolvedValueOnce({ search_result: { hits: page(3, 200) } });

    const ids = await resolveProductIds(
      { name: "sales-channel.deleted", data: { id: "sc_1" } },
      contextWith({ search: searchFn }),
      "catalog",
    );

    expect(ids).toHaveLength(203);
    expect(searchFn.mock.calls[0][0]).toEqual({
      entity: "catalog",
      fields: ["id"],
      filters: { sales_channel_ids: ["sc_1"] },
      pagination: { skip: 0, take: 200 },
    });
    expect(searchFn.mock.calls[1][0].pagination).toEqual({
      skip: 200,
      take: 200,
    });
  });

  it("ignores events without ids or of other entities", async () => {
    const context = contextWith({ graph: jest.fn() });

    await expect(
      resolveProductIds({ name: "product.updated", data: {} }, context),
    ).resolves.toEqual([]);
    await expect(
      resolveProductIds(
        { name: "order.placed", data: { id: "order_1" } },
        context,
      ),
    ).resolves.toEqual([]);
  });
});
