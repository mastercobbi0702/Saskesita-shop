/**
 * 3e · L1 «Cancelar mi compra» (A.2) del pedido completo.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";
import {
  codigoCancelacion,
  codigoDe,
  compensacionesDe,
  conRonda,
  darSaldo,
  datos,
  enviar,
  i7Rotos,
  pagar,
  pedidoDe,
  pedir,
  sql,
  tiposDeAviso,
  type PedidoPrueba,
} from "../helpers/compensaciones";
import { atrasar, pagosDe } from "../helpers/preventas";

const HAY_DB = credencialesPresentes();
const DB = admin();

function porEnlace(p: PedidoPrueba, codigo: string | null) {
  return DB.rpc("cancelar_por_clienta", {
    p_numero: p.numero,
    p_token: p.token,
    p_auth_uid: null,
    p_codigo: codigo,
    p_item_ids: null,
  });
}

function porSesion(p: PedidoPrueba, u: UsuarioPrueba) {
  return DB.rpc("cancelar_por_clienta", {
    p_numero: p.numero,
    p_token: null,
    p_auth_uid: u.userId,
    p_codigo: null,
    p_item_ids: null,
  });
}

describe.skipIf(!HAY_DB)("Cancelar mi compra · pedido completo (0036 §E3)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("por enlace sin código → CODIGO_INVALIDO y el pedido sigue igual", async () => {
    const p = await pedir();
    expect(codigoDe(await porEnlace(p, null))).toBe("CODIGO_INVALIDO");
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
  });

  it("antes del pago: cancela en el acto, libera la reserva, sin compensación y con sus avisos", async () => {
    const p = await pedir([{ precio: 300, cantidad: 2 }]);
    const { codigo } = await codigoCancelacion(p);

    const r = datos<{ ok: boolean; total: boolean; compensacion_id: string | null }>(
      await porEnlace(p, codigo),
    );

    expect(r).toMatchObject({ ok: true, total: true, compensacion_id: null });
    const ped = await pedidoDe(p.id);
    expect(ped.estado).toBe("cancelado");
    expect(ped.cancelado_origen).toBe("clienta");
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 10, stock_reservado: 0 });
    expect(await compensacionesDe(p.id)).toEqual([]);
    expect(await tiposDeAviso(p.id)).toEqual(
      expect.arrayContaining(["cancelaste_tu_compra", "tienda_cancelacion_clienta"]),
    );
    expect(await tiposDeAviso(p.id)).not.toContain("cancelado");
  });

  it("doble clic: la segunda llamada devuelve el mismo resultado", async () => {
    const p = await pedir();
    const { codigo } = await codigoCancelacion(p);
    datos(await porEnlace(p, codigo));
    const otra = datos<{ ok: boolean; ya_cancelado: boolean }>(await porEnlace(p, codigo));
    expect(otra).toMatchObject({ ok: true, ya_cancelado: true });
  });

  it("la hora del aviso es la de la solicitud del código (COH-11)", async () => {
    const p = await pedir();
    const { codigo, codigoId } = await codigoCancelacion(p);
    const [c] = await sql<{ creado_en: Date }>(
      "update public.codigos_acceso set creado_en = now() - interval '10 minutes' where id = $1 returning creado_en",
      [codigoId],
    );
    datos(await porEnlace(p, codigo));
    const ped = await pedidoDe(p.id);
    expect(Math.abs(new Date(ped.cancelado_en!).getTime() - c.creado_en.getTime())).toBeLessThan(1000);
  });

  it("esperar entre pedir el código y canjearlo no mueve la hora del aviso (COH-11, n.º 4)", async () => {
    const p = await pedir();
    const { codigo, codigoId } = await codigoCancelacion(p);
    const [c] = await sql<{ creado_en: Date }>("select creado_en from public.codigos_acceso where id = $1", [
      codigoId,
    ]);
    await new Promise((r) => setTimeout(r, 2_000));
    datos(await porEnlace(p, codigo));
    const cancelado = new Date((await pedidoDe(p.id)).cancelado_en!).getTime();
    expect(Math.abs(cancelado - c.creado_en.getTime()), "cuenta la solicitud").toBeLessThan(1000);
    expect(Date.now() - cancelado, "no el clic").toBeGreaterThanOrEqual(2_000);
  });

  it("5 códigos malos seguidos responden CODIGO_INVALIDO (sin excepción) y el correcto ya no sirve (n.º 4)", async () => {
    const p = await pedir();
    const { codigo, codigoId } = await codigoCancelacion(p);
    const malo = codigo === "999999" ? "888888" : "999999";
    // {ok:false} y no raise: con una excepción se deshace el intento y nunca llegaría a 5.
    for (let i = 0; i < 5; i++) expect(codigoDe(await porEnlace(p, malo)), `intento ${i + 1}`).toBe("CODIGO_INVALIDO");
    expect(codigoDe(await porEnlace(p, codigo)), "invalidado tras 5 fallos").toBe("CODIGO_INVALIDO");
    const [f] = await sql<{ intentos: number; invalidado: boolean }>(
      "select intentos, invalidado_en is not null as invalidado from public.codigos_acceso where id = $1",
      [codigoId],
    );
    expect(f).toEqual({ intentos: 5, invalidado: true });
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
  });

  it("pagado, con sesión y sin código: compensación revocacion por el 100 % pagado", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 400 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    const total = (await pedidoDe(p.id)).total;

    const r = datos<{ ok: boolean; compensacion_id: string }>(await porSesion(p, u));

    expect(r.ok).toBe(true);
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({
      id: r.compensacion_id,
      causa: "revocacion",
      estado: "esperando_eleccion",
      monto_de_pago: total,
      monto_de_saldo: 0,
      opciones: ["reembolso", "credito"],
      pago_id: null,
    });
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 10, stock_reservado: 0 });
    expect(await i7Rotos()).toEqual([]);
  });

  it("la sesión de otra clienta no da acceso", async () => {
    const duena = await crearUsuario();
    const otra = await crearUsuario();
    const p = await pedir([{ precio: 300 }], { clienta: duena });
    expect(codigoDe(await porSesion(p, otra))).toBe("SIN_ACCESO");
  });

  it("con comprobante en revisión: se cancela, la ronda queda en «Pagos tardíos» y con dinero se compensa", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 350 }], { clienta: u });
    const ids = await conRonda(jefa, p.pagoId);
    expect((await pedidoDe(p.id)).estado).toBe("por_validar");

    datos(await porSesion(p, u));

    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    const { data: ronda } = await DB.from("comprobantes").select("estado_revision").in("id", ids);
    expect(ronda!.map((c) => c.estado_revision)).toEqual(["en_revision"]);
    // La vista (3b) filtra con es_personal(): se lee con la sesión del panel, no con service role.
    const { data: tardio, error } = await jefa.sb.from("v_pagos_tardios").select("*").eq("numero", p.numero);
    expect(error, error?.message).toBeNull();
    expect(tardio).toHaveLength(1);
    expect(tardio![0]).toMatchObject({ cancelado_origen: "clienta", la_clienta_cancelo: true });

    const { data: pago } = await DB.from("pagos").select("monto").eq("id", p.pagoId).single();
    datos(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: p.pagoId,
        p_comprobante_ids: ids,
        p_monto_recibido: Number(pago!.monto),
        p_referencia: `${MARCA}-tardio-clienta`,
        p_modo: "registrar_y_compensar",
        p_fecha_transferencia: null,
      }),
    );
    const comps = await compensacionesDe(p.id);
    expect(comps.map((c) => [c.causa, c.monto_de_pago])).toEqual([["revocacion", Number(pago!.monto)]]);
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect(await i7Rotos()).toEqual([]);
  });

  it("con comprobante en revisión y sin dinero: se rechaza con aviso del motivo y sin compensación (B3 T5)", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 350 }], { clienta: u });
    const ids = await conRonda(jefa, p.pagoId);
    datos(await porSesion(p, u));

    // «No aparece en mi estado de cuenta» ya no se cierra sin aviso: se rechaza y la clienta
    // recibe el motivo (T&C 4.5; 0047, D1).
    const motivo = "No aparece en el estado de cuenta (prueba 3e)";
    datos(
      await jefa.sb.rpc("rechazar_revision", {
        p_pago_id: p.pagoId,
        p_comprobante_ids: ids,
        p_motivo: motivo,
      }),
    );
    const { data } = await DB.from("comprobantes").select("estado_revision").in("id", ids);
    expect(data!.map((c) => c.estado_revision)).toEqual(["rechazado"]);
    expect(await compensacionesDe(p.id)).toEqual([]);
    const avisos = await sql<{ datos: Record<string, unknown> }>(
      "select datos from public.avisos where pedido_id = $1 and tipo = 'comprobante_rechazado'",
      [p.id],
    );
    expect(avisos.map((a) => a.datos)).toEqual([expect.objectContaining({ motivo, tardio: true })]);
  });

  it("un comprobante que llega después de cancelar nunca reactiva el pedido", async () => {
    const p = await pedir([{ precio: 280 }]);
    const { codigo } = await codigoCancelacion(p);
    datos(await porEnlace(p, codigo));

    const sube = await DB.rpc("autorizar_subida_comprobante", {
      p_numero: p.numero,
      p_token: p.token,
      p_auth_uid: null,
      p_mime: "image/png",
      p_tamano: 1000,
      p_modo: "agregar",
      p_reemplaza_id: null,
    });
    expect(codigoDe(sube), "acepta el tardío con origen clienta").toBeUndefined();

    const ids = await conRonda(jefa, p.pagoId);
    const { data: pago } = await DB.from("pagos").select("monto").eq("id", p.pagoId).single();
    const r = await jefa.sb.rpc("aprobar_revision", {
      p_pago_id: p.pagoId,
      p_comprobante_ids: ids,
      p_monto_recibido: Number(pago!.monto),
      p_referencia: `${MARCA}-no-reactiva`,
      p_modo: "surtir",
      p_fecha_transferencia: null,
    });
    expect(codigoDe(r)).toBe("NO_REACTIVABLE");
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
  });

  it("preventa con la gracia vencida → FUERA_DE_PLAZO", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 1000, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const { data: saldo } = await DB.from("pagos")
      .select("id")
      .eq("pedido_id", p.id)
      .eq("concepto", "saldo")
      .single();
    datos(await jefa.sb.rpc("iniciar_plazo_liquidacion", { p_pago_id: saldo!.id }));
    await sql("update public.pagos set vence_en = now() - interval '4 days' where id = $1", [saldo!.id]);

    expect(codigoDe(await porSesion(p, u))).toBe("FUERA_DE_PLAZO");
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
  });

  it("ya enviado → PEDIDO_CERRADO (la vía es «Quiero devolverlo»)", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    expect(codigoDe(await porSesion(p, u))).toBe("PEDIDO_CERRADO");
  });

  it("solo la preventa con un renglón de existencia → SOLO_PREVENTA_CANCELABLE", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    const r = await DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero,
      p_token: null,
      p_auth_uid: u.userId,
      p_codigo: null,
      p_item_ids: [p.itemIds[0]],
    });
    expect(codigoDe(r)).toBe("SOLO_PREVENTA_CANCELABLE");
  });

  describe("decisión 7: lo de existencia ya salió", () => {
    /** Mixto con el anticipo pagado y lo de existencia ya enviado (como lo deja 3d), sin tocar la preventa. */
    async function mixtoConExistenciaEnviada() {
      const u = await crearUsuario();
      const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
      await pagar(jefa, p.pagoId);
      await sql(
        "update public.pedidos set existencia_enviada_en = now(), guia_existencia = 'GUIA-3E' where id = $1",
        [p.id],
      );
      return { u, p };
    }

    it("con lo de existencia activo, el pedido completo no se cancela (solo la preventa)", async () => {
      const { u, p } = await mixtoConExistenciaEnviada();
      expect(codigoDe(await porSesion(p, u))).toBe("SOLO_PREVENTA_CANCELABLE");
      expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
      expect(await compensacionesDe(p.id)).toEqual([]);
    });

    it("tras devolver lo de existencia (queda solo la preventa) sí se cancela el pedido completo (n.º 3)", async () => {
      const { u, p } = await mixtoConExistenciaEnviada();
      // Como lo deja marcar_devolucion_recibida con lo de existencia: renglón cancelado por revocación.
      await sql(
        "update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'revocacion' where id = $1",
        [p.itemIds[0]],
      );

      const r = datos<{ ok: boolean; total: boolean; compensacion_id: string }>(await porSesion(p, u));

      expect(r).toMatchObject({ ok: true, total: true });
      expect((await pedidoDe(p.id)).estado).toBe("cancelado");
      const [c] = await compensacionesDe(p.id);
      expect(c).toMatchObject({ id: r.compensacion_id, causa: "revocacion" });
      expect(await i7Rotos()).toEqual([]);
    });
  });

  describe("decisión 7 con el envío extra ya prestado (A.1.1, L1)", () => {
    it("tras devolver lo de existencia, la revocación total no devuelve el envío extra que sí se prestó", async () => {
      const u = await crearUsuario();
      // Existencia 300 + preventa 1000 al 50 % + envío 200 = 1000 pagados (anticipo 500).
      const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
      await pagar(jefa, p.pagoId);
      // Camino real de 3d: atrasada, la clienta pide el envío aparte, lo paga y Logística manda lo de existencia.
      await atrasar([p.itemIds[1]], 1);
      const cargo = datos<{ pago_id: string; monto: number }>(
        await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
      );
      expect(cargo.monto).toBe(200);
      await pagar(jefa, cargo.pago_id);
      datos(
        await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-3E" }),
      );
      // Devolución de la pieza (como la deja marcar_devolucion_recibida, T7): renglón por revocación y su
      // compensación por la pieza sin envío.
      await sql(
        "update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'revocacion' where id = $1",
        [p.itemIds[0]],
      );
      await sql(
        `select public._crear_compensacion($1, 'revocacion', array['reembolso','credito'], 300, 0, null,
                                           array[$2]::uuid[], 'esperando_eleccion', 'Devolución de lo de existencia')`,
        [p.id, p.itemIds[0]],
      );

      const r = datos<{ ok: boolean; total: boolean; compensacion_id: string }>(await porSesion(p, u));

      expect(r).toMatchObject({ ok: true, total: true });
      const comps = await compensacionesDe(p.id);
      const total = comps.find((c) => c.id === r.compensacion_id)!;
      expect(
        total.monto_de_pago,
        "1,200 pagados − 300 de la pieza − 200 del envío extra ya prestado = 500 de anticipo + 200 del envío original",
      ).toBe(700);
      expect(comps.map((c) => c.causa)).toEqual(["revocacion", "revocacion"]);
      expect((await pagosDe(p.id, "envio_extra"))[0]).toMatchObject({ estado: "aprobado" });
      expect(await i7Rotos()).toEqual([]);
    });

    it("con el cargo pagado pero sin enviar, el envío extra no se prestó: la revocación devuelve todo lo pagado", async () => {
      const u = await crearUsuario();
      const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
      await pagar(jefa, p.pagoId);
      await atrasar([p.itemIds[1]], 1);
      const cargo = datos<{ pago_id: string }>(
        await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
      );
      await pagar(jefa, cargo.pago_id);

      const r = datos<{ ok: boolean; compensacion_id: string }>(await porSesion(p, u));

      expect(r.ok).toBe(true);
      const [c] = await compensacionesDe(p.id);
      expect(c.monto_de_pago, "1,000 del pago inicial + 200 del cargo, nada se prestó").toBe(1200);
      expect(await i7Rotos()).toEqual([]);
    });
  });

  describe("L2 (A.3): lo retenido por la pena no se devuelve al cancelar (3b, mapa §3.2)", () => {
    /** Como la deja _vencer_preventa (3d) con la regla «retener»: renglón no_liquidado, sin saldo y el pedido pagado. */
    async function vencidoPorL2(p: PedidoPrueba) {
      await sql(
        `update public.pedido_items
            set cancelado_en = now(), cancelacion_causa = 'no_liquidado', saldo_monto = 0
          where id = $1`,
        [p.itemIds[0]],
      );
      await sql("update public.pedidos set estado = 'pagado' where id = $1", [p.id]);
    }

    it("mixto pagado con la preventa no_liquidado: la revocación es R menos lo retenido", async () => {
      const u = await crearUsuario();
      // Preventa 1000 con 50 % de anticipo + existencia 300 + envío 200 = 1000 pagados.
      const p = await pedir([{ precio: 1000, preventa: true }, { precio: 300 }], { clienta: u });
      await pagar(jefa, p.pagoId);
      await vencidoPorL2(p);

      datos(await porSesion(p, u));

      const [c] = await compensacionesDe(p.id);
      expect(c).toMatchObject({ causa: "revocacion", monto_de_saldo: 0 });
      expect(c.monto_de_pago, "300 de existencia + 200 de envío; los 500 del anticipo se quedan").toBe(500);
      expect((await pedidoDe(p.id)).estado).toBe("cancelado");
      expect(await i7Rotos()).toEqual([]);
    });

    it("con saldo a favor aplicado: lo retenido pasa de lo pagado, sin compensación y con el saldo repuesto menor", async () => {
      const u = await crearUsuario();
      await darSaldo(u.clienteId!, 800);
      // Preventa 2000: anticipo 1000 + existencia 300 + envío 200 = 1500; 800 de saldo y 700 pagados.
      const p = await pedir([{ precio: 2000, preventa: true }, { precio: 300 }], { clienta: u, usarSaldo: true });
      const [{ saldo_aplicado }] = await sql<{ saldo_aplicado: string }>(
        "select saldo_aplicado::text from public.pedidos where id = $1",
        [p.id],
      );
      expect(Number(saldo_aplicado)).toBe(800);
      await pagar(jefa, p.pagoId);
      await vencidoPorL2(p);

      const r = datos<{ ok: boolean; compensacion_id: string | null }>(await porSesion(p, u));

      expect(r).toMatchObject({ ok: true, compensacion_id: null });
      expect(await compensacionesDe(p.id), "los 700 pagados y 300 del saldo cubren los 1000 retenidos").toEqual([]);
      const repuesto = await sql<{ monto: string }>(
        "select monto::text as monto from public.saldos_a_favor where pedido_origen_id = $1 and origen = 'otro'",
        [p.id],
      );
      expect(repuesto.map((s) => s.monto), "800 − 300 retenidos").toEqual(["500.00"]);
      expect(await i7Rotos()).toEqual([]);
    });
  });

  it("cancelar a la vez que se aprueba el comprobante: nunca queda cobrado sin compensación", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 450 }], { clienta: u });
    const ids = await conRonda(jefa, p.pagoId);
    const { data: pago } = await DB.from("pagos").select("monto").eq("id", p.pagoId).single();

    const [c, a] = await Promise.all([
      porSesion(p, u),
      jefa.sb.rpc("aprobar_revision", {
        p_pago_id: p.pagoId,
        p_comprobante_ids: ids,
        p_monto_recibido: Number(pago!.monto),
        p_referencia: `${MARCA}-carrera`,
        p_modo: "surtir",
        p_fecha_transferencia: null,
      }),
    ]);

    expect(datos<{ ok: boolean }>(c).ok).toBe(true);
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    const comps = await compensacionesDe(p.id);
    if (codigoDe(a) === undefined) {
      expect(comps.map((x) => [x.causa, x.monto_de_pago])).toEqual([["revocacion", Number(pago!.monto)]]);
    } else {
      expect(codigoDe(a)).toBe("NO_REACTIVABLE");
      expect(comps).toEqual([]);
    }
    expect(await i7Rotos()).toEqual([]);
  });
});
