/**
 * 3j · Cargadores de «Reembolsos y créditos» contra la Supabase LOCAL con
 * sesiones reales: la cancelación de un pedido pagado queda en Esperando
 * elección; con reembolso por WhatsApp pasa a Por transferir sin la CLABE
 * completa; Por atender, Sistema anterior y Devoluciones; la auxiliar no ve
 * dinero y la anónima recibe ERROR (no una lista vacía). Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  cargarCompensaciones,
  cargarDevoluciones,
  cargarPorAtender,
  cargarSistemaAnterior,
} from "@/lib/datos/reembolsos-admin";
import { anonimo, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { datos, idDeDevolucion, entregar, enviar, pagar, pedir, sql } from "../helpers/compensaciones";
import { propuestaRetraso } from "../helpers/reembolsos-e2e";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const CLABE = "012180001234567899";

describe.skipIf(!HAY_DB)("cargadores de «Reembolsos y créditos» (3j)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
    aux = await crearAdmin("auxiliar");
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  });

  async function cancelarPagado(precio = 500) {
    const p = await pedir([{ precio }]);
    await pagar(jefa, p.pagoId);
    const r = datos<{ ok: boolean; compensacion_id: string }>(
      await jefa.sb.rpc("cancelar_pedido_panel", {
        p_pedido_id: p.id,
        p_motivo: "danada_antes_envio",
        p_destino: "ofrecer_eleccion",
      }),
    );
    expect(r.compensacion_id).toBeTruthy();
    return { p, compensacionId: r.compensacion_id };
  }

  it("Esperando elección y, con reembolso por WhatsApp, Por transferir sin la CLABE completa", async () => {
    const { p, compensacionId } = await cancelarPagado();

    const esperando = await cargarCompensaciones(jefa.sb, "esperando-eleccion", 0, p.id);
    expect(esperando).toMatchObject({ ok: true, total: 1 });
    if (!esperando.ok) return;
    expect(esperando.filas[0]).toMatchObject({
      id: compensacionId,
      estado: "esperando_eleccion",
      cuenta: null,
      pedido: { id: p.id, numero: p.numero },
    });
    expect(esperando.filas[0].monto_de_pago).toBeGreaterThan(0);

    const r = datos<{ ok: boolean }>(
      await jefa.sb.rpc("registrar_eleccion_compensacion", {
        p_id: compensacionId,
        p_opcion: "reembolso",
        p_clabe: CLABE,
        p_titular: "Ana Pérez",
        p_banco: "BBVA",
        p_telefono_coincide: true,
        p_nota: "Lo pidió por WhatsApp (prueba 3j)",
      }),
    );
    expect(r.ok).toBe(true);

    const porTransferir = await cargarCompensaciones(jefa.sb, "por-transferir", 0, p.id);
    expect(porTransferir).toMatchObject({ ok: true, total: 1 });
    if (!porTransferir.ok) return;
    const fila = porTransferir.filas[0];
    expect(fila).toMatchObject({
      opcion_elegida: "reembolso",
      medio_devolucion: "transferencia",
      tiene_comprobante: false,
      cuenta: { clabe_ultimos4: "7899", titular: "Ana Pérez", banco: "BBVA" },
      elegido_por: "tienda_whatsapp",
      medio_constancia: "whatsapp",
    });
    expect(fila.disponible_desde).not.toBeNull();
    expect(JSON.stringify(fila)).not.toContain(CLABE);
  });

  it("la auxiliar no ve compensaciones (RLS) y la anónima recibe error", async () => {
    const { p } = await cancelarPagado(350);
    expect(await cargarCompensaciones(aux.sb, "esperando-eleccion", 0, p.id)).toEqual({
      ok: true,
      filas: [],
      total: 0,
    });
    expect(await cargarCompensaciones(anonimo(), "esperando-eleccion", 0, p.id)).toEqual({ ok: false });
  });

  it("una página basura (?pagina=Infinity o abc) cae en la primera, no en error", async () => {
    const { p } = await cancelarPagado(310);
    for (const basura of [Infinity, NaN, -3]) {
      expect(await cargarCompensaciones(jefa.sb, "esperando-eleccion", basura, p.id)).toMatchObject({
        ok: true,
        total: 1,
      });
      expect((await cargarDevoluciones(jefa.sb, basura, p.id)).ok).toBe(true);
    }
  });

  it("Por atender: cancelado con pago y sin compensación abierta; sin activación no hay nada", async () => {
    const desde = new Date(Date.now() - 3_600_000).toISOString();
    const { p, compensacionId } = await cancelarPagado(420);
    datos(
      await jefa.sb.rpc("cancelar_compensacion", {
        p_id: compensacionId,
        p_nota: "Se registrará a mano (prueba 3j)",
      }),
    );
    const otro = await cancelarPagado(380);

    const c = await cargarPorAtender(jefa.sb, desde);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    const fila = c.filas.find((f) => f.pedido.id === p.id);
    expect(fila?.bp).toBeGreaterThan(0);
    expect(fila?.opciones).toEqual(["reembolso", "credito"]);
    expect(c.filas.some((f) => f.pedido.id === otro.p.id)).toBe(false);

    expect(await cargarPorAtender(jefa.sb, null)).toEqual({ ok: true, filas: [], total: 0 });
  });

  // B4 T9 (C/H5; 0048 §5.1): la bonificación es un pago aparte; no tapa el dinero sin compensar.
  it("Por atender: una bonificación abierta no saca al pedido ni baja su Bp", async () => {
    const desde = new Date(Date.now() - 3_600_000).toISOString();
    const { p, compensacionId } = await cancelarPagado(440);
    // El reclamo es de hace una hora: la compra fue antes (B7-ter T1, D-a).
    await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [p.id]);
    datos(
      await jefa.sb.rpc("cancelar_compensacion", { p_id: compensacionId, p_nota: "Se registrará a mano (B4 T9)" }),
    );
    const antes = (await cargarPorAtender(jefa.sb, desde)) as { ok: true; filas: { pedido: { id: string }; bp: number }[] };
    const bp = antes.filas.find((f) => f.pedido.id === p.id)?.bp;
    expect(bp).toBeGreaterThan(0);
    datos(
      await jefa.sb.rpc("registrar_bonificacion_pedido", {
        p_pedido_id: p.id,
        p_supuesto: "cancelacion_tienda",
        p_monto: Math.round(bp! * 20) / 100,
        p_reclamado_en: new Date(Date.now() - 3_600_000).toISOString(),
        p_nota: "La pidió por WhatsApp (B4 T9)",
      }),
    );
    const c = await cargarPorAtender(jefa.sb, desde);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.filas.find((f) => f.pedido.id === p.id)?.bp).toBe(bp);
  });

  it("Por confirmar (sistema anterior): requiere_reembolso sin compensación", async () => {
    const p = await pedir([{ precio: 300 }]);
    await pagar(jefa, p.pagoId);
    await sql(
      `update public.pedidos
          set estado = 'cancelado', cancelado_origen = 'sistema_anterior',
              cancelado_en = now() - interval '30 days', requiere_reembolso = true
        where id = $1`,
      [p.id],
    );
    const c = await cargarSistemaAnterior(jefa.sb);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    const fila = c.filas.find((f) => f.pedido.id === p.id);
    expect(fila?.bp).toBeGreaterThan(0);
    expect(fila?.cancelado_origen).toBe("sistema_anterior");
  });

  it("Devoluciones: una reclamación por WhatsApp sale con su plazo y sus renglones", async () => {
    const p = await pedir([{ precio: 450 }]);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    const id = idDeDevolucion(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "defecto",
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 3_600_000).toISOString(),
        p_item_ids: null,
        p_nota: "Llegó con la caja rota (prueba 3j)",
      }),
    );

    const c = await cargarDevoluciones(jefa.sb, 0, p.id);
    expect(c).toMatchObject({ ok: true, total: 1 });
    if (!c.ok) return;
    expect(c.filas[0]).toMatchObject({
      id,
      tipo: "defecto",
      estado: "solicitada",
      origen_aviso: "whatsapp",
      evidencias: "Llegó con la caja rota (prueba 3j)",
      // 3k: el cargador trae existencia_enviada_en y es_preventa y calcula la regla de «Marcar recibida».
      cancela_al_recibir: true,
    });
    expect(c.filas[0].renglones[0].es_preventa).toBe(false);
    expect(c.filas[0].responder_antes_de).not.toBeNull();
    expect(c.filas[0].renglones).toHaveLength(1);
    expect(c.filas[0].bp).toBeGreaterThan(0);
    // B4 T5 (D1): el valor pagado de las piezas, sobre el que el panel calcula el tope del descuento.
    expect(c.filas[0].valor_piezas).toBe(450);

    expect((await cargarDevoluciones(aux.sb, 0, p.id)).ok).toBe(true);
    expect(await cargarDevoluciones(anonimo(), 0, p.id)).toEqual({ ok: false });
  });

  // B5-bis T16 (5): la tarjeta de la propuesta enlaza a la preventa de su producto (Preventas reparte las
  // piezas nuevas en orden y la propuesta termina sola). Solo en «Propuestas».
  it("Propuestas: cada propuesta trae el producto de sus renglones para enlazar a Preventas", async () => {
    const { p, compensacionId } = await propuestaRetraso(jefa);
    const [esperado] = await sql<{ id: string; nombre: string }>(
      `select v.producto_id::text as id, i.producto_nombre as nombre
         from public.pedido_items i join public.variantes v on v.id = i.variante_id
        where i.pedido_id = $1`,
      [p.id],
    );

    const c = await cargarCompensaciones(jefa.sb, "propuestas", 0, p.id);
    expect(c).toMatchObject({ ok: true, total: 1 });
    if (!c.ok) return;
    expect(c.filas[0].id).toBe(compensacionId);
    expect(c.filas[0].productos).toEqual([esperado]);

    // Fuera de «Propuestas» no hace falta: no se consulta.
    const { p: otro } = await cancelarPagado();
    const e = await cargarCompensaciones(jefa.sb, "esperando-eleccion", 0, otro.id);
    expect(e.ok && e.filas[0].productos).toEqual([]);
  });
});
