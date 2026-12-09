import { defineConfig, globalIgnores } from "eslint/config";
import medusa from "@topo-js/eslint-config/medusa";

export default defineConfig([...medusa, globalIgnores([".medusa/**"])]);
