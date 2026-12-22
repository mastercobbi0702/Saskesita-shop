/**
 * 3b · Cancelar desde el panel con compensación (spec pedido confiable §3.6
 * «Cancelaciones»; A.1.3; A.5 COH-21 y COH-13; §9.6 «Total»).
 *
 *   - sin pagos: se cancela sin compensación (auxiliar o administradora);
 *   - con pagos aprobados: solo la administradora, y nace cancelacion_con_pago
 *     por Bp según el destino: ofrecer_eleccion, credito o reembolso (los dos
 *     últimos con la elección de la clienta registrada) o fuera_del_sitio;
 *   - con una ronda abierta: COMPROBANTE_POR_REVISAR;
 *   - _caida_total con Ks > 0 devuelve solo S − Ks (sin doble saldo);
 *   - la caída total no devuelve lo que la pena L2 retuvo (A.3, decisión 1),
 *     deja sin efecto las ofertas de retraso vivas y suelta lo apartado;
 *   - B4 T3 (C/H17, D9): `p_motivo` es una causa cerrada; el correo lleva una
 *     etiqueta fija y la nota interna solo va a la bitácora; en camino solo
 *     cancela la administradora, con causa 7.3 o 7.4 y la constancia de la
 *     elección de la clienta.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante, reservasCuadran, rpcComoPersonal } from "../helpers/pedido-confiable";
import { CAUSA_PRUEBA } from "../helpers/compensaciones";
import {
  avisosDePedido, compensacionesDe, crearPedidoMercadoPago, idsDe, pagoDe, pedidoDe, pedir, revertido, rondaDe, sql,
} from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo, payloadPedido } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const HORA = 3_600_000;
/** Lo que llega al correo «Cancelamos tu pedido» con CAUSA_PRUEBA (error_inventario). */
const ETIQUETA = "Tuvimos un error de inventario: la pieza ya no estaba disponible.";
/** CLABE de prueba con dígito verificador correcto (mismo algoritmo que validacion.ts:57). */
const CLABE = "002180001234567896";
const HOY = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const CONSTANCIA = {
  medio: "whatsapp",
  fecha: HOY,
  telefono_coincide: true,
  nota: "Lo confirmó por WhatsApp desde su número",
};

