/**
 * B4 T10 · C/H8 (T&C 8.1 y 8.2; D12 y D13): devolver las piezas de existencia
 * de un pedido mixto atrasado sin tocar la preventa.
 *
 * El pedido mixto con la preventa atrasada se queda en `preventa_anticipo`
 * aunque lo de existencia ya salió (A.1.1). Antes, «Quiero devolverlo» y el
 * registro del panel solo aceptaban enviado, en reparto y entregado, y no había
 * fecha de entrega de esas piezas. Ahora:
 *   - `solicitar_devolucion` y `registrar_devolucion_panel` aceptan lo de
 *     existencia ya enviado (solo esas piezas) y cuentan los 5 días hábiles
 *     desde `existencia_entregada_en` (abierta mientras no haya fecha);
 *   - `confirmar_recibido` («Ya las recibí») y `marcar_existencia_entregada`
 *     (panel) fijan esa fecha sin cambiar el estado;
 *   - `_mi_pedido_cancelacion` trae `devolver_existencia`;
 *   - cuando sale la preventa, todo el pedido usa `entregado_en`.
 * Además (nota del orquestador): cancelar desde el panel con lo de existencia
 * ya fuera ofrece solo las causas de en camino (7.3 y 7.4) y no repone esas
 * piezas al momento: siguen el camino de «Paquete por volver» (D11); ya
 * entregadas, el pedido no se cancela desde ahí (van por la devolución). Con
 * una devolución de esas piezas abierta tampoco (DEVOLUCION_ABIERTA): cancelado
 * el pedido, nadie podría recibirla ni cerrarla.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import type { Render } from "@/lib/avisos/plantillas/componer";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  codigoDe,
  compensacionesDe,
  conRonda,
  darSaldo,
  datos,
  idDeDevolucion,
  hoyCentro,
  i7Rotos,
  pagar,
  pedir,
  pedirDeHaceUnMes,
  sql,
  tiposDeAviso,
  type Comp,
  type PedidoPrueba,
} from "../helpers/compensaciones";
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
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const CONSTANCIA = {
  medio: "whatsapp",
  fecha: hoyCentro(),
  telefono_coincide: true,
  nota: "Me escribió que el paquete regresó y que ya no lo quiere",
};

interface Mixto extends PedidoPrueba {
  clienta: UsuarioPrueba;
  /** El renglón de existencia ($300) y el de preventa ($100 al 50 %). */
  existencia: string;
  preventa: string;
}

interface DevolverExistencia {
  puede: boolean;
  devolver_hasta: string | null;
  entregada_en: string | null;
  item_ids: string[];
}

