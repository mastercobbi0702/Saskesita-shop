/**
 * B4 T4 · C/H3 (T&C 8.4 y 8.5): recibir una devolución con descuento por daño
 * demostrable (0048 §4.1–§4.3). «Solo podemos descontar el daño que podamos
 * demostrar»: sin fotos ni motivo no hay descuento, y nunca pasa del tope
 * (configuración `devoluciones.descuento_dano_tope_pct`, 20 % por omisión; D1).
 * El descuento sale primero de la parte pagada con saldo (D5) y la pieza
 * dañada, por omisión, no vuelve al inventario (merma con bitácora, D6).
 * `marcar_devolucion_recibida` queda como envoltorio: su prueba
 * (devolucion-recibida.test.ts) pasa sin cambios.
 * Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";
import {
  codigoCancelacion,
  codigoDe,
  compensacionesDe,
  darSaldo,
  datos,
  idDeDevolucion,
  entregar,
  enviar,
  i7Rotos,
  pagar,
  pedidoDe,
  pedir,
  sql,
  type PedidoPrueba,
  type Renglon,
} from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();
/** Un JPEG mínimo (SOI, APP0, EOI): basta para el bucket, que filtra por tipo. */
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const MOTIVO = "Rayón profundo en el frente";

/**
 * Hace un minuto, con el reloj de la BASE (B7). registrar_devolucion_panel rechaza un aviso en el
 * futuro (`p_avisado_en > now()`), y el reloj del contenedor a veces va más de un minuto atrás del
 * de la Mac: con `Date.now() - 60_000` el aviso quedaba «en el futuro» y la prueba fallaba.
 */
async function haceUnMinuto(): Promise<string> {
  const [{ t }] = await sql<{ t: Date }>("select now() - interval '1 minute' as t");
  return t.toISOString();
}

