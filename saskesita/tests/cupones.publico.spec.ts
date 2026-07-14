import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";

/**
 * Cupones en el checkout (`/checkout`), sin sesión y SIN completar compras.
 *
 * El campo de cupón vive en el resumen del checkout y solo aparece cuando el
 * carrito NO lleva preventa. Al aplicar, llama a la Server Action
 * `previsualizarCuponAction` → RPC `previsualizar_cupon` (solo LECTURA: no
 * consume usos ni crea registros). Un código inexistente devuelve el motivo
 * "Cupón no válido.".
 *
 * IMPORTANTE: aquí nunca se confirma un pedido. La compra real CON cupón se
 * cubre en la suite `.dinero`.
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

/** Un renglón de PREVENTA (figura premium, $4,500, anticipo 50%). */
const ARTICULO_PREVENTA = {
  varianteId: "c1000000-0000-0000-0000-000000000009",
  slug: "figura-premium-edicion-limitada",
  nombre: "Figura Premium Edición Limitada",
  categoria: "Figura",
  emoji: "🎁",
  varianteDesc: null,
  precio: 4500,
  esPreventa: true,
  anticipoPct: 50,
  cantidad: 1,
  stockMax: 99,
};

/** Siembra el carrito en localStorage y navega a `/checkout` (mismo patrón
 *  que `checkout.publico.spec.ts`). */
async function irAlCheckout(
  page: Page,
  articulos: Array<Record<string, unknown>> = [ARTICULO_CONTADO],
): Promise<void> {
  await page.addInitScript(
    ([clave, datos]) => {
      try {
        window.localStorage.setItem(clave as string, JSON.stringify(datos));
      } catch {
        /* storage no disponible */
      }
    },
    [CLAVE, articulos] as const,
  );
  await page.goto("/checkout");
}

test.describe("Cupones en el checkout", () => {
  test("el campo de cupón existe y 'Aplicar' solo se habilita con texto", async ({
    page,
  }) => {
    await irAlCheckout(page);

    const campo = page.getByLabel("¿Tienes un cupón?");
    const aplicar = page.getByRole("button", { name: "Aplicar" });

    await expect(campo).toBeVisible();
    await expect(campo).toHaveAttribute("placeholder", "CÓDIGO");

    // Vacío → deshabilitado; con texto → habilitado; solo espacios → deshabilitado.
    await expect(aplicar).toBeDisabled();
    await campo.fill("HOLA10");
    await expect(aplicar).toBeEnabled();
    await campo.fill("   ");
    await expect(aplicar).toBeDisabled();
  });

  test("un código inexistente muestra 'Cupón no válido.' y no aplica descuento", async ({
    page,
  }) => {
    await irAlCheckout(page);

    // Marca única para garantizar que el código NO existe en la BD local.
    await page.getByLabel("¿Tienes un cupón?").fill(`QA-NOEXISTE-${Date.now()}`);
    await page.getByRole("button", { name: "Aplicar" }).click();

    // El motivo exacto viene de la RPC `previsualizar_cupon`.
    await expect(page.getByText("Cupón no válido.")).toBeVisible();

    // No aparece ni el estado "aplicado" ni el renglón de descuento del resumen.
    await expect(page.getByText(/Cupón .+ aplicado/)).toHaveCount(0);
    await expect(page.getByText(/^Descuento \(/)).toHaveCount(0);
  });

  test("el error de cupón no rompe el resto del formulario de checkout", async ({
    page,
  }) => {
    await irAlCheckout(page);

    // Provocamos el error de cupón…
    const campo = page.getByLabel("¿Tienes un cupón?");
    await campo.fill("QA-CUPON-FANTASMA");
    await page.getByRole("button", { name: "Aplicar" }).click();
    await expect(page.getByText("Cupón no válido.")).toBeVisible();

    // …y el checkout sigue validando con normalidad (sin nombre → su error).
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await expect(page.getByText("Escribe tu nombre.")).toBeVisible();

    // El campo de cupón sigue presente y editable para reintentar.
    await expect(campo).toBeEditable();
  });

  test("con preventa en el carrito el bloque de cupón no se muestra", async ({
    page,
  }) => {
    await irAlCheckout(page, [ARTICULO_PREVENTA]);

    // El carrito con preventa sí carga (aviso de anticipo visible)…
    await expect(page.getByText(/Llevas preventa/)).toBeVisible();

    // …pero el cupón no aplica a preventas: el bloque no se renderiza.
    await expect(page.getByLabel("¿Tienes un cupón?")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Aplicar" })).toHaveCount(0);
  });
});
