import { defineConfig, devices } from "@playwright/test";
import { urlMailpit } from "./tests/helpers/mailpit";

// Carga las credenciales de las cuentas de prueba (no están en el repo).
try {
  process.loadEnvFile?.(".env.test.local");
} catch {
  /* sin archivo: los specs con sesión se omiten */
}

// B4-bis T18: con la tienda encendida y sin Resend (`RESEND_API_KEY=`), los avisos salen al Mailpit
// de la pila local (src/lib/correo/resend.ts), donde las E2E los leen. La bandeja sigue en pausa
// (encenderTienda); solo la spec que la quita manda algo. El secreto de los enlaces es desechable:
// solo firma los enlaces de esos correos de prueba. El servidor de prueba hereda este entorno.
if (process.env.PRUEBA_ENCENDIDO === "1" && !process.env.RESEND_API_KEY) {
  process.env.CORREO_PRUEBA_MAILPIT ??= urlMailpit();
  process.env.SK_SECRETO_ENLACES ??= "secreto-desechable-de-las-e2e";
}

/**
 * Configuración de la suite de pruebas E2E de Saskesita.
 *
 * Convención de nombres de specs:
 *  - `*.publico.spec.ts`  → páginas sin sesión (proyecto "publico").
 *  - `*.cliente.spec.ts`  → páginas de "Mi cuenta" (proyecto "cliente", usa la
 *                            sesión guardada por `auth.setup.ts`).
 *
 * Corre con: `npm run test:e2e` (o `npx playwright test`).
 * Levanta la app con el BUILD DE PRODUCCIÓN (ver `webServer` abajo) para que la
 * suite sea estable y represente lo que se despliega; reutiliza el servidor en
 * local si ya hay uno en :3000.
 *
 * Variables de la suite (B7 T1; las usa el CI nocturno, `.github/workflows/pruebas-bd.yml`):
 *  - `EXIGIR_SESION=1`    → sin cuentas QA, sin `tests/.auth/admin.json` o sin la Supabase
 *                            local, la prueba FALLA en lugar de saltarse (tests/helpers/sesion.ts).
 *                            Antes: `node scripts/sembrar-qa.mjs` y `--project=setup`.
 *  - `PW_YA_CONSTRUIDO=1` → no vuelve a construir: arranca el `npm run build` ya hecho
 *                            (las `NEXT_PUBLIC_*` quedan fijas en ese build).
 *  - `TIENDA_ENCENDIDA=1` → toda la suite con la tienda encendida y los permisos reales (B7 T2):
 *                            el globalSetup `tests/global-encendida.ts` corre el activar real
 *                            (`0036_activar.sql`) y el globalTeardown `tests/global-encendida-fin.ts`
 *                            la apaga y deja la base como estaba. Va con `--workers 1`,
 *                            `PRUEBA_ENCENDIDO=1`, un `CRON_SECRET` desechable y `RESEND_API_KEY=`
 *                            vacía en la orden. El CI corre sin reintentos (`--retries=0`). Si una
 *                            corrida se corta, la siguiente lo detecta (node_modules/.cache/suite-encendida.json).
 *                            Las specs que solo valen con la tienda apagada se saltan con
 *                            `test.skip(TIENDA_ENCENDIDA, "<motivo>")` (tests/helpers/entorno.ts).
 *  - `PRUEBA_SIMULACION=1` → no es de Playwright: activa en Vitest el mes simulado en la base (B7 T4,
 *                            `tests/integracion/simulacion-mes.test.ts`; `SEMILLA=<n>`, 1 si falta).
 *                            Lenta y sola: `PRUEBA_SIMULACION=1 SEMILLA=1 npx vitest run --project
 *                            integracion tests/integracion/simulacion-mes.test.ts`. Si una invariante
 *                            se rompe, el error dice la semilla y el día para repetirlo igual.
 *  - `PRUEBA_LENTA=1`      → tampoco es de Playwright: en Vitest, los jobs de pg_cron corren de verdad
 *                            (B7 T9, `tests/integracion/jobs-cron.test.ts`): una copia de cada uno debe
 *                            terminar bien en `cron.job_run_details`. Sola y con el lanzador de pg_cron
 *                            prendido (el CI nocturno lo apaga): `PRUEBA_LENTA=1 npx vitest run --project
 *                            integracion tests/integracion/jobs-cron.test.ts`.
 */
