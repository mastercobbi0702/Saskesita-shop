/**
 * 3i · Cargadores de «Comprobantes» contra la Supabase LOCAL, con sesiones
 * reales: una ronda va a Por revisar, sin ronda a Esperando pago, el rechazo
 * deja historial y Archivados, el tardío marca «La clienta canceló», almacén no
 * ve filas y un cliente sin permiso recibe ERROR (no una lista vacía).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cargarArchivados,
  cargarEsperando,
  cargarRondas,
} from "@/lib/datos/comprobantes-admin";
import { anonimo, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import { cancelarComo, pedir, rondaDe, sql } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const hay = credencialesPresentes();

describe.skipIf(!hay)("cargadores de «Comprobantes» (3i)", () => {
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  });

  it("sin ronda el pago está en Esperando pago; con su comprobante pasa a Por revisar", async () => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);

    const antes = await cargarEsperando(aux.sb, 0, p.id);
    expect(antes.ok).toBe(true);
    if (!antes.ok) return;
    expect(antes.filas.map((f) => f.pago_id)).toEqual([p.pagoId]);
    expect(antes.filas[0]).toMatchObject({
      concepto: "completo",
      esperando_aviso: false,
      rondas_rechazadas: 0,
      previas: [],
    });

    await conComprobante(p.pagoId);
    expect(await cargarEsperando(aux.sb, 0, p.id)).toMatchObject({ ok: true, filas: [], total: 0 });
    const rondas = await cargarRondas(aux.sb, "por-revisar", 0, p.id);
    expect(rondas.ok).toBe(true);
    if (!rondas.ok) return;
    expect(rondas.total).toBe(1);
    expect(rondas.filas[0]).toMatchObject({
      pago_id: p.pagoId,
      ronda: 1,
      la_clienta_cancelo: false,
      previas: [],
    });
    expect(rondas.filas[0].comprobantes).toHaveLength(1);
  });

  it("un rechazo deja el historial con su motivo y el comprobante en Archivados", async () => {
    const v = await crearVariante({ precio: 420, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    const r = await aux.sb.rpc("rechazar_revision", {
      p_pago_id: p.pagoId,
      p_comprobante_ids: await rondaDe(p.pagoId),
      p_motivo: "La imagen no se lee bien",
    });
    expect(r.error, r.error?.message).toBeNull();

    const esperando = await cargarEsperando(aux.sb, 0, p.id);
    expect(esperando.ok).toBe(true);
    if (!esperando.ok) return;
    expect(esperando.filas[0]).toMatchObject({
      rondas_rechazadas: 1,
      ultimo_rechazo: "La imagen no se lee bien",
    });
    expect(esperando.filas[0].previas).toEqual([
      expect.objectContaining({ ronda: 1, motivo_rechazo: "La imagen no se lee bien" }),
    ]);

    const archivados = await cargarArchivados(aux.sb, 0, p.id);
    expect(archivados.ok).toBe(true);
    if (!archivados.ok) return;
    expect(archivados.filas.map((f) => f.estado_revision)).toEqual(["rechazado"]);
    expect(archivados.filas[0].pagos.pedidos.numero).toBe(p.numero);
  });

  it("un tardío sale en Pagos tardíos, marca si la clienta canceló y sigue a los 8 días fuera de ventana", async () => {
    const v = await crearVariante({ precio: 380, stock: 5 });
    const plazo = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const clienta = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await cancelarComo(plazo.id, "plazo");
    await cancelarComo(clienta.id, "clienta");
    await conComprobante(plazo.pagoId);
    await conComprobante(clienta.pagoId);

    const a = await cargarRondas(aux.sb, "tardios", 0, plazo.id);
    const b = await cargarRondas(aux.sb, "tardios", 0, clienta.id);
    // toMatchObject y no `a.ok && …`: con {ok:false} el `toBe(false)` pasaría en vacío.
    expect(a).toMatchObject({ ok: true, filas: [{ la_clienta_cancelo: false, fuera_de_ventana: false }] });
    expect(b).toMatchObject({ ok: true, filas: [{ la_clienta_cancelo: true }] });
    expect(await cargarRondas(aux.sb, "por-revisar", 0, plazo.id)).toMatchObject({
      ok: true,
      total: 0,
    });

    // 3b (re-revisión): la vista no esconde el pago a los 8 días; solo lo marca.
    await sql("update public.pedidos set cancelado_en = now() - interval '8 days' where id = $1", [plazo.id]);
    const c = await cargarRondas(aux.sb, "tardios", 0, plazo.id);
    expect(c.ok && c.filas[0].fuera_de_ventana).toBe(true);
  });

  it("almacén no ve filas y un cliente sin permiso recibe error, no una lista vacía", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);

    expect(await cargarRondas(almacen.sb, "por-revisar", 0, p.id)).toMatchObject({
      ok: true,
      total: 0,
    });
    expect((await cargarRondas(anonimo(), "por-revisar", 0, p.id)).ok).toBe(false);
    expect((await cargarEsperando(anonimo(), 0)).ok).toBe(false);
  });
});
