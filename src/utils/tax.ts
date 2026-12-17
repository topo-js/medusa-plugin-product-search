import type { SearchTypes } from "@medusajs/framework/types";

/** Where indexed prices are taxed for, as an address: `{ country_code: "es" }`. */
export type TaxContext = { country_code: string; province_code?: string };

type TaxRateRow = {
  rate?: number | null;
  is_default?: boolean | null;
  rules?: ({ reference?: string; reference_id?: string } | null)[] | null;
} | null;

type TaxRegionRow = {
  province_code?: string | null;
  tax_rates?: TaxRateRow[] | null;
};

export type TaxRegions = TaxRegionRow[];

/** A product as tax rules see it. */
export type TaxedProduct = { id: string; type_id?: string | null };

/** The tax regions of the context's country, its province's included. */
export async function loadTaxRegions(
  { container }: SearchTypes.SearchIngestionContext,
  context: TaxContext,
): Promise<TaxRegions> {
  const province = context.province_code?.toLowerCase();
  const { data } = await container.query.graph({
    entity: "tax_region",
    fields: [
      "province_code",
      "tax_rates.rate",
      "tax_rates.is_default",
      "tax_rates.rules.reference",
      "tax_rates.rules.reference_id",
    ],
    filters: { country_code: context.country_code.toLowerCase() },
  });

  return (data as TaxRegionRow[]).filter(
    (region) => !region.province_code || region.province_code === province,
  );
}

/**
 * The rate (21 for 21 %) Medusa's system tax provider charges a product, with
 * its priorities: a province before the country, then a rule for the product,
 * one for its type, the default rate. shortcut: ignores combinable rates (a
 * province rate added to the country's); read them if a store needs them.
 */
export function taxRateFor(regions: TaxRegions, product: TaxedProduct): number {
  const ordered = [
    ...regions.filter((region) => region.province_code),
    ...regions.filter((region) => !region.province_code),
  ];

  for (const region of ordered) {
    const rates = (region.tax_rates ?? []).filter(
      (rate): rate is NonNullable<TaxRateRow> => !!rate,
    );

    const matches = (reference: string, id?: string | null) =>
      rates.find((rate) =>
        rate.rules?.some(
          (rule) => rule?.reference === reference && rule.reference_id === id,
        ),
      );

    const rate =
      matches("product", product.id) ??
      (product.type_id
        ? matches("product_type", product.type_id)
        : undefined) ??
      rates.find((candidate) => candidate.is_default);

    if (rate) {
      return rate.rate ?? 0;
    }
  }

  return 0;
}
