import {
  configureStoreSearch,
  defineMiddlewares,
} from "@medusajs/framework/http";

// Opens the `product` index on `POST /store/search`. Medusa narrows it to
// published products in the request's sales channel. A project's own
// `configureStoreSearch` runs after this one and can override `product` (with
// `filters`, or `false` to close it).
export default defineMiddlewares({
  routes: [
    {
      method: ["POST"],
      matcher: "/store/search",
      middlewares: [
        configureStoreSearch({ allowed_indexes: { product: true } }),
      ],
    },
  ],
});
