import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Configuración de Vitest (CQ-02). Solo pruebas unitarias PURAS, sin base de
 * datos ni red: viven bajo "tests/unit" con extensión ".test.ts" para no
 * mezclarse con los specs de Playwright (los ".spec.ts" de "tests", ver
 * `playwright.config.ts`), que se ejecutan con `npm run test:e2e`.
 *
 * El alias `@` -> `./src` replica el `paths` de `tsconfig.json` para que los
 * imports "@/lib/..." funcionen también dentro de las pruebas.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
});
