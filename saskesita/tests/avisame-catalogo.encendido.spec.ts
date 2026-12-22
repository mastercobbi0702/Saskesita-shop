/**
 * B7-bis T3 · «Avísame» con la tienda ENCENDIDA, desde la pantalla (área 2 de la matriz):
 *  - CAT-07/5 · en una preventa con el cupo lleno, la clienta se apunta en «Avísame si se libera un
 *    lugar»; en una cerrada, en «Avísame si abren más». Queda su suscripción del tipo correcto.
 *  - CAT-07/4 · con la ficha agotada abierta entran piezas: al enviar «Avísame», la pantalla dice
 *    «¡Ya hay piezas! Recarga la página para comprarla.» y no apunta a nadie (B7-ter T3, [12]; la
 *    acción, en tests/integracion/acciones-avisame.test.ts).
 *  - CAT-07/6 · la tarjeta agotada del catálogo dice «Avísame cuando vuelva».
 *  - CAT-05/6 · una variante agotada junto a otra con piezas: al cambiar de una a otra se alterna
 *    entre el formulario «Avísame cuando vuelva» y «Agregar al carrito» (apagada, en
 *    catalogo-recorrido.dinero.spec.ts).
 * Corre solo con PRUEBA_ENCENDIDO=1 (proyecto `encendido`, `--workers 1`):
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/avisame-catalogo.encendido.spec.ts
 * Cada página con su propia IP (el alta de «Avísame» tiene límite por IP) y cada correo único por
 * ejecución (B7-quater T2, [13]: el límite por correo es de 5 al día y MARCA es la misma en todo el
 * proceso: con --repeat-each=6 la sexta vuelta daba «demasiados intentos»). Limpia por MARCA.
 */
import "./helpers/setup-ws";
import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { admin } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { apartar, crearPreventaProducto } from "./helpers/fila";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });

// Con la tienda encendida crear_pedido exige la casilla de términos.
const CON_TERMINOS = { extra: { acepta_terminos: true } };

/** Un correo de esta ejecución: con MARCA (la limpieza borra por ella) y un sufijo que no se repite. */
const correoUnico = (que: string) => `${MARCA}-e2e-${que}-${randomUUID().slice(0, 8)}@saskesita.test`;

const productoDe = async (productoId: string) =>
  (await consultaPg<{ slug: string; nombre: string }>("select slug, nombre from public.productos where id = $1", [productoId]))[0];

