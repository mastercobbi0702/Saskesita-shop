/**
 * B4 T8 · C/H5 (T&C 9.4; LFPC 92 y 92 Ter; D8): la bonificación es un pago
 * aparte, fuera de la bolsa (0048 §5). La registra la administradora con
 * `registrar_bonificacion_pedido` cuando la clienta la pide, como compensación
 * propia (causa «bonificacion», con su supuesto cerrado):
 *   - de al menos el 20 % y como máximo el 100 % de lo pagado (del pedido o de
 *     las piezas afectadas), en cualquier estado con algo pagado;
 *   - en dinero, salvo que la clienta elija saldo a favor;
 *   - no reduce lo que se devuelve después ni choca con el tope (_bolsa y
 *     _compensaciones_tope no la cuentan), e I7 sigue cuadrada.
 * Sustituye a las pruebas de `registrar_bonificacion` (borrada) de
 * bonificacion-y-reclamaciones.test.ts.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { baseBonificacion } from "@/lib/reembolsos/presentacion";
import {
  codigoCancelacion,
  codigoDe,
  compensacionesDe,
  conRonda,
  datos,
  entregar,
  enviar,
  i7Rotos,
  pagar,
  pedidoDe,
  // Los reclamos se fechan horas o días atrás: la compra fue antes (B7-ter T1, D-a).
  pedirDeHaceUnMes as pedir,
  sql,
  type PedidoPrueba,
  type Renglon,
} from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();
const CLABE = "012180001234567899";
const HORA = 3_600_000;
/** Hace `n` horas (el reloj de la BD puede ir ~90 s atrás: nunca «ahora»). */
const haceHoras = (n: number) => new Date(Date.now() - n * HORA).toISOString();
const dosDecimales = (n: number) => Math.round(n * 100) / 100;

interface Registro {
  ok: boolean;
  ya_registrada: boolean;
  compensacion_id: string;
  monto?: number;
  base?: number;
}

interface Bolsa {
  r: number;
  s: number;
  kp: number;
  ks: number;
  bp: number;
  bs: number;
}

async function bolsa(pedidoId: string): Promise<Bolsa> {
  const [b] = await sql<Record<keyof Bolsa, string>>("select r, s, kp, ks, bp, bs from public._bolsa($1)", [pedidoId]);
  return {
    r: Number(b.r),
    s: Number(b.s),
    kp: Number(b.kp),
    ks: Number(b.ks),
    bp: Number(b.bp),
    bs: Number(b.bs),
  };
}

