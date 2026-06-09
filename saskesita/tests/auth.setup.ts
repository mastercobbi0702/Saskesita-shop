import { test as setup, expect } from "@playwright/test";

/**
 * Inicia sesión con la cuenta de prueba de CLIENTE y guarda la sesión para que
 * los specs `*.cliente.spec.ts` la reutilicen sin volver a loguearse.
 *
 * La cuenta `qa.cliente@saskesita.test` existe en Supabase (creada para QA).
 */
const ARCHIVO_CLIENTE = "tests/.auth/cliente.json";

setup("autenticar cliente de prueba", async ({ page }) => {
  await page.goto("/login");
  await page.getByRole("textbox", { name: "Correo" }).fill("qa.cliente@saskesita.test");
  await page.getByRole("textbox", { name: "Contraseña" }).fill("PruebaQA1234");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();

  // Tras el login, el cliente cae en /cuenta.
  await page.waitForURL("**/cuenta**", { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "Mis pedidos" })).toBeVisible();

  await page.context().storageState({ path: ARCHIVO_CLIENTE });
});
