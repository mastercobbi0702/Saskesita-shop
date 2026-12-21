/**
 * 3d · D7: cancelar renglones de preventa por el proveedor o por retraso (spec
 * §9.5, §9.6; A.4: bono solo sobre V; A.2: el núcleo que reutiliza 3e con causa
 * revocacion). Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import { avisosDePedido, compensacionesDe, pedidoDe, revertido, sql, type Fila } from "../helpers/pedido-y-pago";
import {
  codigoDe,
  comoSesion,
  confirmado,
  crearPreventa,
  datos,
  entregarAvisosSaldo,
  fijarRegla,
  pagoSaldo,
  preventaVerificada,
  renglonesDe,
  terminosConL2,
  vencerSaldo,
  vencerUno,
  type PedidoPreventa,
} from "../helpers/preventas";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const MOTIVO = "El proveedor canceló el envío";

describe.skipIf(!HAY_DB)("3d · cancelar renglones de preventa (0036 §D7)", () => {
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

  const cancelar = (u: UsuarioPrueba, p: PedidoPreventa, ids: string[], causa = "proveedor", motivo = MOTIVO) =>
    u.sb.rpc("cancelar_preventa_renglones", {
      p_pedido_id: p.id,
      p_item_ids: ids,
      p_causa: causa,
      p_motivo: motivo,
    });
  const nucleo = async (p: PedidoPreventa, ids: string[], causa: string) =>
    (
      await sql<{ r: Fila }>("select public._cancelar_renglones_preventa($1, $2::uuid[], $3, $4) as r", [
        p.id,
        ids,
        causa,
        "La clienta canceló su preventa",
      ])
    )[0].r;
  const vivas = async (pedidoId: string) =>
    (await compensacionesDe(pedidoId)).filter((c) => !["cancelada", "sin_efecto"].includes(c.estado as string));
  const oferta = async (p: PedidoPreventa, ids: string[], monto: number) =>
    (
      await sql<{ id: string }>(
        `select public._crear_compensacion($1, 'retraso', array['reembolso','credito','esperar'],
                $3, 0, null, $2::uuid[], 'propuesta') as id`,
        [p.id, ids, monto],
      )
    )[0].id;

  it("mixto, proveedor: compensa solo el anticipo del renglón y lo de existencia pasa a pagado", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);

    const r = datos(await cancelar(jefa, p, [p.itemIds[1]]));

    expect(r).toMatchObject({ ok: true, total: false, convertidas: 0 });
    const comps = await vivas(p.id);
    expect(comps).toHaveLength(1);
    expect(comps[0]).toMatchObject({
      id: r.compensacion_id,
      causa: "proveedor",
      monto_de_pago: 500,
      opciones: ["reembolso", "credito"],
      pedido_item_ids: [p.itemIds[1]],
    });
    expect(comps[0].bono_pct ?? 0, "bono_activo está apagado hasta el encendido").toBe(0);
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect((await renglonesDe(p))[1]).toMatchObject({ cancelacion_causa: "proveedor", saldo: 0 });
    expect((await avisosDePedido(p.id)).map((a) => a.clave_idem)).toContain(`comp_of:${r.compensacion_id}`);
  });

  it("solo preventa: caída total con el envío y el bono va solo sobre V (A.4, COH-45)", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);

    const x = await revertido(async (c) => {
      await c.query(
        `update public.configuracion set valor = jsonb_set(valor, '{bono_activo}', 'true'::jsonb)
          where clave = 'compensaciones_preventa'`,
      );
      await comoSesion(c, jefa.userId);
      const r = (
        await c.query<Fila>(
          "select public.cancelar_preventa_renglones($1, $2::uuid[], 'proveedor', $3) as r",
          [p.id, p.itemIds, MOTIVO],
        )
      ).rows[0].r as Fila;
      const comps = (
        await c.query<Fila>(
          `select k.causa, k.bono_pct::float8 as bono, k.monto_de_pago::float8 as monto, k.pedido_item_ids,
                  (select sum(i.anticipo_monto)::float8 from public.pedido_items i
                    where i.id = any (k.pedido_item_ids)) as v
             from public.compensaciones k
            where k.pedido_id = $1 and k.estado not in ('cancelada', 'sin_efecto')`,
          [p.id],
        )
      ).rows;
      const pe = (
        await c.query<Fila>("select estado::text as estado, cancelado_origen from public.pedidos where id = $1", [p.id])
      ).rows[0];
      return { r, comps, pe };
    });

    expect(x.r).toMatchObject({ ok: true, total: true });
    expect(x.pe).toEqual({ estado: "cancelado", cancelado_origen: "proveedor" });
    expect(x.comps).toEqual([{ causa: "proveedor", bono: 10, monto: 700, pedido_item_ids: [p.itemIds[0]], v: 500 }]);
  });

  it("una oferta de retraso viva se convierte a proveedor y ya no ofrece «esperar»", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);
    const id = await oferta(p, [p.itemIds[1]], 500);

    const r = datos(await cancelar(jefa, p, [p.itemIds[1]]));

    expect(r).toMatchObject({ ok: true, convertidas: 1, compensacion_id: null });
    const comps = await vivas(p.id);
    expect(comps).toHaveLength(1);
    expect(comps[0]).toMatchObject({ id, causa: "proveedor", estado: "esperando_eleccion", opciones: ["reembolso", "credito"] });
    expect((await avisosDePedido(p.id)).map((a) => a.clave_idem)).toContain(`comp_of:${id}`);
  });

  it("por retraso: reutiliza la oferta viva en lugar de crear otra", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);
    const id = await oferta(p, [p.itemIds[1]], 500);

    datos(await cancelar(jefa, p, [p.itemIds[1]], "retraso", "Más de 90 días sin fecha del proveedor"));

    expect((await vivas(p.id)).map((c) => [c.id, c.causa, c.estado])).toEqual([[id, "retraso", "esperando_eleccion"]]);
  });

  it("por retraso y sin nada más: la oferta viva queda sin efecto y la compensación total la cubre (re-revisión de 3b)", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    const id = await oferta(p, [p.itemIds[0]], 500);

    const r = datos(await cancelar(jefa, p, [p.itemIds[0]], "retraso", "Más de 90 días sin fecha del proveedor"));

    expect(r).toMatchObject({ ok: true, total: true, convertidas: 0 });
    const comps = await vivas(p.id);
    expect(comps).toHaveLength(1);
    expect(comps[0].id).not.toBe(id);
    expect(comps[0]).toMatchObject({ causa: "retraso", estado: "esperando_eleccion", pedido_item_ids: [p.itemIds[0]] });
    expect((await avisosDePedido(p.id)).map((a) => a.clave_idem)).not.toContain(`comp_of:${id}`);
  });

  it("dos preventas: si la que queda ya llegó, el pedido pasa a lista", async () => {
    const p = await preventaVerificada(jefa, [
      { precio: 1000, preventa: true },
      { precio: 400, preventa: true },
    ]);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [p.itemIds[1]] }));

    datos(await cancelar(jefa, p, [p.itemIds[0]]));

    expect((await pedidoDe(p.id)).preventa_lista_en).not.toBeNull();
    expect(await pagoSaldo(p.id)).toMatchObject({ monto: 200, vence_en: null });
  });

  it("revocación (3e) de un renglón ya llegado: libera su pieza y baja el saldo del pago, sin bono", async () => {
    const p = await preventaVerificada(jefa, [
      { precio: 1000, preventa: true, stock: 2 },
      { precio: 400, preventa: true, stock: 2 },
    ]);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    expect(await pagoSaldo(p.id)).toMatchObject({ monto: 700 });

    const r = await nucleo(p, [p.itemIds[0]], "revocacion");

    expect(r).toMatchObject({ ok: true, total: false });
    expect(await pagoSaldo(p.id)).toMatchObject({ monto: 200, estado: "pendiente" });
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 2, stock_reservado: 0 });
    const [c] = await vivas(p.id);
    expect(c).toMatchObject({ causa: "revocacion", monto_de_pago: 500 });
    expect(c.bono_pct ?? 0).toBe(0);
  });

  it("errores: ya llegó (proveedor), comprobante en revisión, existencia o todo el pedido por revocación", async () => {
    const llegado = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: llegado.id, p_item_ids: null }));
    expect(codigoDe(await cancelar(jefa, llegado, [llegado.itemIds[1]]))).toBe("RENGLON_YA_LLEGO");

    const enRevision = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }, { precio: 400, preventa: true }]);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: enRevision.id, p_item_ids: null }));
    await conComprobante((await pagoSaldo(enRevision.id))!.id as string);
    expect(codigoDe(await cancelar(jefa, enRevision, [enRevision.itemIds[0]]))).toBe("HAY_COMPROBANTE_EN_REVISION");

    const mixto = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);
    expect((await nucleo(mixto, [mixto.itemIds[0]], "revocacion")).error).toBe("SOLO_PREVENTA_CANCELABLE");
    const sola = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    expect((await nucleo(sola, sola.itemIds, "revocacion")).error, "la cancelación completa es de 3e").toBe(
      "SOLO_PREVENTA_CANCELABLE",
    );
  });

  // B7-bis T1 (1; 0036 E7b): el par de la devolución parcial (devolucion-parcial-puntos.test.ts). Tras
  // la reversa de la pena el pedido vuelve a preventa_anticipo y conserva los puntos que ganó al vencer
  // (la preventa pagada completa, que se quedó). Si se cancela esa, le tocan solo los puntos de lo vivo y
  // pagado completo: la preventa sin liquidar no gana puntos (como el trigger). Antes contaba la viva sin
  // liquidar y se quedaba con 10 puntos de una preventa de $1,000 de la que solo pagó el anticipo.
  it("B7-bis T1 · tras la reversa de la pena, cancelar la preventa pagada completa no deja puntos de la que sigue sin liquidar", async () => {
    const l2 = await terminosConL2(true);
    const clienta = await crearUsuario();
    const p = await preventaVerificada(
      jefa,
      [
        { precio: 2000, preventa: true, anticipo: 2000 },
        { precio: 1000, preventa: true },
      ],
      { clienta },
    );
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const saldo = (await pagoSaldo(p.id))!.id as string;
    // Vence con la pena: la de $1,000 se cae; la pagada completa se queda y el pedido gana sus 20 puntos.
    expect(
      await confirmado(async (c) => {
        await vencerSaldo(saldo, 4, c);
        await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 }, c);
        await entregarAvisosSaldo(p.id, saldo, undefined, c);
        return vencerUno(p.id, saldo, c);
      }),
    ).toBe("vencido");
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "pagado" });
    expect((await puntosDe(p.id, clienta.clienteId!)).pedido).toBe(20);

    // Plazo nuevo (T&C 6.9): se revierte la pena, el pedido vuelve a esperar el saldo y conserva los 20.
    datos(
      await jefa.sb.rpc("dar_plazo_nuevo_preventa", {
        p_pedido_id: p.id,
        p_causa: "falla_nuestra",
        p_nota: "No le llegaron los avisos (prueba de puntos)",
      }),
    );
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "preventa_anticipo" });
    expect((await puntosDe(p.id, clienta.clienteId!)).pedido).toBe(20);

    // Ella cancela la pagada completa (3e, revocación): lo que sigue vivo no está liquidado, no le queda ningún punto.
    expect(await nucleo(p, [p.itemIds[0]], "revocacion")).toMatchObject({ ok: true, total: false });
    const d = await puntosDe(p.id, clienta.clienteId!);
    expect(d.pedido).toBe(0);
    expect(d.cuenta).toBe(d.libro);
  }, 240_000);

  /** Puntos netos del pedido, la cuenta de la clienta y su libro. */
  async function puntosDe(pedidoId: string, clienteId: string) {
    const [f] = await sql<{ pedido: number; cuenta: number; libro: number }>(
      `select coalesce((select sum(m.delta) from public.movimientos_puntos m where m.pedido_id = $1), 0)::int as pedido,
              coalesce((select cp.puntos from public.cuenta_puntos cp where cp.cliente_id = $2), 0)::int as cuenta,
              coalesce((select sum(m.delta) from public.movimientos_puntos m where m.cliente_id = $2), 0)::int as libro`,
      [pedidoId, clienteId],
    );
    return f;
  }

  it("en pendiente_pago se cae el pedido entero, sin compensación (R = 0)", async () => {
    const p = await crearPreventa([{ precio: 1000, preventa: true }]);

    const r = datos(await cancelar(jefa, p, p.itemIds));

    expect(r).toMatchObject({ ok: true, total: true, compensacion_id: null });
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "proveedor" });
    expect(await vivas(p.id)).toHaveLength(0);
  });

  it("idempotente: el segundo clic responde ya_cancelado sin otra compensación", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);
    datos(await cancelar(jefa, p, [p.itemIds[1]]));

    expect(datos(await cancelar(jefa, p, [p.itemIds[1]]))).toMatchObject({ ok: true, ya_cancelado: true });
    expect(await vivas(p.id)).toHaveLength(1);
  });

  it("solo la administradora, solo proveedor o retraso; la nota interna, de hasta 500", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    expect(codigoDe(await cancelar(auxiliar, p, p.itemIds))).toBe("ROL_INSUFICIENTE");
    expect(codigoDe(await cancelar(jefa, p, p.itemIds, "revocacion"))).toBe("MOTIVO_INVALIDO");
    // B4 T13: p_motivo ya no es lo que lee la clienta, es una nota interna; larga, su propio código.
    expect(codigoDe(await cancelar(jefa, p, p.itemIds, "proveedor", "x".repeat(501)))).toBe("NOTA_INTERNA_LARGA");
    expect((await vivas(p.id)).length).toBe(0);
  });

  // ── B4 T13 · causas fijas (T&C 6.10 y 6.11): la nota interna nunca llega a la clienta ──

  const ETIQUETA = {
    proveedor: "El proveedor canceló tu preventa.",
    retraso: "Tu preventa se retrasó más de 90 días de la fecha estimada.",
  };
  const NOTA = "Nos avisó el distribuidor por correo (nota interna B4 T13)";
  const bitacora = async (pedidoId: string) =>
    (
      await sql<{ datos_despues: Fila }>(
        `select datos_despues from public.auditoria_pedidos
          where tabla = 'pedidos' and registro_id = $1 and accion = 'CANCELAR_PREVENTA_PANEL' order by id`,
        [pedidoId],
      )
    ).map((f) => f.datos_despues);
  const renders = async (pedidoId: string) =>
    (
      await sql<{ tipo: string; r: unknown }>(
        "select a.tipo, public._render_aviso(a) as r from public.avisos a where a.pedido_id = $1 order by a.id",
        [pedidoId],
      )
    ).map((x) => ({ tipo: x.tipo, texto: JSON.stringify(x.r) }));

  for (const causa of ["proveedor", "retraso"] as const) {
    it(`B4 T13 · ${causa}, caída total: «Cancelamos tu pedido» lleva la etiqueta fija y la nota solo va a la bitácora`, async () => {
      const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
      datos(await cancelar(jefa, p, p.itemIds, causa, `  ${NOTA}  `));

      expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", motivo_cancelacion: ETIQUETA[causa] });
      expect(await bitacora(p.id)).toEqual([
        expect.objectContaining({ causa, nota_interna: NOTA, renglones: p.itemIds, total: true }),
      ]);
      const rs = await renders(p.id);
      expect(rs.map((x) => x.tipo)).toContain("cancelado");
      for (const x of rs) expect(x.texto, x.tipo).not.toContain("distribuidor");
      expect(rs.find((x) => x.tipo === "cancelado")?.texto).toContain(ETIQUETA[causa]);
    });
  }

  it("B4 T13 · sin anticipo verificado (pendiente_pago) también la etiqueta fija; sin nota, la bitácora no la inventa", async () => {
    const p = await crearPreventa([{ precio: 1000, preventa: true }]);
    datos(await cancelar(jefa, p, p.itemIds, "proveedor", "   "));
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", motivo_cancelacion: ETIQUETA.proveedor });
    expect(await bitacora(p.id)).toEqual([expect.objectContaining({ causa: "proveedor", nota_interna: null })]);
  });

  it("B4 T13 · la cancelación del producto entero (0040) tampoco manda su nota a la clienta", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    const [{ producto_id }] = await sql<{ producto_id: string }>(
      "select v.producto_id from public.pedido_items i join public.variantes v on v.id = i.variante_id where i.id = $1",
      [p.itemIds[0]],
    );
    datos(await jefa.sb.rpc("cancelar_preventa_producto", { p_producto_id: producto_id, p_nota: NOTA }));
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", motivo_cancelacion: ETIQUETA.proveedor });
    for (const x of await renders(p.id)) expect(x.texto, x.tipo).not.toContain("distribuidor");
  });
});