describe.skipIf(!HAY_DB)("B4 T10 · devolver lo de existencia de un mixto atrasado (C/H8)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /**
   * Existencia $300 + preventa $100 con el anticipo verificado y atrasada; con `enviada`, lo de existencia ya salió.
   * Comprado hace un mes: los avisos que registra el panel son de minutos atrás (B7-ter T1, D-a).
   * Con `saldoAFavor`, la clienta lo tiene antes de comprar y lo usa en el pedido.
   */
  async function mixto(enviada = true, saldoAFavor = 0): Promise<Mixto> {
    const clienta = await crearUsuario();
    if (saldoAFavor > 0) await darSaldo(clienta.clienteId!, saldoAFavor);
    const p = await pedirDeHaceUnMes([{ precio: 300 }, { precio: 100, preventa: true }], {
      clienta,
      usarSaldo: saldoAFavor > 0,
    });
    await pagar(jefa, p.pagoId);
    await atrasar([p.itemIds[1]], 1);
    if (enviada) {
      const cargo = datos<{ pago_id: string }>(
        await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
      );
      await pagar(jefa, cargo.pago_id);
      datos(
        await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-H8" }),
      );
    }
    expect(await estadoDe(p.id)).toBe("preventa_anticipo");
    return { ...p, clienta, existencia: p.itemIds[0], preventa: p.itemIds[1] };
  }

  async function estadoDe(pedidoId: string): Promise<string> {
    return (await sql<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [pedidoId]))[0]
      .estado;
  }

  async function entregadaEn(pedidoId: string): Promise<Date | null> {
    return (
      await sql<{ e: Date | null }>("select existencia_entregada_en as e from public.pedidos where id = $1", [pedidoId])
    )[0].e;
  }

  /** «Quiero devolverlas» con la sesión de la clienta (sin código). */
  const solicitar = (p: Mixto, ids: string[] | null = null) =>
    DB.rpc("solicitar_devolucion", {
      p_numero: p.numero,
      p_token: null,
      p_auth_uid: p.clienta.userId,
      p_codigo: null,
      p_item_ids: ids,
    });

  const yaLasRecibi = (p: Mixto) =>
    DB.rpc("confirmar_recibido", { p_numero: p.numero, p_token: null, p_auth_uid: p.clienta.userId });

  const registrar = (p: Mixto, o: { tipo?: string; ids?: string[] | null; avisado?: string } = {}) =>
    jefa.sb.rpc("registrar_devolucion_panel", {
      p_pedido_id: p.id,
      p_tipo: o.tipo ?? "revocacion",
      p_origen: "whatsapp",
      p_avisado_en: o.avisado ?? new Date(Date.now() - 10 * 60_000).toISOString(),
      p_item_ids: o.ids ?? null,
      p_nota: "Me escribió por WhatsApp (prueba H8)",
    });

  async function devolucionDe(id: string) {
    return (
      await sql<{ estado: string; tipo: string; pedido_item_ids: string[] | null }>(
        "select estado, tipo, pedido_item_ids from public.devoluciones where id = $1",
        [id],
      )
    )[0];
  }

  async function miCancelacion(pedidoId: string) {
    return (
      await sql<{
        c: {
          solo_preventa: boolean;
          devolver_existencia: DevolverExistencia | null;
          devolucion: { estado: string; devolver_hasta: string | null } | null;
        };
      }>("select public._mi_pedido_cancelacion($1) as c", [pedidoId])
    )[0].c;
  }

  async function devolverHasta(t: Date | string): Promise<string> {
    return (await sql<{ h: Date }>("select public._devolver_hasta($1::timestamptz) as h", [t]))[0].h.toISOString();
  }

  /** Una fecha cuya ventana de 5 días hábiles ya cerró. */
  async function haceMasDeCincoHabiles(pedidoId: string): Promise<void> {
    await sql("update public.pedidos set existencia_entregada_en = now() - interval '15 days' where id = $1", [pedidoId]);
    const [{ cerrada }] = await sql<{ cerrada: boolean }>(
      "select public._devolver_hasta(existencia_entregada_en) < now() as cerrada from public.pedidos where id = $1",
      [pedidoId],
    );
    expect(cerrada).toBe(true);
  }

  it("1 · sin lo de existencia enviado, «Quiero devolverlas» da EXISTENCIA_NO_ENVIADA", async () => {
    const p = await mixto(false);
    expect(codigoDe(await solicitar(p))).toBe("EXISTENCIA_NO_ENVIADA");
    expect(codigoDe(await registrar(p))).toBe("EXISTENCIA_NO_ENVIADA");
    // Un pedido de contado ya pagado sigue diciendo PEDIDO_CERRADO (no es un mixto).
    const contado = await pedir([{ precio: 200 }], { clienta: p.clienta });
    await pagar(jefa, contado.pagoId);
    expect(
      codigoDe(
        await DB.rpc("solicitar_devolucion", {
          p_numero: contado.numero,
          p_token: null,
          p_auth_uid: p.clienta.userId,
          p_codigo: null,
          p_item_ids: null,
        }),
      ),
    ).toBe("PEDIDO_CERRADO");
  }, 120_000);

  it("2 · ya enviada y sin piezas elegidas: la devolución es de lo de existencia y el pedido sigue esperando la preventa", async () => {
    const p = await mixto();
    const r = datos<{ ok: boolean; devolucion_id: string }>(await solicitar(p));
    expect(r.ok).toBe(true);
    expect(await devolucionDe(r.devolucion_id)).toEqual({
      estado: "solicitada",
      tipo: "revocacion",
      pedido_item_ids: [p.existencia],
    });
    expect(await estadoDe(p.id)).toBe("preventa_anticipo");
  }, 120_000);

  it("3 · con la preventa entre las piezas da OPCION_NO_DISPONIBLE (se cancela, no se devuelve)", async () => {
    const p = await mixto();
    expect(codigoDe(await solicitar(p, [p.preventa]))).toBe("OPCION_NO_DISPONIBLE");
    expect(codigoDe(await solicitar(p, [p.existencia, p.preventa]))).toBe("OPCION_NO_DISPONIBLE");
    expect(codigoDe(await registrar(p, { ids: [p.preventa] }))).toBe("OPCION_NO_DISPONIBLE");
    // Solo la de existencia, sí.
    expect(datos<{ ok: boolean }>(await solicitar(p, [p.existencia])).ok).toBe(true);
  }, 120_000);

  it("4 · «Ya las recibí» fija existencia_entregada_en sin cambiar el estado; repetirlo no cambia nada", async () => {
    const p = await mixto();
    const r = datos<{ ok: boolean; existencia_entregada_en: string; devolver_hasta: string }>(await yaLasRecibi(p));
    expect(r.ok).toBe(true);
    const e1 = await entregadaEn(p.id);
    expect(e1).not.toBeNull();
    expect(new Date(r.existencia_entregada_en).getTime()).toBe(e1!.getTime());
    expect(new Date(r.devolver_hasta).toISOString()).toBe(await devolverHasta(e1!));
    expect(await estadoDe(p.id)).toBe("preventa_anticipo");

    const otra = datos<{ ok: boolean; existencia_entregada_en: string }>(await yaLasRecibi(p));
    expect(otra.ok).toBe(true);
    expect((await entregadaEn(p.id))!.getTime()).toBe(e1!.getTime());
    expect(await estadoDe(p.id)).toBe("preventa_anticipo");
  }, 120_000);

  it("5 · ventana: 5 días hábiles desde existencia_entregada_en; sin fecha sigue abierta", async () => {
    const p = await mixto();
    await haceMasDeCincoHabiles(p.id);
    expect(codigoDe(await solicitar(p))).toBe("FUERA_DE_PLAZO");
    expect(codigoDe(await registrar(p))).toBe("FUERA_DE_PLAZO");
    // Una reclamación no tiene esa ventana.
    expect(idDeDevolucion(await registrar(p, { tipo: "defecto" }))).toMatch(/^[0-9a-f-]{36}$/);

    await sql("update public.pedidos set existencia_entregada_en = null where id = $1", [p.id]);
    expect(datos<{ ok: boolean }>(await solicitar(p)).ok).toBe(true);
  }, 120_000);

  it("6 · recibida: compensación parcial por lo de existencia, la preventa sigue viva y el inventario sube 1", async () => {
    const p = await mixto();
    // Un mixto nunca lleva descuento: los cupones no aplican con preventa (CUPON_NO_APLICA_PREVENTA,
    // 0046 crear_pedido). El prorrateo de COH-06 aquí siempre es × 1; la prueba lo deja dicho.
    const [ped] = await sql<{ descuento: string }>("select descuento::text from public.pedidos where id = $1", [p.id]);
    expect(Number(ped.descuento)).toBe(0);
    await expect(
      pedir([{ precio: 300 }, { precio: 100, preventa: true }], { cupon: `${MARCA}-h8-no-aplica` }),
      "un cupón con preventa se rechaza antes de buscarlo",
    ).rejects.toThrow(/CUPON_NO_APLICA_PREVENTA/);
    const antes = await inventarioDe(p.varianteIds[0]);
    const { devolucion_id: id } = datos<{ devolucion_id: string }>(await solicitar(p));

    const r = datos<{ ok: boolean; estado: string; total: boolean }>(
      await auxiliar.sb.rpc("marcar_devolucion_recibida", {
        p_devolucion_id: id,
        p_nota: "Llegó sin usar y en su caja",
        p_punto_entrega: null,
      }),
    );

    expect(r).toMatchObject({ ok: true, estado: "compensada", total: false });
    expect(await estadoDe(p.id)).toBe("preventa_anticipo");
    const comps = (await compensacionesDe(p.id)).filter((c) => !["cancelada", "sin_efecto"].includes(c.estado));
    // COH-06: solo esas piezas y sin envío (el descuento prorrateado es 0, ver arriba).
    expect(comps.map((c) => `${c.causa}:${c.monto_de_pago}`)).toEqual(["revocacion:300"]);
    expect(comps[0].devolucion_id).toBe(id);
    const renglones = await sql<{ id: string; cancelado: boolean }>(
      "select id, cancelado_en is not null as cancelado from public.pedido_items where pedido_id = $1",
      [p.id],
    );
    expect(renglones.find((x) => x.id === p.preventa)?.cancelado).toBe(false);
    expect(renglones.find((x) => x.id === p.existencia)?.cancelado).toBe(true);
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ ...antes, stock_actual: antes.stock_actual + 1 });
    expect(await i7Rotos()).toEqual([]);
  }, 120_000);

  // B4-bis T16 (n.º 2; T&C 8.2 y 8.3): con la revocación de lo de existencia solicitada, la clienta
  // cancela solo la preventa y después llega lo de existencia. Ya no queda nada: el pedido se cancela
  // y se le devuelve todo lo pagado menos el envío aparte (ese servicio sí se prestó).
  it("6b · revocación solicitada + «cancelar solo la preventa» + recibida: cancelado, todo menos el envío aparte", async () => {
    const p = await mixto();
    const { devolucion_id: id } = datos<{ devolucion_id: string }>(await solicitar(p));
    const r = datos<{ ok: boolean; total: boolean }>(
      await DB.rpc("cancelar_por_clienta", {
        p_numero: p.numero,
        p_token: null,
        p_auth_uid: p.clienta.userId,
        p_codigo: null,
        p_item_ids: [p.preventa],
      }),
    );
    expect(r).toMatchObject({ ok: true, total: false });
    expect(await estadoDe(p.id)).not.toBe("cancelado");
    expect((await devolucionDe(id)).estado).toBe("solicitada");

    datos(
      await auxiliar.sb.rpc("marcar_devolucion_recibida", {
        p_devolucion_id: id,
        p_nota: "Llegó sin usar y en su caja",
        p_punto_entrega: null,
      }),
    );

    expect(await estadoDe(p.id)).toBe("cancelado");
    const [{ pagado, extra }] = await sql<{ pagado: string; extra: string }>(
      `select coalesce(sum(coalesce(monto_recibido, monto)), 0)::text as pagado,
              coalesce(sum(coalesce(monto_recibido, monto)) filter (where concepto = 'envio_extra'), 0)::text as extra
         from public.pagos where pedido_id = $1 and estado = 'aprobado'`,
      [p.id],
    );
    expect(Number(extra)).toBeGreaterThan(0);
    const vivas = (await compensacionesDe(p.id)).filter((c) => !["cancelada", "sin_efecto", "propuesta"].includes(c.estado));
    const suma = vivas.reduce((s, c) => s + Number(c.monto_de_pago) + Number(c.monto_de_saldo), 0);
    expect(Math.round(suma * 100) / 100, vivas.map((c) => `${c.causa}:${c.monto_de_pago}`).join(", ")).toBe(
      Math.round((Number(pagado) - Number(extra)) * 100) / 100,
    );
    // La bolsa no tiene una columna para lo que la tienda se queda: el envío aparte prestado sigue en
    // Bp (igual que en devolucion-recibida «solo queda el envío extra que sí se prestó»); nada más.
    const [b] = await sql<{ bp: string; bs: string }>("select bp::text, bs::text from public._bolsa($1)", [p.id]);
    expect({ bp: Number(b.bp), bs: Number(b.bs) }).toEqual({ bp: Number(extra), bs: 0 });
    expect(await i7Rotos()).toEqual([]);
  }, 120_000);

  it("7 · el panel registra una reclamación por defecto en ese estado, de lo de existencia", async () => {
    const p = await mixto();
    const id = idDeDevolucion(await registrar(p, { tipo: "defecto" }));
    expect(await devolucionDe(id)).toEqual({ estado: "solicitada", tipo: "defecto", pedido_item_ids: [p.existencia] });
    // Y una revocación desde el panel, también solo de lo de existencia.
    const rev = idDeDevolucion(await registrar(p));
    expect(await devolucionDe(rev)).toEqual({ estado: "solicitada", tipo: "revocacion", pedido_item_ids: [p.existencia] });
  }, 120_000);

  it("8 · marcar_existencia_entregada: la auxiliar puede, almacén no; exige lo de existencia enviado y es idempotente", async () => {
    const sinEnviar = await mixto(false);
    expect(
      codigoDe(await auxiliar.sb.rpc("marcar_existencia_entregada", { p_pedido_id: sinEnviar.id })),
    ).toBe("EXISTENCIA_NO_ENVIADA");

    const p = await mixto();
    expect(codigoDe(await almacen.sb.rpc("marcar_existencia_entregada", { p_pedido_id: p.id }))).toBe(
      "ROL_INSUFICIENTE",
    );
    const r = datos<{ ok: boolean; existencia_entregada_en: string; devolver_hasta: string }>(
      await auxiliar.sb.rpc("marcar_existencia_entregada", { p_pedido_id: p.id }),
    );
    expect(r.ok).toBe(true);
    const e1 = await entregadaEn(p.id);
    expect(e1).not.toBeNull();
    expect(new Date(r.devolver_hasta).toISOString()).toBe(await devolverHasta(e1!));
    datos(await jefa.sb.rpc("marcar_existencia_entregada", { p_pedido_id: p.id }));
    expect((await entregadaEn(p.id))!.getTime()).toBe(e1!.getTime());
    expect(await estadoDe(p.id)).toBe("preventa_anticipo");
    const bitacora = await sql<{ n: number }>(
      `select count(*)::int as n from public.auditoria_pedidos
        where tabla = 'pedidos' and registro_id = $1 and accion = 'EXISTENCIA_ENTREGADA'`,
      [p.id],
    );
    expect(bitacora[0].n).toBe(1);
  }, 120_000);

  it("9 · «Mi pedido» recibe devolver_existencia y sigue con solo_preventa", async () => {
    const sinEnviar = await mixto(false);
    expect((await miCancelacion(sinEnviar.id)).devolver_existencia).toBeNull();

    const p = await mixto();
    let c = await miCancelacion(p.id);
    expect(c.solo_preventa).toBe(true);
    expect(c.devolver_existencia).toEqual({ puede: true, devolver_hasta: null, entregada_en: null, item_ids: [p.existencia] });

    datos(await yaLasRecibi(p));
    const e = (await entregadaEn(p.id))!;
    c = await miCancelacion(p.id);
    expect(c.devolver_existencia?.puede).toBe(true);
    expect(new Date(c.devolver_existencia!.entregada_en!).getTime()).toBe(e.getTime());
    expect(new Date(c.devolver_existencia!.devolver_hasta!).toISOString()).toBe(await devolverHasta(e));

    datos(await solicitar(p));
    c = await miCancelacion(p.id);
    expect(c.devolver_existencia?.puede, "con la devolución abierta no se pide otra").toBe(false);
    expect(c.devolucion?.estado).toBe("solicitada");
    expect(new Date(c.devolucion!.devolver_hasta!).toISOString()).toBe(await devolverHasta(e));
    expect(c.solo_preventa).toBe(true);
  }, 120_000);

  it("10 · cuando sale la preventa, todo el pedido usa entregado_en", async () => {
    const p = await mixto();
    await haceMasDeCincoHabiles(p.id);
    await sql("update public.pedidos set estado = 'enviado', guia_tracking = 'GUIA-H8-PV' where id = $1", [p.id]);

    expect((await miCancelacion(p.id)).devolver_existencia).toBeNull();
    const r = datos<{ ok: boolean; devolucion_id: string }>(await solicitar(p));
    expect(r.ok).toBe(true);
    // Todo el pedido (pedido_item_ids null) y sin la ventana de lo de existencia: entregado_en aún no existe.
    expect(await devolucionDe(r.devolucion_id)).toEqual({ estado: "solicitada", tipo: "revocacion", pedido_item_ids: null });

    // Y al revés: lo de existencia recién recibido no alarga la ventana; con entregado_en vencido, FUERA_DE_PLAZO.
    const q = await mixto();
    datos(await yaLasRecibi(q));
    await sql(
      `update public.pedidos set estado = 'entregado', guia_tracking = 'GUIA-H8-PV2',
              entregado_en = now() - interval '15 days' where id = $1`,
      [q.id],
    );
    const [{ cerrada }] = await sql<{ cerrada: boolean }>(
      `select public._devolver_hasta(entregado_en) < now()
              and public._devolver_hasta(existencia_entregada_en) > now() as cerrada
         from public.pedidos where id = $1`,
      [q.id],
    );
    expect(cerrada).toBe(true);
    expect(codigoDe(await solicitar(q))).toBe("FUERA_DE_PLAZO");
    expect(codigoDe(await registrar(q))).toBe("FUERA_DE_PLAZO");
  }, 120_000);

  // B5 T12 (4; T&C 8.1): si después de «Ya las recibí» la preventa se cae (el proveedor la cancela o
  // vence su saldo), el pedido se queda solo con lo de existencia. Antes quedaba «enviado» sin
  // entregado_en y la ventana de 5 días hábiles se volvía a abrir sin fin; ahora pasa a «entregado»
  // con entregado_en = existencia_entregada_en.
  async function cayoLaPreventa(p: Mixto, como: "proveedor" | "vencida") {
    if (como === "proveedor") {
      datos(
        await jefa.sb.rpc("cancelar_preventa_renglones", {
          p_pedido_id: p.id,
          p_item_ids: [p.preventa],
          p_causa: "proveedor",
          p_motivo: "El proveedor canceló (prueba B5 T12)",
        }),
      );
      return;
    }
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [p.preventa] }));
    const saldo = (await pagoSaldo(p.id))!.id as string;
    expect(
      await confirmado(async (c) => {
        await vencerSaldo(saldo, 4, c);
        return vencerUno(p.id, saldo, c);
      }),
    ).toBe("vencido");
  }

  it.each(["proveedor", "vencida"] as const)(
    "16 · (B5 T12) la preventa se cae (%s) tras «Ya las recibí»: entregado desde esa fecha; 5 días hábiles desde ahí",
    async (como) => {
      const dentro = await mixto();
      datos(await yaLasRecibi(dentro));
      const recibida = await entregadaEn(dentro.id);
      await cayoLaPreventa(dentro, como);
      const [e] = await sql<{ estado: string; entregado_en: Date | null }>(
        "select estado::text as estado, entregado_en from public.pedidos where id = $1",
        [dentro.id],
      );
      expect(e.estado).toBe("entregado");
      expect(e.entregado_en?.toISOString()).toBe(recibida?.toISOString());
      expect(datos<{ ok: boolean }>(await solicitar(dentro)).ok).toBe(true);

      const fuera = await mixto();
      datos(await yaLasRecibi(fuera));
      await haceMasDeCincoHabiles(fuera.id);
      await cayoLaPreventa(fuera, como);
      expect(await estadoDe(fuera.id)).toBe("entregado");
      expect(codigoDe(await solicitar(fuera))).toBe("FUERA_DE_PLAZO");
    },
    180_000,
  );

  it("16b · (B5 T12) sin «Ya las recibí», la preventa que se cae deja el pedido enviado y la ventana abierta", async () => {
    const p = await mixto();
    await cayoLaPreventa(p, "proveedor");
    const [e] = await sql<{ estado: string; entregado_en: Date | null }>(
      "select estado::text as estado, entregado_en from public.pedidos where id = $1",
      [p.id],
    );
    expect(e).toEqual({ estado: "enviado", entregado_en: null });
    expect(datos<{ ok: boolean }>(await solicitar(p)).ok).toBe(true);
  }, 120_000);

  describe("cancelar desde el panel con lo de existencia ya fuera (nota del orquestador)", () => {
    /** B5-bis T14: «Cancelar solo la preventa (la clienta lo pidió)», registrando lo que llegó del saldo. */
    const cancelarSoloPreventa = async (quien: UsuarioPrueba, p: Mixto, recibido: number) => {
      // B6 T10 (2): el aviso (hace 10 minutos) no puede ser anterior a la compra.
      await sql("update public.pedidos set creado_en = least(creado_en, now() - interval '1 day') where id = $1", [p.id]);
      return quien.sb.rpc("cancelar_solo_preventa_panel", {
        p_pedido_id: p.id,
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 10 * 60_000).toISOString(),
        p_telefono_coincide: true,
        p_nota: "Me escribió que ya no quiere la preventa",
        p_monto_recibido: recibido,
        p_referencia: null,
        p_fecha_transferencia: hoyCentro(),
      });
    };
    const cancelar = (quien: UsuarioPrueba, p: Mixto, causa: string, constancia: unknown = CONSTANCIA) =>
      quien.sb.rpc("cancelar_pedido_panel", {
        p_pedido_id: p.id,
        p_motivo: causa,
        p_destino: "ofrecer_eleccion",
        p_constancia: constancia,
        p_nota_interna: null,
      });

    it("11 · en camino: solo 7.3 y 7.4, solo la administradora y con constancia; no repone lo de existencia hasta que vuelva", async () => {
      const p = await mixto();
      const antes = await inventarioDe(p.varianteIds[0]);

      expect(codigoDe(await cancelar(jefa, p, "error_inventario"))).toBe("CAUSA_NO_APLICA");
      expect(codigoDe(await cancelar(jefa, p, "danada_antes_envio"))).toBe("CAUSA_NO_APLICA");
      expect(codigoDe(await cancelar(auxiliar, p, "paquete_regreso"))).toBe("ROL_INSUFICIENTE");
      expect(codigoDe(await cancelar(jefa, p, "paquete_regreso", null))).toBe("CONSTANCIA_REQUERIDA");
      expect(await estadoDe(p.id)).toBe("preventa_anticipo");

      datos(await cancelar(jefa, p, "paquete_regreso"));

      expect(await estadoDe(p.id)).toBe("cancelado");
      expect(await inventarioDe(p.varianteIds[0]), "la pieza sigue fuera").toEqual(antes);
      const [m] = await sql<{ pendiente: boolean }>(
        "select regreso_pendiente_desde is not null as pendiente from public.pedidos where id = $1",
        [p.id],
      );
      expect(m.pendiente).toBe(true);
      const porVolver = datos<{ pedido_id: string; guia: string | null; piezas: number }[]>(
        await jefa.sb.rpc("paquetes_por_volver"),
      ).find((x) => x.pedido_id === p.id);
      expect(porVolver).toMatchObject({ guia: "GUIA-H8", piezas: 1 });

      const v = datos<{ piezas: number }>(
        await auxiliar.sb.rpc("registrar_regreso_paquete", {
          p_pedido_id: p.id,
          p_volvio: true,
          p_nota: "Volvió por Estafeta",
        }),
      );
      expect(v.piezas).toBe(1);
      expect(await inventarioDe(p.varianteIds[0])).toEqual({ ...antes, stock_actual: antes.stock_actual + 1 });
      expect(await i7Rotos()).toEqual([]);
    }, 120_000);

    it("12 · ya entregada, el pedido no se cancela desde el panel: lo de existencia va por la devolución", async () => {
      const p = await mixto();
      datos(await yaLasRecibi(p));
      expect(codigoDe(await cancelar(jefa, p, "paquete_regreso"))).toBe("PEDIDO_ESTADO_NO_VALIDABLE");
      expect(codigoDe(await cancelar(jefa, p, "error_inventario"))).toBe("PEDIDO_ESTADO_NO_VALIDABLE");
      expect(await estadoDe(p.id)).toBe("preventa_anticipo");
    }, 120_000);

    it("14 · con una devolución de lo de existencia abierta no se cancela: primero se recibe o se rechaza", async () => {
      const p = await mixto();
      const { devolucion_id: id } = datos<{ devolucion_id: string }>(await solicitar(p));

      expect(codigoDe(await cancelar(jefa, p, "paquete_regreso"))).toBe("DEVOLUCION_ABIERTA");
      expect(codigoDe(await cancelar(jefa, p, "paquete_perdido"))).toBe("DEVOLUCION_ABIERTA");
      // Las reglas de antes van primero: la causa y el rol.
      expect(codigoDe(await cancelar(jefa, p, "error_inventario"))).toBe("CAUSA_NO_APLICA");
      expect(codigoDe(await cancelar(auxiliar, p, "paquete_regreso"))).toBe("ROL_INSUFICIENTE");
      expect(await estadoDe(p.id)).toBe("preventa_anticipo");
      expect((await devolucionDe(id)).estado).toBe("solicitada");

      // Ya cerrada, no estorba.
      datos(
        await jefa.sb.rpc("rechazar_devolucion", { p_devolucion_id: id, p_motivo: "sin_empaque", p_nota: null }),
      );
      datos(await cancelar(jefa, p, "paquete_regreso"));
      expect(await estadoDe(p.id)).toBe("cancelado");
    }, 120_000);

    // B4-bis T16 (n.º 1; T&C 8.3: el 100 % solo «si todavía no enviamos tu pedido»): «Registrar el
    // pago y compensar» con el pedido abierto era una caída total (_caida_total) que con lo de
    // existencia ya fuera devolvía también esas piezas. B5 T12 (6; T&C 8.2 y 8.3): con el comprobante
    // del SALDO en revisión, la clienta que escribe para cancelar su preventa («mientras revisamos un
    // comprobante, escríbenos») no tenía salida: la tienda registra el pago y cancela solo la preventa;
    // se le devuelve lo que pagó por ella (anticipo y saldo) y el envío original que ya no se presta.
    // Lo de existencia se queda con ella (el pedido sigue enviado, o entregado si ya las recibió).
    // B5-bis T14 (2): solo con la constancia de que la clienta lo pidió («Cancelar solo la preventa (la
    // clienta lo pidió)», cancelar_solo_preventa_panel); «Registrar el pago y compensar» a secas ya no.
    it("15 · con la constancia, el panel registra el pago del saldo con lo de existencia ya fuera y cancela solo la preventa (B5 T12; B5-bis T14)", async () => {
      for (const entregada of [false, true]) {
        const p = await mixto();
        if (entregada) datos(await yaLasRecibi(p));
        datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [p.preventa] }));
        const saldo = (await pagoSaldo(p.id))!;
        expect(saldo).toMatchObject({ estado: "pendiente", monto: 50 });
        const ronda = await conRonda(jefa, saldo.id as string);
        expect(await estadoDe(p.id)).toBe("por_validar"); // la ronda abierta lo deja en por_validar
        expect(await inventarioDe(p.varianteIds[1])).toEqual({ stock_actual: 10, stock_reservado: 1 });
        // B5-bis T14: «Registrar el pago y compensar» a secas ya no cancela la preventa.
        expect(
          codigoDe(
            await jefa.sb.rpc("aprobar_revision", {
              p_pago_id: saldo.id,
              p_comprobante_ids: ronda,
              p_monto_recibido: Number(saldo.monto),
              p_referencia: null,
              p_modo: "registrar_y_compensar",
              p_fecha_transferencia: hoyCentro(),
            }),
          ),
        ).toBe("PEDIDO_ESTADO_NO_VALIDABLE");
        const compensar = (quien: UsuarioPrueba) => cancelarSoloPreventa(quien, p, Number(saldo.monto));
        // Con el pedido abierto sigue siendo de la administradora.
        expect(codigoDe(await compensar(auxiliar))).toBe("ROL_INSUFICIENTE");

        const r = datos<{ ok: boolean; solo_preventa: boolean; causa: string }>(await compensar(jefa));
        expect(r, `entregada: ${entregada}`).toMatchObject({ ok: true, solo_preventa: true, causa: "revocacion" });

        expect(await estadoDe(p.id)).toBe(entregada ? "entregado" : "enviado");
        const [m] = await sql<{ pendiente: boolean; envio: string; saldo: string }>(
          `select pe.regreso_pendiente_desde is not null as pendiente, pe.envio_costo as envio,
                  (select estado::text from public.pagos where id = $2) as saldo
             from public.pedidos pe where pe.id = $1`,
          [p.id, saldo.id],
        );
        expect(m.pendiente, "no espera un paquete de regreso").toBe(false);
        expect(m.saldo).toBe("aprobado");
        const renglones = await sql<{ id: string; cancelacion_causa: string | null }>(
          "select id, cancelacion_causa from public.pedido_items where pedido_id = $1",
          [p.id],
        );
        expect(renglones.find((x) => x.id === p.existencia)?.cancelacion_causa).toBeNull();
        expect(renglones.find((x) => x.id === p.preventa)?.cancelacion_causa).toBe("revocacion");
        expect(await inventarioDe(p.varianteIds[1]), "la pieza de la preventa vuelve a la venta").toEqual({
          stock_actual: 10,
          stock_reservado: 0,
        });
        const vivas = (await compensacionesDe(p.id)).filter((c) => !["cancelada", "sin_efecto"].includes(c.estado));
        expect(vivas.map((c) => [c.causa, c.monto_de_pago]).sort()).toEqual(
          [
            ["envio_no_prestado", Number(m.envio)],
            ["revocacion", 100], // anticipo $50 + saldo $50
          ].sort(),
        );
        const tipos = await tiposDeAviso(p.id);
        expect(tipos).toContain("cancelaste_tu_compra");
        expect(await i7Rotos()).toEqual([]);
        // Repetirlo no hace nada: la preventa ya está cancelada.
        expect(datos<{ ok: boolean; ya_cancelado: boolean }>(await compensar(jefa))).toMatchObject({
          ok: true,
          ya_cancelado: true,
        });
      }
    }, 180_000);

    // Corrección de T12 (revisión; T&C 8.3 «te devolvemos lo que pagaste por ella»): lo recibido del
    // saldo se suma a la revocación. Antes de sumarlo, _cancelar_renglones_preventa ya tomó de Bp lo
    // adelantado y el envío que no se prestó; con el pedido pagado casi todo con saldo a favor, Bp se
    // acababa y el tope solo de Bp dejaba sin devolver parte del saldo. Ahora va de Bp y luego de Bs.
    const ENVIO = 200;
    const vivasDe = async (pedidoId: string) =>
      (await compensacionesDe(pedidoId)).filter((c) => !["cancelada", "sin_efecto", "propuesta"].includes(c.estado));
    const sumaDe = (cs: Comp[]) => cs.reduce((s, c) => s + c.monto_de_pago + c.monto_de_saldo, 0);
    const bolsaDe = async (pedidoId: string) => {
      const [b] = await sql<{ bp: string; bs: string }>("select bp, bs from public._bolsa($1)", [pedidoId]);
      return { bp: Number(b.bp), bs: Number(b.bs) };
    };
    /** El render que congela la BD para el último «Cancelaste tu compra» del pedido. */
    async function cancelasteDe(pedidoId: string): Promise<Render> {
      const [f] = await sql<{ render: Render }>(
        `select public._render_aviso(a) as render from public.avisos a
          where a.pedido_id = $1 and a.tipo = 'cancelaste_tu_compra' order by a.id desc limit 1`,
        [pedidoId],
      );
      expect(f, "aviso cancelaste_tu_compra").toBeDefined();
      return f.render;
    }
    /** Abre la ronda del saldo y cancela solo la preventa con la constancia, por `recibido` (el total que llegó). */
    async function compensarSaldo(p: Mixto, saldoId: string, recibido: number) {
      await conRonda(jefa, saldoId);
      return datos<{ ok: boolean; solo_preventa: boolean; compensacion_id: string; causa: string }>(
        await cancelarSoloPreventa(jefa, p, recibido),
      );
    }
    async function llegaSaldo(p: Mixto): Promise<{ id: string; monto: number }> {
      datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [p.preventa] }));
      const saldo = (await pagoSaldo(p.id))!;
      return { id: saldo.id as string, monto: Number(saldo.monto) };
    }

    it("15b · pagado casi todo con saldo a favor: se le devuelve completo lo que pagó por la preventa y el envío (B5 T12)", async () => {
      // Todo con saldo a favor menos $1: el anticipo en efectivo es de $1.
      const p = await mixto(true, 300 + 50 + ENVIO - 1);
      const [pe] = await sql<{ envio: string; saldo_aplicado: string }>(
        "select envio_costo as envio, saldo_aplicado from public.pedidos where id = $1",
        [p.id],
      );
      expect({ envio: Number(pe.envio), saldo_aplicado: Number(pe.saldo_aplicado) }).toEqual({
        envio: ENVIO,
        saldo_aplicado: 300 + 50 + ENVIO - 1,
      });
      const saldo = await llegaSaldo(p);
      expect(saldo.monto).toBe(50);

      const r = await compensarSaldo(p, saldo.id, saldo.monto);
      expect(r).toMatchObject({ ok: true, solo_preventa: true, causa: "revocacion" });

      const vivas = await vivasDe(p.id);
      const rev = vivas.find((c) => c.id === r.compensacion_id)!;
      expect(rev.causa).toBe("revocacion");
      expect(rev.monto_de_pago + rev.monto_de_saldo, "anticipo $50 + saldo $50").toBe(100);
      expect(sumaDe(vivas.filter((c) => c.causa === "envio_no_prestado"))).toBe(ENVIO);
      expect(sumaDe(vivas), "anticipo + saldo + envío").toBe(50 + 50 + ENVIO);
      // Solo quedan lo de existencia ($300) y el envío aparte ($200), que la clienta sí recibió.
      const b = await bolsaDe(p.id);
      expect(b.bp + b.bs).toBe(300 + ENVIO);
      expect(await i7Rotos()).toEqual([]);

      // Un solo correo con las dos compensaciones.
      const render = await cancelasteDe(p.id);
      expect(render.compensaciones.map((c) => [c.causa, Number(c.monto_base)]).sort()).toEqual(
        [
          ["envio_no_prestado", ENVIO],
          ["revocacion", 100],
        ].sort(),
      );
      const texto = PLANTILLAS.cancelaste_tu_compra(render, "https://saskesitashop.com.mx").parrafos.join("\n");
      expect(texto).toContain("$100.00");
      expect(texto).toContain("$200.00");
      expect(texto).not.toContain("No habías pagado nada");
    }, 180_000);

    it("15c · llegó de más del saldo: también se devuelve lo de más (B5 T12)", async () => {
      const p = await mixto();
      const saldo = await llegaSaldo(p);
      const r = await compensarSaldo(p, saldo.id, saldo.monto + 10);
      expect(r).toMatchObject({ ok: true, solo_preventa: true });
      const vivas = await vivasDe(p.id);
      expect(sumaDe(vivas.filter((c) => c.id === r.compensacion_id)), "anticipo $50 + lo que llegó $60").toBe(110);
      expect(sumaDe(vivas)).toBe(50 + saldo.monto + 10 + ENVIO);
      expect(vivas.map((c) => c.causa)).not.toContain("excedente");
      expect(await i7Rotos()).toEqual([]);
    }, 180_000);

    it("15d · con lo de una ronda de «monto incompleto» ya devuelto: solo se suma lo nuevo, sin devolverlo dos veces (B5 T12)", async () => {
      const l2 = await terminosConL2(true);
      const p = await mixto();
      // La fecha de la transferencia no puede ser anterior al pedido; en la vida real es de antes.
      await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [p.id]);
      const saldo = await llegaSaldo(p);
      // Llega $20 de los $50: se rechaza la ronda por «monto incompleto» (faltan $30).
      datos(
        await jefa.sb.rpc("rechazar_revision", {
          p_pago_id: saldo.id,
          p_comprobante_ids: await conRonda(jefa, saldo.id),
          p_motivo: "Llegó solo una parte del monto",
          p_tipo: "monto_incompleto",
          p_faltante: 30,
        }),
      );
      // Vence con la pena: lo que llegó nace como «pago_incompleto» y ella lo elige como saldo a favor.
      expect(
        await confirmado(async (c) => {
          await vencerSaldo(saldo.id, 4, c);
          await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 }, c);
          await entregarAvisosSaldo(p.id, saldo.id, undefined, c);
          return vencerUno(p.id, saldo.id, c);
        }),
      ).toBe("vencido");
      const inc = (await vivasDe(p.id)).find((c) => c.causa === "pago_incompleto")!;
      expect(inc).toMatchObject({ pago_id: saldo.id, monto_de_pago: 20 });
      datos(
        await DB.rpc("elegir_compensacion", {
          p_numero: p.numero,
          p_token: null,
          p_auth_uid: p.clienta.userId,
          p_compensacion_id: inc.id,
          p_opcion: "credito",
          p_codigo: null,
          p_clabe: null,
          p_titular: null,
          p_banco: null,
        }),
      );
      // Sí transfirió a tiempo: el panel revierte la pena y el saldo vuelve a revisión.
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
      expect(await estadoDe(p.id)).toBe("por_validar");

      // Escribe para cancelar su preventa: se registran los $50 (el total) y se cancela solo la preventa.
      const r = datos<{ ok: boolean; solo_preventa: boolean; compensacion_id: string }>(
        await cancelarSoloPreventa(jefa, p, saldo.monto),
      );
      expect(r).toMatchObject({ ok: true, solo_preventa: true });
      const vivas = await vivasDe(p.id);
      expect(vivas.find((c) => c.id === inc.id)?.estado, "lo ya devuelto se queda").toBe("credito_emitido");
      expect(sumaDe(vivas.filter((c) => c.id === r.compensacion_id)), "anticipo $50 + lo nuevo $30").toBe(80);
      expect(sumaDe(vivas), "en total: anticipo + saldo + envío, una sola vez").toBe(50 + saldo.monto + ENVIO);
      expect(await i7Rotos()).toEqual([]);
    }, 240_000);

    it("13 · sin lo de existencia enviado todo sigue igual: causas de antes del envío y se repone al momento", async () => {
      const p = await mixto(false);
      const antes = await inventarioDe(p.varianteIds[0]);
      expect(codigoDe(await cancelar(jefa, p, "paquete_regreso"))).toBe("CAUSA_NO_APLICA");
      datos(await cancelar(jefa, p, "error_inventario", null));
      expect(await estadoDe(p.id)).toBe("cancelado");
      expect(await inventarioDe(p.varianteIds[0])).toEqual({ ...antes, stock_actual: antes.stock_actual + 1 });
      const [m] = await sql<{ pendiente: boolean }>(
        "select regreso_pendiente_desde is not null as pendiente from public.pedidos where id = $1",
        [p.id],
      );
      expect(m.pendiente).toBe(false);
    }, 120_000);
  });
});