export default defineConfig({
  testDir: "./tests",
  ...(process.env.TIENDA_ENCENDIDA === "1"
    ? { globalSetup: "./tests/global-encendida.ts", globalTeardown: "./tests/global-encendida-fin.ts" }
    : {}),
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 2,
  // Limita la concurrencia: un único servidor local (build de producción) se
  // satura con demasiados workers en paralelo y provoca timeouts intermitentes
  // (no son fallos reales). 3 workers da estabilidad sin perder mucha velocidad.
  workers: 3,
  reporter: [["list"], ["html", { open: "never" }]],

  use: {
    baseURL: "http://localhost:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    locale: "es-MX",
  },

  projects: [
    // Prepara la sesión del cliente de prueba (guarda cookies en tests/.auth).
    { name: "setup", testMatch: /auth\.setup\.ts/ },

    // Páginas públicas (sin sesión).
    {
      name: "publico",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /.*\.publico\.spec\.ts/,
    },

    // Flujo de dinero de punta a punta (sin sesión): COMPLETA compras reales
    // contra la Supabase local y verifica el pedido en la BD. Se omite solo si
    // no hay credenciales locales. Ver `tests/dinero.dinero.spec.ts`.
    {
      name: "dinero",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /.*\.dinero\.spec\.ts/,
    },

    // Páginas de "Mi cuenta" (con sesión de cliente).
    {
      name: "cliente",
      use: {
        ...devices["Desktop Chrome"],
        storageState: "tests/.auth/cliente.json",
      },
      testMatch: /.*\.cliente\.spec\.ts/,
      dependencies: ["setup"],
    },

    // Panel de administración (con sesión de admin).
    {
      name: "admin",
      use: {
        ...devices["Desktop Chrome"],
        storageState: "tests/.auth/admin.json",
      },
      testMatch: /.*\.admin\.spec\.ts/,
      dependencies: ["setup"],
    },

    // Safari de iPhone (WebKit): el visor del panel abre el PDF de un comprobante
    // en otra pestaña (spec pedido confiable §12). Como "dinero", carga la sesión
    // de admin dentro del spec y se omite si no existe.
    {
      name: "movil",
      use: { ...devices["iPhone 13"] },
      testMatch: /.*\.movil\.spec\.ts/,
    },

    // Accesibilidad automatizada (sin sesión): recorre las rutas públicas y las
    // analiza con axe-core. Corre contra el webServer (build de producción), igual
    // que "publico"/"dinero". Ver `tests/a11y.publico.spec.ts`.
    {
      name: "a11y",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /.*\.a11y\.spec\.ts/,
    },

    // Fase 3 encendida (3h): enciende `pedido_confiable` en la base LOCAL y la
    // regresa al terminar. Corre SOLA y solo con la variable:
    //   PRUEBA_ENCENDIDO=1 npx playwright test --project=encendido --workers 1
    {
      name: "encendido",
      use: { ...devices["Desktop Chrome"] },
      testMatch: /.*\.encendido\.spec\.ts/,
    },

    // B3 T14: subir el comprobante desde Safari de iPhone con la tienda encendida.
    // Como "encendido", corre SOLA y solo con la variable (necesita webkit):
    //   PRUEBA_ENCENDIDO=1 npx playwright test --project=encendido-movil --workers 1
    {
      name: "encendido-movil",
      use: { ...devices["iPhone 13"] },
      testMatch: /.*\.encendido-movil\.spec\.ts/,
    },
  ],

  // Corremos contra el BUILD DE PRODUCCIÓN (no `next dev`): sin Fast Refresh ni
  // doble render de StrictMode ni recompilación on-demand, el comportamiento es
  // estable y representa lo que realmente se despliega. Esto elimina flakies de
  // hidratación/timing propios del modo desarrollo. En local se reutiliza un
  // servidor ya levantado; en CI siempre se construye y arranca de cero.
  webServer: {
    command: process.env.PW_YA_CONSTRUIDO === "1" ? "npm run start" : "npm run build && npm run start",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
