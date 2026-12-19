/**
 * B4 T13 (C/H9 y C/H10; T&C 8.3, 8.6, 7.3 y 9.1; Política 6.4) · Los correos de
 * cancelación dicen lo que se devolvió (0048 §9).
 *
 * `_render_aviso_pedido` agrega `saldos_devueltos` a «Cancelaste tu compra»,
 * «Cancelamos tu pedido» y «Recibimos tu devolución»: el saldo a favor que volvió
 * directo al cancelar (saldos 'otro' del pedido sin compensación, el mismo Sr de
 * `_bolsa`), con su `monto_original` y su vigencia, primero el que no caduca.
 * «Cancelamos tu pedido» lo encola el trigger de estado sin datos: lleva además
 * las compensaciones que nacieron con la cancelación (mismo `creado_en`), y
 * «Cancelaste tu compra» todas las de su transacción (también lo recibido de un
 * pago incompleto, T14). Cada caso pasa el render por su plantilla: así se ve el
 * texto que de verdad saldría. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import { ETIQUETA_CANCELACION_PANEL } from "@/lib/avisos/cancelacion-panel";
import { dia, pesos, type Render } from "@/lib/avisos/plantillas/componer";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import {
  compensacionesDe,
  darSaldo,
  datos,
  pagar,
  pedidoDe,
  pedir,
  sql,
  type PedidoPrueba,
} from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante, enTransaccion, rpcComoPersonal } from "../helpers/pedido-confiable";
import { rondaDe } from "../helpers/pedido-y-pago";
import { pagoSaldo } from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const SITIO = "https://saskesitashop.com.mx";
const HOY = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const CONSTANCIA = {
  medio: "whatsapp",
  fecha: HOY,
  telefono_coincide: true,
  nota: "Lo confirmó por WhatsApp desde su número (B4 T13)",
};

type SaldoDevuelto = { monto: number; expira_en: string | null };
type TipoCancelacion = "cancelaste_tu_compra" | "cancelado" | "devolucion_recibida";

describe.skipIf(!HAY_DB)("B4 T13 · el saldo devuelto y las opciones reales en los correos de cancelación (0048 §9)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let d90: string;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    const [r] = await sql<{ d: string }>(
      "select ((now() at time zone 'America/Mexico_City')::date + 90)::text as d",
    );
    d90 = r.d;
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Saldo a favor de la clienta con su caducidad (null = no caduca), como saldo-caducidad-reposicion. */
  async function saldoCon(clienta: UsuarioPrueba, monto: number, dias: number | null) {
    await darSaldo(clienta.clienteId!, monto);
    await sql(
      `update public.saldos_a_favor
          set expira_en = case when $3::int is null then null
                               else (now() at time zone 'America/Mexico_City')::date + $3::int end
        where id = (select id from public.saldos_a_favor
                     where cliente_id = $1 and monto = $2 and estado = 'disponible'
                     order by creado_en desc, id desc limit 1)`,
      [clienta.clienteId, monto, dias],
    );
  }

  /** Clienta con esos saldos y un pedido de $300 por transferencia que los usa todos. */
  async function pedidoConSaldos(saldos: [number, number | null][], precio = 300) {
    const clienta = await crearUsuario();
    for (const [monto, dias] of saldos) await saldoCon(clienta, monto, dias);
    const p = await pedir([{ precio }], { clienta, usarSaldo: true });
    return { clienta, p };
  }

  /** «Cancelar mi compra» con la sesión de la dueña del pedido. */
  async function cancelaLaClienta(clienta: UsuarioPrueba, p: PedidoPrueba, itemIds: string[] | null = null) {
    return datos<{ ok: boolean }>(
      await DB.rpc("cancelar_por_clienta", {
        p_numero: p.numero,
        p_token: null,
        p_auth_uid: clienta.userId,
        p_codigo: null,
        p_item_ids: itemIds,
      }),
    );
  }

  /** El render que congelaría la BD para el último aviso de ese tipo. */
  async function renderDe(pedidoId: string, tipo: TipoCancelacion): Promise<Render> {
    const [f] = await sql<{ render: Render }>(
      `select public._render_aviso(a) as render from public.avisos a
        where a.pedido_id = $1 and a.tipo = $2 order by a.id desc limit 1`,
      [pedidoId, tipo],
    );
    expect(f, `aviso ${tipo}`).toBeDefined();
    return f.render;
  }

  const texto = (tipo: TipoCancelacion, r: Render) => PLANTILLAS[tipo](r, SITIO).parrafos.join("\n");
  const montos = (xs: SaldoDevuelto[] | undefined) =>
    (xs ?? []).map((s) => ({ monto: Number(s.monto), expira_en: s.expira_en }));

  it("1 · la clienta cancela un pedido pagado con saldo que vence y saldo que no caduca: los dos, con su vigencia", async () => {
    const { clienta, p } = await pedidoConSaldos([
      [30, null],
      [70, 90],
    ]);
    expect((await cancelaLaClienta(clienta, p)).ok).toBe(true);
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");

    const r = await renderDe(p.id, "cancelaste_tu_compra");
    expect(montos(r.saldos_devueltos)).toEqual([
      { monto: 30, expira_en: null },
      { monto: 70, expira_en: d90 },
    ]);
    const t = texto("cancelaste_tu_compra", r);
    expect(t).toContain("Regresamos $30.00 a tu saldo a favor; no caduca.");
    expect(t).toContain(`Regresamos $70.00 a tu saldo a favor; vale hasta el ${dia(d90)}.`);
    expect(t).not.toContain("No habías pagado nada");

    // Lo que dice es lo que se devolvió (monto_original), aunque después gaste una parte; un saldo
    // de otro origen o ligado a una compensación no cuenta (es el Sr de _bolsa).
    await enTransaccion(async (c) => {
      await c.query(
        "update public.saldos_a_favor set monto = monto - 50 where pedido_origen_id = $1 and expira_en is not null",
        [p.id],
      );
      await c.query(
        `insert into public.saldos_a_favor (cliente_id, monto, origen, estado, pedido_origen_id)
         values ($1, 15, 'anticipo_no_liquidado', 'disponible', $2)`,
        [clienta.clienteId, p.id],
      );
      const { rows } = await c.query<{ render: Render }>(
        `select public._render_aviso(a) as render from public.avisos a
          where a.pedido_id = $1 and a.tipo = 'cancelaste_tu_compra' order by a.id desc limit 1`,
        [p.id],
      );
      expect(montos(rows[0].render.saldos_devueltos)).toEqual([
        { monto: 30, expira_en: null },
        { monto: 70, expira_en: d90 },
      ]);
    });
  }, 120_000);

  it("2 · sin saldo ni pago: la lista viene vacía y el correo dice que no había pagado nada", async () => {
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 300 }], { clienta });
    expect((await cancelaLaClienta(clienta, p)).ok).toBe(true);

    const r = await renderDe(p.id, "cancelaste_tu_compra");
    expect(r.saldos_devueltos).toEqual([]);
    expect(r.compensaciones).toEqual([]);
    const t = texto("cancelaste_tu_compra", r);
    expect(t).toContain("No habías pagado nada");
    expect(t).not.toContain("Regresamos");
  }, 120_000);

  it("3 · la tienda cancela (error de inventario): «Cancelamos tu pedido» trae el saldo devuelto y las opciones de lo pagado", async () => {
    const { p } = await pedidoConSaldos(
      [
        [40, null],
        [60, 90],
      ],
      400,
    );
    await pagar(jefa, p.pagoId);
    const res = await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: p.id, p_motivo: "error_inventario" });
    expect(res.error, res.error?.message).toBeNull();

    const r = await renderDe(p.id, "cancelado");
    expect(montos(r.saldos_devueltos)).toEqual([
      { monto: 40, expira_en: null },
      { monto: 60, expira_en: d90 },
    ]);
    // Su compensación nació con la cancelación: va en el mismo correo, con sus opciones reales.
    const [comp] = await compensacionesDe(p.id);
    expect(r.compensaciones).toHaveLength(1);
    expect(r.compensaciones[0]).toMatchObject({
      causa: "cancelacion_con_pago",
      monto_de_pago: comp.monto_de_pago,
      opciones: ["reembolso", "credito"],
    });
    const t = texto("cancelado", r);
    expect(t).toContain(`Motivo: ${ETIQUETA_CANCELACION_PANEL.error_inventario}`);
    expect(t).toContain("Regresamos $40.00 a tu saldo a favor; no caduca.");
    expect(t).toContain(`Regresamos $60.00 a tu saldo a favor; vale hasta el ${dia(d90)}.`);
    expect(t).toContain(`• Reembolso por transferencia de ${pesos(comp.monto_de_pago)}`);
    expect(t).toContain(`• Saldo a favor de ${pesos(comp.monto_de_pago)}`);
    expect(t).not.toContain("No habías pagado nada");
  }, 120_000);

  it("3 · con «saldo a favor» ya elegido: el saldo de la compensación no se cuenta como devuelto aparte", async () => {
    const { p } = await pedidoConSaldos([[50, null]], 400);
    await pagar(jefa, p.pagoId);
    const res = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: p.id,
      p_motivo: "error_inventario",
      p_destino: "credito",
      p_constancia: CONSTANCIA,
    });
    expect(res.error, res.error?.message).toBeNull();
    const [comp] = await compensacionesDe(p.id);
    expect(comp.estado).toBe("credito_emitido");

    const r = await renderDe(p.id, "cancelado");
    // Solo el saldo que se aplicó al pedido; el de la compensación (ligado por saldo_id) va aparte.
    expect(montos(r.saldos_devueltos)).toEqual([{ monto: 50, expira_en: null }]);
    expect(r.compensaciones).toHaveLength(1);
    expect(r.compensaciones[0]).toMatchObject({ estado: "credito_emitido" });
    const t = texto("cancelado", r);
    expect(t).toContain("Regresamos $50.00 a tu saldo a favor; no caduca.");
    expect(t).not.toContain("• Reembolso por transferencia");
  }, 120_000);

  it("4 · «Recibimos tu devolución» trae el saldo repuesto; otros avisos no llevan la lista", async () => {
    const { clienta, p } = await pedidoConSaldos([
      [30, null],
      [70, 90],
    ]);
    expect((await cancelaLaClienta(clienta, p)).ok).toBe(true);

    await enTransaccion(async (c) => {
      const aviso = async (tipo: string) =>
        (
          await c.query<{ render: Render }>(
            `with a as (
               insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en)
               values ($1, $2, 'clienta', '{}'::jsonb, $3, now() + interval '1 day')
               returning *)
             select public._render_aviso(a) as render from a`,
            [p.id, tipo, `b4t13:${tipo}:${p.id}`],
          )
        ).rows[0].render;
      expect(montos((await aviso("devolucion_recibida")).saldos_devueltos)).toEqual([
        { monto: 30, expira_en: null },
        { monto: 70, expira_en: d90 },
      ]);
      expect(await aviso("entregado")).not.toHaveProperty("saldos_devueltos");
    });
  }, 120_000);

  it("5 · contra entrega cobrada en efectivo: «Cancelamos tu pedido» lista también «en efectivo» (C/H10)", async () => {
    const p = await pedir([{ precio: 300 }], { metodo: "contra_entrega" });
    const cobro = await rpcComoPersonal(jefa, "registrar_pago_efectivo", { p_pedido_id: p.id });
    expect(cobro.error, cobro.error?.message).toBeNull();
    const res = await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: p.id, p_motivo: "error_inventario" });
    expect(res.error, res.error?.message).toBeNull();

    const r = await renderDe(p.id, "cancelado");
    expect(r.compensaciones).toHaveLength(1);
    expect(r.compensaciones[0].opciones).toEqual(["reembolso", "credito", "efectivo"]);
    const t = texto("cancelado", r);
    expect(t).toContain("• Reembolso en efectivo de $300.00");
    expect(t).toContain("• Reembolso por transferencia de $300.00");
    expect(t).toContain("• Saldo a favor de $300.00");
  }, 120_000);

  it("5 · contra entrega en camino sin cobro y paquete perdido (R = 0): no promete un reembolso", async () => {
    const p = await pedir([{ precio: 300 }], { metodo: "contra_entrega" });
    await sql("update public.pedidos set estado = 'enviado', guia_tracking = 'GUIA-B4T13' where id = $1", [p.id]);
    const res = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: p.id,
      p_motivo: "paquete_perdido",
      p_constancia: CONSTANCIA,
    });
    expect(res.error, res.error?.message).toBeNull();
    expect(await compensacionesDe(p.id)).toHaveLength(0);

    const r = await renderDe(p.id, "cancelado");
    const t = texto("cancelado", r);
    expect(t).toContain(`Motivo: ${ETIQUETA_CANCELACION_PANEL.paquete_perdido}`);
    expect(t).toContain("No habías pagado nada");
    expect(t).not.toMatch(/reembolso/i);
  }, 120_000);

  it("6 · «Cancelaste tu compra» también lista lo recibido de un pago incompleto que nace con la cancelación (T14)", async () => {
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta });
    await pagar(jefa, p.pagoId);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const pago = (await pagoSaldo(p.id))!.id as string;
    const [{ monto }] = await sql<{ monto: string }>("select monto from public.pagos where id = $1", [pago]);
    await conComprobante(pago);
    const rechazo = await aux.sb.rpc("rechazar_revision", {
      p_pago_id: pago,
      p_comprobante_ids: await rondaDe(pago),
      p_motivo: "Llegó solo una parte del monto",
      p_tipo: "monto_incompleto",
      p_faltante: 100,
    });
    expect(rechazo.error, rechazo.error?.message).toBeNull();
    const recibido = Number(monto) - 100;

    expect((await cancelaLaClienta(clienta, p, [p.itemIds[1]])).ok).toBe(true);
    const r = await renderDe(p.id, "cancelaste_tu_compra");
    const causas = r.compensaciones.map((c) => c.causa).sort();
    expect(causas).toEqual(["pago_incompleto", "revocacion"]);
    const inc = r.compensaciones.find((c) => c.causa === "pago_incompleto")!;
    expect(Number(inc.monto_de_pago)).toBe(recibido);
    const t = texto("cancelaste_tu_compra", r);
    expect(t).toContain(`${pesos(recibido)} de lo que ya nos habías transferido de un pago que quedó incompleto`);
  }, 180_000);
});
