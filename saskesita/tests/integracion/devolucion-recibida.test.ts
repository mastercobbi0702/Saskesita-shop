/**
 * 3e · Devolución recibida (A.2, T20): reingreso, revocación de puntos y
 * compensación revocacion; y rechazo con motivo de lista cerrada.
 * Además: la devolución abierta contra la reversa de la pena (T21, H5), el envío
 * extra que sí se prestó (A.1.1) y los puntos tras una reversa (n.º 16, H4).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";
import { comoPostgres, comoUsuario, enTransaccion } from "../helpers/pedido-confiable";
import {
  codigoCancelacion,
  codigoDe,
  compensacionesDe,
  datos,
  idDeDevolucion,
  entregar,
  enviar,
  i7Rotos,
  pagar,
  pedidoDe,
  pedir,
  sql,
  tiposDeAviso,
  type PedidoPrueba,
  type Renglon,
} from "../helpers/compensaciones";
import {
  atrasar,
  confirmado,
  entregarAvisosSaldo,
  fechaCentro,
  fijarRegla,
  pagoSaldo,
  preventaVerificada,
  terminosConL2,
  vencerSaldo,
  vencerUno,
} from "../helpers/preventas";

const HAY_DB = credencialesPresentes();
const DB = admin();

describe.skipIf(!HAY_DB)("marcar_devolucion_recibida y rechazar_devolucion (0036 §E7)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;
  let l2: string;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
    l2 = await terminosConL2(true);
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

  async function solicitada(
    p: { id: string },
    o: { tipo?: string; ids?: string[] | null; avisado?: string } = {},
  ): Promise<string> {
    // El mensaje es de minutos atrás: la compra fue antes (B7-ter T1, D-a).
    await sql("update public.pedidos set creado_en = least(creado_en, now() - interval '30 days') where id = $1", [p.id]);
    return idDeDevolucion(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: o.tipo ?? "revocacion",
        p_origen: "whatsapp",
        p_avisado_en: o.avisado ?? hace(30),
        p_item_ids: o.ids ?? null,
        p_nota: "Quiere devolverlo (prueba 3e)",
      }),
    );
  }

  function recibir(quien: UsuarioPrueba, id: string, punto: string | null = null) {
    return quien.sb.rpc("marcar_devolucion_recibida", {
      p_devolucion_id: id,
      p_nota: "Llegó sin usar y en su caja",
      p_punto_entrega: punto,
    });
  }

  async function entregado(renglones: Renglon[] = [{ precio: 300, cantidad: 2 }], clienta?: UsuarioPrueba) {
    const p = await pedir(renglones, { clienta });
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id);
    return p;
  }

  it("completa: T20, reingreso, puntos revertidos y revocacion por el 100 % con envío", async () => {
    const u = await crearUsuario();
    const p = await entregado([{ precio: 300, cantidad: 2 }], u);
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 8, stock_reservado: 0 });
    const [antes] = await sql<{ neto: number }>(
      "select coalesce(sum(delta), 0)::int as neto from public.movimientos_puntos where pedido_id = $1",
      [p.id],
    );
    expect(antes.neto).toBeGreaterThan(0);
    const total = (await pedidoDe(p.id)).total;
    const id = await solicitada(p);

    const r = datos<{ ok: boolean; total: boolean; compensacion_id: string }>(await recibir(auxiliar, id));

    expect(r).toMatchObject({ ok: true, total: true });
    const ped = await pedidoDe(p.id);
    expect(ped).toMatchObject({ estado: "cancelado", cancelado_origen: "clienta", credito_devuelto: true });
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 10, stock_reservado: 0 });
    const [despues] = await sql<{ neto: number }>(
      "select coalesce(sum(delta), 0)::int as neto from public.movimientos_puntos where pedido_id = $1",
      [p.id],
    );
    expect(despues.neto).toBe(0);
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({
      id: r.compensacion_id,
      causa: "revocacion",
      monto_de_pago: total,
      devolucion_id: id,
      estado: "esperando_eleccion",
    });
    const [d] = await sql<{ estado: string; compensacion_id: string; recibida: boolean; enviado: boolean }>(
      `select estado, compensacion_id, recibida_en is not null as recibida, enviado_en is not null as enviado
         from public.devoluciones where id = $1`,
      [id],
    );
    expect(d).toEqual({ estado: "compensada", compensacion_id: r.compensacion_id, recibida: true, enviado: true });
    // En el libro del pedido con la nota de las cancelaciones: una cancelación posterior no la repone otra vez.
    const mov = await sql<{ pedido_id: string; nota: string; quien: boolean }>(
      `select pedido_id, nota, usuario_admin_id is not null as quien from public.movimientos_inventario
        where variante_id = $1 and delta = 2 and motivo = 'ajuste'`,
      [p.varianteIds[0]],
    );
    expect(mov).toEqual([{ pedido_id: p.id, nota: "reposicion_cancelacion", quien: true }]);
    expect(await tiposDeAviso(p.id)).toContain("devolucion_recibida");
    expect(await i7Rotos()).toEqual([]);
  });

  it("entregada en persona en un punto de Acapulco, sin guía", async () => {
    const p = await entregado();
    const id = await solicitada(p);
    datos(await recibir(jefa, id, "Zócalo de Acapulco"));
    const [d] = await sql<{ medio_regreso: string; punto_entrega: string; guia_regreso: string | null }>(
      "select medio_regreso, punto_entrega, guia_regreso from public.devoluciones where id = $1",
      [id],
    );
    expect(d).toEqual({ medio_regreso: "en_persona", punto_entrega: "Zócalo de Acapulco", guia_regreso: null });
  });

  it("punto que no es de los 4 → PUNTO_INVALIDO", async () => {
    const p = await entregado();
    const id = await solicitada(p);
    expect(codigoDe(await recibir(jefa, id, "Mi casa"))).toBe("PUNTO_INVALIDO");
  });

  it("parcial y después el resto: sin doble compensación (I7)", async () => {
    const p = await entregado([{ precio: 300 }, { precio: 500 }]);
    const total = (await pedidoDe(p.id)).total;

    const primera = await solicitada(p, { ids: [p.itemIds[0]] });
    const r1 = datos<{ total: boolean }>(await recibir(jefa, primera));
    expect(r1.total).toBe(false);
    expect((await pedidoDe(p.id)).estado).toBe("entregado");
    const [item] = await sql<{ cancelacion_causa: string }>(
      "select cancelacion_causa from public.pedido_items where id = $1",
      [p.itemIds[0]],
    );
    expect(item.cancelacion_causa).toBe("revocacion");
    expect((await compensacionesDe(p.id)).map((c) => c.monto_de_pago)).toEqual([300]);

    const segunda = await solicitada(p, { avisado: hace(5) });
    const r2 = datos<{ total: boolean }>(await recibir(jefa, segunda));
    expect(r2.total).toBe(true);
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect((await compensacionesDe(p.id)).map((c) => c.monto_de_pago)).toEqual([300, total - 300]);
    expect(await i7Rotos()).toEqual([]);
  });

  it("si los renglones de la solicitud ya no están activos, queda recibida sin cancelar el resto del pedido", async () => {
    const p = await entregado([{ precio: 300 }, { precio: 500 }]);
    const id = await solicitada(p, { ids: [p.itemIds[0]] });
    await sql("update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'revocacion' where id = $1", [
      p.itemIds[0],
    ]);
    const e0 = await inventarioDe(p.varianteIds[0]);

    expect(datos<{ ok: boolean; estado: string; total: boolean }>(await recibir(jefa, id))).toMatchObject({
      ok: true,
      estado: "recibida",
      total: false,
    });
    expect((await pedidoDe(p.id)).estado).toBe("entregado");
    expect(await inventarioDe(p.varianteIds[0])).toEqual(e0);
    expect(await compensacionesDe(p.id)).toEqual([]);
  });

  it("sin guía después de los 10 días hábiles la solicitud sigue viva y se recibe (COH-09, RL-11)", async () => {
    const p = await pedir([{ precio: 300 }]);
    await pagar(jefa, p.pagoId);
    await enviar(p.id);
    await entregar(p.id, new Date(Date.now() - 40 * 86_400_000).toISOString());
    const id = await solicitada(p, { avisado: new Date(Date.now() - 39 * 86_400_000).toISOString() });
    expect(datos<{ ok: boolean; total: boolean }>(await recibir(jefa, id))).toMatchObject({ ok: true, total: true });
  });

  it("marcarla dos veces no compensa dos veces", async () => {
    const p = await entregado();
    const id = await solicitada(p);
    datos(await recibir(jefa, id));
    expect(datos<{ ya_recibida: boolean }>(await recibir(jefa, id)).ya_recibida).toBe(true);
    expect(await compensacionesDe(p.id)).toHaveLength(1);
  });

  /** Los avisos «devolucion_rechazada» del pedido (nacen descartados con la tienda apagada; se encolan igual). */
  const avisosRechazo = (pedidoId: string) =>
    sql<{ datos: Record<string, unknown>; clave_idem: string; para: string }>(
      "select datos, clave_idem, para from public.avisos where pedido_id = $1 and tipo = 'devolucion_rechazada'",
      [pedidoId],
    );

  // B4 T6 (C/H3; T&C 8.4, D2): «pieza usada» ya no es rechazo total (va por descuento con fotos); el
  // rechazo encola el correo con el motivo, una sola vez.
  it("rechazo con motivo de lista cerrada y su correo; después ya no se puede recibir", async () => {
    const p = await entregado();
    const id = await solicitada(p);
    const rechazar = (quien: UsuarioPrueba, motivo: string) =>
      quien.sb.rpc("rechazar_devolucion", { p_devolucion_id: id, p_motivo: motivo, p_nota: "Faltó la caja" });

    expect(codigoDe(await rechazar(auxiliar, "incompleta"))).toBe("ROL_INSUFICIENTE");
    expect(codigoDe(await rechazar(jefa, "no_me_gusto"))).toBe("MOTIVO_INVALIDO");
    expect(codigoDe(await rechazar(jefa, "pieza_usada"))).toBe("MOTIVO_INVALIDO");
    // «No procede» es de las reclamaciones, no de una revocación.
    expect(codigoDe(await rechazar(jefa, "no_procede"))).toBe("MOTIVO_INVALIDO");
    expect(await avisosRechazo(p.id)).toEqual([]);

    datos(await rechazar(jefa, "incompleta"));
    expect(await avisosRechazo(p.id)).toEqual([
      { datos: { devolucion_id: id, motivo: "incompleta" }, clave_idem: `devolucion_rechazada:${id}`, para: "clienta" },
    ]);
    const [d] = await sql<{ estado: string; motivo_rechazo: string }>(
      "select estado, motivo_rechazo from public.devoluciones where id = $1",
      [id],
    );
    expect(d).toEqual({ estado: "rechazada", motivo_rechazo: "incompleta" });

    expect(datos<{ ya_rechazada: boolean }>(await rechazar(jefa, "sin_empaque")).ya_rechazada).toBe(true);
    expect(await avisosRechazo(p.id)).toHaveLength(1);
    expect(codigoDe(await recibir(jefa, id))).toBe("DEVOLUCION_NO_RECIBIBLE");
    expect((await pedidoDe(p.id)).estado).toBe("entregado");
  });

  it("sin_empaque también rechaza una revocación", async () => {
    const p = await entregado();
    const id = await solicitada(p);
    datos(await jefa.sb.rpc("rechazar_devolucion", { p_devolucion_id: id, p_motivo: "sin_empaque", p_nota: "Sin su caja" }));
    expect((await avisosRechazo(p.id)).map((a) => a.datos)).toEqual([{ devolucion_id: id, motivo: "sin_empaque" }]);
  });

  it("una reclamación solo «no procede», con una explicación de 10 a 300 caracteres que viaja en el correo", async () => {
    const p = await entregado();
    const id = await solicitada(p, { tipo: "defecto" });
    const rechazar = (motivo: string, nota: string | null) =>
      jefa.sb.rpc("rechazar_devolucion", { p_devolucion_id: id, p_motivo: motivo, p_nota: nota as string });

    expect(codigoDe(await rechazar("incompleta", "Faltó la caja de la figura"))).toBe("MOTIVO_INVALIDO");
    expect(codigoDe(await rechazar("sin_empaque", "Faltó la caja de la figura"))).toBe("MOTIVO_INVALIDO");
    for (const corta of [null, "", "  corta   ", "x".repeat(301)]) {
      expect(codigoDe(await rechazar("no_procede", corta)), String(corta)).toBe("EXPLICACION_INVALIDA");
    }
    expect(await avisosRechazo(p.id)).toEqual([]);

    // Recibida (la tienda ya revisó la pieza), la reclamación todavía se puede rechazar.
    datos(await recibir(jefa, id));
    datos(await rechazar("no_procede", "  El rayón no viene de fábrica.  "));
    expect(await avisosRechazo(p.id)).toEqual([
      {
        datos: { devolucion_id: id, motivo: "no_procede", explicacion: "El rayón no viene de fábrica." },
        clave_idem: `devolucion_rechazada:${id}`,
        para: "clienta",
      },
    ]);
    const [d] = await sql<{ estado: string; motivo_rechazo: string }>(
      "select estado, motivo_rechazo from public.devoluciones where id = $1",
      [id],
    );
    expect(d).toEqual({ estado: "rechazada", motivo_rechazo: "no_procede" });
  });

  // B4 T6: los bordes válidos de la explicación (10 y 300 caracteres; los espacios alrededor se
  // recortan antes de medir) y el de 9, que ya no alcanza.
  it("la explicación de «no procede» acepta 10 y 300 caracteres, también 300 con espacios alrededor", async () => {
    const casos: [string, string][] = [
      ["x".repeat(10), "x".repeat(10)],
      ["y".repeat(300), "y".repeat(300)],
      [`   ${"z".repeat(300)}  `, "z".repeat(300)],
    ];
    for (const [nota, explicacion] of casos) {
      const p = await entregado();
      const id = await solicitada(p, { tipo: "defecto" });
      const rechazar = (n: string) =>
        jefa.sb.rpc("rechazar_devolucion", { p_devolucion_id: id, p_motivo: "no_procede", p_nota: n });
      expect(codigoDe(await rechazar("x".repeat(9)))).toBe("EXPLICACION_INVALIDA");
      datos(await rechazar(nota));
      expect((await avisosRechazo(p.id)).map((a) => a.datos), `${nota.length}`).toEqual([
        { devolucion_id: id, motivo: "no_procede", explicacion },
      ]);
    }
  });

  // B4 T6 (T&C 8.5 «Al recibirlas, las revisamos y te devolvemos lo que pagaste por ellas»): recibir
  // una revocación es aceptarla (reingresa, cancela piezas y compensa); el rechazo va en su lugar.
  it("una revocación ya recibida no se rechaza después", async () => {
    const p = await entregado();
    const id = await solicitada(p);
    datos(await recibir(jefa, id));
    expect(
      codigoDe(await jefa.sb.rpc("rechazar_devolucion", { p_devolucion_id: id, p_motivo: "incompleta", p_nota: "Tarde" })),
    ).toBe("DEVOLUCION_NO_RECIBIBLE");
    expect(await avisosRechazo(p.id)).toEqual([]);
  });

  it("contra entrega pagada en efectivo: la revocación ofrece efectivo", async () => {
    const p = await pedir([{ precio: 300 }], { metodo: "contra_entrega" });
    datos(await jefa.sb.rpc("entregar_contra_entrega", { p_pedido_id: p.id }));
    expect((await pedidoDe(p.id)).estado).toBe("entregado");
    const id = await solicitada(p);
    datos(await recibir(jefa, id));
    const [c] = await compensacionesDe(p.id);
    expect(c.opciones).toEqual(["efectivo", "reembolso", "credito"]);
  });

  it("una reclamación por defecto solo queda recibida: sin reingreso ni compensación", async () => {
    const p = await entregado();
    const id = await solicitada(p, { tipo: "defecto" });
    datos(await recibir(jefa, id));
    const [d] = await sql<{ estado: string }>("select estado from public.devoluciones where id = $1", [id]);
    expect(d.estado).toBe("recibida");
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 8, stock_reservado: 0 });
    expect(await compensacionesDe(p.id)).toEqual([]);
  });

  describe("A.1.1 (L1): el envío extra que sí se prestó no se devuelve en la revocación", () => {
    /** Camino real de 3d: atrasada, pide el envío aparte, lo paga, sale lo de existencia y la clienta cancela la preventa. */
    async function soloExistenciaEnviada(): Promise<PedidoPrueba> {
      const u = await crearUsuario();
      // Existencia 300 + preventa 1000 al 50 % + envío 200 = 1000 pagados (anticipo 500), más 200 del envío extra.
      const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
      await pagar(jefa, p.pagoId);
      await atrasar([p.itemIds[1]], 1);
      const cargo = datos<{ pago_id: string }>(
        await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
      );
      await pagar(jefa, cargo.pago_id);
      datos(
        await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-3E" }),
      );
      datos(
        await DB.rpc("cancelar_por_clienta", {
          p_numero: p.numero,
          p_token: null,
          p_auth_uid: u.userId,
          p_codigo: null,
          p_item_ids: [p.itemIds[1]],
        }),
      );
      expect((await pedidoDe(p.id)).estado).toBe("enviado");
      return p;
    }
    const montos = async (p: PedidoPrueba) =>
      (await compensacionesDe(p.id)).map((c) => `${c.causa}:${c.monto_de_pago}`).sort();
    const bolsa = async (p: PedidoPrueba) =>
      (await sql<{ kp: string; bp: string }>("select kp::text, bp::text from public._bolsa($1)", [p.id]))[0];

    it("devolver lo de existencia después de cancelar la preventa compensa la pieza y no el envío extra", async () => {
      const p = await soloExistenciaEnviada();
      const id = await solicitada(p);

      const r = datos<{ ok: boolean; total: boolean }>(await recibir(auxiliar, id));

      expect(r).toMatchObject({ ok: true, total: true });
      expect((await pedidoDe(p.id)).estado).toBe("cancelado");
      // Preventa 500, envío original 200 (no se prestó) y la pieza 300; el envío extra de 200 se queda.
      expect(await montos(p)).toEqual(["envio_no_prestado:200", "revocacion:300", "revocacion:500"]);
      const b = await bolsa(p);
      expect(Number(b.kp)).toBe(1000);
      expect(Number(b.bp), "solo queda el envío extra que sí se prestó").toBe(200);
      expect(await i7Rotos()).toEqual([]);
    });

    /**
     * Bandera del abogado: la revocación descuenta el envío de ida. Es global: la bandera, la
     * recepción y lo que se revisa viven en una transacción que se deshace. Corrida de cierre de
     * B7-bis: confirmada, también descontaba el envío a las revocaciones de otros archivos que
     * corrían a la vez (devolucion-descuento recibió $250 en vez de $450). Devuelve las
     * compensaciones del pedido en el orden en que nacieron.
     */
    async function recibirConBandera(quien: UsuarioPrueba, id: string, pedidoId: string) {
      return enTransaccion(async (t) => {
        await t.query(
          `update public.configuracion set valor = jsonb_set(valor, '{revocacion_descuenta_envio}', 'true')
            where clave = 'banderas_legales'`,
        );
        await comoUsuario(t, quien.userId);
        await t.query("select public.marcar_devolucion_recibida($1, $2, null)", [id, "Llegó sin usar y en su caja"]);
        await comoPostgres(t);
        const { rows } = await t.query<{ causa: string; monto_de_pago: number }>(
          `select causa, monto_de_pago::float8 as monto_de_pago from public.compensaciones
            where pedido_id = $1 order by creado_en, id`,
          [pedidoId],
        );
        return rows;
      });
    }

    it("con la bandera del abogado, la T20 descuenta el envío de ida", async () => {
      const p = await entregado([{ precio: 300 }]);
      const { total, envio_costo } = await pedidoDe(p.id);
      expect(envio_costo).toBeGreaterThan(0);
      const id = await solicitada(p);

      const comps = await recibirConBandera(jefa, id, p.id);

      expect(comps[0].monto_de_pago).toBe(total - envio_costo);
    });

    it("con la bandera, el envío original que ya se compensó como envio_no_prestado no se descuenta dos veces", async () => {
      const p = await soloExistenciaEnviada();
      const id = await solicitada(p);

      const comps = await recibirConBandera(auxiliar, id, p.id);

      expect(
        comps.map((c) => `${c.causa}:${c.monto_de_pago}`).sort(),
        "la pieza completa: el envío de ida ya salió en envio_no_prestado",
      ).toEqual([
        "envio_no_prestado:200",
        "revocacion:300",
        "revocacion:500",
      ]);
    });
  });

  describe("T21 (H5): la reversa de la pena deja el pedido esperando la preventa con una devolución abierta", () => {
    /** Estado como lo deja _revertir_pena_preventa (§D, n.º 20) con la devolución pedida antes. */
    async function revertida(): Promise<{ p: PedidoPrueba; id: string }> {
      const p = await pedir([{ precio: 300 }, { precio: 400, preventa: true }]);
      await pagar(jefa, p.pagoId);
      await sql(
        "update public.pedidos set estado = 'enviado', existencia_enviada_en = now(), guia_existencia = 'GUIA-3E', guia_tracking = 'GUIA-3E' where id = $1",
        [p.id],
      );
      const id = await solicitada(p); // sin renglones: «todo lo que quedó activo»
      await sql(
        "update public.pedidos set estado = 'preventa_anticipo', guia_tracking = null, entregado_en = null where id = $1",
        [p.id],
      );
      return { p, id };
    }

    it("sigue siendo recibible: compensa solo la pieza de existencia, sin T20 y sin tocar la preventa", async () => {
      const { p, id } = await revertida();
      const [e0, e1] = [await inventarioDe(p.varianteIds[0]), await inventarioDe(p.varianteIds[1])];

      const r = datos<{ ok: boolean; estado: string; total: boolean; compensacion_id: string }>(
        await recibir(auxiliar, id),
      );

      expect(r).toMatchObject({ ok: true, estado: "compensada", total: false });
      expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
      expect(await inventarioDe(p.varianteIds[0])).toEqual({ ...e0, stock_actual: e0.stock_actual + 1 });
      expect(await inventarioDe(p.varianteIds[1]), "la preventa no llegó: no se reingresa").toEqual(e1);
      const filas = await sql<{ id: string; cancelacion_causa: string | null }>(
        "select id, cancelacion_causa from public.pedido_items where pedido_id = $1",
        [p.id],
      );
      expect(filas.find((f) => f.id === p.itemIds[0])?.cancelacion_causa).toBe("revocacion");
      expect(filas.find((f) => f.id === p.itemIds[1])?.cancelacion_causa).toBeNull();
      const comps = await compensacionesDe(p.id);
      expect(comps).toHaveLength(1);
      expect(comps[0]).toMatchObject({
        id: r.compensacion_id,
        causa: "revocacion",
        monto_de_pago: 300,
        devolucion_id: id,
        pedido_item_ids: [p.itemIds[0]],
      });
      expect(await i7Rotos()).toEqual([]);
    });

    it("recibida la devolución, cancelar después el total no vuelve a reponer la pieza que ya reingresó", async () => {
      const { p, id } = await revertida();
      datos(await recibir(auxiliar, id));
      const e0 = await inventarioDe(p.varianteIds[0]);
      const { codigo } = await codigoCancelacion(p);

      const r = datos<{ ok: boolean; total: boolean }>(
        await DB.rpc("cancelar_por_clienta", {
          p_numero: p.numero,
          p_token: p.token,
          p_auth_uid: null,
          p_codigo: codigo,
          p_item_ids: null,
        }),
      );

      expect(r).toMatchObject({ ok: true, total: true });
      expect((await pedidoDe(p.id)).estado).toBe("cancelado");
      expect((await inventarioDe(p.varianteIds[0])).stock_actual, "sin pieza fantasma").toBe(e0.stock_actual);
      expect(await i7Rotos()).toEqual([]);
    });

    it("una devolución que solo nombra la preventa no reingresa ni compensa nada", async () => {
      const p = await pedir([{ precio: 300 }, { precio: 400, preventa: true }]);
      await pagar(jefa, p.pagoId);
      await sql(
        "update public.pedidos set estado = 'enviado', existencia_enviada_en = now(), guia_existencia = 'GUIA-3E', guia_tracking = 'GUIA-3E' where id = $1",
        [p.id],
      );
      const id = await solicitada(p, { ids: [p.itemIds[1]] });
      await sql(
        "update public.pedidos set estado = 'preventa_anticipo', guia_tracking = null, entregado_en = null where id = $1",
        [p.id],
      );
      const e1 = await inventarioDe(p.varianteIds[1]);

      expect(datos<{ ok: boolean; estado: string; total: boolean }>(await recibir(jefa, id))).toMatchObject({
        ok: true,
        estado: "recibida",
        total: false,
      });
      expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
      expect(await inventarioDe(p.varianteIds[1])).toEqual(e1);
      expect(await compensacionesDe(p.id)).toEqual([]);
    });

    it("también se puede rechazar", async () => {
      const { p, id } = await revertida();
      datos(await jefa.sb.rpc("rechazar_devolucion", { p_devolucion_id: id, p_motivo: "incompleta", p_nota: "Faltó la caja" }));
      const [d] = await sql<{ estado: string }>("select estado from public.devoluciones where id = $1", [id]);
      expect(d.estado).toBe("rechazada");
      expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
    });

    it("con la reversa real de 3d (el comprobante a tiempo deja el pedido por_validar), la devolución se recibe y se compensa", async () => {
      const p = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);
      await atrasar([p.itemIds[1]], 1);
      const cargo = datos<{ pago_id: string }>(
        await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
      );
      await pagar(jefa, cargo.pago_id);
      datos(
        await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-3E" }),
      );
      // Llega la preventa y su saldo vence con la pena: el pedido pasa a enviado con la guía de lo de existencia.
      datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
      const pago = (await pagoSaldo(p.id))!.id as string;
      expect(
        await confirmado(async (c) => {
          await vencerSaldo(pago, 4, c);
          await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 }, c);
          await entregarAvisosSaldo(p.id, pago, undefined, c);
          return vencerUno(p.id, pago, c);
        }),
      ).toBe("vencido");
      expect((await pedidoDe(p.id)).estado).toBe("enviado");
      const id = await solicitada(p);

      // La transferencia fue a tiempo: se revierte la pena y el comprobante entra (por_validar).
      const rv = datos<{ pena: { revertida: boolean } }>(
        await jefa.sb.rpc("adjuntar_comprobante_panel", {
          p_pago_id: pago,
          p_ruta: null,
          p_nota: "Lo vi en mi banco: transferencia a tiempo",
          p_sha256: null,
          p_fecha_transferencia: fechaCentro(-2),
        }),
      );
      expect(rv.pena).toMatchObject({ revertida: true });
      expect((await pedidoDe(p.id)).estado).toBe("por_validar");
      const e1 = await inventarioDe(p.varianteIds[1]);

      const r = datos<{ ok: boolean; estado: string; total: boolean }>(await recibir(auxiliar, id));

      expect(r).toMatchObject({ ok: true, estado: "compensada", total: false });
      expect((await pedidoDe(p.id)).estado).toBe("por_validar");
      expect(await inventarioDe(p.varianteIds[1])).toEqual(e1);
      const comps = (await compensacionesDe(p.id)).filter((c) => !["cancelada", "sin_efecto"].includes(c.estado));
      expect(comps.map((c) => `${c.causa}:${c.monto_de_pago}`)).toEqual(["revocacion:300"]);
      expect(comps[0].devolucion_id).toBe(id);
      expect(await i7Rotos()).toEqual([]);
    });
  });

  describe("n.º 16 (H4): los puntos de la preventa después de una reversa de pena", () => {
    const neto = async (pedidoId: string) =>
      (
        await sql<{ n: number }>(
          "select coalesce(sum(delta), 0)::int as n from public.movimientos_puntos where pedido_id = $1",
          [pedidoId],
        )
      )[0].n;
    const estado = (pedidoId: string, e: string) =>
      sql("update public.pedidos set estado = $2 where id = $1", [pedidoId, e]);

    it("la reversa reactiva la preventa y al volver a pagado se otorga solo la diferencia; ni enviar ni preparar suman; cancelar revierte todo", async () => {
      const u = await crearUsuario();
      const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
      await pagar(jefa, p.pagoId);
      expect(await neto(p.id)).toBe(0);

      // Vencimiento con pena: la preventa queda no_liquidado y el pedido pagado (se otorgan los de lo de existencia).
      await sql(
        "update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'no_liquidado', saldo_monto = 0 where id = $1",
        [p.itemIds[1]],
      );
      await estado(p.id, "pagado");
      expect(await neto(p.id)).toBe(3);
      await estado(p.id, "enviado");
      expect(await neto(p.id), "enviar no suma").toBe(3);

      // Reversa de la pena (§D): renglón reactivado y el pedido espera la preventa; se liquida y vuelve a pagado.
      await sql(
        "update public.pedido_items set cancelado_en = null, cancelacion_causa = null, saldo_monto = 500 where id = $1",
        [p.itemIds[1]],
      );
      await estado(p.id, "preventa_anticipo");
      await estado(p.id, "pagado");
      expect(await neto(p.id), "3 de lo de existencia + 10 de la preventa").toBe(13);
      await estado(p.id, "en_preparacion");
      await estado(p.id, "enviado");
      expect(await neto(p.id), "preparar y enviar no duplican").toBe(13);

      await estado(p.id, "cancelado");
      expect(await neto(p.id)).toBe(0);
      const [{ puntos }] = await sql<{ puntos: number }>(
        "select puntos from public.cuenta_puntos where cliente_id = $1",
        [(await pedidoDe(p.id)).cliente_id],
      );
      expect(puntos).toBe(0);
    });
  });
});
