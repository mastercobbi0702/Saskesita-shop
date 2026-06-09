import { test, expect } from "@playwright/test";

/**
 * Guardias de acceso: sin sesión, las rutas protegidas (panel admin y cuenta
 * del cliente) deben redirigir a /login. Es una verificación de seguridad.
 * Corre en el proyecto `publico` (sin sesión).
 */

const RUTAS_PANEL = [
  "/panel",
  "/panel/productos",
  "/panel/productos/nuevo",
  "/panel/pedidos",
  "/panel/inventario",
  "/panel/validacion-pagos",
  "/panel/envios",
  "/panel/clientes",
  "/panel/reportes",
  "/panel/configuracion",
];

const RUTAS_CUENTA = [
  "/cuenta",
  "/cuenta/preventas",
  "/cuenta/puntos",
  "/cuenta/datos",
];

test.describe("Guardias de acceso (sin sesión)", () => {
  for (const ruta of RUTAS_PANEL) {
    test(`el panel ${ruta} redirige a /login`, async ({ page }) => {
      await page.goto(ruta);
      await expect(page).toHaveURL(/\/login/);
    });
  }

  for (const ruta of RUTAS_CUENTA) {
    test(`la cuenta ${ruta} redirige a /login`, async ({ page }) => {
      await page.goto(ruta);
      await expect(page).toHaveURL(/\/login/);
    });
  }
});
