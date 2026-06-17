import { test as setup, expect } from "./fixtures";

/**
 * Inicia sesión con las cuentas de prueba y guarda las sesiones para que los
 * specs las reutilicen sin volver a loguearse:
 *  - `*.cliente.spec.ts` → sesión de cliente (`tests/.auth/cliente.json`).
 *  - `*.admin.spec.ts`   → sesión de admin   (`tests/.auth/admin.json`).
 *
 * Las credenciales vienen de `.env.test.local` (NO está en el repo). Si faltan,
 * el setup correspondiente se omite.
 */
const CLIENTE = "tests/.auth/cliente.json";
const ADMIN = "tests/.auth/admin.json";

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
  setup.skip(!email || !pass, "Falta QA_CLIENTE_* en .env.test.local");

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
  setup.skip(!email || !pass, "Falta QA_ADMIN_* en .env.test.local");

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
