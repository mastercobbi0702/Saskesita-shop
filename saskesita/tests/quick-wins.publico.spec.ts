import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

/**
 * Quick wins de la auditoría (conversión y confianza), sin sesión:
 *
 *  - Carrito: aviso de cupón como texto (ya NO hay input deshabilitado).
 *  - Checkout: "Pago seguro" + sellos de pago (SVG con aria-label).
 *  - Footer: los mismos sellos en lugar del texto plano "OXXO · SPEI · …".
 *  - Header: umbral de envío gratis con 2 decimales ($5,000.00).
 *  - Tarjetas: CTA honesto "Ver producto" (navega, no agrega al carrito).
 *
 * El carrito se siembra en localStorage (patrón del spec de checkout) para no
 * depender de la ficha. No se confirma ningún pedido ni se muta la BD.
 */

const CLAVE_CARRITO = "saskesita_carrito_v1";

/** Renglón de contado (figura Sakura, $850) para sembrar el carrito. */
const ARTICULO_CONTADO = {
  varianteId: "c1000000-0000-0000-0000-000000000001",
  slug: "figura-nendoroid-sakura",
  nombre: "Figura Nendoroid Sakura",
  categoria: "Figura",
  emoji: "🎎",
  varianteDesc: null,
  precio: 850,
  esPreventa: false,
  anticipoPct: null,
  cantidad: 1,
  stockMax: 12,
};

/**
 * Sellos de pago esperados, por su nombre accesible (aria-label del SVG).
 * Dependen de la configuración: SIN Mercado Pago (MVP actual, sin
 * MERCADOPAGO_ACCESS_TOKEN) la tienda solo acepta transferencia y contra
 * entrega, así que esos son los sellos. Con MP activo se agregan
 * Visa/Mastercard/Mercado Pago (ver `SellosPago.tsx`); OXXO nunca (decisión 9).
 */
const SELLOS = ["Transferencia bancaria", "Pago contra entrega"] as const;

/** Sellos que NO deben aparecer sin Mercado Pago: son métodos que MP provee. */
const SELLOS_SOLO_MP = ["Visa", "Mastercard", "OXXO", "Mercado Pago"] as const;

/** Siembra el carrito en localStorage antes de la siguiente navegación. */
async function sembrarCarrito(page: Page): Promise<void> {
  await page.addInitScript(
    ([clave, datos]) => {
      window.localStorage.setItem(clave as string, JSON.stringify(datos));
    },
    [CLAVE_CARRITO, [ARTICULO_CONTADO]] as const,
  );
}

test.describe("Quick wins · carrito", () => {
  test("muestra el aviso del cupón como texto y ya NO existe input de cupón", async ({
    page,
  }) => {
    await sembrarCarrito(page);
    await page.goto("/carrito");

    // El párrafo informativo nuevo (el cupón se aplica en el checkout).
    await expect(
      page.getByText("¿Tienes un cupón? Podrás aplicarlo en el paso de pago."),
    ).toBeVisible();

    // Ya no hay campo de cupón (antes: input deshabilitado "próximamente").
    await expect(
      page.getByRole("textbox", { name: /cup[oó]n/i }),
    ).toHaveCount(0);
    await expect(page.locator('input[placeholder*="cupón" i]')).toHaveCount(0);
    await expect(page.getByText(/próximamente/i)).toHaveCount(0);
  });
});

test.describe("Quick wins · checkout", () => {
  test('muestra "Pago seguro" y los sellos de pago accesibles', async ({
    page,
  }) => {
    await sembrarCarrito(page);
    await page.goto("/checkout");

    // Refuerzo de confianza en el encabezado mínimo de pago.
    await expect(page.getByText(/Pago\s+seguro/)).toBeVisible();

    // Los sellos son SVG role="img" con su aria-label.
    for (const sello of SELLOS) {
      await expect(
        page.getByRole("img", { name: sello, exact: true }),
        `sello ${sello} en el checkout`,
      ).toBeVisible();
    }

    // Guarda de regresión: sin Mercado Pago no debemos prometer tarjeta/OXXO.
    for (const sello of SELLOS_SOLO_MP) {
      await expect(
        page.getByRole("img", { name: sello, exact: true }),
        `${sello} NO debe anunciarse sin Mercado Pago`,
      ).toHaveCount(0);
    }
  });
});

test.describe("Quick wins · footer", () => {
  test("muestra los sellos de pago y ya no el texto plano", async ({
    page,
  }) => {
    await page.goto("/");
    const footer = page.getByRole("contentinfo");

    for (const sello of SELLOS) {
      await expect(
        footer.getByRole("img", { name: sello, exact: true }),
        `sello ${sello} en el footer`,
      ).toBeVisible();
    }

    // El texto plano anterior desapareció (lo reemplazan los sellos).
    await expect(footer.getByText("OXXO · SPEI · Mercado Pago")).toHaveCount(0);
  });
});

test.describe("Quick wins · header", () => {
  test("la barra superior muestra el umbral con 2 decimales: $5,000.00", async ({
    page,
  }) => {
    await page.goto("/");
    const header = page.getByRole("banner");
    // La barra es la marquesina: el aviso se lee una vez (la copia es aria-hidden).
    // `pesos(5000)` → "$5,000.00" (el viejo "$5,000" sin decimales ya no).
    await expect(
      header.getByRole("listitem").filter({ hasText: "Envío gratis en compras desde $5,000.00" }),
    ).toHaveCount(1);
  });
});

test.describe("Quick wins · tarjetas de producto", () => {
  test('las tarjetas de contado muestran el CTA "Ver producto"', async ({
    page,
  }) => {
    await page.goto("/catalogo");

    // CTA visible honesto: la tarjeta navega a la ficha, no agrega al carrito.
    await expect(
      page.getByText("Ver producto", { exact: true }).first(),
    ).toBeVisible();

    // El aria-label del enlace describe la MISMA acción que el texto visible.
    const enlaces = page.locator('a[aria-label^="Ver producto: "]');
    expect(await enlaces.count()).toBeGreaterThan(0);
    const href = await enlaces.first().getAttribute("href");
    expect(href).toMatch(/^\/producto\/.+/);
  });
});
