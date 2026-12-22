/**
 * 3b · Extender el plazo de un pago (spec pedido confiable §3.6 «Plazos», §6
 * «Extensión»; §10 casos 6, 23 y 35).
 *
 *   extender_plazo_pago     — 1 a 168 h, administradora o auxiliar; en total,
 *                             168 h por pago (D-A) y nunca con un comprobante
 *                             en revisión (D-C);
 *   extender_plazos_masivo  — ≤ 48 h, solo administradora, para los pagos que
 *                             vencen en las próximas 24 h (correo caído o
 *                             subida pausada); omite los que no se pueden.
 * El motivo queda en la bitácora y a la clienta se le avisa el nuevo plazo.
 *
 * Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { conComprobante, rpcComoPersonal } from "../helpers/pedido-confiable";
import { avisosDePedido, pagoDe, pedidoDe, pedir, revertido, sql } from "../helpers/pedido-y-pago";
import { confirmado } from "../helpers/preventas-bd";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const HORA = 3_600_000;
const MOTIVO = "Pidió más tiempo por WhatsApp";

describe.skipIf(!HAY_DB)("3b · extender plazos de pago", () => {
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

  const extender = (quien: UsuarioPrueba, pagoId: string, horas: number, motivo = MOTIVO) =>
    quien.sb.rpc("extender_plazo_pago", { p_pago_id: pagoId, p_horas: horas, p_motivo: motivo });

  async function unPedido() {
    const v = await crearVariante({ precio: 300, stock: 10 });
    return pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
  }

  /**
   * B7: deja el plazo vencido hace `horasAtras` y la auxiliar lo extiende `horas`, en UNA
   * transacción que se confirma. Así `liberar_reservas_vencidas()`, que otras suites corren en
   * paralelo, nunca ve el plazo vencido sin extender: con los procesos en bucle, el pedido se
   * cancelaba en medio y extender respondía PEDIDO_CERRADO (reproducido).
   */
  const vencidoYExtendido = (pagoId: string, horasAtras: number, horas: number) =>
    confirmado(async (c) => {
      await c.query("update public.pagos set vence_en = now() - make_interval(hours => $2) where id = $1", [
        pagoId,
        horasAtras,
      ]);
      await c.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: aux.userId, role: "authenticated" }),
      ]);
      // B7-bis T2: como la auxiliar de verdad (authenticated), no como postgres con sus claims.
      await c.query("set local role authenticated");
      await c.query("select public.extender_plazo_pago($1, $2, $3)", [pagoId, horas, MOTIVO]);
    });

  it("extiende 24 h, avisa a la clienta y deja el motivo en la bitácora", async () => {
    const p = await unPedido();
    const antes = Date.parse(String((await pagoDe(p.pagoId)).vence_en));

    const r = await extender(aux, p.pagoId, 24);
    expect(r.error, r.error?.message).toBeNull();

    const vence = String((await pagoDe(p.pagoId)).vence_en);
    expect(Date.parse(vence) - antes).toBe(24 * HORA);
    expect(Date.parse(String((r.data as { vence_en: string }).vence_en))).toBe(Date.parse(vence));
    const aviso = (await avisosDePedido(p.id)).find((a) => a.tipo === "plazo_extendido");
    expect(aviso?.clave_idem).toBe(`ext:${p.pagoId}:${Math.floor(Date.parse(vence) / 1000)}`);
    expect(aviso?.datos).toMatchObject({ pago_id: p.pagoId });
    const [b] = await sql<{ datos: { motivo: string; horas: number } }>(
      `select datos_despues as datos from public.auditoria_pedidos
        where registro_id = $1 and accion = 'EXTENDER_PLAZO'`,
      [p.pagoId],
    );
    expect(b.datos).toMatchObject({ motivo: MOTIVO, horas: 24 });
  }, 120_000);

  it("si el plazo ya pasó (el proceso aún no corre), cuenta desde ahora", async () => {
    const p = await unPedido();
    await vencidoYExtendido(p.pagoId, 5, 2);

    // Con el reloj de la base, no el de la Mac (el contenedor a veces va atrasado).
    const [{ faltan }] = await sql<{ faltan: number }>(
      "select extract(epoch from vence_en - now())::float8 / 3600 as faltan from public.pagos where id = $1",
      [p.pagoId],
    );
    expect(faltan).toBeGreaterThan(1.9);
    expect(faltan).toBeLessThanOrEqual(2);
  }, 120_000);

  it("valida las horas y el motivo", async () => {
    const p = await unPedido();
    for (const horas of [0, 169]) {
      expect((await extender(aux, p.pagoId, horas)).error?.message ?? "", String(horas)).toContain(
        "HORAS_FUERA_DE_RANGO",
      );
    }
    expect((await extender(aux, p.pagoId, 24, "x")).error?.message ?? "").toContain("MOTIVO_INVALIDO");
  }, 120_000);

  it("tope acumulado de 168 h por pago (D-A): 100 + 68 pasa, 1 h más no", async () => {
    const p = await unPedido();
    expect((await extender(aux, p.pagoId, 100)).error).toBeNull();

    const pasaria = await extender(aux, p.pagoId, 69);
    expect(pasaria.error?.message).toBe("TOPE_AMPLIACION");
    expect(JSON.parse(pasaria.error?.details ?? "null")).toEqual({ horas_restantes: 68 });

    expect((await extender(aux, p.pagoId, 68)).error).toBeNull();
    const vence = (await pagoDe(p.pagoId)).vence_en;

    const otra = await extender(jefa, p.pagoId, 1);
    expect(otra.error?.message).toBe("TOPE_AMPLIACION");
    expect(JSON.parse(otra.error?.details ?? "null")).toEqual({ horas_restantes: 0 });
    expect((await pagoDe(p.pagoId)).vence_en, "sin cambios").toBe(vence);
    expect((await avisosDePedido(p.id)).filter((a) => a.tipo === "plazo_extendido")).toHaveLength(2);
  }, 120_000);

  it("con un comprobante en revisión no amplía ni avisa (D-C)", async () => {
    const p = await unPedido();
    await conComprobante(p.pagoId);
    const vence = (await pagoDe(p.pagoId)).vence_en;

    const r = await extender(aux, p.pagoId, 24);
    expect(r.error?.message).toBe("COMPROBANTE_EN_REVISION");
    expect((await pagoDe(p.pagoId)).vence_en).toBe(vence);
    expect((await avisosDePedido(p.id)).some((a) => a.tipo === "plazo_extendido")).toBe(false);
  }, 120_000);

  it("no extiende un pedido cancelado, un pago aprobado ni un saldo que espera su aviso", async () => {
    const cancelado = await unPedido();
    await rpcComoPersonal(jefa, "cancelar_pedido", { p_pedido_id: cancelado.id, p_motivo: "Prueba de plazos" });
    expect((await extender(aux, cancelado.pagoId, 24)).error?.message ?? "").toContain("PEDIDO_CERRADO");

    const aprobado = await unPedido();
    await conComprobante(aprobado.pagoId);
    await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: aprobado.pagoId, aprobar: true });
    expect((await extender(aux, aprobado.pagoId, 24)).error?.message ?? "").toContain("PAGO_NO_PENDIENTE");

    const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true });
    const preventa = await pedir([{ variante_id: pv.varianteId, cantidad: 1 }]);
    await sql("update public.pedidos set estado = 'preventa_anticipo' where id = $1", [preventa.id]);
    const [saldo] = await sql<{ id: string }>(
      `insert into public.pagos(pedido_id, tipo, monto, estado, concepto)
       values ($1, 'transferencia_manual', 500, 'pendiente', 'saldo') returning id`,
      [preventa.id],
    );
    expect((await extender(aux, saldo.id, 24)).error?.message ?? "").toContain("PAGO_NO_PENDIENTE");
  }, 120_000);

  it("en bloque: solo la administradora, hasta 48 h, y lo que vence en 24 h sin ronda abierta ni tope", async () => {
    const pronto = await unPedido();
    const lejos = await unPedido();
    const enRevision = await unPedido();
    const topado = await unPedido();
    expect((await extender(aux, topado.pagoId, 150)).error).toBeNull();
    await sql("update public.pagos set vence_en = now() + interval '2 hours' where id = any($1::uuid[])", [
      [pronto.pagoId, enRevision.pagoId, topado.pagoId],
    ]);
    await sql("update public.pagos set vence_en = now() + interval '30 hours' where id = $1", [lejos.pagoId]);
    await conComprobante(enRevision.pagoId);

    const masivo = (quien: UsuarioPrueba, horas: number) =>
      quien.sb.rpc("extender_plazos_masivo", { p_horas: horas, p_motivo: "Se cayó el correo de avisos" });
    expect((await masivo(aux, 24)).error?.message ?? "").toContain("ROL_INSUFICIENTE");
    expect((await masivo(jefa, 49)).error?.message ?? "").toContain("HORAS_FUERA_DE_RANGO");

    // En una transacción que se revierte: el bloque tocaría pagos de las suites
    // que corren en paralelo.
    const r = await revertido(async (c) => {
      await c.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: jefa.userId, role: "authenticated" }),
      ]);
      const { rows } = await c.query<{ n: number }>(
        "select public.extender_plazos_masivo(24, 'Se cayó el correo de avisos') as n",
      );
      // Las filas de esta transacción llevan su now().
      const { rows: bitacora } = await c.query<{ ampliados: number }>(
        `select count(*)::int as ampliados from public.auditoria_pedidos
          where accion = 'EXTENDER_PLAZO' and creado_en = now()`,
      );
      const { rows: horas } = await c.query<{ id: string; h: number }>(
        `select id, round(extract(epoch from vence_en - now()) / 3600)::int as h
           from public.pagos where id = any($1::uuid[])`,
        [[pronto.pagoId, lejos.pagoId, enRevision.pagoId, topado.pagoId]],
      );
      return {
        n: rows[0].n,
        ampliados: bitacora[0].ampliados,
        h: Object.fromEntries(horas.map((f) => [f.id, f.h])),
      };
    });

    expect(r.n).toBeGreaterThanOrEqual(1);
    expect(r.n, "cuenta solo los ampliados").toBe(r.ampliados);
    expect(r.h[pronto.pagoId]).toBe(26);
    expect(r.h[lejos.pagoId], "vence después de 24 h").toBe(30);
    expect(r.h[enRevision.pagoId], "con ronda abierta no vence: no se toca").toBe(2);
    expect(r.h[topado.pagoId], "150 + 24 pasaría de 168 h: se omite").toBe(2);
  }, 120_000);

  it("en bloque: un pedido bloqueado por otra sesión se salta, sin esperar ni fallar", async () => {
    const ocupado = await unPedido();
    const libre = await unPedido();
    await sql("update public.pagos set vence_en = now() + interval '2 hours' where id = any($1::uuid[])", [
      [ocupado.pagoId, libre.pagoId],
    ]);
    const otra = new Client({ connectionString: DB_URL });
    await otra.connect();
    try {
      await otra.query("begin");
      await otra.query("select 1 from public.pedidos where id = $1 for update", [ocupado.id]);

      const h = await revertido(async (c) => {
        await c.query("set local lock_timeout = '2s'");
        await c.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ sub: jefa.userId, role: "authenticated" }),
        ]);
        await c.query("select public.extender_plazos_masivo(24, 'Se cayó el correo de avisos')");
        const { rows } = await c.query<{ id: string; h: number }>(
          `select id, round(extract(epoch from vence_en - now()) / 3600)::int as h
             from public.pagos where id = any($1::uuid[])`,
          [[ocupado.pagoId, libre.pagoId]],
        );
        return Object.fromEntries(rows.map((f) => [f.id, f.h]));
      });

      expect(h[libre.pagoId]).toBe(26);
      expect(h[ocupado.pagoId], "su pedido estaba bloqueado: no se cuenta").toBe(2);
    } finally {
      await otra.query("rollback").catch(() => undefined);
      await otra.end();
    }
  }, 120_000);

  it("un plazo vencido y extendido antes de que corra el proceso ya no se cancela", async () => {
    const p = await unPedido();
    await vencidoYExtendido(p.pagoId, 1, 2);

    expect((await DB.rpc("liberar_reservas_vencidas")).error).toBeNull();

    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
  }, 120_000);

  it("lo mismo con contra entrega (§10 caso 23)", async () => {
    const v = await crearVariante({ precio: 300, stock: 10 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo: "contra_entrega", cp: "39300" });
    await vencidoYExtendido(p.pagoId, 1, 2);

    expect((await DB.rpc("liberar_reservas_vencidas")).error).toBeNull();

    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
  }, 120_000);
});
