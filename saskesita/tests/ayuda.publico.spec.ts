import { test, expect } from "./fixtures";
import { TIENDA_ENCENDIDA } from "./helpers/entorno";
import type { Page } from "@playwright/test";

/**
 * Centro de ayuda (`/ayuda`), sin sesión.
 *
 * La página lee tarifas y umbral de envío gratis de la MISMA configuración que
 * usa el checkout (`obtenerConfigCheckout`), así que este spec es el CANDADO
 * anti-desincronización: si lo que documenta /ayuda deja de coincidir con lo
 * que el checkout cobra de verdad, estas pruebas fallan.
 *
 * Las tarifas se comparan de forma CRUZADA (leídas de /ayuda y verificadas en
 * los radios del checkout) en vez de hardcodear montos: la fuente de verdad es
 * la tabla `configuracion` de la BD local, no las constantes del código.
 */

/** Clave del carrito en localStorage (misma que usa la app). */
const CLAVE_CARRITO = "saskesita_carrito_v1";

/** Renglón de contado por debajo del umbral de envío gratis, para que el
 *  checkout muestre las tarifas reales (y no "Gratis"). */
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

/** Formato estricto de `pesos()`: $ + miles con coma + SIEMPRE 2 decimales. */
const FORMATO_PESOS = /^\$\d{1,3}(,\d{3})*\.\d{2}$/;

/** Escapa un literal para usarlo dentro de una RegExp. */
const escaparRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Lee la tabla de tarifas de /ayuda como { Paquetería: "$xxx.xx" }. */
async function leerTarifasDeAyuda(page: Page): Promise<Record<string, string>> {
  const filas = page.locator("table tbody tr");
  await expect(filas).toHaveCount(3);

  const tarifas: Record<string, string> = {};
  for (let i = 0; i < 3; i++) {
    const celdas = filas.nth(i).locator("td");
    const nombre = ((await celdas.nth(0).textContent()) ?? "").trim();
    const tarifa = ((await celdas.nth(1).textContent()) ?? "").trim();
    tarifas[nombre] = tarifa;
  }
  return tarifas;
}

