import { test as setup, expect } from "./fixtures";
import { exigirOSaltar } from "./helpers/sesion";

/**
 * Inicia sesión con las cuentas de prueba y guarda las sesiones para que los
 * specs las reutilicen sin volver a loguearse:
 *  - `*.cliente.spec.ts` → sesión de cliente (`tests/.auth/cliente.json`).
 *  - `*.admin.spec.ts`   → sesión de admin   (`tests/.auth/admin.json`).
 *  - la auxiliar (H4)    → `tests/.auth/auxiliar.json`, que cargan dentro de la spec las que prueban
 *                           el panel con su rol (`panel-pedidos-auxiliar.dinero.spec.ts`).
 *
 * Las credenciales vienen de `.env.test.local` (NO está en el repo; el CI nocturno las
 * genera al azar en cada corrida). Si faltan, el setup correspondiente se omite o, con
 * `EXIGIR_SESION=1`, falla (tests/helpers/sesion.ts). Las de la auxiliar son opcionales, como en
 * scripts/sembrar-qa.mjs: qa.auxiliar@saskesita.test y la contraseña de la administradora QA.
 */
const CLIENTE = "tests/.auth/cliente.json";
const ADMIN = "tests/.auth/admin.json";
const AUXILIAR = "tests/.auth/auxiliar.json";

// Pre-acepta el banner de cookies para que no aparezca en los specs con sesión
// (el banner se prueba aparte en cookies.publico.spec.ts, con contexto limpio).
const PRE_CONSENTIR = () => {
  try {
    localStorage.setItem("saskesita_cookies_v1", "1");
  } catch {
    /* sin storage */
  }
};

setup("autenticar cliente de prueba", async ({ page }) => {
  const email = process.env.QA_CLIENTE_EMAIL;
  const pass = process.env.QA_CLIENTE_PASSWORD;
  exigirOSaltar(setup, Boolean(email && pass), "QA_CLIENTE_* en .env.test.local");

  await page.addInitScript(PRE_CONSENTIR);
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Correo" }).fill(email!);
  await page.getByRole("textbox", { name: "Contraseña" }).fill(pass!);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();

  await page.waitForURL("**/cuenta**", { timeout: 15_000 });
  await expect(
    page.getByRole("heading", { name: "Mis pedidos" }),
  ).toBeVisible();
  await page.context().storageState({ path: CLIENTE });
});

setup("autenticar admin de prueba", async ({ page }) => {
  const email = process.env.QA_ADMIN_EMAIL;
  const pass = process.env.QA_ADMIN_PASSWORD;
  exigirOSaltar(setup, Boolean(email && pass), "QA_ADMIN_* en .env.test.local");

  await page.addInitScript(PRE_CONSENTIR);
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Correo" }).fill(email!);
  await page.getByRole("textbox", { name: "Contraseña" }).fill(pass!);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();

  // El personal administrativo cae en /panel.
  await page.waitForURL("**/panel**", { timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.context().storageState({ path: ADMIN });
});

setup("autenticar auxiliar de prueba", async ({ page }) => {
  const email = process.env.QA_AUXILIAR_EMAIL || "qa.auxiliar@saskesita.test";
  const pass = process.env.QA_AUXILIAR_PASSWORD || process.env.QA_ADMIN_PASSWORD;
  exigirOSaltar(setup, Boolean(pass), "QA_AUXILIAR_PASSWORD o QA_ADMIN_PASSWORD en .env.test.local");

  await page.addInitScript(PRE_CONSENTIR);
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Correo" }).fill(email);
  await page.getByRole("textbox", { name: "Contraseña" }).fill(pass!);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();

  // Cae en /panel con el menú de la auxiliar: «Pedidos» sí, «Configuración» (solo de la administradora) no.
  await page.waitForURL("**/panel**", { timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const menu = page.getByRole("navigation", { name: "Secciones del panel" });
  await expect(menu.getByRole("link", { name: /Pedidos/ })).toBeVisible();
  await expect(menu.getByRole("link", { name: /Configuración/ })).toHaveCount(0);
  await page.context().storageState({ path: AUXILIAR });
});
