/**
 * 3d · D8: retraso de más de 90 días (spec §3.7, §9.7; A.5 COH-15; decisión 12).
 * El detector solo corre con su bandera, que se enciende dentro de `revertido`.
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { errorSql } from "../helpers/pedido-confiable";
import { avisosDePedido, compensacionesDe, revertido, sql, type Fila } from "../helpers/pedido-y-pago";
import {
  atrasar,
  codigoDe,
  crearPreventa,
  datos,
  fechaCentro,
  preventaVerificada,
  type PedidoPreventa,
} from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("3d · retraso de más de 90 días (0036 §D8)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Corre el detector con su bandera encendida y devuelve las ofertas del pedido, dentro de la transacción. */
  async function detectar(p: PedidoPreventa, antes?: (c: Client) => Promise<void>) {
    return revertido(async (c) => {
      await c.query(
        `update public.configuracion set valor = jsonb_set(valor, '{detector_retraso_activo}', 'true'::jsonb)
          where clave = 'compensaciones_preventa'`,
      );
      if (antes) await antes(c);
      await c.query("select public.detectar_preventas_retrasadas()");
      await c.query("select public.detectar_preventas_retrasadas()"); // la segunda corrida no debe repetir
      const ofertas = (
        await c.query<Fila>(
          `select causa, estado, opciones, pedido_item_ids, monto_de_pago::float8 as monto,
                  propuesta_en is not null as con_fecha
             from public.compensaciones where pedido_id = $1 and causa = 'retraso'`,
          [p.id],
        )
      ).rows;
      const marcados = (
        await c.query<{ id: string }>(
          "select id from public.pedido_items where pedido_id = $1 and retraso_ofrecido_en is not null order by id",
          [p.id],
        )
      ).rows.map((r) => r.id);
      return { ofertas, marcados };
    });
  }

  const propuesta = async (p: PedidoPreventa, ids: string[]) =>
    (
      await sql<{ id: string }>(
        `select public._crear_compensacion($1, 'retraso', array['reembolso','credito','esperar'],
                500, 0, null, $2::uuid[], 'propuesta') as id`,
        [p.id, ids],
      )
    )[0].id;

  it("apagado (como en la ventana): no propone nada", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    await atrasar(p.itemIds, 120);

    const [r] = await sql<{ n: number }>("select public.detectar_preventas_retrasadas() as n");

    expect(r.n).toBe(0);
    expect(await compensacionesDe(p.id)).toHaveLength(0);
  });

  it("encendido: una propuesta por pedido con los renglones de más de 90 días, una sola vez", async () => {
    const p = await preventaVerificada(jefa, [
      { precio: 1000, preventa: true },
      { precio: 400, preventa: true },
      { precio: 600, preventa: true },
    ]);
    await atrasar([p.itemIds[0], p.itemIds[1]], 91);
    await atrasar([p.itemIds[2]], 30);

    const r = await detectar(p);

    expect(r.ofertas).toHaveLength(1);
    expect(r.ofertas[0]).toMatchObject({
      causa: "retraso",
      estado: "propuesta",
      opciones: ["reembolso", "credito", "esperar"],
      monto: 700,
      con_fecha: true,
    });
    expect([...(r.ofertas[0].pedido_item_ids as string[])].sort()).toEqual([p.itemIds[0], p.itemIds[1]].sort());
    expect(r.marcados.sort()).toEqual([p.itemIds[0], p.itemIds[1]].sort());
  });

  it("no ofrece a quien eligió esperar, ni con la preventa lista, ni sin el anticipo verificado", async () => {
    const espero = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    const lista = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    const sinAnticipo = await crearPreventa([{ precio: 1000, preventa: true }]);
    for (const p of [espero, lista, sinAnticipo]) await atrasar(p.itemIds, 120);
    await sql("update public.pedido_items set espera_elegida_en = now() where id = $1", [espero.itemIds[0]]);
    await sql("update public.pedidos set preventa_lista_en = now() where id = $1", [lista.id]);

    for (const p of [espero, lista, sinAnticipo]) {
      expect((await detectar(p)).ofertas, p.numero).toHaveLength(0);
    }
  });

  it("confirmar: pasa a esperando_eleccion, se ofrece a la clienta y es idempotente", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    const id = await propuesta(p, p.itemIds);

    expect(datos(await jefa.sb.rpc("confirmar_ofertas_retraso", { p_ids: [id] }))).toBe(1);
    expect(datos(await jefa.sb.rpc("confirmar_ofertas_retraso", { p_ids: [id] }))).toBe(0);

    expect((await compensacionesDe(p.id))[0]).toMatchObject({ id, estado: "esperando_eleccion" });
    expect((await avisosDePedido(p.id)).map((a) => a.clave_idem)).toContain(`comp_of:${id}`);
  });

  it("descartar con «ya llegó» exige la llegada registrada (B5 T1, T&C 6.12)", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    const id = await propuesta(p, p.itemIds);
    const descartar = (nota = "La pieza ya está en el almacén") =>
      jefa.sb.rpc("descartar_oferta_retraso", { p_id: id, p_motivo: "ya_llego", p_nota: nota });

    // Sin la llegada registrada, la oferta no se oculta: sigue en propuesta con sus renglones.
    expect(codigoDe(await descartar())).toBe("LLEGADA_NO_REGISTRADA");
    expect((await compensacionesDe(p.id))[0]).toMatchObject({ id, estado: "propuesta", descarte_motivo: null });
    expect(await sql("select 1 from public.compensacion_renglones where compensacion_id = $1", [id])).toHaveLength(1);

    // Registrar la llegada termina la oferta sola (_registrar_llegada → _ofertas_retraso_sin_efecto).
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: p.itemIds }));
    expect((await compensacionesDe(p.id))[0]).toMatchObject({ estado: "sin_efecto", descarte_motivo: "ya_llego" });
    expect(await sql("select 1 from public.compensacion_renglones where compensacion_id = $1", [id])).toHaveLength(0);

    expect(datos(await descartar("Otra vez"))).toMatchObject({ ok: true, ya_descartada: true });
  });

  it("«sí viene, con fecha» ya no existe: ni con la fecha movida (B5 T1, T&C 6.12)", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    await atrasar(p.itemIds, 100);
    // Fecha movida a un mes futuro: con la regla vieja (CCF 1797) esto bastaba para descartar.
    await sql("update public.productos set fecha_estimada_llegada = $2::date where id = $1", [
      p.productoIds[0],
      fechaCentro(40),
    ]);
    const id = await propuesta(p, p.itemIds);

    const r = await jefa.sb.rpc("descartar_oferta_retraso", {
      p_id: id,
      p_motivo: "si_viene_con_fecha",
      p_nota: "El proveedor confirmó nueva fecha",
    });

    expect(codigoDe(r)).toBe("MOTIVO_INVALIDO");
    expect((await compensacionesDe(p.id))[0]).toMatchObject({ id, estado: "propuesta" });
  });

  it("esquema: el motivo de descarte solo admite «ya_llego» (compensaciones_descarte_motivo_check)", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    const id = await propuesta(p, p.itemIds);

    await revertido(async (c) => {
      expect(
        await errorSql(c, "update public.compensaciones set descarte_motivo = 'si_viene_con_fecha' where id = $1", [id]),
      ).toMatch(/compensaciones_descarte_motivo_check/);
      expect(
        await errorSql(c, "update public.compensaciones set descarte_motivo = 'ya_llego' where id = $1", [id]),
      ).toBeNull();
    });
  });

  it("errores: no se descarta una oferta ya enviada; motivo y nota de lista cerrada; solo la administradora", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    const id = await propuesta(p, p.itemIds);
    const descartar = (motivo: string, nota: string, u = jefa) =>
      u.sb.rpc("descartar_oferta_retraso", { p_id: id, p_motivo: motivo, p_nota: nota });

    expect(codigoDe(await descartar("me_cae_mal", "Nota suficiente"))).toBe("MOTIVO_INVALIDO");
    expect(codigoDe(await descartar("si_viene_con_fecha", "Nota suficiente"))).toBe("MOTIVO_INVALIDO");
    expect(codigoDe(await descartar("ya_llego", "ok"))).toBe("MOTIVO_INVALIDO");
    expect(codigoDe(await descartar("ya_llego", "Nota suficiente", auxiliar))).toBe("ROL_INSUFICIENTE");
    expect(codigoDe(await auxiliar.sb.rpc("confirmar_ofertas_retraso", { p_ids: [id] }))).toBe("ROL_INSUFICIENTE");

    datos(await jefa.sb.rpc("confirmar_ofertas_retraso", { p_ids: [id] }));
    expect(codigoDe(await descartar("ya_llego", "Nota suficiente"))).toBe("OFERTA_NO_DESCARTABLE");
  });
});
