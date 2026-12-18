/**
 * B4 T14 (tarea nueva del maestro; T&C 8.3, 4.7 y 9.2) · Lo recibido en un pago
 * incompleto se devuelve al cancelar (0048 §10).
 *
 * Cuando el panel rechaza una ronda por «monto incompleto», el pago sigue sin
 * aprobar y lo que la clienta ya transfirió solo queda como `faltante` en los
 * comprobantes. `_recibido_sin_registrar` lo suma con la regla única de B3-bis
 * T23 (por pago sin aprobar: monto − faltante de la ronda rechazada más reciente
 * que lo tenga) y `_bolsa` lo cuenta en R, así que toda cancelación lo devuelve:
 *   1. el helper y la bolsa (sin doble cuenta al aprobar el resto);
 *   2. la clienta cancela desde «Mi pedido»;
 *   3. la tienda cancela desde el panel (causas de T3);
 *   4. vence el plazo (liberar_reservas_vencidas, con la espera de 72 h sin
 *      intentos de la 0047): nace la compensación «pago_incompleto» y el aviso
 *      cancelado_plazo la lleva. Si se reactiva (T&C 4.7) la compensación sin
 *      pagar se anula; si ya se le pagó, no se reactiva (RECIBIDO_YA_DEVUELTO);
 *   5. el proveedor cancela la preventa con el anticipo incompleto;
 *   6. el tope (_compensaciones_tope) cuenta lo recibido;
 *   7. regresiones: resto aprobado y luego cancelado; saldo de preventa
 *      incompleto al vencer (no se rompe ni cuenta doble; a_devolver es de B5).
 *
 * El estado se arma con las RPC reales (rechazar_revision con monto_incompleto).
 * Todo lleva la MARCA de la corrida y lo borra limpiarTodo(). Se SALTA sin
 * Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import { pesos, type Render } from "@/lib/avisos/plantillas/componer";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import {
  CAUSA_PRUEBA,
  codigoCancelacion,
  compensacionesDe,
  datos,
  hoyCentro,
  pedidoDe,
  pedir,
  sql,
  type Comp,
} from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import {
  avisosDe,
  bolsaCuadra,
  conComprobante,
  enTransaccion,
  errorSql,
  vencerPago,
} from "../helpers/pedido-confiable";
import { rondaDe } from "../helpers/pedido-y-pago";
import {
  confirmado,
  entregarAvisosSaldo,
  fijarRegla,
  pagoSaldo,
  preventaVerificada,
  terminosConL2,
  vencerSaldo,
  vencerUno,
} from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const FALTA = 200;
/** CLABE de prueba con dígito verificador correcto (la de cancelar-panel.test.ts). */
const CLABE = "002180001234567896";

const vivas = (cs: Comp[]) => cs.filter((c) => !["cancelada", "sin_efecto", "propuesta"].includes(c.estado));