test.describe("E2E · «Avísame» en la ficha y el catálogo con la tienda encendida (B7-bis T3)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });

  test("preventa con el cupo lleno o cerrada: se apunta desde la ficha y queda del tipo correcto (CAT-07/5)", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const lleno = await crearPreventaProducto({ cupo: 1 });
    await apartar(lleno.varianteId, 1, CON_TERMINOS);
    const cerrada = await crearPreventaProducto({ cierreEn: new Date(Date.now() - 60_000).toISOString() });

    for (const [p, formulario, cuando, tipo] of [
      [lleno, "Avísame si se libera un lugar", "si se libera un lugar", "preventa_lugar"],
      [cerrada, "Avísame si abren más", "si abren más lugares", "preventa_reabre"],
    ] as const) {
      const { slug, nombre } = await productoDe(p.productoId);
      const correo = correoUnico(tipo);
      await page.goto(`/producto/${slug}`);
      const form = page.getByRole("form", { name: formulario });
      await form.getByLabel(formulario).fill(correo);
      await form.getByRole("button", { name: "Avísame" }).click();
      await expect(page.getByRole("status").filter({ hasText: "¡Listo!" })).toHaveText(
        `¡Listo! Te escribimos una sola vez ${cuando}: ${nombre}.`,
      );
      await expect(form).toHaveCount(0);
      const filas = await consultaPg<{ tipo: string; producto_id: string; avisado_en: Date | null }>(
        "select tipo, producto_id, avisado_en from public.avisame where email = $1",
        [correo],
      );
      expect(filas, tipo).toEqual([{ tipo, producto_id: p.productoId, avisado_en: null }]);
    }
  });

  test("con la ficha agotada abierta entran piezas: «¡Ya hay piezas! Recarga…» y no apunta a nadie (CAT-07/4)", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 240, stock: 0 });
    const { slug } = await productoDe(v.productoId);
    const correo = correoUnico("yahay");
    await page.goto(`/producto/${slug}`);
    const form = page.getByRole("form", { name: "Avísame cuando vuelva" });
    const boton = form.getByRole("button", { name: "Avísame" });
    // El formulario ya hidratado: el mensaje lo pinta el estado de la acción en el navegador.
    await expect
      .poll(() => boton.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$"))), { timeout: 20_000 })
      .toBe(true);
    await form.getByLabel("Avísame cuando vuelva").fill(correo);
    // Mientras la clienta tiene la ficha abierta, entran existencias.
    await consultaPg("update public.inventario set stock_actual = 2 where variante_id = $1", [v.varianteId]);
    await boton.click();
    await expect(form.getByRole("alert")).toHaveText("¡Ya hay piezas! Recarga la página para comprarla.");
    await expect(page.getByRole("status").filter({ hasText: "¡Listo!" })).toHaveCount(0);
    expect(await consultaPg("select 1 from public.avisame where email = $1", [correo])).toHaveLength(0);
  });

  test("la tarjeta agotada del catálogo dice «Avísame cuando vuelva» (CAT-07/6)", async ({ page }) => {
    const agotada = `${MARCA} Tarjeta Agotada`;
    const conPiezas = `${MARCA} Tarjeta Con Piezas`;
    await crearVariante({ nombre: agotada, precio: 300, stock: 0 });
    await crearVariante({ nombre: conPiezas, precio: 300, stock: 2 });
    await page.goto(`/catalogo?q=${encodeURIComponent(`${MARCA} tarjeta`)}`);
    const tarjeta = page.getByRole("link", { name: `Ver producto: ${agotada} (Agotado · sin piezas)` });
    await expect(tarjeta.locator(".border-dorado")).toHaveText("Avísame cuando vuelva");
    await expect(page.getByRole("link", { name: `Ver producto: ${conPiezas}`, exact: true }).locator(".border-dorado")).toHaveText(
      "Ver producto",
    );
  });

  test("una variante agotada junto a otra con piezas alterna «Avísame» y «Agregar al carrito» (CAT-05/6)", async ({
    page,
  }) => {
    const u = await crearVariante({ precio: 350, stock: 0 });
    const { data: l, error } = await admin()
      .from("variantes")
      .insert({ producto_id: u.productoId, talla: "L", color: "Rosa", sku: `${MARCA}-mixta-enc-l-sku`, activo: true })
      .select("id")
      .single();
    if (error || !l) throw new Error(`variante L: ${error?.message}`);
    await admin().from("inventario").insert({ variante_id: l.id, stock_actual: 3, stock_reservado: 0 });

    await page.goto(`/producto/${(await productoDe(u.productoId)).slug}`);
    const avisame = page.getByRole("form", { name: "Avísame cuando vuelva" });
    const agregar = page.getByRole("button", { name: "Agregar al carrito" });
    for (const [talla, conPiezas] of [
      ["U", false],
      ["L", true],
      ["U", false],
    ] as const) {
      await page.locator("label").filter({ hasText: new RegExp(`^${talla}$`) }).click();
      await expect(page.getByRole("radio", { name: talla })).toBeChecked();
      if (conPiezas) {
        await expect(agregar).toBeEnabled();
        await expect(avisame).toHaveCount(0);
        await expect(page.getByText("Disponibilidad: ¡Últimas 3 piezas!")).toBeVisible();
      } else {
        await expect(avisame).toBeVisible();
        await expect(agregar).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Agotado" })).toHaveCount(0);
        await expect(page.getByText("Disponibilidad: Agotado")).toBeVisible();
      }
    }
  });
});
