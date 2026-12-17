import { test, expect } from "./fixtures";

/**
 * Costos de envío visibles ANTES del checkout:
 *
 *  1. Ficha de producto: bloque con las tarifas por paquetería y el umbral de
 *     envío gratis, leídos de la MISMA configuración que cobra el checkout.
 *  2. Carrito: barra de progreso hacia el envío gratis, con el mensaje como
 *     texto real (no solo color) y la barra anunciada como `progressbar`.
 *
 * El caso 1 incluye un CANDADO anti-desincronización: compara los montos que
 * muestra la ficha contra los del selector de paquetería del checkout, sin
 * fijar cifras (así sigue siendo válido si la administradora cambia tarifas).
 *
 * No crea datos: usa el producto del seed y el carrito vive en localStorage.
 */

/** Producto de contado del seed, estable para la ficha. */
const SLUG = "figura-nendoroid-sakura";
const VARIANTE = "c1000000-0000-0000-0000-000000000001";
const CLAVE_CARRITO = "saskesita_carrito_v1";

/**
 * Artículo de carrito (forma de `ArticuloCarrito`). El precio debe ser el real
 * de la semilla ($850): desde B2 T7 el carrito se pone al día con la BD.
 */
function articulo(precio: number, cantidad = 1) {
  return {
    varianteId: VARIANTE,
    slug: SLUG,
    nombre: "Figura Nendoroid Sakura",
    categoria: "Figura",
    emoji: "🎎",
    varianteDesc: null,
    precio,
    esPreventa: false,
    anticipoPct: null,
    cantidad,
    stockMax: 50,
  };
}

/** Deja el carrito sembrado y las cookies aceptadas antes de navegar. */
async function conCarrito(
  page: import("@playwright/test").Page,
  precio: number,
  cantidad = 1,
) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("saskesita_cookies_v1", "1");
    } catch {
      /* sin storage */
    }
  });
  await page.addInitScript(
    ([clave, art]) =>
      window.localStorage.setItem(clave as string, JSON.stringify([art])),
    [CLAVE_CARRITO, articulo(precio, cantidad)] as const,
  );
}

/** Extrae los montos ($1,234.00) de un texto, en orden de aparición. */
function montos(texto: string): string[] {
  return texto.match(/\$[\d,]+\.\d{2}/g) ?? [];
}

test.describe("Costos de envío en la ficha de producto", () => {
  test("muestra las tres paqueterías con su tarifa y el umbral de envío gratis", async ({
    page,
  }) => {
    await page.goto(`/producto/${SLUG}`);

    const bloque = page.getByRole("region", { name: "Costos de envío" });

    await expect(bloque).toBeVisible();
    await expect(bloque.getByText("Estafeta")).toBeVisible();
    await expect(bloque.getByText("FedEx")).toBeVisible();
    await expect(bloque.getByText("Correos de México")).toBeVisible();

    // Una tarifa por paquetería + el umbral de envío gratis.
    const texto = (await bloque.textContent()) ?? "";
    expect(montos(texto).length).toBeGreaterThanOrEqual(4);

    await expect(bloque.getByText(/Envío gratis/)).toBeVisible();
    // El aviso de Acapulco enlaza a los puntos de entrega del T&C.
    await expect(
      bloque.getByRole("link", { name: "puntos de entrega" }),
    ).toHaveAttribute("href", "/legal/terminos");
  });

  test("CANDADO: las tarifas de la ficha son las mismas que cobra el checkout", async ({
    page,
  }) => {
    // 1) Tarifas anunciadas en la ficha.
    await page.goto(`/producto/${SLUG}`);
    const bloque = page.getByRole("region", { name: "Costos de envío" });
    const enFicha = montos((await bloque.textContent()) ?? "");
    expect(enFicha.length).toBeGreaterThanOrEqual(4);
    const [estafeta, fedex, correos] = enFicha;

    // 2) Tarifas que realmente cobra el checkout (subtotal bajo el umbral para
    //    que ninguna quede en $0.00 por envío gratis).
    await conCarrito(page, 850);
    await page.goto("/checkout");

    await expect(
      page.getByRole("radio", { name: /Estafeta/ }),
    ).toHaveAccessibleName(new RegExp(estafeta.replace(/[$.]/g, "\\$&")));
    await expect(
      page.getByRole("radio", { name: /FedEx/ }),
    ).toHaveAccessibleName(new RegExp(fedex.replace(/[$.]/g, "\\$&")));
    await expect(
      page.getByRole("radio", { name: /Correos de México/ }),
    ).toHaveAccessibleName(new RegExp(correos.replace(/[$.]/g, "\\$&")));
  });
});

test.describe("Barra de envío gratis en el carrito", () => {
  test("con el subtotal bajo el umbral dice cuánto falta y avanza la barra", async ({
    page,
  }) => {
    await conCarrito(page, 850);
    await page.goto("/carrito");

    // Mensaje en texto real (accesible sin depender del color).
    await expect(page.getByText(/Te faltan .* para el envío gratis/)).toBeVisible();

    const barra = page.getByRole("progressbar", {
      name: "Progreso hacia el envío gratis",
    });
    await expect(barra).toBeVisible();
    const avance = Number(await barra.getAttribute("aria-valuenow"));
    expect(avance).toBeGreaterThan(0);
    expect(avance).toBeLessThan(100);
  });

  test("al alcanzar el umbral anuncia que el envío ya es gratis", async ({
    page,
  }) => {
    // 12 piezas de $850 ($10,200, todo el stock de la semilla): sobre el umbral
    // de la semilla ($5,000). El precio es el real: el carrito se pone al día (B2 T7).
    await conCarrito(page, 850, 12);
    await page.goto("/carrito");

    await expect(page.getByText("¡Tu envío es gratis!")).toBeVisible();
    await expect(
      page.getByText(/Te faltan .* para el envío gratis/),
    ).toHaveCount(0);

    const barra = page.getByRole("progressbar", {
      name: "Progreso hacia el envío gratis",
    });
    await expect(barra).toHaveAttribute("aria-valuenow", "100");
  });
});
