/**
 * 3e · Arnés de I7 (spec §1.7), por pedido:
 *   Σ monto_de_pago vivas ≤ R;
 *   Σ monto_de_saldo vivas + saldo devuelto por reponer_credito_pedido ≤ S;
 *   Σ (monto_transferir − monto_bonificacion) transferido ≤ Σ monto_de_pago.
 * Secuencias largas, carreras repetidas y una prueba de que el detector sí
 * detecta. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import {
  codigoDe,
  compensacionesDe,
  darSaldo,
  datos,
  i7Rotos,
  pagar,
  pedir,
  pedirDeHaceUnMes,
  sql,
  tiposDeAviso,
  type PedidoPrueba,
} from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();
const CLABE = "012180001234567899";
const REPETICIONES = 5;

interface Bolsa { r: number; s: number; kp: number; ks: number; sr: number; bp: number; bs: number }

async function bolsa(pedidoId: string): Promise<Bolsa> {
  const [b] = await sql<Record<keyof Bolsa, string>>("select * from public._bolsa($1)", [pedidoId]);
  return Object.fromEntries(Object.entries(b).map(([k, v]) => [k, Number(v)])) as unknown as Bolsa;
}

/** Saldo a favor que el pedido devolvió (reponer_credito_pedido o una compensación). */
async function devueltoEnSaldo(pedidoId: string): Promise<number> {
  const [f] = await sql<{ t: string }>(
    `select coalesce(sum(s.monto_original), 0) as t
       from public.saldos_a_favor s
      where s.pedido_origen_id = $1
         or s.id in (select c.saldo_id from public.compensaciones c
                      where c.pedido_id = $1 and c.saldo_id is not null)`,
    [pedidoId],
  );
  return Number(f.t);
}

