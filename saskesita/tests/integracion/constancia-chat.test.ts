/**
 * Parte 6 (0054) · El mensaje como constancia (diseño 17).
 * - T1: qué mensaje sirve (_mensajes_constancia, la regla única), _constancia_chat (formato «chat:<id>») y la
 *   lista del panel (mensajes_para_constancia_panel).
 * - T2 (describe de abajo): las cinco funciones de dinero con un mensaje, con los medios de hoy y sus permisos.
 * Siembra como postgres (tests/helpers/chat.ts) y llama como la dueña o la auxiliar. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sembrarConversacion, sembrarFoto, sembrarMensaje } from "../helpers/chat";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import {
  CAUSA_PRUEBA,
  codigoDe,
  compensacionesDe,
  datos,
  entregar,
  hoyCentro,
  pagar,
  pedidoDe,
  pedir,
  sql,
  type PedidoPrueba,
} from "../helpers/compensaciones";
import { CLABE_PRUEBA } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { crearPedidoMercadoPago, idsDe } from "../helpers/pedido-y-pago";
import { atrasar, pagoSaldo, preventaVerificada, vencerSaldo } from "../helpers/preventas";
import { terminosConL2 } from "../helpers/preventas-bd";
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

/** La compra fue hace 30 días (como `enviar` y `entregar`): un mensaje sembrado ahora es de después. */
async function deHaceUnMes(p: PedidoPrueba): Promise<Date> {
  const [f] = await sql<{ creado_en: Date }>(
    "update public.pedidos set creado_en = now() - interval '30 days' where id = $1 returning creado_en",
    [p.id],
  );
  return f.creado_en;
}

/** `_constancia_chat` como postgres: el id (bigint llega como texto) y la hora, o nulos. */
async function constancia(pedidoId: string, origen: string): Promise<{ id: number | null; en: Date | null }> {
  const [f] = await sql<{ mensaje_id: string | null; creado_en: Date | null }>(
    "select mensaje_id, creado_en from public._constancia_chat($1, $2)",
    [pedidoId, origen],
  );
  return { id: f.mensaje_id === null ? null : Number(f.mensaje_id), en: f.creado_en };
}

/** Los ids que da la regla única para ese pedido, del más viejo al más nuevo. */
async function sirven(pedidoId: string): Promise<number[]> {
  const filas = await sql<{ id: string }>("select id from public._mensajes_constancia($1) order by id", [pedidoId]);
  return filas.map((f) => Number(f.id));
}

