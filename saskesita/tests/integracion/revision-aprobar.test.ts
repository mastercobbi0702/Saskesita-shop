/**
 * 3b · Aprobar una ronda de comprobantes (spec pedido confiable §3.6; §1.1
 * T6, T11, T16, T18; A.5 «Pagos de más», «Transferencia hecha dentro del
 * plazo» y «Pago tardío»; A.1.1 envío extra).
 *
 *   surtir                — aprueba, guarda lo recibido y la referencia; si el
 *                           pedido se canceló por plazo hace ≤ 7 días y pasa la
 *                           guarda, lo reactiva; si ya no hay piezas, compensa;
 *   registrar_y_compensar — registra el dinero y lo compensa (cancela si estaba
 *                           abierto; solo la administradora).
 * Lo recibido de más nace como compensación «excedente» y se avisa.
 *
 * B3 T7 (0047, A/H12, D5): la fecha de la transferencia es obligatoria para
 * reactivar o compensar un tardío y para compensar un pedido abierto; va del
 * día del pedido a hoy, y si se capturó al adjuntar, vale esa.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { conComprobante, rpcComoPersonal } from "../helpers/pedido-confiable";
import {
  avisosDePedido,
  cancelarComo,
  compensacionesDe,
  comprobantesDe,
  envejecerPedido,
  pagoDe,
  pedidoDe,
  pedir,
  rondaDe,
  sql,
} from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const HOY = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
let nRef = 0;

/**
 * Vence un pedido de transferencia y espera a que el proceso lo cancele. Por
 * omisión el plazo venció hace ~1 h; con más horas, venció hace `horas - 48`.
 */
async function vencido(pedidoId: string, horas = 49) {
  await envejecerPedido(pedidoId, horas);
  for (let i = 0; i < 15 && (await pedidoDe(pedidoId)).estado !== "cancelado"; i++) {
    await DB.rpc("liberar_reservas_vencidas");
    await new Promise((ok) => setTimeout(ok, 100));
  }
  expect((await pedidoDe(pedidoId)).estado).toBe("cancelado");
}

/** Día del vencimiento del pago (hora del Centro) y el día siguiente. */
async function venceDe(pagoId: string): Promise<{ dia: string; siguiente: string }> {
  const [f] = await sql<{ dia: string; siguiente: string }>(
    `select (vence_en at time zone 'America/Mexico_City')::date::text as dia,
            ((vence_en at time zone 'America/Mexico_City')::date + 1)::text as siguiente
       from public.pagos where id = $1`,
    [pagoId],
  );
  return f;
}

/** Día anterior al del pedido (hora del Centro). */
async function antesDelPedido(pedidoId: string): Promise<string> {
  const [f] = await sql<{ d: string }>(
    "select ((creado_en at time zone 'America/Mexico_City')::date - 1)::text as d from public.pedidos where id = $1",
    [pedidoId],
  );
  return f.d;
}

