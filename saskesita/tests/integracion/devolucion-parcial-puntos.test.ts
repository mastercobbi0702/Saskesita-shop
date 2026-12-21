/**
 * B4 (0048 §4.1, _recibir_devolucion) · Puntos de una devolución PARCIAL recibida. La regla de la
 * 0036 E7b es que «los renglones cancelados no suman»: un pedido pagado tiene
 * floor((subtotal − lo cancelado) / 100) puntos. La devolución parcial de un pedido entregado
 * cancela esos renglones ('revocacion') pero el pedido sigue entregado, así que el trigger
 * puntos_segun_estado_pedido no corre: sin este ajuste la clienta conservaba los puntos de las
 * piezas que devolvió (1 punto = $1 de saldo con canjear_puntos). Lo encontró la simulación del mes
 * (B7 T4, semilla 3: SK-27442 devolvió $3,800 de $4,700 y se quedó con 47 puntos; le tocaban 9).
 * Mismo patrón que _cancelar_renglones_preventa (0049 T14, revisión): un movimiento negativo por lo
 * que sobra sobre lo que sigue vivo. La devolución total sigue cancelando el pedido (el trigger
 * quita el resto) y repetir la recepción no quita dos veces.
 * Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { datos, entregar, enviar, pagar, pedir, sql, type PedidoPrueba } from "../helpers/compensaciones";
import {
  atrasar,
  confirmado,
  entregarAvisosSaldo,
  fechaCentro,
  fijarRegla,
  pagoSaldo,
  terminosConL2,
  vencerSaldo,
  vencerUno,
} from "../helpers/preventas";

const HAY_DB = credencialesPresentes();
const DB = admin();
/** Un JPEG mínimo (SOI, APP0, EOI): basta para el bucket, que filtra por tipo. */
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);