describe.skipIf(!HAY_DB)("3b · cancelar_pedido_panel y _caida_total", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const cancelar = (quien: UsuarioPrueba, pedidoId: string, extra: Record<string, unknown> = {}) =>
    quien.sb.rpc("cancelar_pedido_panel", { p_pedido_id: pedidoId, p_motivo: CAUSA_PRUEBA, ...extra });

  /** Pedido de contado de 1 pieza, pagado por transferencia (comprobante + validar_pago). */
  async function pagado(
    precio: number,
    opts: { sb?: SupabaseClient; email?: string; usarSaldo?: boolean } = {},
  ) {
    const v = await crearVariante({ precio, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], opts);
    await conComprobante(p.pagoId);
    const r = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true });
    expect(r.error, r.error?.message).toBeNull();
    return { ...p, varianteId: v.varianteId };
  }

  it("sin pagos: la auxiliar cancela, se libera la reserva y no nace compensación; repetir no hace nada", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 2 }]);

    const r = await cancelar(aux, p.id);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, compensacion_id: null });
    expect(await pedidoDe(p.id)).toMatchObject({
      estado: "cancelado",
      cancelado_origen: "panel",
      motivo_cancelacion: ETIQUETA,
    });
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 0 });
    expect(await compensacionesDe(p.id)).toHaveLength(0);
    expect((await cancelar(aux, p.id)).data).toEqual({ ok: true, ya_cancelado: true });
  }, 120_000);

  it("valida el motivo y el destino, y no cancela con una ronda abierta", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const enRevision = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(enRevision.pagoId);
    expect((await cancelar(aux, enRevision.id)).error?.message ?? "").toContain("COMPROBANTE_POR_REVISAR");

    const q = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    expect((await cancelar(aux, q.id, { p_motivo: "no" })).error?.message ?? "").toContain("MOTIVO_INVALIDO");
    // B4 T3 (C/H17): el texto libre de antes (5 a 500 caracteres) ya no pasa.
    expect(
      (await cancelar(aux, q.id, { p_motivo: "La pieza llegó dañada del proveedor" })).error?.message ?? "",
    ).toContain("MOTIVO_INVALIDO");
    expect((await cancelar(aux, q.id, { p_destino: "otro" })).error?.message ?? "").toContain("MOTIVO_INVALIDO");
    // La nota interna tiene tope de 500, con su propio código (B4 T13).
    expect(
      (await cancelar(aux, q.id, { p_nota_interna: "x".repeat(501) })).error?.message ?? "",
    ).toContain("NOTA_INTERNA_LARGA");
    expect((await pedidoDe(q.id)).estado).toBe("pendiente_pago");
  }, 120_000);

  it("con pago aprobado: solo la administradora; ofrece elegir por Bp y avisa", async () => {
    const p = await pagado(600);
    expect((await cancelar(aux, p.id)).error?.message ?? "").toContain("ROL_INSUFICIENTE");

    const r = await cancelar(jefa, p.id);
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({
      causa: "cancelacion_con_pago",
      estado: "esperando_eleccion",
      opciones: ["reembolso", "credito"],
    });
    expect(Number(c.monto_de_pago), "600 + 200 de envío").toBe(800);
    expect(r.data).toMatchObject({ ok: true, compensacion_id: c.id, destino: "ofrecer_eleccion" });
    const avisos = await avisosDePedido(p.id);
    const oferta = avisos.find((a) => a.tipo === "compensacion_ofrecida" && a.clave_idem === `comp_of:${c.id}`);
    expect(oferta, "aviso compensacion_ofrecida").toBeTruthy();
    // B4 T3: la causa viaja al correo para la línea de la bonificación (T&C 9.4).
    expect(oferta?.datos).toMatchObject({ compensacion_id: c.id, causa_cancelacion: CAUSA_PRUEBA });
    expect(await inventarioDe(p.varianteId), "repone lo vendido").toEqual({ stock_actual: 5, stock_reservado: 0 });
  }, 120_000);

  it("destino credito: exige la elección registrada y emite el saldo a favor", async () => {
    const clienta = await crearUsuario();
    const p = await pagado(400, { sb: clienta.sb, email: clienta.email });
    for (const mala of [
      null,
      { ...CONSTANCIA, telefono_coincide: false },
      { ...CONSTANCIA, nota: "ok" },
      { ...CONSTANCIA, medio: "paloma" },
      { ...CONSTANCIA, fecha: "2999-01-01" },
    ]) {
      const r = await cancelar(jefa, p.id, { p_destino: "credito", p_constancia: mala });
      expect(r.error?.message ?? "", JSON.stringify(mala)).toContain("CONSTANCIA_REQUERIDA");
    }
    // B7-ter T1 (D-a): la fecha de lo que eligió la clienta no puede ser anterior al día de la compra.
    const ayer = new Date(Date.now() - 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
    const antes = await cancelar(jefa, p.id, { p_destino: "credito", p_constancia: { ...CONSTANCIA, fecha: ayer } });
    expect(antes.error?.message ?? "").toContain("FECHA_ANTERIOR_AL_PEDIDO");
    expect(await compensacionesDe(p.id)).toHaveLength(0);

    const r = await cancelar(jefa, p.id, { p_destino: "credito", p_constancia: CONSTANCIA });
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ estado: "credito_emitido", opcion_elegida: "credito", elegido_por: "tienda_whatsapp" });
    expect(c.constancia).toMatchObject({ medio: "whatsapp", telefono_coincide: true });
    const [s] = await sql<{ monto: string }>("select monto::text as monto from public.saldos_a_favor where id = $1", [
      c.saldo_id,
    ]);
    expect(s.monto).toBe("600.00");
    // B4 T3: la causa viaja también aquí, para la línea de la bonificación (Política 3.3).
    const emitido = (await avisosDePedido(p.id)).find((a) => a.tipo === "credito_emitido");
    expect(emitido?.datos).toMatchObject({ compensacion_id: c.id, causa_cancelacion: CAUSA_PRUEBA });
  }, 120_000);

  // B7-quater T1 ([8]): «Fecha del mensaje (vacío = hoy)» llega nula: el día lo pone la BASE (hoy en la
  // tienda, con su reloj), no el navegador ni el servidor de Next, que pueden ir adelantados.
  it("destino credito con la fecha de la constancia nula, vacía o sin ella: es hoy en la tienda, con el reloj de la base", async () => {
    const sinFecha = { medio: CONSTANCIA.medio, telefono_coincide: true, nota: CONSTANCIA.nota };
    for (const constancia of [{ ...sinFecha, fecha: null }, { ...sinFecha, fecha: "" }, sinFecha]) {
      const clienta = await crearUsuario();
      const p = await pagado(400, { sb: clienta.sb, email: clienta.email });
      const [{ hoy }] = await sql<{ hoy: string }>(
        "select ((now() at time zone 'America/Mexico_City')::date)::text as hoy",
      );
      const r = await cancelar(jefa, p.id, { p_destino: "credito", p_constancia: constancia });
      expect(r.error, `${JSON.stringify(constancia)}: ${r.error?.message}`).toBeNull();
      const [c] = await compensacionesDe(p.id);
      expect(c).toMatchObject({ estado: "credito_emitido", opcion_elegida: "credito", elegido_por: "tienda_whatsapp" });
      expect(c.constancia).toMatchObject({ medio: "whatsapp", fecha: hoy, telefono_coincide: true });
    }
  }, 120_000);

  it("destino reembolso: exige CLABE válida; queda por transferir con 24 h de espera", async () => {
    const p = await pagado(400);
    const conClabe = { ...CONSTANCIA, clabe: CLABE, titular: "Ana López", banco: "Banamex" };
    const mala = await cancelar(jefa, p.id, {
      p_destino: "reembolso",
      p_constancia: { ...conClabe, clabe: "002180001234567890" },
    });
    expect(mala.error?.message ?? "").toContain("CONSTANCIA_REQUERIDA");

    const r = await cancelar(jefa, p.id, { p_destino: "reembolso", p_constancia: conClabe });
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ estado: "por_transferir", opcion_elegida: "reembolso", medio_devolucion: "transferencia" });
    expect(Number(c.monto_transferir)).toBe(600);
    expect((Date.parse(String(c.disponible_desde)) - Date.now()) / HORA).toBeCloseTo(24, 0);
    expect(c.transferir_antes_de).not.toBeNull();
    expect(c.constancia, "la CLABE no se copia a la constancia").not.toHaveProperty("clabe");
    const [cta] = await sql(
      "select clabe, clabe_ultimos4 from public.compensacion_cuentas where compensacion_id = $1",
      [c.id],
    );
    expect(cta).toEqual({ clabe: CLABE, clabe_ultimos4: "7896" });
    const registrado = (await avisosDePedido(p.id)).find((a) => a.tipo === "reembolso_registrado");
    expect(registrado?.datos).toMatchObject({ compensacion_id: c.id, causa_cancelacion: CAUSA_PRUEBA });
  }, 120_000);

  it("D12: si todo lo pagado entró por Mercado Pago, el reembolso sale por Mercado Pago y no pide CLABE", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const mp = await idsDe(await crearPedidoMercadoPago(payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }])));
    const ok = await DB.rpc("confirmar_pago_externo", { p_numero: mp.numero, p_referencia: `mp-d12-${mp.id}` });
    expect(ok.error, ok.error?.message).toBeNull();
    const t = await pagado(400);
    // Campo calculado de PostgREST, como lo leen 3i y 3j.
    const medio = async (id: string) =>
      (await jefa.sb.from("pedidos").select("reembolso_por").eq("id", id).single()).data?.reembolso_por;
    expect(await medio(mp.id)).toBe("mercadopago");
    expect(await medio(t.id)).toBe("transferencia");

    const r = await cancelar(jefa, mp.id, { p_destino: "reembolso", p_constancia: CONSTANCIA });
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(mp.id);
    expect(c).toMatchObject({ estado: "por_transferir", opcion_elegida: "reembolso", medio_devolucion: "mercadopago" });
    expect(
      await sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [c.id]),
      "sin CLABE",
    ).toHaveLength(0);
  }, 120_000);

  it("destino fuera_del_sitio: exige nota y referencia y queda transferido", async () => {
    const p = await pagado(400);
    const sinRef = await cancelar(jefa, p.id, {
      p_destino: "fuera_del_sitio",
      p_constancia: { nota: "Le transferí desde la banca en línea" },
    });
    expect(sinRef.error?.message ?? "").toContain("CONSTANCIA_REQUERIDA");

    const r = await cancelar(jefa, p.id, {
      p_destino: "fuera_del_sitio",
      p_constancia: { nota: "Le transferí desde la banca en línea", referencia: "SPEI-778812" },
    });
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ estado: "transferido", referencia: "SPEI-778812" });
    expect(Number(c.monto_transferir)).toBe(600);
  }, 120_000);

  it("una contra entrega cobrada en efectivo agrega la opción efectivo (COH-13)", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo: "contra_entrega", cp: "39300" });
    const cobro = await rpcComoPersonal(jefa, "registrar_pago_efectivo", { p_pedido_id: p.id });
    expect(cobro.error, cobro.error?.message).toBeNull();

    expect((await cancelar(jefa, p.id)).error).toBeNull();
    const [c] = await compensacionesDe(p.id);
    expect(c.opciones).toEqual(["reembolso", "credito", "efectivo"]);
    expect(Number(c.monto_de_pago)).toBe(300);
  }, 120_000);

  it("con saldo ya comprometido (Ks > 0) devuelve solo S − Ks, nunca S completo (§9.6)", async () => {
    const clienta = await crearUsuario();
    const { error } = await DB.from("saldos_a_favor").insert({
      cliente_id: clienta.clienteId,
      monto: 300,
      origen: "otro",
      estado: "disponible",
    });
    expect(error, error?.message).toBeNull();
    const p = await pagado(400, { sb: clienta.sb, email: clienta.email, usarSaldo: true });
    expect(Number(p.respuesta.saldo_aplicado), "600: 300 de saldo y 300 pagados").toBe(300);
    // Una compensación viva que ya usa 100 del saldo del pedido.
    await sql(
      `select public._crear_compensacion($1::uuid, 'proveedor', array['credito'], 0, 100,
                                         null::uuid, null::uuid[], 'esperando_eleccion', 'Ks de prueba')`,
      [p.id],
    );

    const r = await cancelar(jefa, p.id);
    expect(r.error, r.error?.message).toBeNull();

    expect((await pedidoDe(p.id)).credito_devuelto).toBe(true);
    const repuesto = await sql<{ monto: string }>(
      "select monto::text as monto from public.saldos_a_favor where pedido_origen_id = $1 and origen = 'otro'",
      [p.id],
    );
    expect(repuesto.map((s) => s.monto)).toEqual(["200.00"]);
    const total = (await compensacionesDe(p.id)).find((c) => c.causa === "cancelacion_con_pago");
    expect(Number(total?.monto_de_pago)).toBe(300);
  }, 120_000);

  it("_caida_total deja el origen que recibe, aunque cancelar_pedido (intacta) lo marque 'panel'", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    // Como la llamará 3d (cancelar_preventa_renglones), con la sesión de la dueña.
    const fila = await revertido(async (c) => {
      await c.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: jefa.userId, role: "authenticated" }),
      ]);
      await c.query("select public._caida_total($1::uuid, 'proveedor', 'El proveedor no surtió')", [p.id]);
      const { rows } = await c.query("select estado, cancelado_origen from public.pedidos where id = $1", [p.id]);
      return rows[0];
    });
    expect(fila).toEqual({ estado: "cancelado", cancelado_origen: "proveedor" });
  }, 120_000);

  it("un pedido entregado no se cancela aquí (solo con la devolución, T20)", async () => {
    const p = await pagado(400);
    await sql("update public.pedidos set estado = 'entregado' where id = $1", [p.id]);
    expect((await cancelar(jefa, p.id)).error?.message ?? "").toContain("PEDIDO_ESTADO_NO_VALIDABLE");
  }, 120_000);

  it("una contra entrega de legado en logística sin cobrar libera su reserva al cancelarse", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 2 }], { metodo: "contra_entrega", cp: "39300" });
    await sql("update public.pedidos set estado = 'en_preparacion' where id = $1", [p.id]); // tipo #1005

    const r = await cancelar(aux, p.id);
    expect(r.error, r.error?.message).toBeNull();
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 0 });
    expect(await compensacionesDe(p.id)).toHaveLength(0);
  }, 120_000);

  /**
   * Mixto pagado (preventa de 1000 con anticipo 500, existencia de 300 y envío de 200)
   * y vencida por L2 como la dejaría `_vencer_preventa` (3d) con la regla 'retener':
   * el renglón de preventa cancelado 'no_liquidado', sin compensación, y el pedido pagado.
   */
  async function mixtoVencido(opts: { precioPreventa?: number; sb?: SupabaseClient; email?: string; usarSaldo?: boolean } = {}) {
    const pv = await crearVariante({ precio: opts.precioPreventa ?? 1000, stock: 0, esPreventa: true, anticipoPct: 50 });
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir(
      [
        { variante_id: pv.varianteId, cantidad: 1 },
        { variante_id: v.varianteId, cantidad: 1 },
      ],
      opts,
    );
    await conComprobante(p.pagoId);
    const r = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true });
    expect(r.error, r.error?.message).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
    const [item] = await sql<{ id: string }>(
      `update public.pedido_items
          set cancelado_en = now(), cancelacion_causa = 'no_liquidado', saldo_monto = 0
        where pedido_id = $1 and es_preventa returning id`,
      [p.id],
    );
    await sql("update public.pedidos set estado = 'pagado' where id = $1", [p.id]);
    return { ...p, itemId: item.id, varianteId: v.varianteId, preventaId: pv.varianteId };
  }

  it("L2 retener en un mixto: cancelar desde el panel NO devuelve lo retenido, solo existencia y envío (A.3)", async () => {
    const p = await mixtoVencido();
    const r = await cancelar(jefa, p.id);
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ causa: "cancelacion_con_pago", estado: "esperando_eleccion" });
    expect(Number(c.monto_de_pago), "300 de existencia + 200 de envío; los 500 del anticipo se quedan").toBe(500);
  }, 120_000);

  it("L2 con tope anticipo_minimo: se retiene también el mínimo que no pasó por la compensación del excedente", async () => {
    const p = await mixtoVencido();
    // Como la deja _vencer_preventa: el excedente sobre el mínimo (250) va a una compensación no_liquidado.
    await sql(
      `select public._crear_compensacion($1::uuid, 'no_liquidado', array['reembolso','credito'], 250, 0,
                                         null::uuid, array[$2::uuid], 'esperando_eleccion', 'L2: excedente')`,
      [p.id, p.itemId],
    );
    expect((await cancelar(jefa, p.id)).error).toBeNull();
    const total = (await compensacionesDe(p.id)).find((c) => c.causa === "cancelacion_con_pago");
    expect(Number(total?.monto_de_pago), "R 1000 − excedente 250 − mínimo retenido 250").toBe(500);
  }, 120_000);

  it("L2 con saldo a favor aplicado: lo retenido se descuenta primero del pago y luego del saldo", async () => {
    const clienta = await crearUsuario();
    const { error } = await DB.from("saldos_a_favor").insert({
      cliente_id: clienta.clienteId, monto: 800, origen: "otro", estado: "disponible",
    });
    expect(error, error?.message).toBeNull();
    // Preventa de 2000: anticipo 1000 + existencia 300 + envío 200 = 1500; 800 de saldo y 700 pagados.
    const p = await mixtoVencido({ precioPreventa: 2000, sb: clienta.sb, email: clienta.email, usarSaldo: true });
    expect(Number((await pedidoDe(p.id)).saldo_aplicado)).toBe(800);

    const r = await cancelar(jefa, p.id);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, compensacion_id: null });
    expect(await compensacionesDe(p.id), "los 700 pagados y 300 del saldo cubren el anticipo retenido").toHaveLength(0);
    const repuesto = await sql<{ monto: string }>(
      "select monto::text as monto from public.saldos_a_favor where pedido_origen_id = $1 and origen = 'otro'",
      [p.id],
    );
    expect(repuesto.map((s) => s.monto), "800 − 300 retenidos").toEqual(["500.00"]);
  }, 120_000);

  it("las ofertas de retraso vivas pasan a sin_efecto y su V entra en la compensación total (propuesta y esperando_eleccion)", async () => {
    const p = await mixtoVencido();
    // Aquí se necesita el renglón de preventa vivo, con su oferta de retraso encima.
    await sql(
      "update public.pedido_items set cancelado_en = null, cancelacion_causa = null, saldo_monto = 500 where id = $1",
      [p.itemId],
    );
    await sql("update public.pedidos set estado = 'preventa_anticipo' where id = $1", [p.id]);
    const esperando = await sql<{ id: string }>(
      `select public._crear_compensacion($1::uuid, 'retraso', array['reembolso','credito','esperar'], 500, 0,
                                         null::uuid, array[$2::uuid], 'esperando_eleccion', 'oferta') as id`,
      [p.id, p.itemId],
    );
    const otro = await pagado(300);
    const propuesta = await sql<{ id: string }>(
      `select public._crear_compensacion($1::uuid, 'retraso', array['reembolso','credito','esperar'], 300, 0,
                                         null::uuid, array[(select id from public.pedido_items where pedido_id = $1 limit 1)], 'propuesta', 'oferta') as id`,
      [otro.id],
    );

    const r = await cancelar(jefa, p.id);
    expect(r.error, r.error?.message).toBeNull();
    const cs = await compensacionesDe(p.id);
    expect(cs.find((c) => c.id === esperando[0].id)?.estado).toBe("sin_efecto");
    expect(Number(cs.find((c) => c.causa === "cancelacion_con_pago")?.monto_de_pago), "R completo: 1000").toBe(1000);
    expect(await sql("select 1 from public.compensacion_renglones where compensacion_id = $1", [esperando[0].id])).toHaveLength(0);

    // La oferta en propuesta (no cuenta en Kp) también se cierra: si no, programar_recordatorios la promovería.
    expect((await cancelar(jefa, otro.id)).error).toBeNull();
    const ps = await compensacionesDe(otro.id);
    expect(ps.find((c) => c.id === propuesta[0].id)?.estado).toBe("sin_efecto");
    expect(Number(ps.find((c) => c.causa === "cancelacion_con_pago")?.monto_de_pago)).toBe(500);
  }, 120_000);

  it("una preventa con la pieza ya apartada vuelve al inventario al cancelar (trigger 9) y I4 lo vigila", async () => {
    const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 50 });
    const p = await pedir([{ variante_id: pv.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    expect((await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true })).error).toBeNull();
    // Llegó la pieza y se apartó (lo hará registrar_llegada de 3d).
    await sql("update public.inventario set stock_actual = 1, stock_reservado = 1 where variante_id = $1", [pv.varianteId]);
    await sql("update public.pedido_items set piezas_apartadas = 1 where pedido_id = $1", [p.id]);
    expect(await reservasCuadran([pv.varianteId])).toEqual([]);

    expect((await cancelar(jefa, p.id)).error).toBeNull();
    expect(await inventarioDe(pv.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 0 });
    const [it] = await sql<{ n: number }>("select piezas_apartadas as n from public.pedido_items where pedido_id = $1", [p.id]);
    expect(it.n).toBe(0);
    expect(await reservasCuadran([pv.varianteId])).toEqual([]);

    // Si una pieza quedara apartada en un pedido cancelado, I4 la marca (antes la sumaba como esperada).
    await sql("update public.inventario set stock_reservado = 1 where variante_id = $1", [pv.varianteId]);
    await sql("update public.pedido_items set piezas_apartadas = 1 where pedido_id = $1", [p.id]);
    expect(await reservasCuadran([pv.varianteId])).toHaveLength(1);
  }, 120_000);

  // ── B4 T3 · causas cerradas al cancelar desde el panel (C/H17, D9, D10) ──

  const ETIQUETAS = {
    danada_antes_envio: "Tu pieza se dañó o se perdió antes de enviártela.",
    error_inventario: ETIQUETA,
    // B4 T13: sin «elegiste el reembolso» (con ofrecer_eleccion ella elige después; con R = 0 no pagó nada).
    paquete_perdido: "La paquetería perdió o dañó tu paquete y elegiste cancelar.",
    paquete_regreso: "Tu paquete regresó a la tienda y elegiste cancelar.",
  };
  const codigo = (r: { error: { message: string } | null }) => r.error?.message ?? "";
  /** `datos_despues` de la única entrada CANCELAR_PANEL del pedido. */
  async function bitacoraCancelar(pedidoId: string) {
    const filas = await sql<{ datos_despues: Record<string, unknown> }>(
      `select datos_despues from public.auditoria_pedidos
        where tabla = 'pedidos' and registro_id = $1 and accion = 'CANCELAR_PANEL'`,
      [pedidoId],
    );
    expect(filas).toHaveLength(1);
    return filas[0].datos_despues;
  }

  /** Lo pone en camino como postgres (sin la matriz del panel), igual que `enviar` de compensaciones.ts. */
  async function ponerEnCamino(pedidoId: string, estado: "enviado" | "en_reparto" = "enviado") {
    await sql("update public.pedidos set estado = $2::public.estado_pedido, guia_tracking = 'GUIA-B4T3' where id = $1", [
      pedidoId,
      estado,
    ]);
  }

  it("B4 T3 · la firma vieja de 4 argumentos ya no existe", async () => {
    const [f] = await sql<{ vieja: string | null; nueva: string | null }>(
      `select to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb)')::text as vieja,
              to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)')::text as nueva`,
    );
    expect(f.vieja).toBeNull();
    expect(f.nueva).not.toBeNull();
  }, 60_000);

  it("B4 T3 · cada causa vale solo en su estado (CAUSA_NO_APLICA)", async () => {
    const p = await pagado(400);
    for (const causa of ["paquete_perdido", "paquete_regreso"]) {
      expect(codigo(await cancelar(jefa, p.id, { p_motivo: causa, p_constancia: CONSTANCIA })), causa).toContain(
        "CAUSA_NO_APLICA",
      );
    }
    await ponerEnCamino(p.id);
    for (const causa of ["danada_antes_envio", "error_inventario"]) {
      expect(codigo(await cancelar(jefa, p.id, { p_motivo: causa, p_constancia: CONSTANCIA })), causa).toContain(
        "CAUSA_NO_APLICA",
      );
    }
    expect((await pedidoDe(p.id)).estado).toBe("enviado");
  }, 120_000);

  it("B4 T3 · el correo lleva la etiqueta fija y la nota interna solo queda en la bitácora", async () => {
    const NOTA = "Se cayó del anaquel al acomodar (nota interna B4 T3)";
    const p = await pagado(400);
    const r = await cancelar(jefa, p.id, { p_nota_interna: `  ${NOTA}  ` });
    expect(r.error, r.error?.message).toBeNull();
    expect((await pedidoDe(p.id)).motivo_cancelacion).toBe(ETIQUETA);

    const bitacora = await sql<{ datos_antes: Record<string, unknown>; datos_despues: Record<string, unknown> }>(
      `select datos_antes, datos_despues from public.auditoria_pedidos
        where tabla = 'pedidos' and registro_id = $1 and accion = 'CANCELAR_PANEL'`,
      [p.id],
    );
    expect(bitacora).toHaveLength(1);
    expect(bitacora[0].datos_antes).toMatchObject({ estado: "pagado" });
    expect(bitacora[0].datos_despues).toMatchObject({ causa: CAUSA_PRUEBA, nota_interna: NOTA });

    const renders = await sql<{ tipo: string; r: unknown }>(
      `select a.tipo, public._render_aviso(a) as r from public.avisos a
        where a.pedido_id = $1 and a.tipo in ('cancelado', 'compensacion_ofrecida') order by a.id`,
      [p.id],
    );
    expect(renders.map((x) => x.tipo).sort()).toEqual(["cancelado", "compensacion_ofrecida"]);
    for (const x of renders) {
      expect(JSON.stringify(x.r), x.tipo).not.toContain("anaquel");
    }
    expect(JSON.stringify(renders.find((x) => x.tipo === "cancelado")?.r)).toContain(ETIQUETA);
  }, 120_000);

  it("B4 T3 · «dañada antes del envío»: la auxiliar la usa sin pagos y la bitácora no inventa nota", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const r = await cancelar(aux, p.id, { p_motivo: "danada_antes_envio", p_nota_interna: "   " });
    expect(r.error, r.error?.message).toBeNull();
    expect((await pedidoDe(p.id)).motivo_cancelacion).toBe(ETIQUETAS.danada_antes_envio);
    const [b] = await sql<{ datos_despues: Record<string, unknown> }>(
      `select datos_despues from public.auditoria_pedidos
        where tabla = 'pedidos' and registro_id = $1 and accion = 'CANCELAR_PANEL'`,
      [p.id],
    );
    expect(b.datos_despues).toMatchObject({ causa: "danada_antes_envio", nota_interna: null });
  }, 120_000);

  it("B4 T3 · en camino solo la administradora, también con R = 0 (contra entrega sin cobro), y con constancia", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 2 }], { metodo: "contra_entrega", cp: "39300" });
    await ponerEnCamino(p.id);

    expect(codigo(await cancelar(aux, p.id, { p_motivo: "paquete_regreso", p_constancia: CONSTANCIA }))).toContain(
      "ROL_INSUFICIENTE",
    );
    for (const mala of [
      null,
      { ...CONSTANCIA, telefono_coincide: false },
      { ...CONSTANCIA, nota: "ok" },
      { ...CONSTANCIA, medio: "paloma" },
      { ...CONSTANCIA, fecha: "2999-01-01" },
    ]) {
      const r = await cancelar(jefa, p.id, { p_motivo: "paquete_regreso", p_constancia: mala });
      expect(codigo(r), JSON.stringify(mala)).toContain("CONSTANCIA_REQUERIDA");
    }
    expect((await pedidoDe(p.id)).estado).toBe("enviado");
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 2 });

    const r = await cancelar(jefa, p.id, { p_motivo: "paquete_regreso", p_constancia: CONSTANCIA });
    expect(r.error, r.error?.message).toBeNull();
    expect(await pedidoDe(p.id)).toMatchObject({
      estado: "cancelado",
      cancelado_origen: "panel",
      motivo_cancelacion: ETIQUETAS.paquete_regreso,
    });
    // Baja de contra entrega en camino (T2 §3): se suelta el apartado y la pieza que salió deja de
    // contar como vendible hasta que vuelva («Paquete por volver», T2).
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 0 });
    const movs = await sql<{ motivo: string; delta: number; nota: string }>(
      `select motivo::text as motivo, delta, nota from public.movimientos_inventario
        where variante_id = $1 and pedido_id = $2`,
      [v.varianteId, p.id],
    );
    expect(movs).toEqual([{ motivo: "ajuste", delta: -2, nota: "en_camino_cancelado" }]);
    expect(await reservasCuadran([v.varianteId])).toEqual([]);
    expect(await compensacionesDe(p.id)).toHaveLength(0);
    // Sin compensación (R = 0), lo que eligió la clienta queda en la bitácora (D10).
    expect((await bitacoraCancelar(p.id)).constancia).toEqual({ ...CONSTANCIA, fecha: HOY });
  }, 120_000);

  it("B4 T3 · en reparto tampoco cancela la auxiliar, aunque no haya pagos (R = 0)", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo: "contra_entrega", cp: "39300" });
    await ponerEnCamino(p.id, "en_reparto");
    for (const causa of ["paquete_perdido", "paquete_regreso"]) {
      expect(codigo(await cancelar(aux, p.id, { p_motivo: causa, p_constancia: CONSTANCIA })), causa).toContain(
        "ROL_INSUFICIENTE",
      );
    }
    expect((await pedidoDe(p.id)).estado).toBe("en_reparto");
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 1 });
  }, 120_000);

  it("B4 T3 · la baja en camino nunca deja el inventario por debajo de lo apartado (ni de 0)", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const corta = await crearVariante({ precio: 200, stock: 5 });
    const p = await pedir(
      [
        { variante_id: v.varianteId, cantidad: 2 },
        { variante_id: corta.varianteId, cantidad: 2 },
      ],
      { metodo: "contra_entrega", cp: "39300" },
    );
    // Otra clienta tiene apartadas 2 piezas de la misma variante.
    const otra = await pedir([{ variante_id: v.varianteId, cantidad: 2 }]);
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 4 });
    // Legado: de la otra variante solo queda 1 pieza contada (y apartada) aunque salieron 2.
    await sql("update public.inventario set stock_actual = 1, stock_reservado = 1 where variante_id = $1", [
      corta.varianteId,
    ]);
    await ponerEnCamino(p.id);

    const r = await cancelar(jefa, p.id, { p_motivo: "paquete_regreso", p_constancia: CONSTANCIA });
    expect(r.error, r.error?.message).toBeNull();
    // Lo de la otra clienta sigue apartado y contado.
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 2 });
    expect(await reservasCuadran([v.varianteId])).toEqual([]);
    expect((await pedidoDe(otra.id)).estado).toBe("pendiente_pago");
    // Solo se da de baja lo que había (1), no las 2 del renglón: sin pasar de 0.
    expect(await inventarioDe(corta.varianteId)).toEqual({ stock_actual: 0, stock_reservado: 0 });
    const movs = await sql<{ variante_id: string; delta: number }>(
      `select variante_id, delta from public.movimientos_inventario
        where pedido_id = $1 and nota = 'en_camino_cancelado' order by delta`,
      [p.id],
    );
    expect(movs).toEqual(
      expect.arrayContaining([
        { variante_id: v.varianteId, delta: -2 },
        { variante_id: corta.varianteId, delta: -1 },
      ]),
    );
    expect(movs).toHaveLength(2);
  }, 120_000);

  it("B4 T3 · con dinero de un pago incompleto (rechazado por monto incompleto) solo cancela la administradora", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const monto = Number((await pagoDe(p.pagoId)).monto);
    await conComprobante(p.pagoId);
    const rech = await aux.sb.rpc("rechazar_revision", {
      p_pago_id: p.pagoId,
      p_comprobante_ids: await rondaDe(p.pagoId),
      p_motivo: "Llegó solo una parte del monto",
      p_tipo: "monto_incompleto",
      p_faltante: 100,
    });
    expect(rech.error, rech.error?.message).toBeNull();
    // Sigue sin pagos aprobados (R = 0), pero la clienta ya transfirió monto − 100.
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");

    expect(codigo(await cancelar(aux, p.id))).toContain("ROL_INSUFICIENTE");
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");

    const r = await cancelar(jefa, p.id);
    expect(r.error, r.error?.message).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    // Lo recibido no entra a la compensación (eso es de la tarea del dinero): queda anotado.
    expect(await bitacoraCancelar(p.id)).toMatchObject({ recibido_sin_registrar: monto - 100 });
  }, 120_000);

  it("B4 T3 · paquete perdido (7.3) con pago: ofrece elegir y el aviso lleva la causa", async () => {
    const p = await pagado(400);
    await ponerEnCamino(p.id, "en_reparto");
    expect(codigo(await cancelar(jefa, p.id, { p_motivo: "paquete_perdido" }))).toContain("CONSTANCIA_REQUERIDA");

    const r = await cancelar(jefa, p.id, { p_motivo: "paquete_perdido", p_constancia: CONSTANCIA });
    expect(r.error, r.error?.message).toBeNull();
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", motivo_cancelacion: ETIQUETAS.paquete_perdido });
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ causa: "cancelacion_con_pago", estado: "esperando_eleccion" });
    const ofertas = (await avisosDePedido(p.id)).filter((a) => a.tipo === "compensacion_ofrecida");
    expect(ofertas.map((a) => a.datos)).toEqual([
      expect.objectContaining({ compensacion_id: c.id, causa_cancelacion: "paquete_perdido" }),
    ]);
    // «Ofrecer elegir» no guarda la constancia en la compensación: queda en la bitácora (D10).
    expect(c.constancia).toBeNull();
    expect(await bitacoraCancelar(p.id)).toMatchObject({
      causa: "paquete_perdido",
      destino: "ofrecer_eleccion",
      constancia: { ...CONSTANCIA, fecha: HOY },
    });
  }, 120_000);

  it("B4 T3 · en camino con «ya se resolvió fuera» la bitácora guarda medio, fecha y teléfono", async () => {
    const p = await pagado(400);
    await ponerEnCamino(p.id);
    const r = await cancelar(jefa, p.id, {
      p_motivo: "paquete_perdido",
      p_destino: "fuera_del_sitio",
      p_constancia: { ...CONSTANCIA, referencia: "SPEI-445566" },
    });
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ estado: "transferido", referencia: "SPEI-445566" });
    expect((await bitacoraCancelar(p.id)).constancia).toEqual({ ...CONSTANCIA, fecha: HOY });
  }, 120_000);

  it("B4 T3 · antes del envío y sin constancia, la bitácora no inventa una", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    expect((await cancelar(aux, p.id)).error).toBeNull();
    const b = await bitacoraCancelar(p.id);
    expect(b).not.toHaveProperty("constancia");
    expect(b).not.toHaveProperty("recibido_sin_registrar");
  }, 120_000);
});