describe.skipIf(!HAY_DB)("registrar_bonificacion_pedido (0048 §5, C/H5)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Pedido pagado por transferencia, enviado y entregado. */
  async function entregado(renglones: Renglon[] = [{ precio: 300 }], clienta?: UsuarioPrueba): Promise<PedidoPrueba> {
    const p = await pedir(renglones, { clienta });
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    return p;
  }

  const bonificar = (
    p: Pick<PedidoPrueba, "id">,
    o: {
      monto: number | null;
      supuesto?: string | null;
      reclamado?: string | null;
      nota?: string;
      items?: string[] | null;
      quien?: UsuarioPrueba;
    },
  ) =>
    (o.quien ?? jefa).sb.rpc("registrar_bonificacion_pedido", {
      p_pedido_id: p.id,
      p_supuesto: o.supuesto === undefined ? "entrega_tardia" : o.supuesto,
      p_monto: o.monto,
      p_reclamado_en: o.reclamado === undefined ? haceHoras(2) : o.reclamado,
      p_nota: o.nota ?? "Llegó 10 días tarde; la pidió por WhatsApp",
      ...(o.items === undefined ? {} : { p_item_ids: o.items }),
    });

  const reembolsoPorWhatsApp = (id: string) =>
    jefa.sb.rpc("registrar_eleccion_compensacion", {
      p_id: id, p_opcion: "reembolso", p_clabe: CLABE, p_titular: "Ana Pérez López", p_banco: "BBVA",
      p_telefono_coincide: true, p_nota: "Pidió reembolso por WhatsApp",
    });

  async function transferir(id: string): Promise<void> {
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [id]);
    datos(await jefa.sb.rpc("marcar_compensacion_transferida", {
      p_id: id, p_referencia: "SPEI-BONIF-1", p_ruta: null, p_medio: "transferencia",
      p_entregado_en: null, p_punto_entrega: null, p_nota: null,
    }));
  }

  /** Los datos del pedido como los lee el panel para el espejo de la base (baseBonificacion). */
  async function espejoDe(pedidoId: string) {
    const [ped] = await sql<{ subtotal: string; descuento: string; saldo_aplicado: string }>(
      "select subtotal, descuento, saldo_aplicado from public.pedidos where id = $1",
      [pedidoId],
    );
    const pagos = await sql<{ estado: string; monto: string; monto_recibido: string | null }>(
      "select estado::text as estado, monto, monto_recibido from public.pagos where pedido_id = $1",
      [pedidoId],
    );
    const renglones = await sql<{
      id: string; precio_unitario: string; cantidad: number; es_preventa: boolean;
      anticipo_monto: string; saldo_monto: string; cancelado_en: string | null;
    }>(
      `select id, precio_unitario, cantidad, es_preventa, anticipo_monto, saldo_monto, cancelado_en
         from public.pedido_items where pedido_id = $1`,
      [pedidoId],
    );
    return {
      pagos,
      saldoAplicado: Number(ped.saldo_aplicado),
      recibidoParcial: 0,
      subtotal: Number(ped.subtotal),
      descuento: Number(ped.descuento),
      renglones: renglones.map((i) => ({
        ...i,
        precio_unitario: Number(i.precio_unitario),
        anticipo_monto: Number(i.anticipo_monto),
        saldo_monto: Number(i.saldo_monto),
      })),
    };
  }

  async function bitacora(pedidoId: string): Promise<Record<string, unknown>[]> {
    const filas = await sql<{ datos_despues: Record<string, unknown> }>(
      `select datos_despues from public.auditoria_pedidos
        where tabla = 'pedidos' and registro_id = $1 and accion = 'BONIFICACION' order by id`,
      [pedidoId],
    );
    return filas.map((f) => f.datos_despues);
  }

  it("pedido entregado: nace una compensación «bonificacion» aparte, esperando elección, sin tocar la bolsa", async () => {
    const p = await entregado();
    const { r: R } = await bolsa(p.id);
    const reclamado = haceHoras(2);

    const res = datos<Registro>(await bonificar(p, { monto: 100, reclamado }));

    expect(res).toMatchObject({ ok: true, ya_registrada: false });
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({
      id: res.compensacion_id,
      causa: "bonificacion",
      bonificacion_supuesto: "entrega_tardia",
      estado: "esperando_eleccion",
      monto_de_pago: 100,
      monto_de_saldo: 0,
      monto_bonificacion: 0,
      bono_pct: 0,
      opciones: ["reembolso", "credito"],
      pedido_item_ids: null,
      nota: "Llegó 10 días tarde; la pidió por WhatsApp",
    });
    expect(new Date(c.reclamado_en!).toISOString()).toBe(reclamado);
    // Fuera de la bolsa: Kp no la cuenta y Bp sigue siendo todo lo pagado.
    expect(await bolsa(p.id)).toMatchObject({ kp: 0, bp: R });

    const avisos = await sql<{ datos: Record<string, unknown>; clave_idem: string }>(
      "select datos, clave_idem from public.avisos where pedido_id = $1 and tipo = 'compensacion_ofrecida'",
      [p.id],
    );
    expect(avisos).toEqual([
      { datos: { compensacion_id: c.id, supuesto: "entrega_tardia" }, clave_idem: `bonif:${c.id}` },
    ]);
    // B4-bis T17 (n.º 6): el recordatorio de los 7 y 21 días solo trae compensacion_id; el render
    // lleva el supuesto de la compensación para que el correo diga el motivo.
    const [{ r }] = await sql<{ r: { compensaciones: Record<string, unknown>[] } }>(
      `select public._render_aviso_pedido(jsonb_populate_record(a, jsonb_build_object(
                'tipo', 'compensacion_recordatorio', 'datos', jsonb_build_object('compensacion_id', $2::uuid)))) as r
         from public.avisos a where a.pedido_id = $1 and a.tipo = 'compensacion_ofrecida'`,
      [p.id, c.id],
    );
    expect(r.compensaciones).toEqual([
      expect.objectContaining({ causa: "bonificacion", bonificacion_supuesto: "entrega_tardia" }),
    ]);
    expect(await bitacora(p.id)).toEqual([
      expect.objectContaining({ compensacion_id: c.id, supuesto: "entrega_tardia", monto: 100, base: R, item_ids: null }),
    ]);
    expect((await pedidoDe(p.id)).estado).toBe("entregado");
    expect(await i7Rotos()).toEqual([]);
  });

  it("rango: de al menos el 20 % a lo pagado; sin pagos no hay bonificación", async () => {
    const p = await entregado();
    const { r: R } = await bolsa(p.id);
    const minimo = dosDecimales(R * 0.2);

    expect(codigoDe(await bonificar(p, { monto: dosDecimales(minimo - 0.01) }))).toBe("BONIFICACION_FUERA_DE_RANGO");
    expect(codigoDe(await bonificar(p, { monto: dosDecimales(R + 0.01) }))).toBe("BONIFICACION_FUERA_DE_RANGO");
    expect(codigoDe(await bonificar(p, { monto: 0 }))).toBe("BONIFICACION_FUERA_DE_RANGO");
    expect(codigoDe(await bonificar(p, { monto: null }))).toBe("BONIFICACION_FUERA_DE_RANGO");
    expect(await compensacionesDe(p.id)).toEqual([]);

    // Los dos extremos sí (cada uno es otro reclamo: otro supuesto).
    datos(await bonificar(p, { monto: minimo, supuesto: "paqueteria" }));
    datos(await bonificar(p, { monto: R, supuesto: "defecto" }));
    expect((await compensacionesDe(p.id)).map((c) => c.monto_de_pago).sort((a, b) => a - b)).toEqual([minimo, R]);
    expect(await bolsa(p.id)).toMatchObject({ kp: 0, bp: R });

    const sinPagar = await pedir([{ precio: 300 }]);
    expect(codigoDe(await bonificar(sinPagar, { monto: 100 }))).toBe("BONIFICACION_FUERA_DE_RANGO");
    expect(await compensacionesDe(sinPagar.id)).toEqual([]);
    expect(await i7Rotos()).toEqual([]);
  });

  it("la misma llamada (supuesto y fecha del reclamo) devuelve la misma bonificación, también a la vez", async () => {
    const p = await entregado();
    const reclamado = haceHoras(3);
    const a = datos<Registro>(await bonificar(p, { monto: 100, reclamado }));
    const b = datos<Registro>(await bonificar(p, { monto: 100, reclamado }));
    expect(b).toMatchObject({ ok: true, ya_registrada: true, compensacion_id: a.compensacion_id });
    expect(await compensacionesDe(p.id)).toHaveLength(1);

    // Dos pestañas a la vez: una la crea y la otra la encuentra.
    const q = await entregado();
    const cuando = haceHoras(4);
    const rs = await Promise.all([bonificar(q, { monto: 100, reclamado: cuando }), bonificar(q, { monto: 100, reclamado: cuando })]);
    const ds = rs.map((r) => datos<Registro>(r));
    expect(ds.map((d) => d.ya_registrada).sort()).toEqual([false, true]);
    expect(new Set(ds.map((d) => d.compensacion_id)).size).toBe(1);
    expect(await compensacionesDe(q.id)).toHaveLength(1);

    // Cancelada, el mismo reclamo se puede volver a registrar.
    datos(await jefa.sb.rpc("cancelar_compensacion", { p_id: a.compensacion_id, p_nota: "Monto equivocado (prueba)" }));
    const c = datos<Registro>(await bonificar(p, { monto: 120, reclamado }));
    expect(c).toMatchObject({ ok: true, ya_registrada: false });
    expect(c.compensacion_id).not.toBe(a.compensacion_id);
  });

  it("validaciones: fecha del reclamo, supuesto, nota y rol; ninguna deja rastro", async () => {
    const p = await entregado();
    const manana = new Date(Date.now() + 24 * HORA).toISOString();

    expect(codigoDe(await bonificar(p, { monto: 100, reclamado: manana }))).toBe("AVISO_FUTURO");
    expect(codigoDe(await bonificar(p, { monto: 100, reclamado: null }))).toBe("AVISO_FUTURO");
    // Revisión de B7-ter T1 (4; D-a): la hora del reclamo no puede ser anterior a la compra.
    const [{ creado }] = await sql<{ creado: Date }>("select creado_en as creado from public.pedidos where id = $1", [p.id]);
    const antesDeComprar = new Date(Math.floor(creado.getTime() / 60_000) * 60_000 - 1000).toISOString();
    expect(codigoDe(await bonificar(p, { monto: 100, reclamado: antesDeComprar }))).toBe("FECHA_ANTERIOR_AL_PEDIDO");
    expect(codigoDe(await bonificar(p, { monto: 100, supuesto: "otro" }))).toBe("MOTIVO_INVALIDO");
    expect(codigoDe(await bonificar(p, { monto: 100, supuesto: null }))).toBe("MOTIVO_INVALIDO");
    expect(codigoDe(await bonificar(p, { monto: 100, nota: "ok" }))).toBe("CONSTANCIA_REQUERIDA");
    // B4-bis T17 (n.º 7): de más de 500 dice que es larga, no que falta la constancia.
    expect(codigoDe(await bonificar(p, { monto: 100, nota: "x".repeat(501) }))).toBe("NOTA_LARGA");
    expect(codigoDe(await bonificar(p, { monto: 100, nota: "   " }))).toBe("CONSTANCIA_REQUERIDA");
    expect(codigoDe(await bonificar(p, { monto: 100, quien: auxiliar }))).toBe("ROL_INSUFICIENTE");
    expect(codigoDe(await bonificar({ id: "00000000-0000-0000-0000-000000000001" }, { monto: 100 }))).toBe(
      "PEDIDO_INEXISTENTE",
    );

    expect(await compensacionesDe(p.id)).toEqual([]);
    expect(await bitacora(p.id)).toEqual([]);
    const [{ n }] = await sql<{ n: string }>(
      "select count(*) as n from public.avisos where pedido_id = $1 and tipo = 'compensacion_ofrecida'",
      [p.id],
    );
    expect(Number(n)).toBe(0);
  });

  // B5-bis T16 (6): «Mi pedido» dice «Te enviamos tu bonificación de $… el …» (LoQueSigue) con lo que
  // trae mi_pedido de la bonificación ya transferida: su causa, el monto y el día de la transferencia.
  it("ya transferida, mi_pedido la trae con causa, monto transferido y fecha para «Te enviamos tu bonificación»", async () => {
    const p = await entregado();
    const { compensacion_id: id } = datos<Registro>(await bonificar(p, { monto: 100 }));
    datos(await reembolsoPorWhatsApp(id));
    await transferir(id);
    const [{ transferido_en }] = await sql<{ transferido_en: Date }>(
      "select transferido_en from public.compensaciones where id = $1",
      [id],
    );

    const mi = datos<{ compensaciones: { id: string; causa: string; estado: string; monto_transferir: number; transferido_en: string }[] }>(
      await DB.rpc("mi_pedido", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    const c = mi.compensaciones.find((x) => x.id === id);
    expect(c).toMatchObject({ causa: "bonificacion", estado: "transferido", monto_transferir: 100 });
    expect(new Date(c!.transferido_en).getTime()).toBe(transferido_en.getTime());
  });

  it("transferida, no choca con el tope; la devolución total después devuelve TODO lo pagado e I7 sigue cuadrada", async () => {
    const p = await entregado();
    const { r: R } = await bolsa(p.id);
    const { compensacion_id: id } = datos<Registro>(await bonificar(p, { monto: 100 }));

    datos(await reembolsoPorWhatsApp(id));
    expect((await compensacionesDe(p.id))[0]).toMatchObject({ estado: "por_transferir", monto_transferir: 100 });
    await transferir(id);
    expect((await compensacionesDe(p.id))[0]).toMatchObject({ estado: "transferido", monto_transferir: 100 });
    expect(await i7Rotos()).toEqual([]);

    // «Quiero devolverlo» de todo el pedido y la tienda lo recibe.
    const { codigo } = await codigoCancelacion(p);
    const dev = datos<{ ok: boolean; devolucion_id: string }>(await DB.rpc("solicitar_devolucion", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_codigo: codigo, p_item_ids: null,
    })).devolucion_id;
    datos(await jefa.sb.rpc("marcar_devolucion_recibida", {
      p_devolucion_id: dev, p_nota: "Volvió completo (prueba B4 T8)", p_punto_entrega: null,
    }));

    const rev = (await compensacionesDe(p.id)).find((c) => c.causa === "revocacion");
    // Todo lo pagado (no R − 100): la bonificación no se descuenta de lo que se devuelve.
    expect(rev).toMatchObject({ monto_de_pago: R, monto_de_saldo: 0, estado: "esperando_eleccion" });
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect(await bolsa(p.id)).toMatchObject({ kp: R, bp: 0 });
    expect(await i7Rotos()).toEqual([]);
  });

  it("en saldo a favor solo si ella lo elige: con cuenta se emite por el monto; de invitada queda pendiente de su cuenta", async () => {
    const u = await crearUsuario();
    const p = await entregado([{ precio: 300 }], u);
    const { r: R } = await bolsa(p.id);
    const { compensacion_id: id } = datos<Registro>(await bonificar(p, { monto: 150 }));
    datos(await DB.rpc("elegir_compensacion", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_compensacion_id: id, p_opcion: "credito",
      p_codigo: null, p_clabe: null, p_titular: null, p_banco: null,
    }));
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ estado: "credito_emitido", monto_credito: 150 });
    const [s] = await sql<{ monto: string; cliente_id: string }>(
      "select monto, cliente_id from public.saldos_a_favor where id = $1",
      [c.saldo_id],
    );
    expect({ monto: Number(s.monto), cliente_id: s.cliente_id }).toEqual({ monto: 150, cliente_id: u.clienteId });
    // Ese saldo es de la bonificación: no cuenta como saldo devuelto del pedido.
    expect(await bolsa(p.id)).toMatchObject({ kp: 0, ks: 0, bp: R, bs: 0 });

    const inv = await entregado();
    const { compensacion_id: idInv } = datos<Registro>(await bonificar(inv, { monto: 100 }));
    const k = datos<{ codigo: string }>(await DB.rpc("solicitar_codigo_confirmacion", {
      p_numero: inv.numero, p_token: inv.token, p_auth_uid: null, p_compensacion_id: idInv, p_opcion: "credito", p_clabe: null,
    }));
    datos(await DB.rpc("elegir_compensacion", {
      p_numero: inv.numero, p_token: inv.token, p_auth_uid: null, p_compensacion_id: idInv, p_opcion: "credito",
      p_codigo: k.codigo, p_clabe: null, p_titular: null, p_banco: null,
    }));
    expect((await compensacionesDe(inv.id))[0]).toMatchObject({ estado: "credito_pendiente_cuenta", monto_credito: 100 });
    expect(await i7Rotos()).toEqual([]);
  });

  it("pedido cancelado por la tienda con algo pagado: cabe la bonificación por cancelación de la tienda", async () => {
    const p = await pedir([{ precio: 300 }]);
    await pagar(jefa, p.pagoId);
    datos(await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: p.id, p_motivo: "error_inventario" }));
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    const antes = await bolsa(p.id);
    expect(antes.bp).toBe(0);

    // La base es lo pagado (R + S), aunque ya se esté devolviendo todo.
    const res = datos<Registro>(await bonificar(p, { supuesto: "cancelacion_tienda", monto: antes.r }));
    const c = (await compensacionesDe(p.id)).find((x) => x.id === res.compensacion_id);
    expect(c).toMatchObject({ causa: "bonificacion", bonificacion_supuesto: "cancelacion_tienda", monto_de_pago: antes.r });
    expect(await bolsa(p.id)).toEqual(antes);
    expect(await i7Rotos()).toEqual([]);
  });

  it("pedido cancelado con un pago incompleto: lo que llegó en la ronda rechazada también cuenta como pagado", async () => {
    const p = await pedir([{ precio: 300 }]);
    const [{ monto }] = await sql<{ monto: string }>("select monto from public.pagos where id = $1", [p.pagoId]);
    const llego = Number(monto) - 100;
    const ids = await conRonda(jefa, p.pagoId);
    datos(await jefa.sb.rpc("rechazar_revision", {
      p_pago_id: p.pagoId, p_comprobante_ids: ids, p_motivo: "Llegó solo una parte del monto",
      p_tipo: "monto_incompleto", p_faltante: 100,
    }));
    datos(await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: p.id, p_motivo: "error_inventario" }));
    // B4 T14 (0048 §5.1): lo que llegó ya cuenta en R de la bolsa (y se le devuelve); la base no lo suma dos veces.
    expect((await bolsa(p.id)).r).toBe(llego);

    expect(codigoDe(await bonificar(p, { supuesto: "cancelacion_tienda", monto: dosDecimales(llego + 0.01) }))).toBe(
      "BONIFICACION_FUERA_DE_RANGO",
    );
    const res = datos<Registro>(await bonificar(p, { supuesto: "cancelacion_tienda", monto: llego }));
    expect(res).toMatchObject({ ok: true, base: llego });
    expect(await i7Rotos()).toEqual([]);
  });

  it("con piezas: la base es el valor de esas piezas; piezas de otro pedido dan OPCION_NO_DISPONIBLE", async () => {
    const p = await entregado([{ precio: 300 }, { precio: 200 }]);
    const otro = await entregado([{ precio: 100 }]);

    expect(codigoDe(await bonificar(p, { monto: 60, items: [otro.itemIds[0]] }))).toBe("OPCION_NO_DISPONIBLE");
    expect(codigoDe(await bonificar(p, { monto: 60, items: [p.itemIds[1], otro.itemIds[0]] }))).toBe(
      "OPCION_NO_DISPONIBLE",
    );
    expect(codigoDe(await bonificar(p, { monto: 60, items: [] }))).toBe("OPCION_NO_DISPONIBLE");
    // La pieza de $200: de 40 a 200.
    expect(codigoDe(await bonificar(p, { monto: 39.99, items: [p.itemIds[1]] }))).toBe("BONIFICACION_FUERA_DE_RANGO");
    expect(codigoDe(await bonificar(p, { monto: 200.01, items: [p.itemIds[1]] }))).toBe("BONIFICACION_FUERA_DE_RANGO");
    expect(await compensacionesDe(p.id)).toEqual([]);

    const res = datos<Registro>(await bonificar(p, { supuesto: "defecto", monto: 200, items: [p.itemIds[1], p.itemIds[1]] }));
    expect(res).toMatchObject({ ok: true, base: 200 });
    expect(await bitacora(p.id)).toEqual([
      expect.objectContaining({ compensacion_id: res.compensacion_id, base: 200, item_ids: [p.itemIds[1]] }),
    ]);
    // Las piezas solo van a la bitácora: la compensación no las aparta.
    expect((await compensacionesDe(p.id))[0].pedido_item_ids).toBeNull();
    const [{ n }] = await sql<{ n: string }>(
      "select count(*) as n from public.compensacion_renglones where compensacion_id = $1",
      [res.compensacion_id],
    );
    expect(Number(n)).toBe(0);
  });

  // B4-bis T16 (n.º 4; T&C 9.4 «al menos el 20 % de lo que pagaste»): de una preventa sin liquidar se
  // pagó el anticipo; en un renglón de varias piezas se eligen cuántas (el id repetido es otra pieza).
  it("mixto en preventa_anticipo: la base de la preventa es su anticipo, por pieza; la del panel cuadra", async () => {
    // Existencia 300 + 2 × preventa 1,000 al 50 % (1,000 de anticipo) + envío.
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true, cantidad: 2 }]);
    await pagar(jefa, p.pagoId);
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
    const [ex, pv] = p.itemIds;

    // Las dos piezas de la preventa: 1,000 de anticipo (antes, 2,000 de precio, topado en lo pagado).
    expect(codigoDe(await bonificar(p, { monto: 1000.01, items: [pv, pv] }))).toBe("BONIFICACION_FUERA_DE_RANGO");
    const dos = datos<Registro>(await bonificar(p, { supuesto: "entrega_tardia", monto: 200, items: [pv, pv] }));
    expect(dos).toMatchObject({ ok: true, ya_registrada: false, base: 1000 });
    // Una pieza: la mitad del anticipo. La existencia, su precio.
    expect(codigoDe(await bonificar(p, { supuesto: "defecto", monto: 500.01, items: [pv] }))).toBe(
      "BONIFICACION_FUERA_DE_RANGO",
    );
    const una = datos<Registro>(await bonificar(p, { supuesto: "defecto", monto: 100, items: [pv] }));
    expect(una).toMatchObject({ ok: true, base: 500 });
    const ambas = datos<Registro>(
      await bonificar(p, { supuesto: "paqueteria", monto: 160, items: [ex, pv], reclamado: haceHoras(5) }),
    );
    expect(ambas).toMatchObject({ ok: true, base: 800 });
    // Más piezas de las que trae el renglón no suben la base.
    const de_mas = datos<Registro>(
      await bonificar(p, { supuesto: "cancelacion_tienda", monto: 200, items: [pv, pv, pv] }),
    );
    expect(de_mas).toMatchObject({ ok: true, base: 1000 });
    expect(await bitacora(p.id)).toContainEqual(
      expect.objectContaining({ compensacion_id: una.compensacion_id, item_ids: [pv], piezas: { [pv]: 1 } }),
    );
    // B4-bis T18b (n.º 3): la bitácora guarda las piezas que de verdad contaron (topadas en la cantidad del
    // renglón, igual que la base), no las que se mandaron.
    expect(await bitacora(p.id)).toContainEqual(
      expect.objectContaining({ compensacion_id: de_mas.compensacion_id, base: 1000, piezas: { [pv]: 2 } }),
    );

    // El espejo del panel (baseBonificacion) da lo mismo que la BD con los datos reales del pedido.
    const espejo = await espejoDe(p.id);
    expect(baseBonificacion(espejo, [pv, pv])).toBe(1000);
    expect(baseBonificacion(espejo, [pv])).toBe(500);
    expect(baseBonificacion(espejo, [ex, pv])).toBe(800);
    expect(await i7Rotos()).toEqual([]);
  });

  // B4-bis T18b (n.º 4): con un cupón de porcentaje con decimales, el descuento prorrateado obliga a
  // redondear dos veces (por renglón y por el descuento): la BD y el espejo del panel dan lo mismo.
  it("existencia con cupón de 13.75 % y renglones de varias piezas: la base de la BD es la del espejo del panel", async () => {
    const codigo = `${MARCA}-b18b`;
    const { error } = await DB.from("cupones").insert({
      codigo, tipo: "porcentaje", valor: 13.75, activo: true, minimo_compra: 0,
      usos_maximos: null, usos_actuales: 0, expira_en: null,
    });
    expect(error, error?.message).toBeNull();
    const p = await pedir([{ precio: 149.99, cantidad: 3 }, { precio: 89.9, cantidad: 2 }, { precio: 37.33 }], {
      cupon: codigo,
    });
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    const espejo = await espejoDe(p.id);
    expect(espejo.descuento).toBe(91.73); // round(667.10 × 13.75 %, 2)
    const [a, b, c] = p.itemIds;
    const elecciones = [[a], [a, a], [a, a, a], [b], [b, b], [c], [a, b], [a, a, b, c], [a, b, b, c], [a, a, a, b, b, c]];
    for (const [i, ids] of elecciones.entries()) {
      const esperada = baseBonificacion(espejo, ids);
      const res = datos<Registro>(
        await bonificar(p, { supuesto: "defecto", monto: dosDecimales(esperada / 2), items: ids, reclamado: haceHoras(20 + i) }),
      );
      expect(res.base, JSON.stringify(ids)).toBe(esperada);
    }
    // Una pieza de cada precio, a mano: 149.99 × (667.10 − 91.73) / 667.10 = 129.37.
    expect(baseBonificacion(espejo, [a])).toBe(129.37);
    expect(await i7Rotos()).toEqual([]);
  });

  it("renglón de varias piezas entregado: se eligen cuántas, cada una a su precio", async () => {
    const p = await entregado([{ precio: 150, cantidad: 3 }]);
    const [id] = p.itemIds;
    const una = datos<Registro>(await bonificar(p, { supuesto: "defecto", monto: 30, items: [id] }));
    expect(una).toMatchObject({ ok: true, base: 150 });
    const dos = datos<Registro>(await bonificar(p, { supuesto: "paqueteria", monto: 60, items: [id, id] }));
    expect(dos).toMatchObject({ ok: true, base: 300 });
    expect(codigoDe(await bonificar(p, { supuesto: "entrega_tardia", monto: 150.01, items: [id], reclamado: haceHoras(6) }))).toBe(
      "BONIFICACION_FUERA_DE_RANGO",
    );
  });

  // B4-bis T16 (n.º 5): la idempotencia mira (pedido, supuesto, reclamado_en). Si ya estaba, la respuesta
  // trae el monto y la base de la que ya estaba, para que el panel diga «Ya estaba registrada…».
  it("ya registrada: devuelve el monto y la base de la que ya estaba, aunque se mande otro monto", async () => {
    const p = await entregado();
    const { r: R } = await bolsa(p.id);
    const reclamado = haceHoras(7);
    const a = datos<Registro>(await bonificar(p, { monto: 100, reclamado }));
    const b = datos<Registro>(await bonificar(p, { monto: 150, reclamado }));
    expect(b).toEqual({ ok: true, ya_registrada: true, compensacion_id: a.compensacion_id, monto: 100, base: R });
    expect((await compensacionesDe(p.id)).map((c) => c.monto_de_pago)).toEqual([100]);
  });

  it("la tabla: una «bonificacion» nunca lleva saldo, y el supuesto va con la causa", async () => {
    const p = await entregado();
    const insertar = (causa: string, supuesto: string | null, saldo: number) =>
      sql(
        `insert into public.compensaciones (pedido_id, causa, bonificacion_supuesto, opciones,
                                            monto_de_pago, monto_de_saldo, reclamado_en)
         values ($1, $2, $3, array['reembolso'], 10, $4, now() - interval '1 hour')`,
        [p.id, causa, supuesto, saldo],
      );

    await expect(insertar("bonificacion", "defecto", 5)).rejects.toThrow(/BOLSA_EXCEDIDA/);
    await expect(insertar("bonificacion", null, 0)).rejects.toThrow(/chk_compensaciones_bonificacion/);
    await expect(insertar("defecto", "defecto", 0)).rejects.toThrow(/chk_compensaciones_bonificacion/);
    expect(await compensacionesDe(p.id)).toEqual([]);
  });
});
