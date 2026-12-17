import type { SearchTypes } from "@medusajs/framework/types";
import {
  calculateAmountsWithTax,
  QueryContext,
  search,
} from "@medusajs/framework/utils";
import { loadTaxRegions, type TaxContext, taxRateFor } from "./tax";

// Read once per currency, since the Pricing Module calculates for a single
// currency per query.
const PRICE_GRAPH_FIELDS = [
  "id",
  "type_id",
  "variants.calculated_price.calculated_amount",
  "variants.calculated_price.original_amount",
  "variants.calculated_price.is_calculated_price_tax_inclusive",
  "variants.calculated_price.is_original_price_tax_inclusive",
];

type PricedVariant = {
  calculated_price?: {
    calculated_amount?: number | null;
    original_amount?: number | null;
    is_calculated_price_tax_inclusive?: boolean | null;
    is_original_price_tax_inclusive?: boolean | null;
  } | null;
  [key: string]: unknown;
} | null;

/** A product's priced variants per currency, as `loadPricing` reads them. */
export type ProductPricingRows = Partial<
  Record<string, PricedVariant[] | null>
>;

type PriceFieldName<Currency extends string> =
  `${"min_price" | "max_price" | "original_price"}_${Currency}`;

type OnSaleFieldName<Currency extends string> = `on_sale_${Currency}`;

export type ProductPricing<Currency extends string = string> = {
  [K in PriceFieldName<Currency>]?: number | null;
} & { [K in OnSaleFieldName<Currency>]?: boolean | null };

export type PriceFields<Currency extends string> = {
  [K in PriceFieldName<Currency>]: ReturnType<typeof search.float>;
} & { [K in OnSaleFieldName<Currency>]: ReturnType<typeof search.boolean> };

/**
 * The per-currency price fields, to spread into an index schema:
 * `min_price_<currency>`, `max_price_<currency>` (filter, sort, stats facet),
 * `original_price_<currency>` (returned only) and `on_sale_<currency>` (filter,
 * facet). Adding a currency is a schema change: `medusa db:migrate` migrates
 * the index and the next boot reseeds it.
 */
export function priceFields<Currency extends string>(
  currencies: readonly Currency[],
): PriceFields<Currency> {
  return Object.fromEntries(
    currencies.flatMap((currency) => [
      [
        `min_price_${currency}`,
        search
          .float()
          .filterable()
          .sortable()
          .facetable({ types: ["stats"] })
          .retrievable(),
      ],
      [
        `max_price_${currency}`,
        search
          .float()
          .filterable()
          .sortable()
          .facetable({ types: ["stats"] })
          .retrievable(),
      ],
      [`original_price_${currency}`, search.float().retrievable()],
      [
        `on_sale_${currency}`,
        search.boolean().filterable().facetable().retrievable(),
      ],
    ]),
  ) as PriceFields<Currency>;
}

/**
 * One currency's price fields: the cheapest variant's calculated and original
 * price, and the most expensive variant's as the max. Picking one variant for
 * the pair keeps the discount describing a real product rather than mixing
 * two variants' amounts. A product without a price in the currency writes
 * nothing, so it drops out of that currency's price filter and sort.
 */
function toPricing(
  currency: string,
  variants: PricedVariant[] | null | undefined,
): ProductPricing {
  let cheapest: { calculated: number; original: number } | undefined;
  let maxPrice: number | undefined;

  for (const variant of variants ?? []) {
    const price = variant?.calculated_price;
    const calculated = price?.calculated_amount;

    if (typeof calculated !== "number") {
      continue;
    }

    const original =
      typeof price?.original_amount === "number"
        ? price.original_amount
        : calculated;

    if (maxPrice === undefined || calculated > maxPrice) {
      maxPrice = calculated;
    }

    if (!cheapest || calculated < cheapest.calculated) {
      cheapest = { calculated, original };
    }
  }

  if (!cheapest) {
    return {};
  }

  return {
    [`min_price_${currency}`]: cheapest.calculated,
    [`max_price_${currency}`]: maxPrice ?? cheapest.calculated,
    [`original_price_${currency}`]: cheapest.original,
    // Written even when false: "not on sale" is a real facet bucket, unlike a
    // missing value.
    [`on_sale_${currency}`]: cheapest.original > cheapest.calculated,
  } as ProductPricing;
}

/** Every currency's price fields for one product. */
export function toProductPricing<Currency extends string>(
  currencies: readonly Currency[],
  pricingRows: ProductPricingRows | undefined,
): ProductPricing<Currency> {
  return Object.assign(
    {},
    ...currencies.map((currency) =>
      toPricing(currency, pricingRows?.[currency]),
    ),
  );
}

/** Several products' priced variants as one, to price a document over all of them. */
export function mergePricingRows(
  currencies: readonly string[],
  rows: (ProductPricingRows | undefined)[],
): ProductPricingRows {
  return Object.fromEntries(
    currencies.map((currency) => [
      currency,
      rows.flatMap((row) => row?.[currency] ?? []),
    ]),
  );
}

/** A price with the tax rate added, unless it already includes tax. */
const withTax = (
  amount: number | null | undefined,
  rate: number,
  includesTax: boolean | null | undefined,
) =>
  typeof amount === "number"
    ? calculateAmountsWithTax({
        amount,
        includesTax: !!includesTax,
        taxLines: [{ rate }],
      }).priceWithTax
    : amount;

/**
 * Each product's variants priced in every currency, one query per currency.
 * With a tax context, amounts include the tax charged at that address, as
 * `/store/products?country_code=` returns them (`calculated_amount_with_tax`).
 */
export async function loadPricing(
  currencies: readonly string[],
  ids: string[],
  context: SearchTypes.SearchIngestionContext,
  taxContext?: TaxContext,
): Promise<Map<string, ProductPricingRows>> {
  const pricing = new Map<string, ProductPricingRows>();

  if (!ids.length) {
    return pricing;
  }

  const taxRegions = taxContext
    ? await loadTaxRegions(context, taxContext)
    : undefined;

  await Promise.all(
    currencies.map(async (currency) => {
      const { data } = await context.container.query.graph({
        entity: "product",
        fields: PRICE_GRAPH_FIELDS,
        filters: { id: ids },
        context: {
          variants: {
            calculated_price: QueryContext({ currency_code: currency }),
          },
        },
      });

      for (const product of data) {
        const variants = product.variants as PricedVariant[] | null;
        const rate = taxRegions ? taxRateFor(taxRegions, product) : 0;
        const rows = pricing.get(product.id) ?? {};
        rows[currency] = taxRegions
          ? (variants ?? []).map((variant) => {
              const price = variant?.calculated_price;
              return price
                ? {
                    ...variant,
                    calculated_price: {
                      ...price,
                      calculated_amount: withTax(
                        price.calculated_amount,
                        rate,
                        price.is_calculated_price_tax_inclusive,
                      ),
                      original_amount: withTax(
                        price.original_amount,
                        rate,
                        price.is_original_price_tax_inclusive,
                      ),
                    },
                  }
                : variant;
            })
          : variants;
        pricing.set(product.id, rows);
      }
    }),
  );

  return pricing;
}
