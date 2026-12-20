/**
 * 3h · Ficha y carrito (A.5): «País de origen» en lugar de «Pieza original
 * importada de Japón», «Detalles del empaque» de la variante y el anticipo
 * mínimo por monto. Son datos, no copia legal: se ven con o sin la bandera.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

async function slugDe(productoId: string): Promise<string> {
  const { data } = await admin().from("productos").select("slug").eq("id", productoId).single();
  return data!.slug as string;
}

test.describe("E2E · ficha fase 3: país, empaque y anticipo por monto (3h)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("país de origen y detalles del empaque en la ficha y en el carrito", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 5, detallesEmpaque: "Caja con esquina golpeada" });
    await admin().from("productos").update({ pais_origen: "China" }).eq("id", v.productoId);

    await page.goto(`/producto/${await slugDe(v.productoId)}`);
    await expect(page.getByText("Fabricado en China")).toBeVisible();
    await expect(page.getByText(/importada de Japón/)).toHaveCount(0);
    await expect(page.getByText("Caja con esquina golpeada")).toBeVisible();
    // D/H12: la de contado sí ofrece contra entrega (sin Mercado Pago en pruebas).
    await expect(page.getByText("En Acapulco también puedes pagar contra entrega")).toBeVisible();
    await expect(page.getByText("Pago seguro: transferencia o pago contra entrega")).toBeVisible();

    await page.getByRole("button", { name: "Agregar al carrito" }).click();
    await page.goto("/carrito");
    await expect(page.getByText("Detalles del empaque: Caja con esquina golpeada")).toBeVisible();
  });

  test("sin país capturado no se promete un origen", async ({ page }) => {
    if (TIENDA_ENCENDIDA) {
      // Con la tienda encendida (B7 T2) no hay ficha activa sin país: la 0046 no la deja guardar (A/H13).
      await expect(crearVariante({ precio: 500, stock: 5, paisOrigen: null })).rejects.toThrow(/PAIS_ORIGEN_REQUERIDO/);
      return;
    }
    const v = await crearVariante({ precio: 500, stock: 5, paisOrigen: null });
    await page.goto(`/producto/${await slugDe(v.productoId)}`);
    await expect(page.getByText(/País de origen|importada de Japón/)).toHaveCount(0);
  });

  test("preventa con anticipo por monto: la ficha y el carrito dicen el mínimo", async ({ page }) => {
    const v = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoMinimoMonto: 250 });
    await page.goto(`/producto/${await slugDe(v.productoId)}`);
    await expect(page.getByText(/Hoy pagas el anticipo\s+mínimo de \$250\.00/)).toBeVisible();
    await page.getByRole("button", { name: "Apartar con $250.00" }).click();
    await page.goto("/carrito");
    await expect(page.getByText("Preventa · aparta con $250.00")).toBeVisible();
  });
});
