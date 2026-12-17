import { taxRateFor, type TaxRegions } from "../tax";

const regions: TaxRegions = [
  {
    province_code: null,
    tax_rates: [
      { rate: 21, is_default: true, rules: [] },
      {
        rate: 10,
        is_default: false,
        rules: [{ reference: "product_type", reference_id: "ptyp_reduced" }],
      },
      {
        rate: 4,
        is_default: false,
        rules: [{ reference: "product", reference_id: "prod_books" }],
      },
    ],
  },
];

describe("taxRateFor", () => {
  it("takes a product rule, then a product type rule, then the default", () => {
    expect(taxRateFor(regions, { id: "prod_books", type_id: "ptyp_reduced" })).toBe(4);
    expect(taxRateFor(regions, { id: "prod_x", type_id: "ptyp_reduced" })).toBe(10);
    expect(taxRateFor(regions, { id: "prod_x" })).toBe(21);
  });

  it("puts the province's rates first", () => {
    const canarias: TaxRegions = [
      ...regions,
      { province_code: "es-gc", tax_rates: [{ rate: 0, is_default: true }] },
    ];
    expect(taxRateFor(canarias, { id: "prod_x", type_id: "ptyp_reduced" })).toBe(0);
  });

  it("is 0 without any rate", () => {
    expect(taxRateFor([], { id: "prod_x" })).toBe(0);
  });
});
