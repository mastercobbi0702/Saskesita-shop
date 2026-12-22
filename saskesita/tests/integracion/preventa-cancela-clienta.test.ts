/**
 * B7 T8 · Preventas 6: la clienta cancela (cancelar_por_clienta, el camino de «Mi pedido») una
 * preventa que ya tenía su pieza apartada, y la pieza pasa a la siguiente de la fila (D6, L1).
 * Hasta ahora solo se probaba por el camino de la administradora (preventa-liberadas.test.ts);
 * el de la clienta dependía del trigger genérico de pedido_items sin prueba propia.
 * Tres formas: el pedido completo, «solo la preventa» de un mixto y un renglón con una de dos
 * piezas guardadas. La clienta entra por su sesión (sin código). Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { consultaPg, reservasCuadran } from "../helpers/pedido-confiable";
import { pedir, type PedidoCreado } from "../helpers/pedido-y-pago";
import { datos, pagoSaldo } from "../helpers/preventas";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "../helpers/siembra";
import { apartar, crearPreventaProducto, enFila, renglonDe, verificar } from "../helpers/fila";

const DB = admin();

describe.skipIf(!credencialesPresentes())("B7 T8 · la clienta cancela una preventa con pieza apartada", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 90_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const llegan = async (varianteId: string, n: number) =>
    datos(await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: varianteId, p_piezas_llegaron: n }));

  /** «Cancelar» de «Mi pedido» con la sesión de la dueña del pedido (sin código), como la tienda web. */
  const cancelar = (u: UsuarioPrueba, p: PedidoCreado, itemIds: string[] | null = null) =>
    DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero,
      p_token: null,
      p_auth_uid: u.userId,
      p_codigo: null,
      p_item_ids: itemIds,
    });

  const estado = async (pedidoId: string) =>
    (await consultaPg<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [pedidoId]))[0]
      .estado;

  const compensaciones = (pedidoId: string) =>
    consultaPg<{ causa: string; monto: number }>(
      `select causa, (monto_de_pago + monto_de_saldo)::float8 as monto
         from public.compensaciones where pedido_id = $1 order by creado_en`,
      [pedidoId],
    );

  /** Lo que la clienta pagó y se aprobó (B7-bis T2: la devolución se compara con la base). */
  const pagado = async (pedidoId: string) =>
    (
      await consultaPg<{ t: number }>(
        `select coalesce(sum(coalesce(monto_recibido, monto)), 0)::float8 as t
           from public.pagos where pedido_id = $1 and estado = 'aprobado'`,
        [pedidoId],
      )
    )[0].t;

  it("el pedido completo: la pieza que tenía apartada pasa a la siguiente", async () => {
    const u = await crearUsuario();
    const p = await crearPreventaProducto({ precio: 1000 });
    const a = await apartar(p.varianteId, 1, { sb: u.sb, email: u.email });
    await verificar(jefa, a);
    const b = await enFila(jefa, p.varianteId, 1);
    await llegan(p.varianteId, 1);
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ llegada: false, piezas_apartadas: 0 });
    expect(await pagoSaldo(a.id), "a ella ya le llegó: tiene su saldo").not.toBeNull();
    const loPagado = await pagado(a.id);
    expect(loPagado).toBeGreaterThan(0);

    const r = datos<{ ok: boolean; total: boolean }>(await cancelar(u, a));
    expect(r).toMatchObject({ ok: true, total: true });
    expect(await estado(a.id)).toBe("cancelado");
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ piezas_apartadas: 0 });
    // La pieza no se queda disponible: la siguiente de la fila la recibe y se le cobra su saldo.
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
    expect(await pagoSaldo(b.id)).not.toBeNull();
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 1 });
    expect(await reservasCuadran([p.varianteId])).toEqual([]);
    // Y a ella se le devuelve lo que pagó por la preventa (L1: revocación).
    expect(await compensaciones(a.id)).toEqual([{ causa: "revocacion", monto: loPagado }]);
  });

  it("«solo la preventa» de un mixto: la pieza pasa a la siguiente y lo de existencia sigue", async () => {
    const u = await crearUsuario();
    const ex = await crearVariante({ precio: 300, stock: 3 });
    const p = await crearPreventaProducto({ precio: 1000 });
    const a = await pedir(
      [
        { variante_id: ex.varianteId, cantidad: 1 },
        { variante_id: p.varianteId, cantidad: 1 },
      ],
      { sb: u.sb, email: u.email },
    );
    await verificar(jefa, a);
    const b = await enFila(jefa, p.varianteId, 1);
    await llegan(p.varianteId, 1);
    const ra = await renglonDe(a.id, p.varianteId);
    expect(ra).toMatchObject({ llegada: true, piezas_apartadas: 1 });
    const [{ anticipo }] = await consultaPg<{ anticipo: number }>(
      "select anticipo_monto::float8 as anticipo from public.pedido_items where id = $1",
      [ra.id],
    );
    expect(anticipo).toBeGreaterThan(0);

    const r = datos<{ ok: boolean; total: boolean }>(await cancelar(u, a, [ra.id]));
    expect(r).toMatchObject({ ok: true, total: false });
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ cancelado: true, piezas_apartadas: 0 });
    expect(await estado(a.id), "lo de existencia ya estaba pagado: sigue su camino").toBe("pagado");
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 1 });
    expect(await reservasCuadran([p.varianteId, ex.varianteId])).toEqual([]);
    // Se le devuelve solo lo que pagó por la preventa; lo de existencia sigue (sin envío: aún hay qué enviar).
    expect(await compensaciones(a.id)).toEqual([{ causa: "revocacion", monto: anticipo }]);
  });

  it("con una de dos piezas guardada: esa pieza pasa a la siguiente", async () => {
    const u = await crearUsuario();
    const p = await crearPreventaProducto({ precio: 500 });
    const a = await apartar(p.varianteId, 2, { sb: u.sb, email: u.email });
    await verificar(jefa, a);
    const b = await enFila(jefa, p.varianteId, 1);
    await llegan(p.varianteId, 1);
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ llegada: false, piezas_apartadas: 1 });
    const loPagado = await pagado(a.id);
    expect(loPagado).toBeGreaterThan(0);

    datos(await cancelar(u, a));
    expect(await estado(a.id)).toBe("cancelado");
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 1 });
    expect(await reservasCuadran([p.varianteId])).toEqual([]);
    expect(await compensaciones(a.id)).toEqual([{ causa: "revocacion", monto: loPagado }]);
  });

  // B7-bis T5 · inv:preventas/PV-10/7: con cupo, el lugar que deja la clienta al cancelar se libera
  // y «Avísame» (preventa_lugar) le escribe a quien esperaba; la pieza pasa a la siguiente de la fila.
  it("con cupo lleno: su pieza pasa a la siguiente y el lugar que deja avisa a quien esperaba", async () => {
    const u = await crearUsuario();
    const p = await crearPreventaProducto({ precio: 800, cupo: 2 });
    const a = await apartar(p.varianteId, 1, { sb: u.sb, email: u.email });
    await verificar(jefa, a);
    const b = await enFila(jefa, p.varianteId, 1);
    await llegan(p.varianteId, 1);
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
    // El cupo está lleno: quien llega se apunta a «Avísame si se libera un lugar».
    const [{ id: avisame }] = await consultaPg<{ id: string }>(
      "insert into public.avisame (tipo, producto_id, email) values ('preventa_lugar', $1, $2) returning id",
      [p.productoId, `${MARCA}-lugar-t5@saskesita.test`],
    );
    const avisos = async () =>
      (
        await consultaPg<{ n: number }>(
          "select count(*)::int as n from public.avisos where tipo = 'avisame_disponible' and datos->>'avisame_id' = $1",
          [avisame],
        )
      )[0].n;
    expect(await avisos()).toBe(0);

    datos(await cancelar(u, a));
    expect(await estado(a.id)).toBe("cancelado");
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
    expect(await reservasCuadran([p.varianteId])).toEqual([]);
    expect(await avisos(), "el lugar que dejó avisa a quien esperaba").toBe(1);
    // «Una sola vez» con la tienda encendida (el aviso vivo o ya enviado frena el siguiente) se
    // prueba por pantalla en tests/preventa-recorrido.encendido.spec.ts; con la tienda apagada el
    // aviso nace descartado y no frena nada.
  });
});