test.describe("Ayuda (/ayuda)", () => {
  test("muestra el título y sus tres secciones principales", async ({
    page,
  }) => {
    await page.goto("/ayuda");

    await expect(
      page.getByRole("heading", { level: 1, name: "Ayuda" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Cómo comprar" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Envíos y pagos" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Preguntas frecuentes" }),
    ).toBeVisible();
  });

  test("la tabla de tarifas lista las 3 paqueterías con formato de pesos (2 decimales)", async ({
    page,
  }) => {
    await page.goto("/ayuda");

    await expect(
      page.getByRole("heading", { name: "Tarifas de envío" }),
    ).toBeVisible();

    const tarifas = await leerTarifasDeAyuda(page);

    // Mismas paqueterías y mismo orden que el checkout.
    expect(Object.keys(tarifas)).toEqual([
      "Estafeta",
      "FedEx",
      "Correos de México",
    ]);

    // Cada tarifa usa `pesos()`: "$200.00", nunca "$200" ni "200".
    for (const tarifa of Object.values(tarifas)) {
      expect(tarifa).toMatch(FORMATO_PESOS);
    }
  });

  test("el umbral de envío gratis se muestra como $5,000.00 MXN (2 decimales)", async ({
    page,
  }) => {
    await page.goto("/ayuda");

    await expect(page.getByText("Envío gratis", { exact: true })).toBeVisible();
    // `pesos(5000)` → "$5,000.00"; el texto viejo "$5,000" (sin decimales) ya no existe.
    await expect(page.getByText("$5,000.00 MXN")).toBeVisible();
  });

  test("CANDADO: la tabla de /ayuda muestra EXACTAMENTE las tarifas que cobra el checkout", async ({
    page,
  }) => {
    // 1) Tarifas documentadas en /ayuda.
    await page.goto("/ayuda");
    const tarifas = await leerTarifasDeAyuda(page);

    // 2) Carrito sembrado por debajo del umbral para ver las tarifas reales.
    await page.addInitScript(
      ([clave, datos]) => {
        window.localStorage.setItem(clave as string, JSON.stringify(datos));
      },
      [CLAVE_CARRITO, [ARTICULO_CONTADO]] as const,
    );
    await page.goto("/checkout");

    // 3) El nombre accesible de cada radio de paquetería (= texto de su label,
    //    que incluye la tarifa formateada con `pesos()`) debe contener el MISMO
    //    monto que documenta /ayuda. Si alguien cambia la config y /ayuda no lo
    //    refleja (o viceversa), esto falla.
    const radios: Record<string, RegExp> = {
      Estafeta: /Estafeta/,
      FedEx: /FedEx/,
      "Correos de México": /Correos de México/,
    };
    for (const [nombre, patron] of Object.entries(radios)) {
      const radio = page.getByRole("radio", { name: patron });
      await expect(radio).toBeVisible();
      await expect(radio).toHaveAccessibleName(
        new RegExp(escaparRegex(tarifas[nombre])),
      );
    }
  });

  test("las preguntas frecuentes cubren preventas, tiempos y puntos", async ({
    page,
  }) => {
    await page.goto("/ayuda");

    // Con la tienda encendida (B7 T2), las preguntas fase 3 de docs/legal §5.
    await expect(
      page.getByRole("heading", {
        name: TIENDA_ENCENDIDA ? "¿Cómo funciona una preventa?" : "¿Qué es una preventa?",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "¿Cuánto tarda en llegar mi pedido?" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "¿Cómo funcionan los puntos?" }),
    ).toBeVisible();

    // Detalles clave de la respuesta de preventa: los anticipos. Con la tienda encendida, la
    // respuesta 5 de docs/legal §5 (B7-bis T2: antes no se revisaba nada en su lugar).
    if (TIENDA_ENCENDIDA) {
      await expect(
        page.getByText(
          "Apartas la pieza con el anticipo mínimo que indica la ficha (un monto o un porcentaje); puedes adelantar más o pagarla completa.",
          { exact: false },
        ),
      ).toBeVisible();
    } else {
      await expect(page.getByText(/30%, 50% o 100%/)).toBeVisible();
    }
    await expect(page.getByText(/1 punto equivale a \$1 MXN/)).toBeVisible();
  });

  test("lista los métodos de pago y enlaza a /contacto", async ({ page }) => {
    await page.goto("/ayuda");

    await expect(
      page.getByRole("heading", { name: "Métodos de pago" }),
    ).toBeVisible();
    // Solo se afirman los métodos SIEMPRE disponibles: el punto de Mercado Pago
    // es condicional (aparece únicamente con MERCADOPAGO_ACCESS_TOKEN) y SPEI se
    // retiró de la copy porque el checkout no lo ofrece.
    if (TIENDA_ENCENDIDA) {
      // Los textos fase 3 de docs/legal §5 (B7 T2).
      await expect(page.getByText(/^Transferencia: te damos los datos al confirmar/)).toBeVisible();
      await expect(page.getByText(/^Pago contra entrega: solo en Acapulco y solo para piezas en existencia/)).toBeVisible();
    } else {
      await expect(page.getByText("Transferencia bancaria:")).toBeVisible();
      // Contra entrega con su restricción geográfica real.
      await expect(page.getByText("Pago contra entrega:")).toBeVisible();
      await expect(page.getByText("solo en Acapulco")).toBeVisible();
    }

    // El cierre de la página enlaza a la página de contacto (la apertura, con la
    // mascota «Al teléfono», trae otro enlace igual: por eso `.last()`).
    const contacto = page
      .getByRole("main")
      .getByRole("link", { name: "Contacto" })
      .last();
    await expect(contacto).toHaveAttribute("href", "/contacto");
  });
});