describe.skipIf(!HAY_DB)("0054 · qué mensaje sirve de constancia (diseño 17.3 y 17.5 §1 a §3)", () => {
  let auxiliar: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    auxiliar = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Un pedido de cuenta de hace un mes y la conversación de esa cuenta. */
  async function deCuenta(): Promise<{ clienta: UsuarioPrueba; p: PedidoPrueba; compra: Date; conv: string }> {
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 500 }], { clienta });
    const compra = await deHaceUnMes(p);
    const conv = await sembrarConversacion({ clienteId: clienta.clienteId! });
    return { clienta, p, compra, conv };
  }

  it("de la cuenta: sirven los de la clienta sueltos o marcados con este pedido; no los de otro pedido ni los de la tienda", async () => {
    const { clienta, p, conv } = await deCuenta();
    const otro = await pedir([{ precio: 300 }], { clienta });
    const suelto = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Quiero cancelar" });
    const deEste = await sembrarMensaje({ conversacionId: conv, autor: "clienta", pedidoId: p.id });
    const deOtro = await sembrarMensaje({ conversacionId: conv, autor: "clienta", pedidoId: otro.id });
    const deTienda = await sembrarMensaje({ conversacionId: conv, autor: "tienda", texto: "Claro, te ayudamos" });

    expect(await sirven(p.id)).toEqual([suelto, deEste]);
    expect(await constancia(p.id, `chat:${suelto}`)).toMatchObject({ id: suelto });
    // Diseño 17.8: uno de la tienda o uno marcado con otro pedido no sirven, tampoco por su número.
    expect(await constancia(p.id, `chat:${deOtro}`)).toEqual({ id: null, en: null });
    expect(await constancia(p.id, `chat:${deTienda}`)).toEqual({ id: null, en: null });
  });

  it("desde el minuto de la compra: uno del mismo minuto sirve; uno de un instante antes, no", async () => {
    const { p, compra, conv } = await deCuenta();
    const minuto = new Date(Math.floor(compra.getTime() / 60_000) * 60_000);
    const antes = await sembrarMensaje({
      conversacionId: conv,
      autor: "clienta",
      creadoEn: new Date(minuto.getTime() - 1),
    });
    const justo = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: minuto });

    expect(await sirven(p.id)).toEqual([justo]);
    expect(await constancia(p.id, `chat:${antes}`)).toEqual({ id: null, en: null });
    const r = await constancia(p.id, `chat:${justo}`);
    expect(r.id).toBe(justo);
    expect(r.en!.toISOString()).toBe(minuto.toISOString());
  });

  it("de invitada: sirve la conversación del pedido; la de otro pedido, no", async () => {
    const p = await pedir([{ precio: 500 }]);
    await deHaceUnMes(p);
    const otro = await pedir([{ precio: 300 }]);
    const conv = await sembrarConversacion({ pedidoId: p.id });
    const convOtro = await sembrarConversacion({ pedidoId: otro.id });
    const bueno = await sembrarMensaje({ conversacionId: conv, autor: "clienta" });
    const ajeno = await sembrarMensaje({ conversacionId: convOtro, autor: "clienta" });

    expect(await sirven(p.id)).toEqual([bueno]);
    expect((await constancia(p.id, `chat:${ajeno}`)).id).toBeNull();
  });

  // Diseño 17.8: «chat:», «chat:0», «chat:abc», «chat:1e3» y un número de 20 dígitos (más de 18 no cabe).
  it.each([
    "chat:0",
    "chat:01",
    "chat:",
    "chat:1a",
    "chat:abc",
    "chat:1e3",
    "chat: 1",
    "chat:1234567890123456789",
    "chat:12345678901234567890",
    "whatsapp",
    "CHAT:1",
  ])(
    "«%s» no es un mensaje: nulos, sin error",
    async (origen) => {
      const { p, conv } = await deCuenta();
      await sembrarMensaje({ conversacionId: conv, autor: "clienta" });
      expect(await constancia(p.id, origen)).toEqual({ id: null, en: null });
    },
  );

  it("la lista del panel: del más nuevo al más viejo, con «sobre este pedido» y sus fotos; p_limite entre 1 y 50", async () => {
    const { p, conv } = await deCuenta();
    const ahora = Date.now();
    const hace = (min: number) => new Date(ahora - min * 60_000);
    const viejo = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Hola", creadoEn: hace(30) });
    const conFotos = await sembrarMensaje({
      conversacionId: conv,
      autor: "clienta",
      texto: "",
      pedidoId: p.id,
      creadoEn: hace(20),
    });
    await sembrarFoto({ conversacionId: conv, mensajeId: conFotos });
    await sembrarFoto({ conversacionId: conv, mensajeId: conFotos });
    const nuevo = await sembrarMensaje({
      conversacionId: conv,
      autor: "clienta",
      texto: "Ya no lo quiero",
      creadoEn: hace(10),
    });

    const { data, error } = await auxiliar.sb.rpc("mensajes_para_constancia_panel", { p_pedido_id: p.id });
    expect(error, error?.message).toBeNull();
    const lista = data as { id: number; conversacion_id: string; creado_en: string; texto: string; sobre_este_pedido: boolean; fotos: number }[];
    expect(lista.map((m) => m.id)).toEqual([nuevo, conFotos, viejo]);
    expect(lista[1]).toMatchObject({ conversacion_id: conv, texto: "", sobre_este_pedido: true, fotos: 2 });
    expect(lista[0]).toMatchObject({ texto: "Ya no lo quiero", sobre_este_pedido: false, fotos: 0 });
    // La hora es la de la base (mensajes.creado_en), con milisegundos.
    expect(new Date(lista[2].creado_en).toISOString()).toBe(hace(30).toISOString());

    for (const [limite, cuantos] of [[1, 1], [0, 1], [-5, 1], [2, 2], [100, 3]] as const) {
      const r = await auxiliar.sb.rpc("mensajes_para_constancia_panel", { p_pedido_id: p.id, p_limite: limite });
      expect((r.data as unknown[]).length, `p_limite ${limite}`).toBe(cuantos);
    }
  });

  it("sin mensajes que sirvan regresa []; almacén y la clienta: ROL_INSUFICIENTE", async () => {
    const { clienta, p } = await deCuenta();
    const r = await auxiliar.sb.rpc("mensajes_para_constancia_panel", { p_pedido_id: p.id });
    expect(r.error).toBeNull();
    expect(r.data).toEqual([]);
    for (const quien of [almacen, clienta]) {
      const n = await quien.sb.rpc("mensajes_para_constancia_panel", { p_pedido_id: p.id });
      expect(n.error?.message).toContain("ROL_INSUFICIENTE");
    }
  });
});

