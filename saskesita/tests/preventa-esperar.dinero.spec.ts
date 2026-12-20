/**
 * Revisión de B7 T8 · Preventas 4: las dos esperas de una preventa atrasada, en «Mi pedido» por el
 * enlace del pedido (sin sesión) y contra la base.
 *  - «Prefiero esperar» en la compensación por el retraso (A.4, decisión 12): la oferta queda sin
 *    efecto, la pieza sigue apartada y ya no se le vuelve a ofrecer. Elegir recarga la página: la
 *    tarjeta ya no sale y «Lo que sigue» dice que su pieza sigue apartada.
 *  - La tarjeta del mixto atrasado (A.1.1; docs/legal §3.8): «Esperar y recibir todo junto» no cambia
 *    nada; «Enviarme ya lo de existencia» crea el cobro del envío aparte y «Lo que sigue» lo pide.
 * Proyecto `dinero` (sin sesión). Pasa con la tienda apagada y con toda la suite encendida.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { crearPreventaProducto, verificar } from "./helpers/fila";
import { consultaPg } from "./helpers/pedido-confiable";
import { pedir } from "./helpers/pedido-y-pago";
import { fechaCentro } from "./helpers/preventas-bd";
import { propuestaRetraso } from "./helpers/reembolsos-e2e";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";
import { mxn } from "./helpers/simulacion";

test.describe("E2E · esperar una preventa atrasada (revisión de B7 T8, Preventas 4)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("«Prefiero esperar»: la oferta queda sin efecto, la pieza sigue apartada y la tarjeta se va", async ({ browser }) => {
    test.setTimeout(90_000);
    const { p, compensacionId } = await propuestaRetraso(jefa);
    const ofrecer = await jefa.sb.rpc("confirmar_ofertas_retraso", { p_ids: [compensacionId] });
    expect(ofrecer.error, ofrecer.error?.message).toBeNull();
    const [{ monto, estado }] = await consultaPg<{ monto: number; estado: string }>(
      "select (monto_de_pago + monto_de_saldo)::float8 as monto, estado::text as estado from public.compensaciones where id = $1",
      [compensacionId],
    );
    expect(estado).toBe("esperando_eleccion");

    const contexto = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await page.goto(`/p/${p.respuesta.token as string}`);
      const principal = page.getByRole("main");
      const tarjeta = principal.getByText(`Tienes ${mxn(monto)} a tu favor por el retraso de tu preventa`);
      await expect(tarjeta).toBeVisible();
      await principal.getByRole("radio", { name: "Prefiero esperar" }).check();
      await principal.getByRole("button", { name: "Continuar" }).click();

      // «Esperar» nunca pide código (necesitaCodigo): se registra al momento.
      await expect
        .poll(
          async () =>
            (
              await consultaPg<{ estado: string; opcion: string | null }>(
                "select estado::text as estado, opcion_elegida::text as opcion from public.compensaciones where id = $1",
                [compensacionId],
              )
            )[0],
          { timeout: 15_000 },
        )
        .toEqual({ estado: "sin_efecto", opcion: "esperar" });
      // La recarga quita la tarjeta (sin_efecto no sale en «Mi pedido») y dice que su pieza sigue apartada.
      await expect(tarjeta).toHaveCount(0, { timeout: 15_000 });
      await expect(principal.getByLabel("Código de 6 dígitos")).toHaveCount(0);
      await expect(principal).toContainText("Tu pieza está apartada. Te avisamos por correo cuando llegue.");

      const [pedido] = await consultaPg<{ estado: string; esperando: boolean; cancelados: number }>(
        `select pe.estado::text as estado, bool_and(i.espera_elegida_en is not null) as esperando,
                count(i.cancelado_en)::int as cancelados
           from public.pedidos pe join public.pedido_items i on i.pedido_id = pe.id
          where pe.id = $1 group by pe.estado`,
        [p.id],
      );
      // Decisión 12: quien eligió esperar ya no recibe otra oferta con bono; su pedido sigue igual.
      expect(pedido).toEqual({ estado: "preventa_anticipo", esperando: true, cancelados: 0 });
      const vivas = await consultaPg(
        "select 1 from public.compensaciones where pedido_id = $1 and estado not in ('sin_efecto', 'cancelada')",
        [p.id],
      );
      expect(vivas, "no le queda nada por elegir ni por devolver").toHaveLength(0);
    } finally {
      await contexto.close();
    }
  });

  test("mixto atrasado: «Esperar y recibir todo junto» no cambia nada; «Enviarme ya lo de existencia» le cobra solo ese envío", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const existencia = await crearVariante({ precio: 300, stock: 3 });
    const pv = await crearPreventaProducto({ precio: 1000 });
    const p = await pedir([
      { variante_id: existencia.varianteId, cantidad: 1 },
      { variante_id: pv.varianteId, cantidad: 1 },
    ]);
    await verificar(jefa, p);
    // La preventa no llegó en la fecha estimada (ayer, en la hora del Centro).
    await consultaPg("update public.pedido_items set llegada_prometida = $2::date where pedido_id = $1 and es_preventa", [
      p.id,
      fechaCentro(-1),
    ]);
    const [{ mixto }] = await consultaPg<{ mixto: { costo_envio_extra: number; cargo: unknown } | null }>(
      "select public._mi_pedido_mixto($1) as mixto",
      [p.id],
    );
    expect(mixto).toMatchObject({ cargo: null });
    const costo = Number(mixto!.costo_envio_extra);
    expect(costo).toBeGreaterThan(0);
    const cargos = () =>
      consultaPg<{ monto: number; estado: string }>(
        "select monto::float8 as monto, estado::text as estado from public.pagos where pedido_id = $1 and concepto = 'envio_extra'",
        [p.id],
      );

    const contexto = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await page.goto(`/p/${p.respuesta.token as string}`);
      const principal = page.getByRole("main");
      await expect(principal.getByRole("heading", { name: "Tu preventa se atrasó" })).toBeVisible();

      await principal.getByRole("button", { name: "Esperar y recibir todo junto" }).click();
      await expect(principal.getByRole("status").filter({ hasText: "seguimos esperando tu preventa" })).toHaveText(
        "Perfecto: seguimos esperando tu preventa. Si cambias de opinión, vuelve aquí.",
      );
      expect(await cargos(), "esperar no cobra nada").toEqual([]);

      // Cambia de opinión: la tarjeta sigue ahí.
      await principal.getByRole("button", { name: `Enviarme ya lo de existencia (${mxn(costo)})` }).click();
      await expect.poll(cargos, { timeout: 15_000 }).toEqual([{ monto: costo, estado: "pendiente" }]);
      await expect(principal.getByRole("heading", { name: "Paga el envío de tus piezas en existencia" })).toBeVisible({
        timeout: 15_000,
      });
      await expect(principal.getByRole("heading", { name: "Tu preventa se atrasó" })).toHaveCount(0);
      await expect(principal).toContainText(`Transfiere ${mxn(costo)}`);
      const [{ estado }] = await consultaPg<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [
        p.id,
      ]);
      expect(estado, "la preventa sigue esperando").toBe("preventa_anticipo");
    } finally {
      await contexto.close();
    }
  });
});