describe.skipIf(!HAY_DB)("Puntos de una devolución parcial recibida (0048 §4.1)", () => {
  let jefa: UsuarioPrueba;
  const subidas: string[] = [];

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    if (subidas.length) await DB.storage.from("devoluciones").remove(subidas);
    await limpiarTodo();
  }, 120_000);

  /** Pedido de una clienta con cuenta, pagado y entregado: $2,000 + $700 = 27 puntos. */
  async function entregado(): Promise<{ p: PedidoPrueba; clienta: UsuarioPrueba }> {
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 2000 }, { precio: 700 }], { clienta });
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    return { p, clienta };
  }

  async function solicitada(p: PedidoPrueba, clienta: UsuarioPrueba, ids: string[]): Promise<string> {
    const r = datos<{ ok: boolean; devolucion_id: string }>(
      await DB.rpc("solicitar_devolucion", {
        p_numero: p.numero,
        p_token: null,
        p_auth_uid: clienta.userId,
        p_codigo: null,
        p_item_ids: ids,
      }),
    );
    expect(r.ok, JSON.stringify(r)).toBe(true);
    return r.devolucion_id;
  }

  const recibir = async (devolucionId: string) =>
    datos<{ ok: boolean; total: boolean; ya_recibida?: boolean }>(
      await jefa.sb.rpc("marcar_devolucion_recibida", {
        p_devolucion_id: devolucionId,
        p_nota: "Llegó bien (prueba de puntos)",
        p_punto_entrega: null,
      }),
    );

  /** Puntos netos del pedido, la cuenta de la clienta y su libro, y los movimientos del pedido. */
  async function puntos(p: PedidoPrueba, clienta: UsuarioPrueba) {
    const [f] = await sql<{ pedido: number; cuenta: number; libro: number }>(
      `select coalesce((select sum(m.delta) from public.movimientos_puntos m where m.pedido_id = $1), 0)::int as pedido,
              coalesce((select cp.puntos from public.cuenta_puntos cp where cp.cliente_id = $2), 0)::int as cuenta,
              coalesce((select sum(m.delta) from public.movimientos_puntos m where m.cliente_id = $2), 0)::int as libro`,
      [p.id, clienta.clienteId],
    );
    const movimientos = await sql<{ delta: number; motivo: string }>(
      "select delta, motivo from public.movimientos_puntos where pedido_id = $1 order by creado_en, delta desc",
      [p.id],
    );
    return { ...f, movimientos };
  }

  it("sin descuento: le quita los puntos de la pieza que devolvió (27 → 7) y la cuenta cuadra con su libro", async () => {
    const { p, clienta } = await entregado();
    expect((await puntos(p, clienta)).pedido).toBe(27);

    const r = await recibir(await solicitada(p, clienta, [p.itemIds[0]]));
    expect(r).toMatchObject({ ok: true, total: false });

    const d = await puntos(p, clienta);
    expect(d.pedido).toBe(7);
    expect(d.cuenta).toBe(d.libro);
    expect(d.cuenta).toBe(7);
    expect(d.movimientos).toEqual([
      { delta: 27, motivo: `Compra ${p.numero}` },
      { delta: -20, motivo: `Devolución ${p.numero}` },
    ]);

    // Repetir la recepción («ya recibida») no quita dos veces.
    const otra = await sql<{ id: string }>(
      "select id from public.devoluciones where pedido_id = $1 order by solicitada_en desc limit 1",
      [p.id],
    );
    expect(await recibir(otra[0].id)).toMatchObject({ ok: true, ya_recibida: true });
    expect((await puntos(p, clienta)).pedido).toBe(7);
  });

  it("con descuento por daño (recibir_devolucion_con_descuento): también le quita los de la pieza devuelta", async () => {
    const { p, clienta } = await entregado();
    const dev = await solicitada(p, clienta, [p.itemIds[0]]);
    const ruta = `${dev}/${randomUUID()}.jpg`;
    const { error } = await DB.storage.from("devoluciones").upload(ruta, JPG, { contentType: "image/jpeg" });
    expect(error, error?.message).toBeNull();
    subidas.push(ruta);

    const r = datos<{ ok: boolean; total: boolean }>(
      await jefa.sb.rpc("recibir_devolucion_con_descuento", {
        p_devolucion_id: dev,
        p_descuento: 100,
        p_motivo: "Rayón profundo en el frente",
        p_fotos: [ruta],
        p_nota: "Llegó con daño (prueba de puntos)",
        p_punto_entrega: null,
      }),
    );
    expect(r).toMatchObject({ ok: true, total: false });

    const d = await puntos(p, clienta);
    expect(d.pedido).toBe(7);
    expect(d.cuenta).toBe(d.libro);
  });

  it("la segunda devolución, con lo que quedaba, cancela el pedido y deja 0 sin quitar dos veces", async () => {
    const { p, clienta } = await entregado();
    await recibir(await solicitada(p, clienta, [p.itemIds[0]]));
    expect((await puntos(p, clienta)).pedido).toBe(7);

    const r = await recibir(await solicitada(p, clienta, [p.itemIds[1]]));
    expect(r).toMatchObject({ ok: true, total: true });

    const d = await puntos(p, clienta);
    expect(d.pedido).toBe(0);
    expect(d.cuenta).toBe(0);
    expect(d.cuenta).toBe(d.libro);
  });

  // B7-bis T1 (1; 0036 E7b): el mixto que vuelve a esperar su preventa tras la reversa de la pena
  // (v_espera, por_validar) conserva los puntos de lo de existencia que ganó al vencer. Si devuelve lo
  // de existencia, le tocan solo los puntos de lo que sigue vivo Y pagado completo (como el trigger:
  // sin liquidar no gana puntos). Antes se contaba la preventa viva sin liquidar: devolvía lo de
  // existencia ($3,000) y se quedaba con 10 puntos de una preventa ($1,000) que no había pagado.
  it("mixto de vuelta tras la reversa de la pena: devuelve lo de existencia y no se queda con los puntos de la preventa sin pagar", async () => {
    const l2 = await terminosConL2(true);
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 3000 }, { precio: 1000, preventa: true }], { clienta });
    // La fecha de la transferencia no puede ser anterior al pedido; en la vida real es de antes.
    await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [p.id]);
    await pagar(jefa, p.pagoId);
    await atrasar([p.itemIds[1]], 1);
    const cargo = datos<{ pago_id: string }>(
      await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    await pagar(jefa, cargo.pago_id);
    datos(await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-PTS" }));
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [p.itemIds[1]] }));
    const saldo = (await pagoSaldo(p.id))!;
    // Vence con la pena: solo queda lo de existencia (ya enviado) y gana sus 30 puntos.
    expect(
      await confirmado(async (c) => {
        await vencerSaldo(saldo.id as string, 4, c);
        await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 }, c);
        await entregarAvisosSaldo(p.id, saldo.id as string, undefined, c);
        return vencerUno(p.id, saldo.id as string, c);
      }),
    ).toBe("vencido");
    expect((await puntos(p, clienta)).pedido).toBe(30);
    // Sí transfirió a tiempo: el panel revierte la pena y el saldo vuelve a revisión (conserva los 30).
    expect(
      datos<{ pena: { revertida: boolean } }>(
        await jefa.sb.rpc("adjuntar_comprobante_panel", {
          p_pago_id: saldo.id,
          p_ruta: null,
          p_nota: "Lo vi en mi banco: transferencia a tiempo",
          p_sha256: null,
          p_fecha_transferencia: fechaCentro(-2),
        }),
      ).pena,
    ).toMatchObject({ revertida: true });
    const [{ estado }] = await sql<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [
      p.id,
    ]);
    expect(estado).toBe("por_validar");
    expect((await puntos(p, clienta)).pedido).toBe(30);

    // Devuelve lo de existencia: la preventa sigue viva pero sin liquidar, así que no le queda ningún punto.
    const r = await recibir(await solicitada(p, clienta, [p.itemIds[0]]));
    expect(r).toMatchObject({ ok: true, total: false });
    const d = await puntos(p, clienta);
    expect(d.pedido).toBe(0);
    expect(d.cuenta).toBe(d.libro);
    expect(d.movimientos).toEqual([
      { delta: 30, motivo: `Compra ${p.numero}` },
      { delta: -30, motivo: `Devolución ${p.numero}` },
    ]);
  }, 240_000);

  it("si ya los había canjeado, la cuenta queda en deuda (como al cancelar, 0031) y sigue cuadrando con su libro", async () => {
    const { p, clienta } = await entregado();
    datos(await clienta.sb.rpc("canjear_puntos", { p_puntos: 27 }));
    expect((await puntos(p, clienta)).cuenta).toBe(0);

    await recibir(await solicitada(p, clienta, [p.itemIds[0]]));

    const d = await puntos(p, clienta);
    expect(d.pedido).toBe(7);
    expect(d.cuenta).toBe(-20);
    expect(d.cuenta).toBe(d.libro);
  });
});
