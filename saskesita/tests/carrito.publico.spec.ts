import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { TIENDA_ENCENDIDA } from "./helpers/entorno";

/**
 * Pruebas E2E del carrito (`/carrito`), sin sesión.
 *
 * El carrito vive en localStorage (clave `saskesita_carrito_v1`). Playwright crea
 * un contexto de navegador NUEVO para cada test, por lo que el localStorage ya
 * arranca vacío en cada prueba: el aislamiento está garantizado sin tener que
 * limpiar manualmente (y sin un init script, que borraría el carrito en cada
 * navegación posterior dentro del mismo test).
 *
 * No se crean pedidos: estas pruebas solo manipulan el estado del carrito.
 */

const SLUG_SAKURA = "figura-nendoroid-sakura";
const SLUG_PREMIUM = "figura-premium-edicion-limitada";

/**
 * Clic en «Agregar al carrito» con la ficha ya hidratada. El botón sale habilitado en el HTML del
 * servidor: un clic que cae antes de hidratar se pierde, «¡Agregado al carrito!» nunca aparece y la
 * prueba cae a los 5 s (la flake de carrito.publico:74 con la máquina cargada). React marca el nodo
 * con `__reactProps$…` al hidratarlo; se espera esa marca, no un tiempo.
 */
async function agregarAlCarrito(page: Page): Promise<void> {
  const boton = page.getByRole("button", { name: "Agregar al carrito" });
  await expect
    .poll(() => boton.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$"))), { timeout: 20_000 })
    .toBe(true);
  await boton.click();
}

test.describe("Carrito", () => {
  test("carrito vacío muestra el estado vacío y el botón Ver catálogo", async ({
    page,
  }) => {
    await page.goto("/carrito");

    await expect(
      page.getByRole("heading", { name: "Tu carrito está vacío" }),
    ).toBeVisible();

    const verCatalogo = page.getByRole("link", { name: "Ver catálogo" });
    await expect(verCatalogo).toBeVisible();
    await expect(verCatalogo).toHaveAttribute("href", "/catalogo");
  });

  test("agregar desde la ficha confirma y actualiza el globo del header", async ({
    page,
  }) => {
    await page.goto(`/producto/${SLUG_SAKURA}`);

    await agregarAlCarrito(page);

    // Confirmación visible en la ficha.
    await expect(page.getByText("¡Agregado al carrito!")).toBeVisible();

    // El globo (🛒) del header refleja el conteo vía su aria-label.
    await expect(page.getByRole("link", { name: "Carrito (1)" })).toBeVisible();
  });

  test("navegar desde el catálogo a un producto y agregarlo", async ({
    page,
  }) => {
    // Se BUSCA el producto del seed en vez de tomar el primero de la rejilla:
    // el catálogo ordena por más reciente, así que los productos que siembran
    // en paralelo los specs del proyecto `dinero` quedaban de primeros y el
    // test aterrizaba en una preventa, cuyo botón dice "Apartar con $X".
    // Sakura es de contado, con variante única sin talla ni color, así que el
    // botón siempre es "Agregar al carrito".
    await page.goto("/catalogo?q=Sakura");

    const primero = page.locator('a[href^="/producto/"]').first();
    await expect(primero).toBeVisible();
    await primero.click();

    await expect(page).toHaveURL(/\/producto\/figura-nendoroid-sakura/);
    await expect(page.getByRole("button", { name: "Agregar al carrito" })).toBeEnabled();
    await agregarAlCarrito(page);

    await expect(page.getByText("¡Agregado al carrito!")).toBeVisible();
    // El globo muestra al menos 1.
    await expect(
      page.getByRole("link", { name: /^Carrito \(\d+\)$/ }),
    ).toBeVisible();
  });

  test("renglón del producto con nombre y precio en /carrito", async ({
    page,
  }) => {
    await page.goto(`/producto/${SLUG_SAKURA}`);
    await agregarAlCarrito(page);
    await expect(page.getByText("¡Agregado al carrito!")).toBeVisible();

    await page.goto("/carrito");

    await expect(
      page.getByRole("heading", { name: "Figura Nendoroid Sakura" }),
    ).toBeVisible();
    // El precio unitario del renglón.
    await expect(page.getByText("$850.00").first()).toBeVisible();
  });

  test("el control de cantidad cambia número y subtotal", async ({ page }) => {
    await page.goto(`/producto/${SLUG_SAKURA}`);
    await agregarAlCarrito(page);
    await expect(page.getByText("¡Agregado al carrito!")).toBeVisible();

    await page.goto("/carrito");

    // Subtotal inicial con 1 unidad.
    await expect(page.getByText("$850.00").first()).toBeVisible();

    // Sube a 2 unidades.
    await page.getByRole("button", { name: "Agregar una unidad" }).click();
    await expect(page.getByText("Subtotal (2 artículos)")).toBeVisible();
    await expect(page.getByText("$1,700.00").first()).toBeVisible();
    // El globo del header sube a 2.
    await expect(page.getByRole("link", { name: "Carrito (2)" })).toBeVisible();

    // Baja a 1 unidad de nuevo.
    await page.getByRole("button", { name: "Quitar una unidad" }).click();
    await expect(page.getByText("Subtotal (1 artículo)")).toBeVisible();
  });

  test("Quitar elimina el renglón y deja el carrito vacío", async ({
    page,
  }) => {
    await page.goto(`/producto/${SLUG_SAKURA}`);
    await agregarAlCarrito(page);
    await expect(page.getByText("¡Agregado al carrito!")).toBeVisible();

    await page.goto("/carrito");
    await expect(
      page.getByRole("heading", { name: "Figura Nendoroid Sakura" }),
    ).toBeVisible();

    // El nombre accesible incluye el producto ("Quitar X del carrito") para
    // distinguir el botón de cada renglón (WCAG 4.1.2); por eso no es exacto.
    await page
      .getByRole("button", { name: /^Quitar .+ del carrito$/ })
      .click();

    await expect(
      page.getByRole("heading", { name: "Tu carrito está vacío" }),
    ).toBeVisible();
  });

  test("enlaces 'Ir a pagar' y 'Seguir comprando'", async ({ page }) => {
    await page.goto(`/producto/${SLUG_SAKURA}`);
    await agregarAlCarrito(page);
    await expect(page.getByText("¡Agregado al carrito!")).toBeVisible();

    await page.goto("/carrito");

    await expect(
      page.getByRole("link", { name: /Ir a pagar/ }),
    ).toHaveAttribute("href", "/checkout");
    await expect(
      page.getByRole("link", { name: /Seguir comprando/ }),
    ).toHaveAttribute("href", "/catalogo");
  });

  test("el carrito sobrevive a recargar la página (localStorage)", async ({
    page,
  }) => {
    await page.goto(`/producto/${SLUG_SAKURA}`);
    await agregarAlCarrito(page);
    await expect(page.getByText("¡Agregado al carrito!")).toBeVisible();

    await page.goto("/carrito");
    await expect(
      page.getByRole("heading", { name: "Figura Nendoroid Sakura" }),
    ).toBeVisible();

    await page.reload();

    // Tras recargar, el producto y el conteo siguen ahí.
    await expect(
      page.getByRole("heading", { name: "Figura Nendoroid Sakura" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Carrito (1)" })).toBeVisible();
  });

  test("producto en preventa muestra el bloque de anticipo/saldo en el resumen", async ({
    page,
  }) => {
    await page.goto(`/producto/${SLUG_PREMIUM}`);

    // En preventa el CTA es "Apartar con $X".
    await page.getByRole("button", { name: /^Apartar con \$/ }).click();
    await expect(page.getByText("¡Agregado al carrito!")).toBeVisible();

    await page.goto("/carrito");

    // El resumen muestra el bloque de anticipo y el saldo posterior. Con la tienda encendida
    // (B7 T2), con el texto de docs/legal §3.4.
    if (TIENDA_ENCENDIDA) {
      await expect(
        page.getByText(
          /^Hoy pagas \$[\d,]+\.\d{2} \(anticipos y piezas en existencia; el envío se suma en el pago\)\. Cuando llegue la preventa pagarás \$[\d,]+\.\d{2}\.$/,
        ),
      ).toBeVisible();
    } else {
      await expect(page.getByText("Hoy pagas el anticipo:")).toBeVisible();
      await expect(page.getByText("Saldo a liquidar después:")).toBeVisible();
    }
  });
});