describe.skipIf(!HAY_DB)("3b · aprobar_revision", () => {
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

  const aprobar = async (
    quien: UsuarioPrueba,
    pagoId: string,
    extra: Record<string, unknown> = {},
    ids?: string[],
  ) =>
    quien.sb.rpc("aprobar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: ids ?? (await rondaDe(pagoId)),
      p_monto_recibido: Number((await pagoDe(pagoId)).monto),
      p_referencia: `${MARCA}-ref-${nRef++}`,
      ...extra,
    });

  it("surtir: aprueba la ronda, guarda lo recibido, la referencia y la fecha; el pedido queda pagado", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 2 }]);
    await conComprobante(p.pagoId);
    const ref = `${MARCA}-ref-surtir`;

    const r = await aprobar(aux, p.pagoId, {
      p_monto_recibido: 800,
      p_referencia: ref,
      p_fecha_transferencia: HOY,
    });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, modo: "surtir", estado: "pagado", reactivado: false, excedente_id: null });

    const pago = await pagoDe(p.pagoId);
    expect(pago).toMatchObject({ estado: "aprobado", referencia_externa: ref, fecha_transferencia: HOY });
    expect(Number(pago.monto_recibido)).toBe(800);
    expect((await comprobantesDe(p.pagoId)).map((c) => c.estado_revision)).toEqual(["aceptado"]);
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 0 });
  }, 120_000);

  it("es idempotente, detecta que la ronda cambió y valida la entrada", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    const viejos = await rondaDe(p.pagoId);
    await conComprobante(p.pagoId); // llegó otro mientras se revisaba
    expect((await aprobar(aux, p.pagoId, {}, viejos)).error?.message ?? "").toContain("REVISION_CAMBIO");

    for (const extra of [{ p_modo: "otro" }, { p_monto_recibido: 500.005 }]) {
      const r = await aprobar(aux, p.pagoId, extra);
      expect(r.error?.message ?? "", JSON.stringify(extra)).toContain("MOTIVO_INVALIDO");
    }
    // B3 T7 (0047): una fecha posterior a hoy tiene su propio código.
    expect((await aprobar(aux, p.pagoId, { p_fecha_transferencia: "2999-01-01" })).error?.message ?? "").toContain(
      "FECHA_TRANSFERENCIA_INVALIDA",
    );

    expect((await aprobar(aux, p.pagoId)).error).toBeNull();
    const otra = await aprobar(aux, p.pagoId, {}, viejos);
    expect(otra.error, otra.error?.message).toBeNull();
    expect(otra.data).toEqual({ ok: false, ya_revisado: true });
  }, 120_000);

  it("FECHA_TRANSFERENCIA_INVALIDA si la fecha es anterior al día del pedido, en los dos modos (B3 T7)", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    const antes = await antesDelPedido(p.id);

    for (const extra of [
      { p_fecha_transferencia: antes },
      { p_fecha_transferencia: antes, p_modo: "registrar_y_compensar" },
    ]) {
      const r = await aprobar(jefa, p.pagoId, extra);
      expect(r.error?.message ?? "", JSON.stringify(extra)).toContain("FECHA_TRANSFERENCIA_INVALIDA");
    }
    expect((await pagoDe(p.pagoId)).estado).toBe("pendiente");
    expect((await pedidoDe(p.id)).estado).toBe("por_validar");

    // El mismo día del pedido sí vale.
    const r = await aprobar(aux, p.pagoId, { p_fecha_transferencia: HOY });
    expect(r.error, r.error?.message).toBeNull();
    expect((await pagoDe(p.pagoId)).fecha_transferencia).toBe(HOY);
  }, 120_000);

  it("una fecha mal guardada al adjuntar no traba «Aprobar» de un pedido abierto, pero sí compensar (B3 T7)", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const a = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const b = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    for (const p of [a, b]) {
      await conComprobante(p.pagoId);
      await sql("update public.pagos set fecha_transferencia = $2::date where id = $1", [
        p.pagoId,
        await antesDelPedido(p.id),
      ]);
    }

    // «✓ Aprobar» de un pedido abierto no pide fecha ni deja corregirla: la guardada no cuenta.
    const r = await aprobar(aux, a.pagoId);
    expect(r.error, r.error?.message).toBeNull();
    expect((await pedidoDe(a.id)).estado).toBe("pagado");

    // Compensar sí la usa: la guardada mala se rechaza; la del panel la corrige.
    const modo = { p_modo: "registrar_y_compensar" };
    expect((await aprobar(jefa, b.pagoId, modo)).error?.message ?? "").toContain("FECHA_TRANSFERENCIA_INVALIDA");
    const k = await aprobar(jefa, b.pagoId, { ...modo, p_fecha_transferencia: HOY });
    expect(k.error, k.error?.message).toBeNull();
    expect((await pagoDe(b.pagoId)).fecha_transferencia).toBe(HOY);
  }, 120_000);

  it("MONTO_INSUFICIENTE si llegó menos; REFERENCIA_REPETIDA si la clave de rastreo ya se usó", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const a = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const b = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(a.pagoId);
    await conComprobante(b.pagoId);

    expect((await aprobar(aux, a.pagoId, { p_monto_recibido: 499.99 })).error?.message ?? "").toContain(
      "MONTO_INSUFICIENTE",
    );
    const ref = `${MARCA}-ref-repetida`;
    expect((await aprobar(aux, a.pagoId, { p_referencia: ref })).error).toBeNull();
    expect((await aprobar(aux, b.pagoId, { p_referencia: ref })).error?.message ?? "").toContain(
      "REFERENCIA_REPETIDA",
    );
  }, 120_000);

  it("excedente en contado: nace la compensación (reembolso o saldo a favor) y se avisa", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]); // 300 + 200 = 500
    await conComprobante(p.pagoId);

    const r = await aprobar(aux, p.pagoId, { p_monto_recibido: 550 });
    expect(r.error, r.error?.message).toBeNull();

    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ causa: "excedente", estado: "esperando_eleccion", opciones: ["reembolso", "credito"], pago_id: p.pagoId });
    expect(Number(c.monto_de_pago)).toBe(50);
    expect((r.data as { excedente_id: string }).excedente_id).toBe(c.id);
    const aviso = (await avisosDePedido(p.id)).find((a) => a.tipo === "pago_de_mas");
    expect(aviso?.clave_idem).toBe(`excedente:${c.id}`);
    expect(aviso?.datos).toMatchObject({ compensacion_id: c.id, monto: 50 });
  }, 120_000);

  it("excedente en un anticipo: ofrece abonarlo al saldo, sin abonarlo solo", async () => {
    const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 50 });
    const p = await pedir([{ variante_id: pv.varianteId, cantidad: 1 }]); // 500 + 200 = 700 hoy
    await conComprobante(p.pagoId);

    const r = await aprobar(aux, p.pagoId, { p_monto_recibido: 800 });
    expect(r.error, r.error?.message).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");

    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ causa: "excedente", opciones: ["abonar_saldo", "reembolso", "credito"] });
    expect(Number(c.monto_de_pago)).toBe(100);
    const [i] = await sql<{ saldo: string }>("select saldo_monto::text as saldo from public.pedido_items where pedido_id = $1", [p.id]);
    expect(i.saldo, "el saldo no cambia hasta que ella elija").toBe("500.00");
  }, 120_000);

  it("reactiva un pedido cancelado por plazo hace menos de 7 días (T16)", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await vencido(p.id);
    await conComprobante(p.pagoId);

    const r = await aprobar(aux, p.pagoId, { p_fecha_transferencia: HOY });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, estado: "pagado", reactivado: true });
    expect(await pedidoDe(p.id)).toMatchObject({
      estado: "pagado",
      cancelado_origen: null,
      cancelado_en: null,
      motivo_cancelacion: null,
    });
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 4, stock_reservado: 0 });
  }, 120_000);

  it("NO_REACTIVABLE: cancelado por el panel, o por plazo hace más de 7 días", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const porPanel = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await rpcComoPersonal(jefa, "cancelar_pedido", { p_pedido_id: porPanel.id, p_motivo: "Lo canceló la dueña" });
    await conComprobante(porPanel.pagoId);
    expect((await aprobar(aux, porPanel.pagoId)).error?.message ?? "").toContain("NO_REACTIVABLE");

    const viejo = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await vencido(viejo.id);
    await sql("update public.pedidos set cancelado_en = now() - interval '8 days' where id = $1", [viejo.id]);
    await conComprobante(viejo.pagoId);
    expect((await aprobar(aux, viejo.pagoId)).error?.message ?? "").toContain("NO_REACTIVABLE");
  }, 120_000);

  it("un tardío sin fecha da FALTA_FECHA_TRANSFERENCIA y no cambia nada (B3 T7, A/H12)", async () => {
    const v = await crearVariante({ precio: 300, stock: 1 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await vencido(p.id);
    await pedir([{ variante_id: v.varianteId, cantidad: 1 }]); // otra clienta aparta la pieza
    await conComprobante(p.pagoId);

    for (const extra of [{}, { p_modo: "registrar_y_compensar" }]) {
      const r = await aprobar(aux, p.pagoId, extra);
      expect(r.error?.message ?? "", JSON.stringify(extra)).toContain("FALTA_FECHA_TRANSFERENCIA");
    }

    expect(await pagoDe(p.pagoId)).toMatchObject({
      estado: "pendiente",
      monto_recibido: null,
      referencia_externa: null,
      fecha_transferencia: null,
    });
    expect((await comprobantesDe(p.pagoId)).map((c) => c.estado_revision)).toEqual(["en_revision"]);
    expect(await compensacionesDe(p.id)).toEqual([]);
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", requiere_reembolso: false });
  }, 120_000);

  it("un tardío sin piezas se compensa: pago_tardio si la fecha es posterior al vencimiento, cancelacion_con_pago si es el mismo día (A.5)", async () => {
    const v = await crearVariante({ precio: 300, stock: 2 });
    const tarde = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const aTiempo = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    // Vencieron hace ~49 h: el día siguiente al vencimiento ya no es futuro.
    await vencido(tarde.id, 97);
    await vencido(aTiempo.id, 97);
    await pedir([{ variante_id: v.varianteId, cantidad: 2 }]); // otra clienta aparta las dos piezas
    await conComprobante(tarde.pagoId);
    await conComprobante(aTiempo.pagoId);

    const r1 = await aprobar(aux, tarde.pagoId, { p_fecha_transferencia: (await venceDe(tarde.pagoId)).siguiente });
    expect(r1.error, r1.error?.message).toBeNull();
    expect(r1.data).toMatchObject({ ok: true, reactivado: false, causa: "pago_tardio" });
    const r2 = await aprobar(aux, aTiempo.pagoId, { p_fecha_transferencia: (await venceDe(aTiempo.pagoId)).dia });
    expect(r2.error, r2.error?.message).toBeNull();
    expect(r2.data).toMatchObject({ ok: true, reactivado: false, causa: "cancelacion_con_pago" });

    expect(await pedidoDe(tarde.id)).toMatchObject({ estado: "cancelado", requiere_reembolso: true });
    expect((await pagoDe(tarde.pagoId)).estado).toBe("aprobado");
    const [c] = await compensacionesDe(tarde.id);
    expect(c).toMatchObject({ causa: "pago_tardio", opciones: ["reembolso", "credito"] });
    expect(Number(c.monto_de_pago)).toBe(500);
    expect(await inventarioDe(v.varianteId), "la reserva ajena sigue").toEqual({ stock_actual: 2, stock_reservado: 2 });
  }, 120_000);

  it("vale la fecha que se capturó al adjuntar desde el panel: aprobar sin fecha usa esa (B3 T7, D5)", async () => {
    const v = await crearVariante({ precio: 300, stock: 1 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await vencido(p.id);
    await pedir([{ variante_id: v.varianteId, cantidad: 1 }]); // otra clienta aparta la pieza
    const { dia } = await venceDe(p.pagoId);
    const adj = await aux.sb.rpc("adjuntar_comprobante_panel", {
      p_pago_id: p.pagoId,
      p_ruta: null,
      p_nota: "Lo vi en mi banco (prueba B3 T7)",
      p_sha256: null,
      p_fecha_transferencia: dia,
    });
    expect(adj.error, adj.error?.message).toBeNull();

    const r = await aprobar(aux, p.pagoId);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, reactivado: false, causa: "cancelacion_con_pago" });
    expect((await pagoDe(p.pagoId)).fecha_transferencia).toBe(dia);
  }, 120_000);

  it("registrar_y_compensar en un pedido abierto: solo la administradora; cancela, libera y compensa (T18)", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 2 }]); // 800
    await conComprobante(p.pagoId);
    const modo = { p_modo: "registrar_y_compensar" };

    expect((await aprobar(aux, p.pagoId, modo)).error?.message ?? "").toContain("ROL_INSUFICIENTE");
    // B3 T7 (0047): compensar un pedido abierto también pide la fecha; sin ella no se cae nada.
    expect((await aprobar(jefa, p.pagoId, modo)).error?.message ?? "").toContain("FALTA_FECHA_TRANSFERENCIA");
    expect((await pedidoDe(p.id)).estado).toBe("por_validar");
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 2 });
    expect(await compensacionesDe(p.id)).toEqual([]);

    const r = await aprobar(jefa, p.pagoId, { ...modo, p_fecha_transferencia: HOY });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, modo: "registrar_y_compensar", causa: "cancelacion_con_pago" });

    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "panel", requiere_reembolso: true });
    expect((await pagoDe(p.pagoId)).estado).toBe("aprobado");
    expect((await comprobantesDe(p.pagoId)).map((c) => c.estado_revision)).toEqual(["aceptado"]);
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 0 });
    const [c] = await compensacionesDe(p.id);
    expect(Number(c.monto_de_pago)).toBe(800);
    expect((await avisosDePedido(p.id)).some((a) => a.tipo === "compensacion_ofrecida")).toBe(true);
  }, 120_000);

  it("registrar_y_compensar en un tardío: la causa sigue al origen (clienta → revocacion, proveedor → proveedor)", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const clienta = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const proveedor = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await cancelarComo(clienta.id, "clienta");
    await cancelarComo(proveedor.id, "proveedor");
    await conComprobante(clienta.pagoId);
    await conComprobante(proveedor.pagoId);
    const modo = { p_modo: "registrar_y_compensar", p_fecha_transferencia: HOY };

    expect((await aprobar(aux, clienta.pagoId, modo)).data).toMatchObject({ ok: true, causa: "revocacion" });
    expect((await aprobar(aux, proveedor.pagoId, modo)).data).toMatchObject({ ok: true, causa: "proveedor" });
  }, 120_000);

  it("el saldo de una preventa en un pedido cancelado nunca reactiva: se registra y compensa (§10 caso 9)", async () => {
    const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 50 });
    const p = await pedir([{ variante_id: pv.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    expect((await aprobar(aux, p.pagoId)).error).toBeNull();
    // El saldo venció ayer y el pedido se canceló por plazo; ella transfirió hoy (B3 T7: con fecha).
    const [saldo] = await sql<{ id: string }>(
      `insert into public.pagos(pedido_id, tipo, monto, estado, concepto, vence_en)
       values ($1, 'transferencia_manual', 500, 'pendiente', 'saldo', now() - interval '1 day') returning id`,
      [p.id],
    );
    await cancelarComo(p.id, "plazo");
    await conComprobante(saldo.id);

    expect((await aprobar(aux, saldo.id)).error?.message ?? "").toContain("NO_REACTIVABLE");
    const r = await aprobar(aux, saldo.id, { p_modo: "registrar_y_compensar", p_fecha_transferencia: HOY });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, causa: "pago_tardio" });
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    const k = (await compensacionesDe(p.id)).find((c) => c.pago_id === saldo.id);
    expect(Number(k?.monto_de_pago)).toBe(500);
  }, 120_000);

  it("un pago de envío extra aprobado deja lo de existencia listo para enviar, sin tocar el inventario (A.1.1)", async () => {
    const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true });
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([
      { variante_id: pv.varianteId, cantidad: 1 },
      { variante_id: v.varianteId, cantidad: 1 },
    ]);
    await conComprobante(p.pagoId);
    expect((await aprobar(aux, p.pagoId)).error).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
    const [extra] = await sql<{ id: string }>(
      `insert into public.pagos(pedido_id, tipo, monto, estado, concepto, vence_en)
       values ($1, 'transferencia_manual', 200, 'pendiente', 'envio_extra', now() + interval '48 hours') returning id`,
      [p.id],
    );
    await conComprobante(extra.id);
    const antes = await inventarioDe(v.varianteId);

    const r = await aprobar(aux, extra.id);
    expect(r.error, r.error?.message).toBeNull();

    expect((await pagoDe(extra.id)).estado).toBe("aprobado");
    const ped = await pedidoDe(p.id);
    expect(ped.estado).toBe("preventa_anticipo");
    expect(ped.existencia_lista_envio_en).not.toBeNull();
    expect(await inventarioDe(v.varianteId)).toEqual(antes);
  }, 120_000);

  it("el saldo de una preventa se aprueba con validar_pago_saldo y el pedido queda pagado (T11)", async () => {
    const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 50 });
    const p = await pedir([{ variante_id: pv.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    expect((await aprobar(aux, p.pagoId)).error).toBeNull();
    // Llegó la pieza (lo hará registrar_llegada de 3d).
    await sql("update public.inventario set stock_actual = 1 where variante_id = $1", [pv.varianteId]);
    const [saldo] = await sql<{ id: string }>(
      `insert into public.pagos(pedido_id, tipo, monto, estado, concepto, vence_en)
       values ($1, 'transferencia_manual', 500, 'pendiente', 'saldo', now() + interval '7 days') returning id`,
      [p.id],
    );
    await conComprobante(saldo.id);

    const r = await aprobar(aux, saldo.id);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, estado: "pagado" });
    expect(await inventarioDe(pv.varianteId)).toEqual({ stock_actual: 0, stock_reservado: 0 });
  }, 120_000);
});
