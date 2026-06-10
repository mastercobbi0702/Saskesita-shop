import { defineConfig, devices } from "@playwright/test";

// Carga las credenciales de las cuentas de prueba (no están en el repo).
try {
  process.loadEnvFile?.(".env.test.local");
} catch {
  /* sin archivo: los specs con sesión se omiten */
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
 * El servidor de desarrollo se reutiliza si ya está corriendo.
 */
export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 1,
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
  ],

  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
