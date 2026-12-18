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

  /** Sube una foto del daño con el cliente de servicio a devoluciones/<dev>/<uuid>.jpg. */
  async function foto(devolucionId: string): Promise<string> {
    const ruta = `${devolucionId}/${randomUUID()}.jpg`;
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

    const casos: [string, string[] | null][] = [
      ["sin fotos (null)", null],
      ["sin fotos ([])", []],
      ["5 fotos", cinco],
      ["la ruta de otra devolución", [ajena]],
      ["una ruta que no existe", [`${dev}/${randomUUID()}.jpg`]],
      ["extensión .pdf", [`${dev}/${randomUUID()}.pdf`]],
      ["fuera de la carpeta", [`otra/${dev}/${randomUUID()}.jpg`]],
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

  it("motivo de menos de 10 o más de 300 caracteres → MOTIVO_INVALIDO", async () => {
    const p = await entregado();
    const dev = await solicitada(p);
    const f = await foto(dev);
    const e0 = await inventarioDe(p.varianteIds[0]);

    for (const motivo of ["Rayón", "   rayado    ", "x".repeat(301)]) {
      expect(codigoDe(await conDescuento(jefa, dev, 10, [f], { motivo })), motivo).toBe("MOTIVO_INVALIDO");
    }

    await sinCambios(p, dev, e0);
  });

  it("solo la administradora (ROL_INSUFICIENTE); descuento ≤ 0 → DELTA_INVALIDO; una reclamación por defecto → DEVOLUCION_NO_RECIBIBLE", async () => {
    const p = await entregado();
    const dev = await solicitada(p);
    const f = await foto(dev);
    const e0 = await inventarioDe(p.varianteIds[0]);

    expect(codigoDe(await conDescuento(auxiliar, dev, 10, [f]))).toBe("ROL_INSUFICIENTE");
    for (const d of [0, -5, null]) {
      expect(codigoDe(await conDescuento(jefa, dev, d, [f])), String(d)).toBe("DELTA_INVALIDO");
    }
    await sinCambios(p, dev, e0);

    const q = await entregado([{ precio: 250 }]);
    const defecto = datos<string>(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: q.id,
        p_tipo: "defecto",
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 60_000).toISOString(),
        p_item_ids: null,
        p_nota: "Dice que llegó rota (prueba B4)",
      }),
    );
    const fd = await foto(defecto);
    expect(codigoDe(await conDescuento(jefa, defecto, 10, [fd]))).toBe("DEVOLUCION_NO_RECIBIBLE");
    expect((await devolucionDe(defecto)).estado).toBe("solicitada");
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
});
