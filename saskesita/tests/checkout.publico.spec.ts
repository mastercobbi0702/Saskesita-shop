import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

/**
 * Pruebas E2E del checkout (`/checkout`), sin sesión y SIN crear pedidos.
 *
 * El carrito vive en localStorage (clave `saskesita_carrito_v1`). Para que cada
 * prueba sea determinista y aislada, sembramos el carrito directamente en
 * localStorage con un init script antes de cargar la página, en vez de pasar
 * por la ficha de producto. El estado vacío se prueba limpiando el storage.
 *
 * IMPORTANTE: no se confirma ningún pedido válido. Las pruebas se detienen en
 * la validación del formulario; nunca se llega a crear registros en la BD.
 */

const CLAVE = "saskesita_carrito_v1";

/** Un renglón de contado (figura Sakura, $850) sembrado en el carrito. */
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
 * Siembra el carrito en localStorage antes de cargar la página y navega a
 * `/checkout`. Si `articulos` es vacío, deja el carrito limpio (estado vacío).
 */
async function irAlCheckout(
  page: Page,
  articulos: Array<Record<string, unknown>> = [ARTICULO_CONTADO],
): Promise<void> {
  await page.addInitScript(
    ([clave, datos]) => {
      try {
        if ((datos as unknown[]).length === 0) {
          window.localStorage.removeItem(clave as string);
        } else {
          window.localStorage.setItem(clave as string, JSON.stringify(datos));
        }
      } catch {
        /* storage no disponible */
      }
    },
    [CLAVE, articulos] as const,
  );
  await page.goto("/checkout");
}

