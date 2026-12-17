import {
  loadPricing,
  mergePricingRows,
  priceFields,
  toProductPricing,
} from "../pricing";

const variant = (calculated: number | null, original?: number | null) => ({
  calculated_price: {
    calculated_amount: calculated,
    original_amount: original,
  },
});

describe("priceFields", () => {
  it("declares four fields per currency", () => {
    expect(Object.keys(priceFields(["eur", "usd"]))).toEqual([
      "min_price_eur",
      "max_price_eur",
      "original_price_eur",
      "on_sale_eur",
      "min_price_usd",
      "max_price_usd",
      "original_price_usd",
      "on_sale_usd",
    ]);
  });
});

describe("toProductPricing", () => {
  it("uses the cheapest variant for min and original, the most expensive for max", () => {
    expect(
      toProductPricing(["eur"], {
        eur: [variant(20, 25), variant(10, 12), variant(30)],
      }),
    ).toEqual({
      min_price_eur: 10,
      max_price_eur: 30,
      original_price_eur: 12,
      on_sale_eur: true,
    });
  });

  it("writes on_sale false when the price is not discounted", () => {
    expect(toProductPricing(["eur"], { eur: [variant(10, 10)] })).toEqual({
      min_price_eur: 10,
      max_price_eur: 10,
      original_price_eur: 10,
      on_sale_eur: false,
    });
  });

  it("writes nothing for a currency without prices", () => {
    expect(
      toProductPricing(["eur", "usd"], {
        eur: [variant(10)],
        usd: [variant(null), null],
      }),
    ).toEqual({
      min_price_eur: 10,
      max_price_eur: 10,
      original_price_eur: 10,
      on_sale_eur: false,
    });
    expect(toProductPricing(["eur"], undefined)).toEqual({});
  });
});

describe("loadPricing", () => {
  it("reads every product once per currency with that currency's context", async () => {
    const graph = jest.fn(async ({ context }) => ({
      data: [
        {
          id: "prod_1",
          variants: [
            variant(
              context.variants.calculated_price.currency_code === "eur"
                ? 10
                : 12,
            ),
          ],
        },
      ],
    }));

    const pricing = await loadPricing(["eur", "usd"], ["prod_1"], {
      container: { query: { graph } },
    } as any);

    expect(graph).toHaveBeenCalledTimes(2);
    expect(graph.mock.calls[0][0].filters).toEqual({ id: ["prod_1"] });
    expect(pricing.get("prod_1")).toEqual({
      eur: [variant(10)],
      usd: [variant(12)],
    });
  });

  it("reads nothing without ids", async () => {
    const graph = jest.fn();

    await loadPricing(["eur"], [], { container: { query: { graph } } } as any);

    expect(graph).not.toHaveBeenCalled();
  });
});

describe("mergePricingRows", () => {
  it("prices one document over several products' variants", () => {
    const merged = mergePricingRows(["eur"], [
      { eur: [variant(29.88)] },
      undefined,
      { eur: [variant(38, 40)] },
    ]);

    expect(toProductPricing(["eur"], merged)).toEqual({
      min_price_eur: 29.88,
      max_price_eur: 38,
      original_price_eur: 29.88,
      on_sale_eur: false,
    });
  });
});

describe("loadPricing with a tax context", () => {
  it("adds the product's rate unless the price already includes tax", async () => {
    const graph = jest.fn(async ({ entity }) =>
      entity === "tax_region"
        ? {
            data: [
              {
                province_code: null,
                tax_rates: [
                  { rate: 21, is_default: true, rules: [] },
                  {
                    rate: 10,
                    is_default: false,
                    rules: [{ reference: "product_type", reference_id: "ptyp_10" }],
                  },
                ],
              },
            ],
          }
        : {
            data: [
              { id: "prod_21", type_id: null, variants: [variant(100, 120)] },
              {
                id: "prod_10",
                type_id: "ptyp_10",
                variants: [
                  {
                    calculated_price: {
                      calculated_amount: 50,
                      original_amount: 55,
                      is_calculated_price_tax_inclusive: true,
                    },
                  },
                ],
              },
            ],
          },
    );

    const pricing = await loadPricing(
      ["eur"],
      ["prod_21", "prod_10"],
      { container: { query: { graph } } } as never,
      { country_code: "ES" },
    );

    const price = (id: string) =>
      pricing.get(id)?.eur?.[0]?.calculated_price;
    expect(price("prod_21")).toMatchObject({
      calculated_amount: 121,
      original_amount: 145.2,
    });
    expect(price("prod_10")).toMatchObject({
      calculated_amount: 50,
      original_amount: 60.5,
    });
    expect(graph).toHaveBeenCalledWith(
      expect.objectContaining({ filters: { country_code: "es" } }),
    );
  });
});
