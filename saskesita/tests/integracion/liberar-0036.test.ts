/**
 * 3b · liberar_reservas_vencidas de la 0036 (spec pedido confiable §3.3.2 y §6;
 * A.6 sobre la 0035; mapa de la fase 3 §2.3).
 *
 *   (A) transferencia: vence con el vence_en de su pago (48 h; 48 h más tras un
 *       rechazo) y nunca con una ronda abierta. Legado: sin vence_en, o sin pago
 *       pendiente (rechazo de antes de la 0036), a las 48 h de creado;
 *   (B) Mercado Pago: a las 24 h, también con preventa;
 *   (C) contra entrega: a las 72 h corridas.
 * Al cancelar: libera la reserva una sola vez, repone el saldo a favor, deja
 * cancelado_origen = 'plazo' y encola cancelado_plazo. Un pedido cuyo pago
 * tiene una subida en curso se salta (SKIP LOCKED sobre el pago).
 *
 * Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { conComprobante } from "../helpers/pedido-confiable";
import {
  avisosDePedido,
  crearPedidoMercadoPago,
  envejecerPedido,
  idsDe,
  pedidoDe,
  pedir,
  rondaDe,
  sql,
} from "../helpers/pedido-y-pago";
import {
  asegurarConfig,
  crearVariante,
  inventarioDe,
  limpiarTodo,
  payloadPedido,
} from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const MOTIVO_TRANSFERENCIA = "Venció el plazo de 48 h para subir el comprobante";
const MOTIVO_CONTRA_ENTREGA = "Venció el apartado de 72 h de contra entrega";
const MOTIVO_MP = "Venció el plazo de 24 h para pagar con Mercado Pago";

async function vencer() {
  const r = await DB.rpc("liberar_reservas_vencidas");
  expect(r.error, r.error?.message).toBeNull();
}

/**
 * Corre la RPC hasta que el pedido quede cancelado (~3 s): otras suites la
 * corren en paralelo y, si tienen bloqueado el pedido, la nuestra lo salta.
 */
async function vencerHastaCancelar(pedidoId: string) {
  for (let i = 0; i < 15; i++) {
    await vencer();
    if ((await pedidoDe(pedidoId)).estado === "cancelado") break;
    await new Promise((ok) => setTimeout(ok, 200));
  }
  return pedidoDe(pedidoId);
}

/** Deja un pago como lo dejaba la base antes de la 0036, sin pasar por los triggers. */
async function comoLegado(pagoId: string, caso: "rechazado" | "sin_vence") {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query(
      caso === "rechazado"
        ? "update public.pagos set estado = 'rechazado' where id = $1"
        : "update public.pagos set vence_en = null where id = $1",
      [pagoId],
    );
    await c.query("commit");
  } finally {
    await c.end();
  }
}