test.describe("Checkout", () => {
  test("con el carrito vacío muestra el estado vacío", async ({ page }) => {
    await irAlCheckout(page, []);

    await expect(
      page.getByRole("heading", { name: "Tu carrito está vacío" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Ver catálogo" }),
    ).toHaveAttribute("href", "/catalogo");
  });

  // Regresión auditoría 2026-10: a 390px el indicador de pasos (~411px)
  // ensanchaba la página a 426–433px y cortaba "1 Datos" por la izquierda.
  for (const ancho of [360, 390, 414]) {
    test(`en móvil (${ancho}px) no hay desborde horizontal`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: ancho, height: 844 });
      await irAlCheckout(page);
      await expect(
        page.getByRole("heading", { name: "Tu pedido" }),
      ).toBeVisible();

      const medida = await page.evaluate(() => {
        // El contenedor mide lo que su padre; lo que desborda son sus hijos
        // (centrados, sobresalen por ambos lados): medimos el primero y el último.
        const pasos = document.querySelector('[aria-current="step"]')
          ?.parentElement as HTMLElement | null;
        const primero = pasos?.firstElementChild?.getBoundingClientRect();
        const ultimo = pasos?.lastElementChild?.getBoundingClientRect();
        return {
          documento: document.documentElement.scrollWidth,
          pasosIzq: primero?.left ?? -1,
          pasosDer: ultimo?.right ?? Infinity,
        };
      });
      expect(medida.documento).toBeLessThanOrEqual(ancho);
      expect(medida.pasosIzq).toBeGreaterThanOrEqual(0);
      expect(medida.pasosDer).toBeLessThanOrEqual(ancho);
      // La etiqueta del paso actual sigue visible; las demás, para lector de pantalla.
      await expect(page.locator('[aria-current="step"]')).toContainText("Pago");
    });
  }

  test("muestra los 3 bloques: Datos, Envío y Pago", async ({ page }) => {
    await irAlCheckout(page);

    await expect(
      page.getByRole("heading", { name: "Tus datos" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Envío" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Método de pago" }),
    ).toBeVisible();
  });

  test("selector de paquetería con sus tarifas (subtotal < $5,000)", async ({
    page,
  }) => {
    await irAlCheckout(page);

    // Estafeta / FedEx / Correos, cada uno con su tarifa del seed. Las opciones
    // son radios accesibles (<input type="radio"> dentro de un <label> que
    // incluye nombre, descripción y tarifa). La tarifa también aparece en el
    // resumen, así que en vez de buscarla suelta (ambiguo) verificamos que forme
    // parte del NOMBRE ACCESIBLE del radio (= texto de su label).
    const estafeta = page.getByRole("radio", { name: /Estafeta/ });
    const fedex = page.getByRole("radio", { name: /FedEx/ });
    const correos = page.getByRole("radio", { name: /Correos de México/ });

    await expect(estafeta).toBeVisible();
    await expect(fedex).toBeVisible();
    await expect(correos).toBeVisible();

    await expect(estafeta).toHaveAccessibleName(/\$?200\.00/);
    await expect(fedex).toHaveAccessibleName(/\$?250\.00/);
    await expect(correos).toHaveAccessibleName(/\$?100\.00/);
  });

  test("métodos de pago: MP oculto sin credenciales, quedan los manuales", async ({
    page,
  }) => {
    await irAlCheckout(page);

    // Sin MERCADOPAGO_ACCESS_TOKEN (entorno de pruebas) la opción de tarjeta/MP
    // se OCULTA para no crear pedidos sin cobro. Reaparece sola al definir el
    // token. SPEI sigue oculto (sin flujo de conciliación).
    await expect(
      page.getByText("Tarjeta / Meses sin intereses / OXXO"),
    ).toHaveCount(0);
    await expect(
      page.getByText("Transferencia manual", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Pago contra entrega")).toBeVisible();
  });

  test("el resumen muestra subtotal, envío y 'A pagar hoy'", async ({
    page,
  }) => {
    await irAlCheckout(page);

    await expect(page.getByText("Subtotal", { exact: true })).toBeVisible();
    // "Envío" aparece como encabezado y en el resumen; basta con que se vea.
    await expect(page.getByText(/^Envío/).first()).toBeVisible();
    await expect(page.getByText("A pagar hoy")).toBeVisible();
  });

  test("envío gratis cuando el subtotal alcanza $5,000", async ({ page }) => {
    // 6 × $850 = $5,100 ≥ umbral $5,000 → envío gratis.
    await irAlCheckout(page, [{ ...ARTICULO_CONTADO, cantidad: 6 }]);

    // Las paqueterías muestran "Gratis" en lugar de su tarifa.
    await expect(page.getByText("Gratis").first()).toBeVisible();
    await expect(page.getByText(/envío gratis/i)).toBeVisible();
  });

  test("contra entrega: deshabilitado sin CP de Acapulco, se habilita con 39300", async ({
    page,
  }) => {
    await irAlCheckout(page);

    const contraEntrega = page.getByRole("radio", {
      name: /Pago contra entrega/,
    });

    // Sin CP, el método solo-Acapulco está deshabilitado.
    await expect(contraEntrega).toBeDisabled();

    // Al escribir un CP de Acapulco se habilita.
    await page.getByPlaceholder("39300").fill("39300");
    await expect(contraEntrega).toBeEnabled();
  });

  test("validación: nombre vacío muestra 'Escribe tu nombre.'", async ({
    page,
  }) => {
    await irAlCheckout(page);

    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await expect(page.getByText("Escribe tu nombre.")).toBeVisible();
  });

  test("validación: correo inválido muestra 'Escribe un correo válido.'", async ({
    page,
  }) => {
    await irAlCheckout(page);

    await page.getByPlaceholder("Tu nombre completo").fill("Ana López");
    // Correo sin '@' → inválido.
    await page.getByPlaceholder("correo@ejemplo.com").fill("ana-sin-arroba");
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await expect(page.getByText("Escribe un correo válido.")).toBeVisible();
  });

  test("validación: dirección incompleta muestra 'Completa tu dirección de envío.'", async ({
    page,
  }) => {
    await irAlCheckout(page);

    await page.getByPlaceholder("Tu nombre completo").fill("Ana López");
    await page.getByPlaceholder("correo@ejemplo.com").fill("ana@example.com");
    // Sin dirección (calle/ciudad/estado/cp vacíos).
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await expect(
      page.getByText("Completa tu dirección de envío."),
    ).toBeVisible();
  });
});
