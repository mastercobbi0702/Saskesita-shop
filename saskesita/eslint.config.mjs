import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Carpetas generadas / vendor que NO deben lintearse. En especial el reporte y
  // los artefactos de Playwright son JS minificado y disparaban cientos de
  // falsos positivos (no-this-alias, rules-of-hooks) que tumbaban el CI.
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "playwright-report/**",
    "test-results/**",
    "playwright/.cache/**",
    "coverage/**",
  ]),
  // `react-hooks/set-state-in-effect` es un aviso de rendimiento, no de
  // correctitud: los usos en la app son hidratación SSR-safe (leer localStorage
  // tras montar y fijar el estado una vez). Lo dejamos como warning para no
  // romper el CI por un patrón legítimo.
  {
    rules: {
      "react-hooks/set-state-in-effect": "warn",
    },
  },
]);

export default eslintConfig;