describe.skipIf(!HAY_DB)("3b · liberar_reservas_vencidas (0036)", () => {
  let aux: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    aux = await crearAdmin("auxiliar");
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("una transferencia vence por el vence_en de su pago, no por la antigüedad del pedido", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 2 }]);
    // Solo el pedido es viejo: su pago todavía tiene plazo.
    await sql("update public.pedidos set creado_en = now() - interval '72 hours' where id = $1", [p.id]);
    await vencer();
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");

    await sql("update public.pagos set vence_en = now() - interval '1 minute' where id = $1", [p.pagoId]);
    const ped = await vencerHastaCancelar(p.id);
    expect(ped).toMatchObject({
      estado: "cancelado",
      cancelado_origen: "plazo",
      motivo_cancelacion: MOTIVO_TRANSFERENCIA,
    });
    expect(ped.cancelado_en).not.toBeNull();
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 0 });
  }, 120_000);

  it("tras un rechazo vence en el plazo nuevo de 48 h, no antes", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    const r = await aux.sb.rpc("rechazar_revision", {
      p_pago_id: p.pagoId,
      p_comprobante_ids: await rondaDe(p.pagoId),
      p_motivo: "No se ve la referencia",
    });
    expect(r.error, r.error?.message).toBeNull();

    await envejecerPedido(p.id, 47);
    await vencer();
    expect((await pedidoDe(p.id)).estado, "le queda 1 h del plazo nuevo").toBe("pendiente_pago");

    await envejecerPedido(p.id, 2);
    expect((await vencerHastaCancelar(p.id)).estado).toBe("cancelado");
  }, 120_000);

  it("con una ronda abierta nunca vence, aunque su plazo ya pasó (I6)", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    await sql("update public.pagos set vence_en = now() - interval '3 days' where id = $1", [p.pagoId]);

    await vencer();

    expect((await pedidoDe(p.id)).estado).toBe("por_validar");
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 1 });
  }, 120_000);

  it("al cancelar repone el saldo a favor y encola cancelado_plazo con la ventana del pago tardío", async () => {
    const clienta = await crearUsuario();
    const { error } = await DB.from("saldos_a_favor").insert({
      cliente_id: clienta.clienteId,
      monto: 100,
      origen: "otro",
      estado: "disponible",
    });
    expect(error, error?.message).toBeNull();
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      sb: clienta.sb,
      email: clienta.email,
      usarSaldo: true,
    });
    expect(Number(p.respuesta.saldo_aplicado)).toBe(100);

    await envejecerPedido(p.id, 49);
    const ped = await vencerHastaCancelar(p.id);

    expect(ped).toMatchObject({ estado: "cancelado", cancelado_origen: "plazo", credito_devuelto: true });
    const repuesto = await sql<{ monto: string }>(
      "select monto::text as monto from public.saldos_a_favor where pedido_origen_id = $1 and origen = 'otro'",
      [p.id],
    );
    expect(repuesto.map((s) => s.monto)).toEqual(["100.00"]);
    const aviso = (await avisosDePedido(p.id)).find((a) => a.tipo === "cancelado_plazo");
    expect(aviso?.clave_idem).toBe(`cancel_plazo:${p.id}`);
    const hasta = Date.parse(String((aviso?.datos as { tardio_hasta?: string }).tardio_hasta));
    expect((hasta - Date.now()) / 86_400_000, "7 días para el pago tardío").toBeCloseTo(7, 1);
  }, 120_000);

  it("contra entrega: sigue apartada a las 71 h y a las 73 h se cancela con su motivo", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const abierto = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo: "contra_entrega", cp: "39300" });
    const vencido = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo: "contra_entrega", cp: "39300" });
    await envejecerPedido(abierto.id, 71);
    await envejecerPedido(vencido.id, 73);

    const ped = await vencerHastaCancelar(vencido.id);

    expect((await pedidoDe(abierto.id)).estado).toBe("pendiente_pago");
    expect(ped).toMatchObject({
      estado: "cancelado",
      cancelado_origen: "plazo",
      motivo_cancelacion: MOTIVO_CONTRA_ENTREGA,
    });
  }, 120_000);

  it("Mercado Pago vence a las 24 h, también con preventa, sin ventana de pago tardío", async () => {
    const contado = await crearVariante({ precio: 500, stock: 5 });
    const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true });
    const una = (varianteId: string) =>
      crearPedidoMercadoPago(payloadPedido([{ variante_id: varianteId, cantidad: 1 }])).then(idsDe);
    const aTiempo = await una(contado.varianteId);
    const vencido = await una(contado.varianteId);
    const preventa = await una(pv.varianteId);
    await envejecerPedido(aTiempo.id, 23);
    await envejecerPedido(vencido.id, 25);
    await envejecerPedido(preventa.id, 25);

    expect(await vencerHastaCancelar(vencido.id)).toMatchObject({
      estado: "cancelado",
      cancelado_origen: "plazo",
      motivo_cancelacion: MOTIVO_MP,
    });
    expect((await vencerHastaCancelar(preventa.id)).estado).toBe("cancelado");
    expect((await pedidoDe(aTiempo.id)).estado).toBe("pendiente_pago");
    expect(await inventarioDe(contado.varianteId), "queda la reserva del que sigue a tiempo").toEqual({
      stock_actual: 5,
      stock_reservado: 1,
    });
    const aviso = (await avisosDePedido(vencido.id)).find((a) => a.tipo === "cancelado_plazo");
    expect(aviso?.datos).toEqual({});
  }, 120_000);

  it("legado: sin vence_en vence a las 48 h de creado; con el pago ya rechazado no libera la reserva dos veces", async () => {
    const pieza = await crearVariante({ precio: 300, stock: 5 });
    const sinVence = await pedir([{ variante_id: pieza.varianteId, cantidad: 1 }]);
    const rechazado = await pedir([{ variante_id: pieza.varianteId, cantidad: 2 }]);
    await pedir([{ variante_id: pieza.varianteId, cantidad: 1 }]); // ajeno
    await comoLegado(sinVence.pagoId, "sin_vence");
    // Antes de la 0036, rechazar liberaba la reserva y dejaba el pago rechazado.
    await comoLegado(rechazado.pagoId, "rechazado");
    await sql("update public.inventario set stock_reservado = stock_reservado - 2 where variante_id = $1", [
      pieza.varianteId,
    ]);
    await envejecerPedido(sinVence.id, 49);
    await envejecerPedido(rechazado.id, 49);

    expect((await vencerHastaCancelar(sinVence.id)).estado).toBe("cancelado");
    expect((await vencerHastaCancelar(rechazado.id)).estado).toBe("cancelado");
    expect(await inventarioDe(pieza.varianteId), "queda solo la reserva ajena").toEqual({
      stock_actual: 5,
      stock_reservado: 1,
    });
  }, 120_000);

  it("carrera de 20 subidas contra el vencimiento: nunca cancela con un comprobante en revisión (A.6, I6)", async () => {
    const v = await crearVariante({ precio: 100, stock: 40 });
    for (let i = 0; i < 20; i++) {
      const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
      await sql("update public.pagos set vence_en = now() - interval '1 minute' where id = $1", [p.pagoId]);

      await Promise.allSettled([conComprobante(p.pagoId), DB.rpc("liberar_reservas_vencidas")]);

      const ped = await pedidoDe(p.id);
      const ronda = await rondaDe(p.pagoId);
      if (ped.estado === "cancelado") {
        // Ganó el vencimiento: si el comprobante entró, entró después (tardío).
        if (ronda.length) {
          const tipos = (await avisosDePedido(p.id)).map((a) => a.tipo);
          expect(tipos, `vuelta ${i}`).toContain("comprobante_tardio_recibido");
        }
      } else {
        expect(ped.estado, `vuelta ${i}`).toBe("por_validar");
        expect(ronda, `vuelta ${i}`).toHaveLength(1);
      }
    }
  }, 180_000);

  it("salta un pedido cuyo pago tiene una subida en curso, sin quedarse esperando", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);

    const c = new Client({ connectionString: DB_URL });
    await c.connect();
    try {
      await c.query("begin");
      // Lo que toma el INSERT de un comprobante sobre su pago (llave foránea).
      await c.query("select id from public.pagos where id = $1 for key share", [p.pagoId]);
      await envejecerPedido(p.id, 49);

      const resultado = await Promise.race([
        vencer().then(() => "terminó"),
        new Promise<string>((ok) => setTimeout(() => ok("esperando"), 5_000)),
      ]);

      expect(resultado, "no espera el bloqueo").toBe("terminó");
      expect((await pedidoDe(p.id)).estado, "lo deja para la siguiente corrida").toBe("pendiente_pago");
    } finally {
      await c.query("rollback");
      await c.end();
    }
    expect((await vencerHastaCancelar(p.id)).estado, "sin la subida, sí vence").toBe("cancelado");
  }, 120_000);
});
