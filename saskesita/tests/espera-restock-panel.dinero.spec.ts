/**
 * E2E del bloque "Gente esperando reabastecimiento" en `/panel/inventario`.
 *
 * Es la otra mitad de la feature: capturar la demanda solo sirve si la dueña
 * puede VERLA para decidir qué reabastecer. Se siembra un producto agotado con
 * tres personas en espera (una ya avisada) y se verifica que el panel reporte
 * los conteos correctos y distinga a quienes faltan por avisar.
 *
 * Corre en el proyecto `dinero` porque SIEMBRA datos; como ese proyecto no
 * define `storageState`, la sesión de admin se carga aquí desde
 * `tests/.auth/admin.json` (la guarda `auth.setup.ts`), igual que
 * `admin-flujo-pedido.dinero.spec.ts`. Se salta elegante sin esa sesión o sin
 * credenciales de la Supabase local.
 */
import "./helpers/setup-ws";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

const SESION_ADMIN = "tests/.auth/admin.json";
const HAY_SESION_ADMIN = existsSync(resolve(process.cwd(), SESION_ADMIN));

test.use({
  storageState: HAY_SESION_ADMIN ? SESION_ADMIN : { cookies: [], origins: [] },
});

let nombre: string;

test.describe("Panel · demanda en espera de reabastecimiento", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    const v = await crearVariante({ precio: 640, stock: 0 });

    const { data } = await admin()
      .from("productos")
      .select("nombre")
      .eq("id", v.productoId)
      .single();
    nombre = (data as { nombre: string }).nombre;

    // Tres interesados; a uno ya se le avisó, para verificar que el panel
    // separe "esperando" de "sin avisar".
    const { error } = await admin()
      .from("espera_restock")
      .insert([
        { variante_id: v.varianteId, email: `${MARCA}-a@saskesita.test` },
        { variante_id: v.varianteId, email: `${MARCA}-b@saskesita.test` },
        {
          variante_id: v.varianteId,
          email: `${MARCA}-c@saskesita.test`,
          avisado_en: new Date().toISOString(),
        },
      ]);
    if (error) throw new Error(`siembra de espera: ${error.message}`);
  });

  test.afterAll(async () => {
    await admin().from("espera_restock").delete().like("email", `${MARCA}%`);
    await limpiarTodo();
  });

  test("reporta cuánta gente espera, cuántos faltan por avisar y que sigue agotado", async ({
    page,
  }) => {
    await page.goto("/panel/inventario");

    const bloque = page.getByRole("region").filter({
      has: page.getByRole("heading", {
        name: "Gente esperando reabastecimiento",
      }),
    });
    const fila = page
      .getByRole("listitem")
      .filter({ hasText: nombre })
      .filter({ hasText: "esperando" })
      .first();

    await expect(fila).toBeVisible();
    await expect(fila).toContainText("3");
    await expect(fila).toContainText("esperando");
    await expect(fila, "uno ya fue avisado").toContainText("2 sin avisar");
    await expect(fila, "el producto no se ha reabastecido").toContainText(
      "agotado",
    );

    // El bloque explica para qué sirve la lista (no es solo un número suelto).
    await expect(bloque).toContainText("productos agotados");
  });
});