describe.skipIf(!HAY_DB)("recibir_devolucion_con_descuento (0048 §4, C/H3)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;
  const subidas: string[] = [];

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
  }, 120_000);
  afterAll(async () => {
    if (subidas.length) await DB.storage.from("devoluciones").remove(subidas);
    await limpiarTodo();
  }, 120_000);

  /** Pedido entregado; por omisión 2 piezas de $250 pagadas por transferencia. */
  async function entregado(
    renglones: Renglon[] = [{ precio: 250 }, { precio: 250 }],
    o: { clienta?: UsuarioPrueba; usarSaldo?: boolean } = {},
  ): Promise<PedidoPrueba> {
    const p = await pedir(renglones, o);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    return p;
  }

  /** «Quiero devolverlo» de la clienta: por enlace (invitada) o por su sesión. */
  async function solicitada(
    p: PedidoPrueba,
    ids: string[] | null = [p.itemIds[0]],
    clienta?: UsuarioPrueba,
  ): Promise<string> {
    const codigo = clienta ? null : (await codigoCancelacion(p)).codigo;
    const r = datos<{ ok: boolean; devolucion_id: string }>(
      await DB.rpc("solicitar_devolucion", {
        p_numero: p.numero,
        p_token: clienta ? null : p.token,
        p_auth_uid: clienta?.userId ?? null,
        p_codigo: codigo,
        p_item_ids: ids,
      }),
    );
    expect(r.ok).toBe(true);
    return r.devolucion_id;
  }

  /**
   * Sube una foto del daño con el cliente de servicio a devoluciones/<dev>/<uuid>.jpg
   * (o a `ruta`, para que la foto SÍ exista en el bucket y solo la ruta la rechace).
   */
  async function foto(devolucionId: string, ruta = `${devolucionId}/${randomUUID()}.jpg`): Promise<string> {
    const { error } = await DB.storage.from("devoluciones").upload(ruta, JPG, { contentType: "image/jpeg" });
    expect(error, error?.message).toBeNull();
    subidas.push(ruta);
    return ruta;
  }

  function conDescuento(
    quien: UsuarioPrueba,
    devolucionId: string,
    descuento: number | null,
    fotos: string[] | null,
    o: { motivo?: string; reingresar?: boolean } = {},
  ) {
    return quien.sb.rpc("recibir_devolucion_con_descuento", {
      p_devolucion_id: devolucionId,
      p_descuento: descuento,
      p_motivo: o.motivo ?? MOTIVO,
      p_fotos: fotos,
      p_nota: "Llegó con daño (prueba B4)",
      p_punto_entrega: null,
      ...(o.reingresar === undefined ? {} : { p_reingresar: o.reingresar }),
    });
  }

  interface DevLeida {
    estado: string;
    descuento_dano: number | null;
    descuento_motivo: string | null;
    fotos_dano: string[] | null;
  }
  async function devolucionDe(id: string): Promise<DevLeida> {
    const [d] = await sql<DevLeida>(
      `select estado, descuento_dano::float8 as descuento_dano, descuento_motivo, fotos_dano
         from public.devoluciones where id = $1`,
      [id],
    );
    return d;
  }

  const movimientosDe = (varianteId: string, pedidoId: string) =>
    sql<{ delta: number; motivo: string; nota: string }>(
      `select delta, motivo, nota from public.movimientos_inventario
        where variante_id = $1 and pedido_id = $2 and nota in ('reposicion_cancelacion', 'devolucion_con_dano')
        order by delta desc`,
      [varianteId, pedidoId],
    );

  /** Un rechazo no escribe nada: la devolución sigue solicitada, sin inventario ni compensación. */
  async function sinCambios(p: PedidoPrueba, devolucionId: string, stock: { stock_actual: number }) {
    expect(await devolucionDe(devolucionId)).toEqual({
      estado: "solicitada",
      descuento_dano: null,
      descuento_motivo: null,
      fotos_dano: null,
    });
    expect((await inventarioDe(p.varianteIds[0])).stock_actual).toBe(stock.stock_actual);
    expect(await compensacionesDe(p.id)).toEqual([]);
    expect(await movimientosDe(p.varianteIds[0], p.id)).toEqual([]);
  }

  it("descuento de $50 en 1 de 2 piezas de $250: revocacion por $200, devolución compensada y aviso con las fotos", async () => {
    const p = await entregado();
    const dev = await solicitada(p);
    const f = await foto(dev);

    const r = datos<{ ok: boolean; estado: string; total: boolean; compensacion_id: string }>(
      await conDescuento(jefa, dev, 50, [f]),
    );

    expect(r).toMatchObject({ ok: true, estado: "compensada", total: false });
    expect((await pedidoDe(p.id)).estado).toBe("entregado");
    const comps = await compensacionesDe(p.id);
    expect(comps).toHaveLength(1);
    expect(comps[0]).toMatchObject({
      id: r.compensacion_id,
      causa: "revocacion",
      monto_de_pago: 200,
      monto_de_saldo: 0,
      devolucion_id: dev,
      pedido_item_ids: [p.itemIds[0]],
    });
    expect(await devolucionDe(dev)).toEqual({
      estado: "compensada",
      descuento_dano: 50,
      descuento_motivo: MOTIVO,
      fotos_dano: [f],
    });
    const avisos = await sql<{ datos: Record<string, unknown> }>(
      "select datos from public.avisos where pedido_id = $1 and tipo = 'devolucion_recibida'",
      [p.id],
    );
    expect(avisos).toHaveLength(1);
    expect(avisos[0].datos).toEqual({
      devolucion_id: dev,
      compensacion_id: r.compensacion_id,
      descuento_dano: 50,
      motivo_dano: MOTIVO,
      fotos: [f],
    });
    // Repetirla no compensa dos veces.
    expect(datos<{ ya_recibida: boolean }>(await conDescuento(jefa, dev, 50, [f])).ya_recibida).toBe(true);
    expect(await compensacionesDe(p.id)).toHaveLength(1);
    expect(await i7Rotos()).toEqual([]);
  });

  it("$50.01 pasa del 20 % → DESCUENTO_EXCEDE_TOPE, sin escribir nada", async () => {
    const p = await entregado();
    const dev = await solicitada(p);
    const f = await foto(dev);
    const e0 = await inventarioDe(p.varianteIds[0]);

    expect(codigoDe(await conDescuento(jefa, dev, 50.01, [f]))).toBe("DESCUENTO_EXCEDE_TOPE");

    await sinCambios(p, dev, e0);
  });

  it("FOTOS_REQUERIDAS: sin fotos, 5 fotos, de otra devolución, que no existe o que no es imagen", async () => {
    const p = await entregado();
    const dev = await solicitada(p);
    const otro = await entregado([{ precio: 250 }]);
    const ajena = await foto(await solicitada(otro));
    const e0 = await inventarioDe(p.varianteIds[0]);
    const cinco = [await foto(dev), await foto(dev), await foto(dev), await foto(dev), await foto(dev)];
    // Estas SÍ existen en el bucket (el tipo de contenido es imagen): solo la ruta las rechaza.
    const pdf = await foto(dev, `${dev}/${randomUUID()}.pdf`);
    const fuera = await foto(dev, `otra/${dev}/${randomUUID()}.jpg`);
    const sinUuid = await foto(dev, `${dev}/foto-del-dano.jpg`);

    const casos: [string, string[] | null][] = [
      ["sin fotos (null)", null],
      ["sin fotos ([])", []],
      ["5 fotos", cinco],
      ["la ruta de otra devolución", [ajena]],
      ["una ruta que no existe", [`${dev}/${randomUUID()}.jpg`]],
      ["extensión .pdf", [pdf]],
      ["fuera de la carpeta", [fuera]],
      ["nombre que no es un uuid", [sinUuid]],
      ["la misma foto dos veces", [cinco[0], cinco[0]]],
    ];
    for (const [caso, fotos] of casos) {
      expect(codigoDe(await conDescuento(jefa, dev, 10, fotos)), caso).toBe("FOTOS_REQUERIDAS");
    }

    await sinCambios(p, dev, e0);
    // Con 4 sí pasa.
    datos(await conDescuento(jefa, dev, 10, cinco.slice(0, 4)));
    expect((await devolucionDe(dev)).fotos_dano).toEqual(cinco.slice(0, 4));
  });

  it("motivo de menos de 10 o más de 300 caracteres → MOTIVO_DANO_INVALIDO", async () => {
    const p = await entregado();
    const dev = await solicitada(p);
    const f = await foto(dev);
    const e0 = await inventarioDe(p.varianteIds[0]);

    for (const motivo of ["Rayón", "   rayado    ", "x".repeat(301)]) {
      expect(codigoDe(await conDescuento(jefa, dev, 10, [f], { motivo })), motivo).toBe("MOTIVO_DANO_INVALIDO");
    }

    await sinCambios(p, dev, e0);
  });

  it("solo la administradora (ROL_INSUFICIENTE); descuento ≤ 0 → DESCUENTO_INVALIDO; una reclamación por defecto → DEVOLUCION_NO_RECIBIBLE", async () => {
    const p = await entregado();
    const dev = await solicitada(p);
    const f = await foto(dev);
    const e0 = await inventarioDe(p.varianteIds[0]);

    expect(codigoDe(await conDescuento(auxiliar, dev, 10, [f]))).toBe("ROL_INSUFICIENTE");
    for (const d of [0, -5, null]) {
      expect(codigoDe(await conDescuento(jefa, dev, d, [f])), String(d)).toBe("DESCUENTO_INVALIDO");
    }
    await sinCambios(p, dev, e0);

    const q = await entregado([{ precio: 250 }]);
    const defecto = idDeDevolucion(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: q.id,
        p_tipo: "defecto",
        p_origen: "whatsapp",
        p_avisado_en: await haceUnMinuto(),
        p_item_ids: null,
        p_nota: "Dice que llegó rota (prueba B4)",
      }),
    );
    const fd = await foto(defecto);
    expect(codigoDe(await conDescuento(jefa, defecto, 10, [fd]))).toBe("DEVOLUCION_NO_RECIBIBLE");
    expect((await devolucionDe(defecto)).estado).toBe("solicitada");
  });

  it("ya recibida SIN descuento: el descuento posterior no responde «ok» sin aplicarse (DEVOLUCION_NO_RECIBIBLE)", async () => {
    const p = await entregado();
    const dev = await solicitada(p);
    const f = await foto(dev);
    datos(await auxiliar.sb.rpc("marcar_devolucion_recibida", { p_devolucion_id: dev, p_nota: "Llegó (prueba B4)" }));
    const antes = await compensacionesDe(p.id);
    expect(antes).toHaveLength(1);

    expect(codigoDe(await conDescuento(jefa, dev, 10, [f]))).toBe("DEVOLUCION_NO_RECIBIBLE");

    expect((await devolucionDe(dev)).descuento_dano).toBeNull();
    expect(await compensacionesDe(p.id)).toEqual(antes);
    // Con descuento, OTRO monto tampoco pasa por «ya recibida».
    const q = await entregado();
    const dq = await solicitada(q);
    const fq = await foto(dq);
    datos(await conDescuento(jefa, dq, 20, [fq]));
    expect(codigoDe(await conDescuento(jefa, dq, 30, [fq]))).toBe("DEVOLUCION_NO_RECIBIBLE");
    expect((await devolucionDe(dq)).descuento_dano).toBe(20);
  });

  it("sin reingresar (por omisión): el stock no cambia y la bitácora deja +1 reposición y −1 merma; con reingresar, sube 1", async () => {
    const p = await entregado();
    const dev = await solicitada(p);
    const e0 = await inventarioDe(p.varianteIds[0]);

    datos(await conDescuento(jefa, dev, 20, [await foto(dev)]));

    expect(await inventarioDe(p.varianteIds[0])).toEqual(e0);
    expect(await movimientosDe(p.varianteIds[0], p.id)).toEqual([
      { delta: 1, motivo: "ajuste", nota: "reposicion_cancelacion" },
      { delta: -1, motivo: "merma", nota: "devolucion_con_dano" },
    ]);

    const q = await entregado();
    const dq = await solicitada(q);
    const e1 = await inventarioDe(q.varianteIds[0]);

    datos(await conDescuento(jefa, dq, 20, [await foto(dq)], { reingresar: true }));

    expect(await inventarioDe(q.varianteIds[0])).toEqual({ ...e1, stock_actual: e1.stock_actual + 1 });
    expect(await movimientosDe(q.varianteIds[0], q.id)).toEqual([
      { delta: 1, motivo: "ajuste", nota: "reposicion_cancelacion" },
    ]);
    expect((await compensacionesDe(q.id))[0].monto_de_pago).toBe(230);
  });

  it("el tope se configura: al 10 %, $25.01 falla y $25 pasa", async () => {
    const [{ valor }] = await sql<{ valor: Record<string, unknown> }>(
      "select valor from public.configuracion where clave = 'devoluciones'",
    );
    expect(valor).toEqual({ descuento_dano_tope_pct: 20 });
    const poner = (v: unknown) =>
      sql("update public.configuracion set valor = $1::jsonb where clave = 'devoluciones'", [JSON.stringify(v)]);
    const p = await entregado();
    const dev = await solicitada(p);
    const f = await foto(dev);

    await poner({ ...valor, descuento_dano_tope_pct: 10 });
    try {
      expect(codigoDe(await conDescuento(jefa, dev, 25.01, [f]))).toBe("DESCUENTO_EXCEDE_TOPE");
      datos(await conDescuento(jefa, dev, 25, [f]));
    } finally {
      await poner(valor);
    }

    expect((await compensacionesDe(p.id))[0]).toMatchObject({ causa: "revocacion", monto_de_pago: 225 });
  });

  it("el tope va de 1 a 50 %: con 0 queda en 1 % y con un valor que no es número, en el 20 % de omisión", async () => {
    const [{ valor }] = await sql<{ valor: Record<string, unknown> }>(
      "select valor from public.configuracion where clave = 'devoluciones'",
    );
    const poner = (v: unknown) =>
      sql("update public.configuracion set valor = $1::jsonb where clave = 'devoluciones'", [JSON.stringify(v)]);
    const [p, q] = [await entregado(), await entregado()];
    const [dp, dq] = [await solicitada(p), await solicitada(q)];
    const [fp, fq] = [await foto(dp), await foto(dq)];

    try {
      await poner({ ...valor, descuento_dano_tope_pct: 0 });
      // 1 % de $250 = $2.50.
      expect(codigoDe(await conDescuento(jefa, dp, 2.51, [fp]))).toBe("DESCUENTO_EXCEDE_TOPE");
      datos(await conDescuento(jefa, dp, 2.5, [fp]));
      await poner({ ...valor, descuento_dano_tope_pct: "veinte" });
      // Sin error crudo de Postgres: el 20 % de omisión ($50).
      expect(codigoDe(await conDescuento(jefa, dq, 50.01, [fq]))).toBe("DESCUENTO_EXCEDE_TOPE");
      datos(await conDescuento(jefa, dq, 50, [fq]));
    } finally {
      await poner(valor);
    }
  });

  describe("lo retenido por el daño no se devuelve después (I7)", () => {
    const retenidoDe = async (id: string) =>
      (
        await sql<{ pago: number; saldo: number }>(
          `select descuento_retenido_pago::float8 as pago, descuento_retenido_saldo::float8 as saldo
             from public.devoluciones where id = $1`,
          [id],
        )
      )[0];

    it("parcial con descuento de $50 y luego la devolución del resto: la segunda compensa sin esos $50", async () => {
      const p = await entregado();
      const { total } = await pedidoDe(p.id);
      const d1 = await solicitada(p);
      datos(await conDescuento(jefa, d1, 50, [await foto(d1)]));
      expect(await retenidoDe(d1)).toEqual({ pago: 50, saldo: 0 });
      const [b1] = await sql<{ kp: string; bp: string }>("select kp, bp from public._bolsa($1)", [p.id]);
      // Kp: la compensación (200) más lo retenido (50).
      expect([Number(b1.kp), Number(b1.bp)]).toEqual([250, total - 250]);
      // El trigger del tope tampoco deja devolver lo retenido por otro camino.
      await expect(
        sql(
          `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago)
           values ($1, 'defecto', array['reembolso'], $2)`,
          [p.id, total - 200],
        ),
      ).rejects.toThrow(/BOLSA_EXCEDIDA/);

      const d2 = await solicitada(p, null);
      const r = datos<{ ok: boolean; total: boolean }>(
        await jefa.sb.rpc("marcar_devolucion_recibida", { p_devolucion_id: d2, p_nota: "El resto (prueba B4)" }),
      );

      expect(r).toMatchObject({ ok: true, total: true });
      const comps = await compensacionesDe(p.id);
      expect(comps.map((c) => c.monto_de_pago)).toEqual([200, total - 250]);
      expect(comps.reduce((s, c) => s + c.monto_de_pago, 0), "se devolvió todo menos el descuento").toBe(total - 50);
      const [b2] = await sql<{ bp: string; bs: string }>("select bp, bs from public._bolsa($1)", [p.id]);
      expect([Number(b2.bp), Number(b2.bs)]).toEqual([0, 0]);
      expect(await i7Rotos()).toEqual([]);
    });

    it("pedido mixto: el descuento salió del saldo y luego cancela todo: el saldo vuelve sin lo retenido", async () => {
      const u = await crearUsuario();
      await darSaldo(u.clienteId!, 450);
      const p = await pedir([{ precio: 300 }, { precio: 400, preventa: true }], { clienta: u, usarSaldo: true });
      await pagar(jefa, p.pagoId);
      // Lo de existencia ya salió y la preventa sigue esperando (v_espera, como T21); la compra fue antes (B7-ter T1, D-a).
      await sql(
        `update public.pedidos set estado = 'enviado', existencia_enviada_en = now(), guia_existencia = 'GUIA-B4',
                guia_tracking = 'GUIA-B4', creado_en = now() - interval '30 days' where id = $1`,
        [p.id],
      );
      const dev = idDeDevolucion(
        await jefa.sb.rpc("registrar_devolucion_panel", {
          p_pedido_id: p.id,
          p_tipo: "revocacion",
          p_origen: "whatsapp",
          p_avisado_en: await haceUnMinuto(),
          p_item_ids: [p.itemIds[0]],
          p_nota: "Devuelve lo de existencia (prueba B4)",
        }),
      );
      await sql("update public.pedidos set estado = 'preventa_anticipo', guia_tracking = null where id = $1", [p.id]);
      const [b0] = await sql<{ r: string; s: string }>("select r, s from public._bolsa($1)", [p.id]);
      const [r0, s0] = [Number(b0.r), Number(b0.s)];
      // La pieza de $300 vale más que lo pagado en dinero: una parte sale del saldo.
      expect(r0, "la prueba necesita que el dinero no alcance para la pieza").toBeLessThan(300);
      const delSaldo = 300 - r0;

      datos(await conDescuento(jefa, dev, delSaldo, [await foto(dev)]));

      expect(await retenidoDe(dev)).toEqual({ pago: 0, saldo: delSaldo });
      expect((await compensacionesDe(p.id)).map((c) => [c.monto_de_pago, c.monto_de_saldo])).toEqual([[r0, 0]]);

      const { codigo } = await codigoCancelacion(p);
      datos(
        await DB.rpc("cancelar_por_clienta", {
          p_numero: p.numero,
          p_token: p.token,
          p_auth_uid: null,
          p_codigo: codigo,
          p_item_ids: null,
        }),
      );

      expect((await pedidoDe(p.id)).estado).toBe("cancelado");
      const [{ t }] = await sql<{ t: string }>(
        `select coalesce(sum(coalesce(monto_original, monto)), 0) as t
           from public.saldos_a_favor where pedido_origen_id = $1 and origen = 'otro'`,
        [p.id],
      );
      expect(Number(t), "el saldo vuelve sin lo retenido por el daño").toBe(s0 - delSaldo);
      expect(await i7Rotos()).toEqual([]);
    });
  });

  describe("D5: el descuento sale primero de la parte pagada con saldo", () => {
    it("pedido de $500 con $100 de saldo, devolución total y descuento de $100: solo el dinero, pedido cancelado", async () => {
      const u = await crearUsuario();
      await darSaldo(u.clienteId!, 100);
      const p = await entregado([{ precio: 500 }], { clienta: u, usarSaldo: true });
      const { total } = await pedidoDe(p.id);
      const dev = await solicitada(p, null, u);
      const e0 = await inventarioDe(p.varianteIds[0]);

      const r = datos<{ ok: boolean; total: boolean }>(await conDescuento(jefa, dev, 100, [await foto(dev)]));

      expect(r).toMatchObject({ ok: true, total: true });
      const comps = await compensacionesDe(p.id);
      expect(comps).toHaveLength(1);
      // Lo que pagó en dinero (total − 100 de saldo, con el envío de ida); el saldo cubre el descuento.
      expect(comps[0]).toMatchObject({ causa: "revocacion", monto_de_saldo: 0, monto_de_pago: total - 100 });
      expect((await pedidoDe(p.id)).estado).toBe("cancelado");
      expect(await inventarioDe(p.varianteIds[0])).toEqual(e0);
      expect(await i7Rotos()).toEqual([]);
    });

    it("si el saldo no alcanza, el resto del descuento sale del dinero", async () => {
      const u = await crearUsuario();
      await darSaldo(u.clienteId!, 30);
      const p = await entregado([{ precio: 500 }], { clienta: u, usarSaldo: true });
      const { total } = await pedidoDe(p.id);
      const dev = await solicitada(p, null, u);

      datos(await conDescuento(jefa, dev, 80, [await foto(dev)]));

      // 30 del saldo y 50 del dinero.
      expect((await compensacionesDe(p.id))[0]).toMatchObject({
        causa: "revocacion",
        monto_de_saldo: 0,
        monto_de_pago: total - 30 - 50,
      });
      expect(await i7Rotos()).toEqual([]);
    });
  });

  // B4 T5 (C/H3): el panel anuncia «Compensación por $…» con lo que responde la RPC, y
  // «Mi pedido» (_mi_pedido_cancelacion, 0048 §4.9) muestra el descuento y su motivo.
  it("responde el monto de la compensación y «Mi pedido» lee el descuento y su motivo", async () => {
    const p = await entregado();
    const dev = await solicitada(p);
    const leerMiPedido = async () =>
      (await sql<{ c: { devolucion: Record<string, unknown> } }>("select public._mi_pedido_cancelacion($1) as c", [p.id]))[0]
        .c.devolucion;
    // Solicitada: todavía sin descuento.
    expect(await leerMiPedido()).toMatchObject({ id: dev, estado: "solicitada", descuento_dano: null, descuento_motivo: null });

    const r = datos<{ compensacion_id: string; monto_compensacion: number }>(
      await conDescuento(jefa, dev, 50, [await foto(dev)]),
    );
    const [c] = await sql<{ monto_base: number }>(
      "select monto_base::float8 as monto_base from public.compensaciones where id = $1",
      [r.compensacion_id],
    );
    expect(c.monto_base).toBe(200);
    expect(r.monto_compensacion).toBe(200);
    expect(await leerMiPedido()).toMatchObject({
      id: dev,
      estado: "compensada",
      descuento_dano: 50,
      descuento_motivo: MOTIVO,
    });
    // B4 T6: repetida (dos pestañas o un reenvío), «ya recibida» también dice cuánto queda por devolver.
    expect(datos(await conDescuento(jefa, dev, 50, [await foto(dev)]))).toMatchObject({
      ya_recibida: true,
      monto_compensacion: 200,
    });
  });

  // B4 T6 (revisión de T4 y T5): manda lo que DE VERDAD se retuvo. Con la bolsa corta (otra
  // compensación viva ya comprometió casi todo), el correo y «Mi pedido» no dicen más de lo
  // retenido, y rechazar después no devuelve lo retenido a la bolsa (T&C 8.5: recibirla es aceptarla).
  describe("con la bolsa corta: lo retenido de verdad (revisión de T4 y T5)", () => {
    /** 2 × $250 entregado; otra compensación viva deja solo `queda` por devolver. */
    async function conBolsa(queda: number): Promise<PedidoPrueba> {
      const p = await entregado();
      const { total } = await pedidoDe(p.id);
      await sql(
        `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago)
         values ($1, 'defecto', array['reembolso'], $2)`,
        [p.id, total - queda],
      );
      return p;
    }
    const avisoRecibida = async (pedidoId: string) =>
      (
        await sql<{ datos: Record<string, unknown> }>(
          "select datos from public.avisos where pedido_id = $1 and tipo = 'devolucion_recibida'",
          [pedidoId],
        )
      ).map((a) => a.datos);
    const miPedido = async (pedidoId: string) =>
      (await sql<{ c: { devolucion: Record<string, unknown> } }>("select public._mi_pedido_cancelacion($1) as c", [pedidoId]))[0]
        .c.devolucion;
    const retenido = async (id: string) =>
      (
        await sql<{ pago: number; saldo: number }>(
          `select descuento_retenido_pago::float8 as pago, descuento_retenido_saldo::float8 as saldo
             from public.devoluciones where id = $1`,
          [id],
        )
      )[0];

    it("descuento de $50 con $20 por devolver: retiene $20; correo y «Mi pedido» dicen $20; ya no se rechaza", async () => {
      const p = await conBolsa(20);
      const dev = await solicitada(p);
      const f = await foto(dev);

      const r = datos(await conDescuento(jefa, dev, 50, [f]));

      expect(r).toMatchObject({ ok: true, estado: "recibida", compensacion_id: null, monto_compensacion: 0 });
      expect(await retenido(dev)).toEqual({ pago: 20, saldo: 0 });
      expect(await avisoRecibida(p.id)).toEqual([
        { devolucion_id: dev, descuento_dano: 20, motivo_dano: MOTIVO, fotos: [f] },
      ]);
      expect(await miPedido(p.id)).toMatchObject({ estado: "recibida", descuento_dano: 20, descuento_motivo: MOTIVO });
      // Repetida: «ya recibida» con lo que queda por devolver (nada), no un monto vacío.
      expect(datos(await conDescuento(jefa, dev, 50, [f]))).toMatchObject({ ya_recibida: true, monto_compensacion: 0 });

      expect(
        codigoDe(
          await jefa.sb.rpc("rechazar_devolucion", { p_devolucion_id: dev, p_motivo: "incompleta", p_nota: "Tarde" }),
        ),
      ).toBe("DEVOLUCION_NO_RECIBIBLE");
      const [b] = await sql<{ bp: string }>("select bp from public._bolsa($1)", [p.id]);
      expect(Number(b.bp), "lo retenido sigue fuera de la bolsa").toBe(0);
      expect(await i7Rotos()).toEqual([]);
    });

    it("si no quedaba nada por devolver, no retiene nada: el correo y «Mi pedido» no hablan de descuento", async () => {
      const p = await conBolsa(0);
      const dev = await solicitada(p);
      const f = await foto(dev);

      expect(datos(await conDescuento(jefa, dev, 50, [f]))).toMatchObject({ estado: "recibida", monto_compensacion: 0 });

      expect(await retenido(dev)).toEqual({ pago: 0, saldo: 0 });
      expect(await avisoRecibida(p.id)).toEqual([{ devolucion_id: dev }]);
      expect(await miPedido(p.id)).toMatchObject({ estado: "recibida", descuento_dano: null, descuento_motivo: null });
    });
  });

  // B4 T6 (revisión de T5): el panel (leerTopeDescuento) y la BD leen el % igual.
  it("el % del tope se lee como en el panel: −5 es el 20 %, «30» y 30.00000 son el 30 %", async () => {
    const [{ valor }] = await sql<{ valor: Record<string, unknown> }>(
      "select valor from public.configuracion where clave = 'devoluciones'",
    );
    const ponerTexto = (json: string) =>
      sql("update public.configuracion set valor = $1::jsonb where clave = 'devoluciones'", [json]);
    const [p, q, w] = [await entregado(), await entregado(), await entregado()];
    const [dp, dq, dw] = [await solicitada(p), await solicitada(q), await solicitada(w)];
    const [fp, fq, fw] = [await foto(dp), await foto(dq), await foto(dw)];

    try {
      await ponerTexto('{"descuento_dano_tope_pct": -5}');
      expect(codigoDe(await conDescuento(jefa, dp, 50.01, [fp]))).toBe("DESCUENTO_EXCEDE_TOPE");
      datos(await conDescuento(jefa, dp, 50, [fp]));
      await ponerTexto('{"descuento_dano_tope_pct": "30"}');
      // 30 % de $250 = $75.
      expect(codigoDe(await conDescuento(jefa, dq, 75.01, [fq]))).toBe("DESCUENTO_EXCEDE_TOPE");
      datos(await conDescuento(jefa, dq, 75, [fq]));
      await ponerTexto('{"descuento_dano_tope_pct": 30.00000}');
      datos(await conDescuento(jefa, dw, 75, [fw]));
    } finally {
      await ponerTexto(JSON.stringify(valor));
    }
  });
});
