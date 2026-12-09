import path from "path";
import { Modules } from "@medusajs/framework/utils";
import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import { createAdminHeaders } from "../helpers/auth";

jest.setTimeout(120 * 1000);

type Headers = { headers: Record<string, string> };

// The index is written by event subscribers, after the request returns.
const eventually = async <T>(check: () => Promise<T>): Promise<T> => {
  for (let i = 0; ; i++) {
    try {
      return await check();
    } catch (e) {
      if (i > 60) {
        throw e;
      }

      await new Promise((r) => setTimeout(r, 250));
    }
  }
};

medusaIntegrationTestRunner({
  cwd: path.join(__dirname, "../app"),
  testSuite: ({ api, getContainer }) => {
    describe("Product search index", () => {
      let admin: Headers;
      let store: Headers;
      let salesChannelId: string;

      beforeEach(async () => {
        admin = await createAdminHeaders(getContainer());

        const {
          data: { sales_channel },
        } = await api.post("/admin/sales-channels", { name: "Web" }, admin);
        salesChannelId = sales_channel.id;

        const {
          data: { api_key },
        } = await api.post(
          "/admin/api-keys",
          { title: "Storefront", type: "publishable" },
          admin,
        );
        await api.post(
          `/admin/api-keys/${api_key.id}/sales-channels`,
          { add: [salesChannelId] },
          admin,
        );

        store = { headers: { "x-publishable-api-key": api_key.token } };

        // Every test starts from an emptied database, search tables included,
        // so the index needs a new active version before it takes documents.
        await getContainer().resolve(Modules.SEARCH).reindex({
          index: "product",
        });
        await eventually(() => searchProducts());
      });

      const HIT_FIELDS = [
        "id",
        "title",
        "skus",
        "category_names",
        "category_ids",
        "option_values",
        "variant_id",
        "min_price_eur",
        "max_price_eur",
        "original_price_eur",
        "on_sale_eur",
        "min_price_usd",
      ];

      const searchProducts = async (
        filters: Record<string, unknown> = {},
        fields = HIT_FIELDS,
      ) => {
        const { data } = await api.post(
          "/store/search",
          { entity: "product", fields, filters },
          store,
        );

        return (
          data.results[0].hits as { document: Record<string, any> }[]
        ).map((hit) => hit.document);
      };

      const createCategory = async (
        name: string,
        parent_category_id?: string,
      ): Promise<string> => {
        const {
          data: { product_category },
        } = await api.post(
          "/admin/product-categories",
          { name, is_active: true, parent_category_id },
          admin,
        );

        return product_category.id;
      };

      const createProduct = async (body: Record<string, unknown> = {}) => {
        const sku = `${String(body.title ?? "Linen shirt")
          .toUpperCase()
          .replace(/ /g, "-")}`;
        const {
          data: { product },
        } = await api.post(
          "/admin/products",
          {
            title: "Linen shirt",
            status: "published",
            sales_channels: [{ id: salesChannelId }],
            options: [{ title: "Size", values: ["S", "M"] }],
            variants: [
              {
                title: "S",
                sku: `${sku}-S`,
                options: { Size: "S" },
                prices: [{ currency_code: "eur", amount: 10 }],
              },
              {
                title: "M",
                sku: `${sku}-M`,
                options: { Size: "M" },
                prices: [
                  { currency_code: "eur", amount: 15 },
                  { currency_code: "usd", amount: 18 },
                ],
              },
            ],
            ...body,
          },
          admin,
        );

        return product as { id: string; variants: { id: string }[] };
      };

      it("indexes a product with prices, categories, options and SKUs", async () => {
        const parent = await createCategory("Clothes");
        const child = await createCategory("Shirts", parent);
        const product = await createProduct({
          categories: [{ id: child }],
          tags: [],
        });

        const [hit] = await eventually(async () => {
          const hits = await searchProducts({ q: "linen" });
          expect(hits).toHaveLength(1);
          return hits;
        });

        expect(hit).toMatchObject({
          id: product.id,
          title: "Linen shirt",
          min_price_eur: 10,
          max_price_eur: 15,
          original_price_eur: 10,
          on_sale_eur: false,
          min_price_usd: 18,
          category_names: ["Shirts"],
          variant_id: null,
        });
        expect(hit.category_ids.sort()).toEqual([child, parent].sort());
        expect(hit.option_values.sort()).toEqual(["Size:M", "Size:S"]);
        expect(hit.skus.sort()).toEqual(["LINEN-SHIRT-M", "LINEN-SHIRT-S"]);
        // Read by /store/search to scope the index, never returned.
        await expect(
          searchProducts({ q: "linen" }, ["id", "status"]),
        ).rejects.toMatchObject({ response: { status: 400 } });

        // Filtering by the parent category finds products in its subcategories.
        await expect(
          searchProducts({ category_ids: { $contains: parent } }),
        ).resolves.toHaveLength(1);
        await expect(
          searchProducts({ min_price_eur: { $lte: 9 } }),
        ).resolves.toHaveLength(0);
      });

      it("sorts by price and returns facets", async () => {
        await createProduct({ title: "Cheap shirt" });
        await createProduct({
          title: "Dear shirt",
          variants: [
            {
              title: "One",
              sku: "DEAR",
              options: { Size: "S" },
              prices: [{ currency_code: "eur", amount: 50 }],
            },
          ],
          options: [{ title: "Size", values: ["S"] }],
        });

        const { data } = await eventually(async () => {
          const response = await api.post(
            "/store/search",
            {
              entity: "product",
              fields: ["title", "min_price_eur"],
              filters: { q: "shirt" },
              pagination: { order: { min_price_eur: "desc" } },
              search_options: { facets: ["option_values"] },
            },
            store,
          );
          expect(response.data.results[0].hits).toHaveLength(2);
          return response;
        });

        const [result] = data.results;
        expect(result.hits.map((hit: any) => hit.document.title)).toEqual([
          "Dear shirt",
          "Cheap shirt",
        ]);
        expect(JSON.stringify(result.facets)).toContain("Size:S");
      });

      it("only returns published products of the key's sales channel", async () => {
        await createProduct({ title: "Draft shirt", status: "draft" });
        await createProduct({ title: "Other shirt", sales_channels: [] });
        const published = await createProduct();

        await eventually(async () => {
          const hits = await searchProducts({ q: "shirt" });
          expect(hits.map((hit) => hit.id)).toEqual([published.id]);
        });
      });

      it("re-indexes on variant changes and removes deleted products", async () => {
        const product = await createProduct();

        await eventually(async () => {
          expect(await searchProducts({ q: "linen" })).toHaveLength(1);
        });

        await api.post(
          `/admin/products/${product.id}/variants/${product.variants[0].id}`,
          { sku: "LINEN-SHIRT-SMALL" },
          admin,
        );

        await eventually(async () => {
          const [hit] = await searchProducts({ q: "linen" });
          expect(hit.skus).toContain("LINEN-SHIRT-SMALL");
        });

        await api.delete(`/admin/products/${product.id}`, admin);

        await eventually(async () => {
          expect(await searchProducts({ q: "linen" })).toHaveLength(0);
        });
      });
    });
  },
});
