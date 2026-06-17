import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
// Desactiva las reglas de ESLint que chocan con el formateo de Prettier
// (CQ-01). Debe ir AL FINAL del array para sobreescribir lo anterior.
import prettier from "eslint-config-prettier";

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
      // Reglas seguras de calidad (CQ-01): no rompen el lint actual.
      //  - `no-console`: avisa de los `console.log` olvidados, pero deja pasar
      //    `console.warn`/`console.error` (que el código usa a propósito, p.ej.
      //    en el webhook de Mercado Pago).
      //  - `eqeqeq` "smart": exige === salvo en comparaciones con null/undefined
      //    (`x == null`), un patrón legítimo ya presente en el código.
      "no-console": ["warn", { allow: ["warn", "error"] }],
      eqeqeq: ["error", "smart"],
      // Permite parámetros/variables intencionalmente sin usar con prefijo `_`
      // (p. ej. argumentos vestigiales que se conservan por compatibilidad).
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrors: "none",
        },
      ],
    },
  },
  // eslint-config-prettier AL FINAL: apaga reglas de formato en conflicto con
  // Prettier sin activar ninguna regla nueva.
  prettier,
]);

export default eslintConfig;
