/**
 * B7-bis T7 · P2/9 · «Hoy» sin pendientes: «Todo al día ✦» y su resumen, en el navegador.
 *
 * La base local compartida siempre trae pendientes de pedidos para la administradora y la auxiliar
 * (vaciar sus 13–23 colas sería mover todos los pedidos de la base); el almacén solo tiene dos:
 * stock bajo y «Avísame». Esta prueba aparta, SOLO mientras dura, lo que hoy le toca al almacén
 * (oculta esas variantes y marca esos «Avísame» como avisados) y lo devuelve tal cual al final.
 * Corre con el candado de la configuración EXCLUSIVO (tests/helpers/candado.ts): ninguna otra
 * prueba corre mientras tanto, así que nadie ve el catálogo con esas variantes ocultas.
 * El resumen con cifras de la administradora y la auxiliar se prueba contra la base en
 * tests/integracion/tareas-hoy.test.ts (resumen del día) y su texto en tests/unit/hoy-tareas.test.ts.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { crearAdmin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";
import { ir } from "./helpers/simulacion";

test.use({ configGlobal: "exclusivo" });

test.describe("E2E · B7-bis T7: «Hoy» sin pendientes (P2/9)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("sin pendientes, el almacén ve «Todo al día ✦» y «No tienes pendientes.»; en cuanto vuelve uno, sale su tarjeta", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const almacen = await crearAdmin("almacen");
    const ctx = await nuevoContexto(browser);
    const page = await ctx.newPage();
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    await entrarPorPantalla(page, almacen.email, almacen.password);

    // Una «Avísame» pendiente de una pieza con poco stock: se aparta y debe volver tal cual, sin
    // que reactivar su variante le encole el aviso (trg_variantes_avisame, 0049).
    const conAviso = await crearVariante({ precio: 150, stock: 2 });
    const [suya] = await consultaPg<{ id: string }>(
      "insert into public.avisame (tipo, variante_id, email) values ('reposicion', $1, $2) returning id",
      [conAviso.varianteId, `${MARCA}-hoy@saskesita.test`],
    );

    // Lo que hoy le toca al almacén (la misma condición que tareas_hoy, 0049), apartado un momento.
    // Primero las «Avísame» y luego las variantes: ocultas ya no son comprables y sus «Avísame» se
    // quedarían sin apartar; al reactivarlas, trg_variantes_avisame les encolaría el aviso.
    const avisados = await consultaPg<{ id: string }>(
      `update public.avisame a set avisado_en = now()
        where a.avisado_en is null and public._avisame_comprable(a)
       returning a.id`,
    );
    const ocultas = await consultaPg<{ id: string }>(
      `update public.variantes v set activo = false
         from public.inventario i, public.productos p
        where i.variante_id = v.id and p.id = v.producto_id and v.activo
          and p.estado = 'activo' and not p.es_preventa and i.stock_actual <= 3
       returning v.id`,
    );
    try {
      await ir(page, "/panel");
      const vacio = page.getByRole("region", { name: "Todo al día ✦" });
      await expect(vacio).toBeVisible();
      await expect(vacio).toContainText("No tienes pendientes.");
      await expect(page.getByRole("list", { name: "Tareas de hoy" })).toHaveCount(0);

      // Una variante con stock bajo le vuelve a dar una tarea: sale «Catálogo» y se va el estado vacío.
      await crearVariante({ precio: 150, stock: 1, nombre: `${MARCA} Vuelve una tarea` });
      await ir(page, "/panel");
      await expect(
        page.getByRole("list", { name: "Tareas de hoy" }).getByRole("heading", { name: /^Catálogo/ }),
      ).toBeVisible();
      await expect(page.getByRole("region", { name: "Todo al día ✦" })).toHaveCount(0);
    } finally {
      // Al revés: las variantes vuelven mientras sus «Avísame» siguen apartadas (el disparo no encola nada).
      await consultaPg("update public.variantes set activo = true where id = any($1::uuid[])", [ocultas.map((r) => r.id)]);
      await consultaPg("update public.avisame set avisado_en = null where id = any($1::uuid[])", [
        avisados.map((r) => r.id),
      ]);
      await ctx.close();
    }

    // Todo vuelve como estaba: la «Avísame» sigue pendiente y nadie le encoló el aviso.
    const [fin] = await consultaPg<{ avisado: boolean; avisos: number }>(
      `select a.avisado_en is not null as avisado,
              (select count(*)::int from public.avisos av
                where av.tipo = 'avisame_disponible' and av.datos->>'avisame_id' = a.id::text) as avisos
         from public.avisame a where a.id = $1`,
      [suya.id],
    );
    expect(fin).toEqual({ avisado: false, avisos: 0 });
  });
});