/** Las cinco funciones de dinero con un mensaje del chat (diseño 17.3 y 17.5 §4) y con los medios de hoy. */
describe.skipIf(!HAY_DB)("0054 · las cinco funciones con un mensaje", () => {
  const DB = admin();
  const NOTA = "Mensaje en la tienda web n.º 1: «Ya no lo quiero, cancélenlo»";
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    await terminosConL2(true); // el mixto atrasado de enviar_existencia_mixto, como mixto-atrasado.test.ts
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** La hora del mensaje, del reloj de la base. */
  async function horaDe(mensajeId: number): Promise<Date> {
    const [f] = await sql<{ creado_en: Date }>("select creado_en from public.mensajes where id = $1", [mensajeId]);
    return f.creado_en;
  }
  /** El día de esa hora en la tienda (America/Mexico_City), «AAAA-MM-DD». */
  const diaCentro = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(d);
  const bitacora = (pedidoId: string, accion: string) =>
    sql<{ antes: Record<string, unknown> | null; datos: Record<string, unknown> }>(
      `select datos_antes as antes, datos_despues as datos from public.auditoria_pedidos
        where registro_id = $1 and accion = $2 order by id`,
      [pedidoId, accion],
    );

  /** Un pedido de cuenta pagado, de hace un mes, con un mensaje de la clienta en la conversación de su cuenta. */
  async function pagadoConMensaje() {
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 500 }], { clienta });
    await deHaceUnMes(p);
    await pagar(jefa, p.pagoId);
    const conv = await sembrarConversacion({ clienteId: clienta.clienteId! });
    const msg = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Ya no lo quiero, cancélenlo" });
    return { clienta, p, conv, msg, en: await horaDe(msg) };
  }
  const cancelarPanel = (p: PedidoPrueba, destino: string, constancia: Record<string, unknown> | null) =>
    jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: p.id,
      p_motivo: CAUSA_PRUEBA,
      p_destino: destino,
      p_constancia: constancia,
    });

  it("cancelar_pedido_panel: saldo a favor con el mensaje; la constancia lleva su id, su hora y el día, sin teléfono", async () => {
    const { p, msg, en } = await pagadoConMensaje();
    const r = datos<{ ok: boolean; destino: string }>(await cancelarPanel(p, "credito", { medio: `chat:${msg}`, nota: NOTA }));
    expect(r).toMatchObject({ ok: true, destino: "credito" });

    const [c] = await compensacionesDe(p.id);
    expect(c.elegido_por).toBe("tienda_whatsapp"); // quiere decir «lo registró la tienda» (diseño 17.1)
    expect(c.constancia).toMatchObject({ medio: "chat", mensaje_id: msg, fecha: diaCentro(en), nota: NOTA });
    expect(c.constancia).not.toHaveProperty("telefono_coincide");
    expect(new Date(c.constancia!.mensaje_en as string).toISOString()).toBe(en.toISOString());
    const [b] = await bitacora(p.id, "CANCELAR_PANEL");
    expect(b.datos.constancia).toEqual(c.constancia);
  });

  it("cancelar_pedido_panel: una fecha escrita, un mensaje de otro pedido o un id malo dan CONSTANCIA_CHAT_INVALIDA y nada cambia", async () => {
    const { clienta, p, conv, msg } = await pagadoConMensaje();
    const otro = await pedir([{ precio: 300 }], { clienta });
    const deOtro = await sembrarMensaje({ conversacionId: conv, autor: "clienta", pedidoId: otro.id });
    for (const constancia of [
      { medio: `chat:${msg}`, nota: NOTA, fecha: hoyCentro() },
      { medio: `chat:${deOtro}`, nota: NOTA },
      { medio: "chat:abc", nota: NOTA },
      { medio: "chat:999999999999", nota: NOTA },
    ]) {
      expect(codigoDe(await cancelarPanel(p, "credito", constancia)), JSON.stringify(constancia)).toBe(
        "CONSTANCIA_CHAT_INVALIDA",
      );
    }
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await compensacionesDe(p.id)).toEqual([]);
  });

  it("cancelar_pedido_panel: «Reembolso» por transferencia con un mensaje da REEMBOLSO_POR_MENSAJE aunque traiga la CLABE; «Ofrecerle elegir» pasa", async () => {
    const { p, msg } = await pagadoConMensaje();
    const conClabe = { medio: `chat:${msg}`, nota: NOTA, clabe: CLABE_PRUEBA, titular: "Ana Pérez", banco: "BBVA" };
    expect(codigoDe(await cancelarPanel(p, "reembolso", conClabe))).toBe("REEMBOLSO_POR_MENSAJE");
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await compensacionesDe(p.id)).toEqual([]);

    expect(datos<{ ok: boolean }>(await cancelarPanel(p, "ofrecer_eleccion", null)).ok).toBe(true);
    const [c] = await compensacionesDe(p.id);
    expect(c.estado).toBe("esperando_eleccion");
  });

  it("cancelar_pedido_panel con WhatsApp: la constancia de hoy, sin cambios", async () => {
    const { p } = await pagadoConMensaje();
    const nota = "Me escribió por WhatsApp que lo cancele";
    datos(await cancelarPanel(p, "credito", { medio: "whatsapp", fecha: hoyCentro(), telefono_coincide: true, nota }));
    const [c] = await compensacionesDe(p.id);
    expect(c.constancia).toEqual({ medio: "whatsapp", fecha: hoyCentro(), telefono_coincide: true, nota });
  });

  it("cancelar_por_clienta_panel con el mensaje: cuenta desde su hora, sin teléfono, y deja una sola fila CANCELAR_POR_CLIENTA", async () => {
    const { p, msg, en } = await pagadoConMensaje();
    const llamar = (origen: string, avisado: string | null) =>
      auxiliar.sb.rpc("cancelar_por_clienta_panel", {
        p_pedido_id: p.id,
        p_origen: origen,
        p_avisado_en: avisado as unknown as string,
        p_telefono_coincide: false,
        p_nota: NOTA,
        p_item_ids: null as unknown as string[],
      });

    expect(codigoDe(await llamar(`chat:${msg}`, new Date().toISOString()))).toBe("CONSTANCIA_CHAT_INVALIDA");
    expect(codigoDe(await llamar("chat:0", null))).toBe("CONSTANCIA_CHAT_INVALIDA");
    const r = datos<{ ok: boolean; compensacion_id: string }>(await llamar(`chat:${msg}`, null));
    expect(r.ok).toBe(true);

    const ped = await pedidoDe(p.id);
    expect(ped).toMatchObject({ estado: "cancelado", cancelado_origen: "clienta" });
    expect(new Date(ped.cancelado_en!).toISOString()).toBe(en.toISOString());
    const [c] = await compensacionesDe(p.id);
    expect(c.constancia).toMatchObject({ medio: "chat", mensaje_id: msg, nota: NOTA, registrado_por: auxiliar.userId });
    expect(c.constancia).not.toHaveProperty("telefono_coincide");
    expect(new Date(c.constancia!.fecha as string).toISOString()).toBe(en.toISOString());

    const filas = await bitacora(p.id, "CANCELAR_POR_CLIENTA");
    expect(filas).toHaveLength(1);
    expect(filas[0].antes).toEqual({ estado: "pagado" });
    expect(filas[0].datos).toEqual({ renglones: null, compensacion_id: r.compensacion_id, constancia: c.constancia });
    // Repetirlo no deja otra fila: _cancelacion_ya_hecha responde antes.
    await llamar(`chat:${msg}`, null);
    expect(await bitacora(p.id, "CANCELAR_POR_CLIENTA")).toHaveLength(1);
  });

  it("cancelar_por_clienta_panel con WhatsApp también deja su fila, con la constancia de hoy", async () => {
    const { p } = await pagadoConMensaje();
    const nota = "Me escribió por WhatsApp que ya no lo quiere";
    datos(
      await auxiliar.sb.rpc("cancelar_por_clienta_panel", {
        p_pedido_id: p.id,
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 3_600_000).toISOString(),
        p_telefono_coincide: true,
        p_nota: nota,
        p_item_ids: null as unknown as string[],
      }),
    );
    const [f] = await bitacora(p.id, "CANCELAR_POR_CLIENTA");
    expect(f.datos.constancia).toMatchObject({
      medio: "whatsapp",
      telefono_coincide: true,
      nota,
      registrado_por: auxiliar.userId,
    });
  });

  it("cancelar_solo_preventa_panel con el mensaje: la preventa queda cancelada desde su hora", async () => {
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 100, preventa: true }], { clienta });
    await deHaceUnMes(p);
    await pagar(jefa, p.pagoId);
    // Lo de existencia sale aparte (como mixto() de cancelar-solo-preventa-tyc.test.ts) y el saldo se aprueba.
    await atrasar([p.itemIds[1]], 1);
    const cargo = datos<{ pago_id: string }>(
      await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    await pagar(jefa, cargo.pago_id);
    datos(
      await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-0054-EX" }),
    );
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [p.itemIds[1]] }));
    await pagar(jefa, (await pagoSaldo(p.id))!.id as string);
    const conv = await sembrarConversacion({ clienteId: clienta.clienteId! });
    const msg = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Ya no quiero la preventa" });
    const en = await horaDe(msg);

    const llamar = (avisado: string | null) =>
      auxiliar.sb.rpc("cancelar_solo_preventa_panel", {
        p_pedido_id: p.id,
        p_origen: `chat:${msg}`,
        p_avisado_en: avisado as unknown as string,
        p_telefono_coincide: false,
        p_nota: NOTA,
      });
    expect(codigoDe(await llamar(new Date().toISOString()))).toBe("CONSTANCIA_CHAT_INVALIDA");
    expect(datos<{ ok: boolean; solo_preventa: boolean }>(await llamar(null))).toMatchObject({ ok: true, solo_preventa: true });

    const [b] = await bitacora(p.id, "CANCELAR_SOLO_PREVENTA");
    const c = b.datos.constancia as Record<string, unknown>;
    expect(c).toMatchObject({ medio: "chat", mensaje_id: msg, nota: NOTA, registrado_por: auxiliar.userId });
    expect(c).not.toHaveProperty("telefono_coincide");
    expect(new Date(c.fecha as string).toISOString()).toBe(en.toISOString());
    const [i] = await sql<{ cancelado_en: Date }>("select cancelado_en from public.pedido_items where id = $1", [
      p.itemIds[1],
    ]);
    expect(i.cancelado_en.toISOString()).toBe(en.toISOString());
  }, 180_000);

  it("enviar_existencia_mixto con el mensaje: la bitácora dice «chat», el número y su hora", async () => {
    const clienta = await crearUsuario();
    const p = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }], { clienta });
    await atrasar([p.itemIds[1]], 1);
    const conv = await sembrarConversacion({ clienteId: clienta.clienteId! });
    const msg = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Mándenme ya lo de existencia" });
    const en = await horaDe(msg);
    const pedirPanel = (origen: string, avisado: string | null) =>
      auxiliar.sb.rpc("enviar_existencia_mixto", {
        p_pedido_id: p.id,
        p_origen: origen,
        p_avisado_en: avisado as unknown as string,
        p_nota: NOTA,
      });

    expect(codigoDe(await pedirPanel(`chat:${msg}`, new Date().toISOString()))).toBe("CONSTANCIA_CHAT_INVALIDA");
    expect(codigoDe(await pedirPanel("chat:12x", null))).toBe("CONSTANCIA_CHAT_INVALIDA");
    expect(codigoDe(await pedirPanel("telefono", null))).toBe("MOTIVO_INVALIDO");
    const r = datos<{ ok: boolean; pago_id: string }>(await pedirPanel(`chat:${msg}`, null));
    expect(r.ok).toBe(true);

    const [b] = await bitacora(p.id, "PEDIR_ENVIO_EXISTENCIA");
    expect(b.datos).toMatchObject({ origen: "chat", mensaje_id: msg, nota: NOTA, pago_id: r.pago_id });
    expect(new Date(b.datos.avisado_en as string).toISOString()).toBe(en.toISOString());
  }, 180_000);

  it("registrar_devolucion_panel con el mensaje: origen «chat», su número y su hora; el mismo mensaje da ya_existia", async () => {
    const { p, msg, en } = await pagadoConMensaje();
    await entregar(p.id);
    const registrar = (origen: string, avisado: string | null) =>
      auxiliar.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "defecto",
        p_origen: origen,
        p_avisado_en: avisado as unknown as string,
        p_item_ids: null as unknown as string[],
        p_nota: NOTA,
      });

    expect(codigoDe(await registrar(`chat:${msg}`, new Date().toISOString()))).toBe("CONSTANCIA_CHAT_INVALIDA");
    expect(codigoDe(await registrar("chat:0", null))).toBe("CONSTANCIA_CHAT_INVALIDA");
    const r = datos<{ devolucion_id: string; ya_existia: boolean }>(await registrar(`chat:${msg}`, null));
    expect(r.ya_existia).toBe(false);

    const [d] = await sql<{
      origen_aviso: string;
      mensaje_id: string | null;
      avisado_en: Date;
      solicitada_en: Date;
      responder_antes_de: Date | null;
    }>(
      "select origen_aviso, mensaje_id, avisado_en, solicitada_en, responder_antes_de from public.devoluciones where id = $1",
      [r.devolucion_id],
    );
    expect(d).toMatchObject({ origen_aviso: "chat", mensaje_id: String(msg) });
    expect(d.avisado_en.toISOString()).toBe(en.toISOString());
    expect(d.solicitada_en.toISOString()).toBe(en.toISOString());
    // Revisión de la rama, A6 (D4-4; diseño 17.8): el plazo legal sale de la hora del mensaje, no de now().
    expect(d.responder_antes_de?.toISOString()).toBe(new Date(en.getTime() + 15 * 86_400_000).toISOString());
    expect(datos(await registrar(`chat:${msg}`, null))).toEqual({ devolucion_id: r.devolucion_id, ya_existia: true });
  });

  it("registrar_devolucion_panel con WhatsApp: el origen de hoy, sin mensaje_id; los CHECK unen «chat» y el número", async () => {
    const { p } = await pagadoConMensaje();
    await entregar(p.id);
    const r = datos<{ devolucion_id: string }>(
      await auxiliar.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "defecto",
        p_origen: "whatsapp",
        p_avisado_en: new Date(Date.now() - 60_000).toISOString(),
        p_item_ids: null as unknown as string[],
        p_nota: "Me escribió por WhatsApp que llegó rota",
      }),
    );
    const [d] = await sql<{ origen_aviso: string; mensaje_id: string | null }>(
      "select origen_aviso, mensaje_id from public.devoluciones where id = $1",
      [r.devolucion_id],
    );
    expect(d).toEqual({ origen_aviso: "whatsapp", mensaje_id: null });
    await expect(
      sql("update public.devoluciones set mensaje_id = 1 where id = $1", [r.devolucion_id]),
    ).rejects.toThrow(/devoluciones_mensaje_chat_check/);
    await expect(
      sql("update public.devoluciones set origen_aviso = 'chat' where id = $1", [r.devolucion_id]),
    ).rejects.toThrow(/devoluciones_mensaje_chat_check/);
  });

  it("un mensaje de la tienda, uno de otra clienta o un formato malo dan CONSTANCIA_CHAT_INVALIDA en el dinero; sin nota, CONSTANCIA_REQUERIDA", async () => {
    const { p, conv, msg } = await pagadoConMensaje();
    const deTienda = await sembrarMensaje({ conversacionId: conv, autor: "tienda", texto: "Claro, te ayudamos" });
    const ajena = await pagadoConMensaje();
    const llamar = (origen: string, nota = NOTA) =>
      auxiliar.sb.rpc("cancelar_por_clienta_panel", {
        p_pedido_id: p.id,
        p_origen: origen,
        p_avisado_en: null as unknown as string,
        p_telefono_coincide: false,
        p_nota: nota,
        p_item_ids: null as unknown as string[],
      });
    for (const origen of [`chat:${deTienda}`, `chat:${ajena.msg}`, "chat:", "chat:1e3", "chat:12345678901234567890"]) {
      expect(codigoDe(await llamar(origen)), origen).toBe("CONSTANCIA_CHAT_INVALIDA");
    }
    // Diseño 17.8: con un mensaje bueno, la nota sigue siendo obligatoria.
    expect(codigoDe(await llamar(`chat:${msg}`, ""))).toBe("CONSTANCIA_REQUERIDA");
    expect(codigoDe(await cancelarPanel(p, "credito", { medio: `chat:${msg}` }))).toBe("CONSTANCIA_REQUERIDA");
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await compensacionesDe(p.id)).toEqual([]);
  });

  it("cancelar_pedido_panel: «Reembolso» con un mensaje sí pasa si todo entró por Mercado Pago (D12: sin CLABE)", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const mp = await idsDe(await crearPedidoMercadoPago(payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }])));
    const ok = await DB.rpc("confirmar_pago_externo", { p_numero: mp.numero, p_referencia: `mp-0054-${mp.id}` });
    expect(ok.error, ok.error?.message).toBeNull();
    await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [mp.id]);
    const conv = await sembrarConversacion({ pedidoId: mp.id });
    const msg = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Mejor devuélvanme mi dinero" });

    const r = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: mp.id,
      p_motivo: CAUSA_PRUEBA,
      p_destino: "reembolso",
      p_constancia: { medio: `chat:${msg}`, nota: NOTA },
    });
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(mp.id);
    expect(c).toMatchObject({ opcion_elegida: "reembolso", medio_devolucion: "mercadopago" });
    expect(c.constancia).toMatchObject({ medio: "chat", mensaje_id: msg, nota: NOTA });
  }, 120_000);

  it("revocación: un mensaje un minuto antes de _devolver_hasta pasa; uno un minuto después da FUERA_DE_PLAZO", async () => {
    const { p, conv } = await pagadoConMensaje();
    // Entregado hace 20 días: los días para devolver ya terminaron (entregar deja la compra 30 días antes).
    await entregar(p.id, new Date(Date.now() - 20 * 86_400_000).toISOString());
    const [{ hasta }] = await sql<{ hasta: Date }>(
      "select public._devolver_hasta(entregado_en) as hasta from public.pedidos where id = $1",
      [p.id],
    );
    expect(hasta.getTime() + 60_000).toBeLessThan(Date.now());
    const antes = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: new Date(hasta.getTime() - 60_000) });
    const despues = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: new Date(hasta.getTime() + 60_000) });
    const revocar = (m: number) =>
      jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: p.id,
        p_tipo: "revocacion",
        p_origen: `chat:${m}`,
        p_avisado_en: null as unknown as string,
        p_item_ids: null as unknown as string[],
        p_nota: NOTA,
      });

    expect(codigoDe(await revocar(despues))).toBe("FUERA_DE_PLAZO");
    const r = datos<{ devolucion_id: string; ya_existia: boolean }>(await revocar(antes));
    expect(r.ya_existia).toBe(false);
    // A6: en la revocación no hay plazo para responder.
    const [d] = await sql<{ responder_antes_de: Date | null }>(
      "select responder_antes_de from public.devoluciones where id = $1",
      [r.devolucion_id],
    );
    expect(d.responder_antes_de).toBeNull();
  });

  it("la gracia de la preventa: un mensaje un minuto antes de su fin pasa; uno un minuto después da FUERA_DE_PLAZO", async () => {
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 100, preventa: true }], { clienta });
    await deHaceUnMes(p);
    await pagar(jefa, p.pagoId);
    // Lo de existencia sale aparte y la preventa llega; su saldo vence hace 5 días (como el «8.2» de
    // cancelar-solo-preventa-tyc.test.ts): la gracia ya terminó.
    await atrasar([p.itemIds[1]], 1);
    const cargo = datos<{ pago_id: string }>(
      await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    await pagar(jefa, cargo.pago_id);
    datos(
      await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-0054-GR" }),
    );
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [p.itemIds[1]] }));
    const saldo = (await pagoSaldo(p.id))!.id as string;
    await vencerSaldo(saldo, 5);
    const [{ fin }] = await sql<{ fin: Date }>(
      `select vence_en + make_interval(days => coalesce(public._plazo('gracia_liquidar_dias'), 3)::int) as fin
         from public.pagos where id = $1`,
      [saldo],
    );
    expect(fin.getTime() + 60_000).toBeLessThan(Date.now());
    const conv = await sembrarConversacion({ clienteId: clienta.clienteId! });
    const enGracia = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: new Date(fin.getTime() - 60_000) });
    const tarde = await sembrarMensaje({ conversacionId: conv, autor: "clienta", creadoEn: new Date(fin.getTime() + 60_000) });
    const soloPreventa = (m: number) =>
      jefa.sb.rpc("cancelar_solo_preventa_panel", {
        p_pedido_id: p.id,
        p_origen: `chat:${m}`,
        p_avisado_en: null as unknown as string,
        p_telefono_coincide: false,
        p_nota: NOTA,
      });

    expect(codigoDe(await soloPreventa(tarde))).toBe("FUERA_DE_PLAZO");
    expect(datos<{ ok: boolean }>(await soloPreventa(enGracia))).toMatchObject({ ok: true });
  }, 240_000);

  it("las cinco conservan su firma (P6-1) y sus permisos: anon no, authenticated y service_role sí", async () => {
    const filas = await sql<{ nombre: string; args: string; anon: boolean; auth: boolean; servicio: boolean; de0054: boolean }>(
      `select p.proname as nombre, pg_get_function_arguments(p.oid) as args,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as auth,
              has_function_privilege('service_role', p.oid, 'execute') as servicio,
              position('-- 0054:' in p.prosrc) > 0 as de0054
         from pg_proc p
        where p.oid in (to_regprocedure('public.cancelar_pedido_panel(uuid,text,text,jsonb,text)'),
                        to_regprocedure('public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)'),
                        to_regprocedure('public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])'),
                        to_regprocedure('public.enviar_existencia_mixto(uuid,text,timestamptz,text)'),
                        to_regprocedure('public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)'))
        order by 1`,
    );
    const permisos = { anon: false, auth: true, servicio: true, de0054: true };
    expect(filas).toEqual([
      {
        nombre: "cancelar_pedido_panel",
        args: "p_pedido_id uuid, p_motivo text, p_destino text DEFAULT 'ofrecer_eleccion'::text, p_constancia jsonb DEFAULT NULL::jsonb, p_nota_interna text DEFAULT NULL::text",
        ...permisos,
      },
      {
        nombre: "cancelar_por_clienta_panel",
        args: "p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_telefono_coincide boolean, p_nota text, p_item_ids uuid[] DEFAULT NULL::uuid[]",
        ...permisos,
      },
      {
        nombre: "cancelar_solo_preventa_panel",
        args: "p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_telefono_coincide boolean, p_nota text, p_monto_recibido numeric DEFAULT NULL::numeric, p_referencia text DEFAULT NULL::text, p_fecha_transferencia date DEFAULT NULL::date",
        ...permisos,
      },
      {
        nombre: "enviar_existencia_mixto",
        args: "p_pedido_id uuid, p_origen text, p_avisado_en timestamp with time zone, p_nota text",
        ...permisos,
      },
      {
        nombre: "registrar_devolucion_panel",
        args: "p_pedido_id uuid, p_tipo text, p_origen text, p_avisado_en timestamp with time zone, p_item_ids uuid[], p_nota text",
        ...permisos,
      },
    ]);
  });
});
