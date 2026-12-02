/**
 * Fase 4 · demanda de «Avísame» en el panel de Inventario (del PR #68).
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe("Panel · demanda de «Avísame»", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("Inventario muestra cuántas personas esperan cada pieza agotada", async ({ page }) => {
    const v = await crearVariante({ precio: 120, stock: 0 });
    for (const n of [1, 2])
      await consultaPg("insert into public.avisame (tipo, variante_id, email) values ('reposicion', $1, $2)", [
        v.varianteId,
        `${MARCA}-panel${n}@saskesita.test`,
      ]);
    await page.goto("/panel/inventario");
    const bloque = page.getByRole("region", { name: "Gente esperando con «Avísame»" });
    await expect(bloque.getByRole("listitem").filter({ hasText: `${MARCA} Producto` })).toContainText(
      "2 esperando · 2 sin avisar · agotado",
    );
  });
});