describe.skipIf(!HAY_DB)("Arnés de I7 (0036 §E)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const porSesion = (p: PedidoPrueba, u: UsuarioPrueba, itemIds: string[] | null = null) =>
    DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: itemIds,
    });

  const reembolsoPorWhatsApp = (compId: string) =>
    jefa.sb.rpc("registrar_eleccion_compensacion", {
      p_id: compId, p_opcion: "reembolso", p_clabe: CLABE, p_titular: "Ana Pérez López", p_banco: "BBVA",
      p_telefono_coincide: true, p_nota: "Por WhatsApp desde el teléfono del pedido (arnés I7)",
    });

  const transferida = (compId: string) =>
    jefa.sb.rpc("marcar_compensacion_transferida", { p_id: compId, p_referencia: "SPEI-I7-0001", p_ruta: null });

  const saldoAFavor = (p: PedidoPrueba, u: UsuarioPrueba, compId: string) =>
    DB.rpc("elegir_compensacion", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_compensacion_id: compId, p_opcion: "credito",
      p_codigo: null, p_clabe: null, p_titular: null, p_banco: null,
    });

  async function pagadoYCancelado(precio = 500) {
    const u = await crearUsuario();
    const p = await pedir([{ precio }], { clienta: u });
    await pagar(jefa, p.pagoId);
    datos(await porSesion(p, u));
    const [c] = await compensacionesDe(p.id);
    return { u, p, c };
  }

  it("cancelar → reembolso → rebote → saldo a favor: se devuelve exactamente R + S, una vez", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 100);
    const p = await pedir([{ precio: 500 }], { clienta: u, usarSaldo: true });
    await pagar(jefa, p.pagoId);
    const antes = await bolsa(p.id);
    expect(antes.s).toBe(100);

    datos(await porSesion(p, u));
    const [c] = await compensacionesDe(p.id);
    // §9.6 total con Ks = 0: reponer devuelve S y la revocación es solo por lo pagado.
    expect(c).toMatchObject({ causa: "revocacion", monto_de_pago: antes.r, monto_de_saldo: 0 });

    const extra = await jefa.sb.rpc("registrar_compensacion_manual", {
      p_pedido_id: p.id, p_causa: "cancelacion_con_pago", p_monto_de_pago: 1,
      p_opciones: ["reembolso", "credito"], p_nota: "Intento de pagar dos veces (arnés I7)",
    });
    expect(codigoDe(extra)).toBe("BOLSA_EXCEDIDA");

    datos(await reembolsoPorWhatsApp(c.id));
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [c.id]);
    datos(await transferida(c.id));
    datos(await jefa.sb.rpc("reabrir_compensacion", { p_id: c.id, p_motivo: "El banco la rechazó (arnés I7)" }));
    expect(datos<{ estado: string }>(await saldoAFavor(p, u, c.id)).estado).toBe("credito_emitido");

    const despues = await bolsa(p.id);
    expect([despues.bp, despues.bs]).toEqual([0, 0]);
    expect(await devueltoEnSaldo(p.id)).toBe(antes.r + antes.s);
    expect(await i7Rotos()).toEqual([]);
  });

  it("parcial con saldo y después total: S se devuelve una sola vez (spec §12)", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 750);
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u, usarSaldo: true });
    await pagar(jefa, p.pagoId);
    const antes = await bolsa(p.id);

    datos(await porSesion(p, u, [p.itemIds[1]]));
    const parcial = await bolsa(p.id);
    expect(parcial.ks, "la parcial debe tomar parte del saldo para que la prueba sirva").toBeGreaterThan(0);

    datos(await porSesion(p, u));
    const fin = await bolsa(p.id);
    expect([fin.bp, fin.bs]).toEqual([0, 0]);
    expect(fin.kp).toBe(antes.r);
    expect(fin.ks + fin.sr, "sin doble S").toBe(antes.s);
    expect(await i7Rotos()).toEqual([]);
  });

  it("carrera: la clienta cancela y la dueña registra la cancelación por WhatsApp a la vez → una sola revocación", async () => {
    for (let i = 0; i < REPETICIONES; i++) {
      const u = await crearUsuario();
      const p = await pedir([{ precio: 400 }], { clienta: u });
      await pagar(jefa, p.pagoId);
      // B6 T10 (2): el aviso de hace un minuto no puede ser anterior a la compra.
      await sql("update public.pedidos set creado_en = creado_en - interval '1 day' where id = $1", [p.id]);

      const [a, b] = await Promise.all([
        porSesion(p, u),
        jefa.sb.rpc("cancelar_por_clienta_panel", {
          p_pedido_id: p.id, p_origen: "whatsapp", p_avisado_en: new Date(Date.now() - 60_000).toISOString(),
          p_telefono_coincide: true, p_nota: "Pidió cancelar por WhatsApp (arnés I7)", p_item_ids: null,
        }),
      ]);

      expect(datos<{ ok: boolean }>(a).ok).toBe(true);
      expect(datos<{ ok: boolean }>(b).ok).toBe(true);
      expect((await compensacionesDe(p.id)).filter((c) => c.causa === "revocacion")).toHaveLength(1);
    }
    expect(await i7Rotos()).toEqual([]);
  }, 120_000);

  it("carrera: dos compensaciones manuales por todo lo pagado → una pasa y la otra BOLSA_EXCEDIDA", async () => {
    for (let i = 0; i < REPETICIONES; i++) {
      const u = await crearUsuario();
      // El reclamo es de hace una hora: la compra fue antes (B7-ter T1, D-a).
      const p = await pedirDeHaceUnMes([{ precio: 400 }], { clienta: u });
      await pagar(jefa, p.pagoId);
      const { r } = await bolsa(p.id);
      const manual = () =>
        jefa.sb.rpc("registrar_compensacion_manual", {
          p_pedido_id: p.id, p_causa: "defecto", p_monto_de_pago: r, p_opciones: ["reembolso", "credito"],
          p_nota: "Pieza con defecto (arnés I7)", p_reclamado_en: new Date(Date.now() - 3_600_000).toISOString(),
        });

      const resultados = await Promise.all([manual(), manual()]);

      expect(resultados.filter((x) => x.error === null)).toHaveLength(1);
      expect(resultados.map(codigoDe).filter(Boolean)).toEqual(["BOLSA_EXCEDIDA"]);
      expect((await bolsa(p.id)).bp).toBe(0);
    }
    expect(await i7Rotos()).toEqual([]);
  }, 120_000);

  it("carrera: «Marcar transferido» dos veces a la vez → una transferencia y un aviso", async () => {
    for (let i = 0; i < REPETICIONES; i++) {
      const { p, c } = await pagadoYCancelado(400);
      datos(await reembolsoPorWhatsApp(c.id));
      await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [c.id]);

      const [a, b] = await Promise.all([transferida(c.id), transferida(c.id)]);

      const ya = [a, b].map((x) => datos<{ ya_transferida?: boolean }>(x).ya_transferida === true);
      expect(ya.filter(Boolean)).toHaveLength(1);
      expect((await tiposDeAviso(p.id)).filter((t) => t === "reembolso_transferido")).toHaveLength(1);
    }
    expect(await i7Rotos()).toEqual([]);
  }, 120_000);

  it("carrera: elegir saldo a favor dos veces a la vez → un solo saldo", async () => {
    for (let i = 0; i < REPETICIONES; i++) {
      const { u, p, c } = await pagadoYCancelado(400);

      const [a, b] = await Promise.all([saldoAFavor(p, u, c.id), saldoAFavor(p, u, c.id)]);

      expect(datos<{ ok: boolean }>(a).ok).toBe(true);
      expect(datos<{ ok: boolean }>(b).ok).toBe(true);
      const [n] = await sql<{ n: number }>(
        `select count(*)::int as n from public.saldos_a_favor
          where id in (select saldo_id from public.compensaciones where pedido_id = $1)`,
        [p.id],
      );
      expect(n.n).toBe(1);
      expect(await devueltoEnSaldo(p.id)).toBe(c.monto_de_pago);
    }
    expect(await i7Rotos()).toEqual([]);
  }, 120_000);

  it("carrera: llegada de un renglón y cancelación del otro (2 preventas) → sin interbloqueo, cada uno conserva lo suyo", async () => {
    for (let i = 0; i < REPETICIONES; i++) {
      const u = await crearUsuario();
      const p = await pedir([{ precio: 1000, preventa: true }, { precio: 800, preventa: true }], { clienta: u });
      await pagar(jefa, p.pagoId);
      const [llega, cancela] = p.itemIds;

      const [a, b] = await Promise.all([
        jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [llega] }),
        porSesion(p, u, [cancela]),
      ]);

      // Sin 40P01: ninguna de las dos falla, gane quien gane el cerrojo del pedido.
      expect(a.error, `repetición ${i}: llegada`).toBeNull();
      expect(datos<{ ok: boolean }>(b).ok, `repetición ${i}: cancelación`).toBe(true);
      const items = await sql<{ id: string; llego: boolean; cancelado: boolean; causa: string | null; anticipo: string }>(
        `select id, llegada_registrada_en is not null as llego, cancelado_en is not null as cancelado,
                cancelacion_causa as causa, anticipo_monto::text as anticipo
           from public.pedido_items where pedido_id = $1`,
        [p.id],
      );
      const el = (id: string) => items.find((x) => x.id === id)!;
      expect(el(cancela), `repetición ${i}: el cancelado`).toMatchObject({ cancelado: true, causa: "revocacion", llego: false });
      expect(el(llega), `repetición ${i}: el que llegó`).toMatchObject({ cancelado: false, llego: true });
      const comps = await compensacionesDe(p.id);
      expect(comps, `repetición ${i}`).toHaveLength(1);
      expect(comps[0]).toMatchObject({ causa: "revocacion", pedido_item_ids: [cancela], monto_de_pago: Number(el(cancela).anticipo) });
      expect((await sql<{ estado: string }>("select estado::text from public.pedidos where id = $1", [p.id]))[0].estado)
        .not.toBe("cancelado");
    }
    expect(await i7Rotos()).toEqual([]);
  }, 120_000);

  it("el tope no deja escribir por fuera de las RPC más de lo pagado", async () => {
    const { c } = await pagadoYCancelado(300);
    await expect(
      sql("update public.compensaciones set monto_de_pago = monto_de_pago + 1 where id = $1", [c.id]),
    ).rejects.toThrow(/BOLSA_EXCEDIDA/);
  });

  it("el detector sí detecta: si lo recibido baja por fuera de las RPC, i7Rotos encuentra el pedido", async () => {
    const { p } = await pagadoYCancelado(300);
    const [antes] = await sql<{ m: string | null; r: string | null }>(
      "select monto as m, monto_recibido as r from public.pagos where id = $1",
      [p.pagoId],
    );
    // R baja a 1 y la revocación (Kp = lo pagado) queda por encima: Bp < 0. `chk_pagos_monto_recibido`
    // (monto_recibido >= monto) impide bajar solo lo recibido, así que baja también el monto del pago.
    await sql("update public.pagos set monto = 1, monto_recibido = 1 where id = $1", [p.pagoId]);
    try {
      expect(await i7Rotos()).toContain(p.numero);
    } finally {
      await sql("update public.pagos set monto = $2, monto_recibido = $3 where id = $1", [p.pagoId, antes.m, antes.r]);
    }
    expect(await i7Rotos()).toEqual([]);
  });
});
