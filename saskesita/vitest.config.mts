import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Configuración de Vitest con PROYECTOS (pirámide de pruebas):
 *
 *  - unit        → lógica pura, sin BD ni red. Siempre corre (CI incluido).
 *  - contract    → contrato del webhook de Mercado Pago con mocks. Sin BD.
 *  - integracion → RPCs de dinero contra la Supabase LOCAL (Docker). Se SALTA
 *                  de forma elegante si no hay credenciales (CI sin Docker).
 *  - rls         → aislamiento multi-tenant (RLS) contra la Supabase local.
 *
 * Los ".test.ts" viven en "tests/<proyecto>" para no chocar con los ".spec.ts"
 * de Playwright (E2E, `npm run test:e2e`). El alias `@` -> `./src` replica el
 * `paths` del tsconfig para que los imports "@/lib/..." funcionen en las pruebas.
 *
 * Comandos: `npm test` corre todo; `--project unit|contract|integracion|rls`
 * filtra. Las suites de BD requieren `supabase start` (Docker) y `.env.local`.
 */
const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)) };
const baseDB = {
  environment: "node" as const,
  testTimeout: 30_000,
  hookTimeout: 30_000,
  setupFiles: ["tests/helpers/setup-ws.ts"],
};

export default defineConfig({
  resolve: { alias },
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          environment: "node",
          include: ["tests/unit/**/*.test.ts"],
        },
      },
      {
        resolve: { alias },
        test: {
          name: "contract",
          environment: "node",
          include: ["tests/contract/**/*.test.ts"],
        },
      },
      {
        resolve: { alias },
        test: {
          ...baseDB,
          name: "integracion",
          include: ["tests/integracion/**/*.test.ts"],
        },
      },
      {
        resolve: { alias },
        test: { ...baseDB, name: "rls", include: ["tests/rls/**/*.test.ts"] },
      },
    ],
  },
});