describe.skipIf(!HAY_DB)("B4 T14 · lo recibido en un pago incompleto se devuelve al cancelar (0048 §10)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let l2: string;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    l2 = await terminosConL2(true);
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const montoDe = async (pagoId: string) =>
    Number((await sql<{ monto: string }>("select monto from public.pagos where id = $1", [pagoId]))[0].monto);
  const recibidoSinRegistrar = async (pedidoId: string) =>
    Number(
      (await sql<{ v: string }>("select public._recibido_sin_registrar($1) as v", [pedidoId]))[0].v,
    );

  /** Abre una ronda (comprobante de panel) y la rechaza como la auxiliar. */
  async function rechazar(pagoId: string, tipo: "otro" | "monto_incompleto", falta = FALTA) {
    await conComprobante(pagoId);
    const r = await aux.sb.rpc("rechazar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: await rondaDe(pagoId),
      p_motivo: tipo === "monto_incompleto" ? "Llegó solo una parte del monto" : "La imagen no se lee.",
      p_tipo: tipo,
      p_faltante: tipo === "monto_incompleto" ? falta : null,
    });
    expect(r.error, r.error?.message).toBeNull();
  }

  /** Abre una ronda con el resto y la aprueba (`modo`), con el total recibido. */
  function aprobarResto(
    quien: UsuarioPrueba,
    pagoId: string,
    monto: number,
    modo: "surtir" | "registrar_y_compensar" = "surtir",
    fecha: string | null = null,
  ) {
    return conComprobante(pagoId).then(async () =>
      quien.sb.rpc("aprobar_revision", {
        p_pago_id: pagoId,
        p_comprobante_ids: await rondaDe(pagoId),
        p_monto_recibido: monto,
        p_referencia: null,
        p_modo: modo,
        p_fecha_transferencia: fecha,
      }),
    );
  }

  /** Pedido de contado por transferencia con una ronda rechazada por «faltan $200». */
  async function conIncompleto(precio = 500) {
    const p = await pedir([{ precio }]);
    const monto = await montoDe(p.pagoId);
    await rechazar(p.pagoId, "monto_incompleto");
    return { p, monto, recibido: monto - FALTA };
  }

  /** Corre liberar_reservas_vencidas hasta que el pedido quede cancelado (otras suites también la corren). */
  async function vencerHastaCancelar(pedidoId: string) {
    for (let i = 0; i < 15; i++) {
      const r = await DB.rpc("liberar_reservas_vencidas");
      expect(r.error, r.error?.message).toBeNull();
      if ((await pedidoDe(pedidoId)).estado === "cancelado") return;
      await new Promise((ok) => setTimeout(ok, 200));
    }
    expect((await pedidoDe(pedidoId)).estado).toBe("cancelado");
  }

  /** Lo que diría el correo de un aviso (el render que congela la BD, por la plantilla). */
  async function correo(pedidoId: string, tipo: keyof typeof PLANTILLAS) {
    const [f] = await sql<{ render: Render }>(
      `select public._render_aviso(a) as render from public.avisos a
        where a.pedido_id = $1 and a.tipo = $2 order by a.id desc limit 1`,
      [pedidoId, tipo],
    );
    expect(f, `aviso ${tipo}`).toBeDefined();
    return PLANTILLAS[tipo](f.render, "https://saskesitashop.com.mx").parrafos.join(" ");
  }

  /** Cancelado por plazo con lo recibido de un pago incompleto: la compensación ya nació. */
  async function canceladoPorPlazo() {
    const x = await conIncompleto();
    await vencerPago(x.p.pagoId, 1);
    await vencerHastaCancelar(x.p.id);
    const [c] = vivas(await compensacionesDe(x.p.id));
    expect(c).toMatchObject({ causa: "pago_incompleto", pago_id: x.p.pagoId, monto_de_pago: x.recibido });
    return { ...x, c };
  }

  it("1 · el helper suma monto − faltante, sigue igual tras otro rechazo y vale 0 al aprobar el resto", async () => {
    const { p, monto, recibido } = await conIncompleto();
    expect(await recibidoSinRegistrar(p.id)).toBe(recibido);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: recibido, bp: recibido, ok: true });

    // Regla única (B3-bis T23): una ronda posterior rechazada por otro motivo no lo cambia.
    await rechazar(p.pagoId, "otro");
    expect(await recibidoSinRegistrar(p.id)).toBe(recibido);

    // Se aprueba el resto: el pago queda aprobado con el total y el término vale 0 (sin doble cuenta).
    const r = await aprobarResto(aux, p.pagoId, monto);
    expect(r.error, r.error?.message).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await recibidoSinRegistrar(p.id)).toBe(0);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto, bp: monto, ok: true });

    const limpio = await pedir([{ precio: 300 }]);
    expect(await recibidoSinRegistrar(limpio.id)).toBe(0);
  }, 120_000);

  it("2 · la clienta cancela desde «Mi pedido»: se le ofrece lo recibido (reembolso o saldo a favor)", async () => {
    const { p, recibido } = await conIncompleto();
    const { codigo } = await codigoCancelacion(p);
    const r = datos<{ ok: boolean; compensacion_id: string }>(
      await DB.rpc("cancelar_por_clienta", {
        p_numero: p.numero,
        p_token: p.token,
        p_auth_uid: null,
        p_codigo: codigo,
        p_item_ids: null,
      }),
    );
    expect(r.ok).toBe(true);
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "clienta" });

    const cs = vivas(await compensacionesDe(p.id));
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({
      id: r.compensacion_id,
      causa: "revocacion",
      monto_de_pago: recibido,
      monto_de_saldo: 0,
      estado: "esperando_eleccion",
      opciones: ["reembolso", "credito"],
    });
    const aviso = (await avisosDe(p.id)).find((a) => a.tipo === "cancelaste_tu_compra");
    expect(aviso?.datos).toMatchObject({ compensacion_id: cs[0].id });
    expect(await correo(p.id, "cancelaste_tu_compra")).toContain(`Te devolvemos ${pesos(recibido)} de lo que pagaste.`);
    expect(await bolsaCuadra(p.id)).toMatchObject({ bp: 0, ok: true });
  }, 120_000);

  it("3 · la tienda cancela antes del envío: solo la administradora, y se le ofrece lo recibido", async () => {
    const { p, recibido } = await conIncompleto();
    const cancelar = (quien: UsuarioPrueba) =>
      quien.sb.rpc("cancelar_pedido_panel", { p_pedido_id: p.id, p_motivo: CAUSA_PRUEBA });

    // T3 se queda: con dinero recibido, la auxiliar no cancela.
    expect((await cancelar(aux)).error?.message).toContain("ROL_INSUFICIENTE");
    const r = await cancelar(jefa);
    expect(r.error, r.error?.message).toBeNull();

    const [c] = vivas(await compensacionesDe(p.id));
    expect(c).toMatchObject({
      causa: "cancelacion_con_pago",
      monto_de_pago: recibido,
      estado: "esperando_eleccion",
      opciones: ["reembolso", "credito"],
    });
    const ofertas = (await avisosDe(p.id)).filter((a) => a.tipo === "compensacion_ofrecida");
    expect(ofertas.map((a) => a.datos)).toEqual([
      expect.objectContaining({ compensacion_id: c.id, causa_cancelacion: CAUSA_PRUEBA }),
    ]);
    // La bitácora sigue diciendo cuánto llegó del pago incompleto.
    const [b] = await sql<{ d: Record<string, unknown> }>(
      `select datos_despues as d from public.auditoria_pedidos
        where registro_id = $1 and accion = 'CANCELAR_PANEL' order by id desc limit 1`,
      [p.id],
    );
    expect(b.d).toMatchObject({ recibido_sin_registrar: recibido });
    expect(await bolsaCuadra(p.id)).toMatchObject({ bp: 0, ok: true });
  }, 120_000);

  it("4 · vence el plazo: nace «pago_incompleto» por lo recibido y cancelado_plazo lo dice con las opciones", async () => {
    const { p, recibido, c } = await canceladoPorPlazo();
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "plazo" });
    expect(c).toMatchObject({
      estado: "esperando_eleccion",
      opciones: ["reembolso", "credito"],
      monto_de_saldo: 0,
    });
    const aviso = (await avisosDe(p.id)).find((a) => a.tipo === "cancelado_plazo");
    expect(aviso?.datos).toMatchObject({ compensacion_id: c.id, recibido, subio: true });
    // Un solo correo: no sale una oferta aparte.
    expect((await avisosDe(p.id)).filter((a) => a.tipo === "compensacion_ofrecida")).toEqual([]);

    const texto = await correo(p.id, "cancelado_plazo");
    expect(texto).toContain(`Ya nos habías transferido ${pesos(recibido)}: te los devolvemos.`);
    expect(texto).toContain(`• Reembolso por transferencia de ${pesos(recibido)}`);
    expect(texto).toContain(`• Saldo a favor de ${pesos(recibido)}`);
    expect(texto).toContain("¿Ya habías transferido el resto? Súbelo antes del");
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: recibido, kp: recibido, bp: 0, ok: true });
  }, 120_000);

  it("4 · sin intentos respeta la espera de 72 h de la 0047 y después compensa lo recibido", async () => {
    const { p, recibido } = await conIncompleto();
    for (let i = 0; i < 3; i++) await rechazar(p.pagoId, "otro");
    const [s] = await sql<{ sin: boolean }>("select public._pago_sin_subida($1) as sin", [p.pagoId]);
    expect(s.sin).toBe(true);

    await vencerPago(p.pagoId, 1);
    for (let i = 0; i < 3; i++) expect((await DB.rpc("liberar_reservas_vencidas")).error).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
    expect(await compensacionesDe(p.id)).toEqual([]);

    await vencerPago(p.pagoId, 73);
    await vencerHastaCancelar(p.id);
    const [c] = vivas(await compensacionesDe(p.id));
    expect(c).toMatchObject({ causa: "pago_incompleto", monto_de_pago: recibido });
    const aviso = (await avisosDe(p.id)).find((a) => a.tipo === "cancelado_plazo");
    expect(aviso?.datos).toMatchObject({ compensacion_id: c.id, recibido, sin_intentos: true });
  }, 180_000);

  it("4 · reactivar antes de que elija: la compensación se anula y no se cobra ni devuelve dos veces", async () => {
    const { p, monto, c } = await canceladoPorPlazo();
    const r = datos<{ ok: boolean; reactivado: boolean; excedente_id: string | null }>(
      await aprobarResto(jefa, p.pagoId, monto, "surtir", hoyCentro()),
    );
    expect(r).toMatchObject({ ok: true, reactivado: true, excedente_id: null });
    expect((await pedidoDe(p.id)).estado).toBe("pagado");

    const [anulada] = (await compensacionesDe(p.id)).filter((k) => k.id === c.id);
    expect(anulada.estado).toBe("cancelada");
    expect(vivas(await compensacionesDe(p.id))).toEqual([]);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto, kp: 0, bp: monto, ok: true });
  }, 120_000);

  it("4 · reactivar después de que eligió reembolso (sin transferir): se anula y no queda nada por transferir", async () => {
    const { p, monto, c } = await canceladoPorPlazo();
    const e = datos<{ ok: boolean }>(
      await jefa.sb.rpc("registrar_eleccion_compensacion", {
        p_id: c.id,
        p_opcion: "reembolso",
        p_clabe: CLABE,
        p_titular: "Titular de Prueba",
        p_banco: "Banco de Prueba",
        p_telefono_coincide: true,
        p_nota: "Lo eligió por WhatsApp desde su número",
      }),
    );
    expect(e.ok).toBe(true);
    expect((await compensacionesDe(p.id)).find((k) => k.id === c.id)?.estado).toBe("por_transferir");

    const r = datos<{ ok: boolean; reactivado: boolean }>(
      await aprobarResto(jefa, p.pagoId, monto, "surtir", hoyCentro()),
    );
    expect(r).toMatchObject({ ok: true, reactivado: true });
    expect((await compensacionesDe(p.id)).find((k) => k.id === c.id)?.estado).toBe("cancelada");
    expect(vivas(await compensacionesDe(p.id))).toEqual([]);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto, kp: 0, ok: true });
  }, 120_000);

  it("4 · si ya se le devolvió, no se reactiva (RECIBIDO_YA_DEVUELTO) y «registrar y compensar» devuelve el resto", async () => {
    const { p, monto, recibido, c } = await canceladoPorPlazo();
    // Lo que deja marcar_compensacion_transferida: el dinero ya salió.
    await sql(
      `update public.compensaciones
          set estado = 'transferido', opcion_elegida = 'reembolso', monto_transferir = monto_de_pago,
              medio_devolucion = 'transferencia', transferido_en = now(), referencia = 'SPEI-T14'
        where id = $1`,
      [c.id],
    );

    const r = await aprobarResto(jefa, p.pagoId, monto, "surtir", hoyCentro());
    expect(r.error?.message).toContain("RECIBIDO_YA_DEVUELTO");
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");

    const ronda = await rondaDe(p.pagoId);
    const rc = datos<{ ok: boolean; compensacion_id: string }>(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: p.pagoId,
        p_comprobante_ids: ronda,
        p_monto_recibido: monto,
        p_referencia: null,
        p_modo: "registrar_y_compensar",
        p_fecha_transferencia: hoyCentro(),
      }),
    );
    expect(rc.ok).toBe(true);
    const cs = vivas(await compensacionesDe(p.id));
    expect(cs.find((k) => k.id === rc.compensacion_id)?.monto_de_pago).toBe(monto - recibido);
    expect(cs.reduce((s, k) => s + k.monto_de_pago, 0)).toBe(monto);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto, bp: 0, ok: true });
  }, 120_000);

  it("5 · el proveedor cancela la preventa con el anticipo incompleto: compensa lo recibido", async () => {
    const p = await pedir([{ precio: 1000, preventa: true }]);
    const monto = await montoDe(p.pagoId);
    await rechazar(p.pagoId, "monto_incompleto", 100);
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");

    const r = datos<{ ok: boolean; total: boolean; compensacion_id: string | null }>(
      await jefa.sb.rpc("cancelar_preventa_renglones", {
        p_pedido_id: p.id,
        p_item_ids: p.itemIds,
        p_causa: "proveedor",
        p_motivo: "El proveedor canceló la preventa",
      }),
    );
    expect(r).toMatchObject({ ok: true, total: true });
    expect(r.compensacion_id).not.toBeNull();
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "proveedor" });
    const [c] = vivas(await compensacionesDe(p.id));
    expect(c).toMatchObject({
      id: r.compensacion_id,
      causa: "proveedor",
      monto_de_pago: monto - 100,
      estado: "esperando_eleccion",
      opciones: ["reembolso", "credito"],
    });
    const ofertas = (await avisosDe(p.id)).filter((a) => a.tipo === "compensacion_ofrecida");
    expect(ofertas.map((a) => a.datos)).toEqual([expect.objectContaining({ compensacion_id: c.id })]);
    expect(await bolsaCuadra(p.id)).toMatchObject({ bp: 0, ok: true });
  }, 120_000);

  it("6 · el tope cuenta lo recibido: hasta ahí sí, un peso más no", async () => {
    const { p, recibido } = await conIncompleto();
    await enTransaccion(async (c: Client) => {
      const insertar = (monto: number) =>
        errorSql(
          c,
          `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago)
           values ($1, 'revocacion', '{reembolso}', $2)`,
          [p.id, monto],
        );
      expect(await insertar(recibido + 1)).toContain("BOLSA_EXCEDIDA");
      expect(await insertar(recibido)).toBeNull();
      expect(await insertar(1)).toContain("BOLSA_EXCEDIDA");
    });
  }, 120_000);

  it("7 · regresión: con el resto aprobado y luego cancelado, se compensa el total una sola vez", async () => {
    const { p, monto } = await conIncompleto();
    expect((await aprobarResto(aux, p.pagoId, monto)).error).toBeNull();
    const r = await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: p.id, p_motivo: CAUSA_PRUEBA });
    expect(r.error, r.error?.message).toBeNull();

    const cs = vivas(await compensacionesDe(p.id));
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({ causa: "cancelacion_con_pago", monto_de_pago: monto });
    expect(await recibidoSinRegistrar(p.id)).toBe(0);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto, bp: 0, ok: true });
  }, 120_000);

  it("7 · regresión: saldo de preventa incompleto al vencer, con y sin pena: no se rompe ni cuenta doble", async () => {
    for (const pena of [false, true]) {
      const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
      datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
      const pago = (await pagoSaldo(p.id))!.id as string;
      await rechazar(pago, "monto_incompleto", 100);
      const saldo = await montoDe(pago);
      expect(await recibidoSinRegistrar(p.id)).toBe(saldo - 100);

      const res = await confirmado(async (c) => {
        await vencerSaldo(pago, 4, c);
        if (pena) {
          await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2, tope: "todo_lo_adelantado" }, c);
          await entregarAvisosSaldo(p.id, pago, undefined, c);
        }
        return vencerUno(p.id, pago, c);
      });
      expect(res).toBe("vencido");
      expect((await pedidoDe(p.id)).estado).toBe("cancelado");
      const b = await bolsaCuadra(p.id);
      expect(b.ok, JSON.stringify(b)).toBe(true);
      // Lo del saldo incompleto sigue contado una sola vez (su a_devolver es de B5).
      expect(await recibidoSinRegistrar(p.id)).toBe(saldo - 100);
      expect(vivas(await compensacionesDe(p.id)).reduce((s, k) => s + k.monto_de_pago, 0)).toBeLessThanOrEqual(b.r);
    }
  }, 180_000);
});
