import { test, expect } from "./fixtures";

/**
 * Menú del panel en la computadora (spec panel-hoy §2): «Hoy» arriba y 4 grupos
 * plegables. Proyecto `admin` (sesión de administradora de auth.setup). Solo
 * lectura: navega y revisa estructura.
 */

const GRUPOS: { grupo: string; enlaces: { etiqueta: string | RegExp; href: string }[] }[] = [
  {
    grupo: "Ventas",
    enlaces: [
      { etiqueta: "Pedidos", href: "/panel/pedidos" },
      { etiqueta: /^Comprobantes(, \d+ por revisar)?$/, href: "/panel/validacion-pagos" },
      { etiqueta: "Envíos", href: "/panel/envios" },
      { etiqueta: /^Reembolsos y créditos(, \d+ por transferir)?$/, href: "/panel/reembolsos" },
      { etiqueta: "Clientes", href: "/panel/clientes" },
    ],
  },
  {
    grupo: "Catálogo",
    enlaces: [
      { etiqueta: "Productos", href: "/panel/productos" },
      { etiqueta: "Preventas", href: "/panel/preventas" },
      { etiqueta: "Inventario", href: "/panel/inventario" },
      { etiqueta: "Categorías", href: "/panel/categorias" },
      { etiqueta: "Series", href: "/panel/series" },
      { etiqueta: "Fabricantes", href: "/panel/fabricantes" },
    ],
  },
  {
    grupo: "Tienda",
    enlaces: [
      { etiqueta: "Portada", href: "/panel/portada" },
      { etiqueta: "Cupones", href: "/panel/cupones" },
      { etiqueta: "Boletín", href: "/panel/boletin" },
    ],
  },
  {
    grupo: "Ajustes",
    enlaces: [
      { etiqueta: "Configuración", href: "/panel/configuracion" },
      { etiqueta: "Textos legales", href: "/panel/legales" },
      { etiqueta: "Seguridad", href: "/panel/seguridad/2fa" },
      { etiqueta: "Reportes", href: "/panel/reportes" },
    ],
  },
];

const exacto = (e: string | RegExp) => ({ name: e, exact: typeof e === "string" });

test.describe("Panel · menú en 5 grupos", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel");
  });

  test("«Hoy» va primero y es la página actual en /panel", async ({ page }) => {
    const hoy = page.getByRole("complementary").getByRole("link", { name: "Hoy", exact: true });
    await expect(hoy).toHaveAttribute("href", "/panel");
    await expect(hoy).toHaveAttribute("aria-current", "page");
  });

  test("cada grupo trae sus enlaces y se puede plegar", async ({ page }) => {
    const aside = page.getByRole("complementary");
    for (const g of GRUPOS) {
      const grupo = aside.locator("details").filter({ has: page.locator("summary", { hasText: g.grupo }) });
      for (const e of g.enlaces) {
        await expect(grupo.getByRole("link", exacto(e.etiqueta))).toHaveAttribute("href", e.href);
      }
    }
    const ventas = aside.locator("details").filter({ has: page.locator("summary", { hasText: "Ventas" }) });
    await ventas.locator("summary").click();
    await expect(ventas.getByRole("link", { name: "Pedidos", exact: true })).toBeHidden();
  });

  test("cada enlace navega a su ruta", async ({ page }) => {
    // ~17 navegaciones: con la suite en paralelo los 30 s por defecto quedan cortos.
    test.setTimeout(150_000);
    for (const g of GRUPOS) {
      for (const e of g.enlaces) {
        await page.goto("/panel");
        await page.getByRole("complementary").getByRole("link", exacto(e.etiqueta)).click();
        await page.waitForURL(`**${e.href}`);
        expect(new URL(page.url()).pathname).toBe(e.href);
      }
    }
  });
});
