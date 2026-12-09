import { defineSearchIndex } from "@medusajs/framework/utils";
import { createProductSearchIndex } from "@topo-js/medusa-plugin-product-search/utils";

// The index a project declares, as the README shows it.
export default defineSearchIndex(
  createProductSearchIndex({ currencies: ["eur", "usd"] }),
);
