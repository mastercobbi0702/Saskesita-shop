/**
 * Parte 6 (0054) · El mensaje como constancia (diseño 17).
 * - T1: qué mensaje sirve (_mensajes_constancia, la regla única), _constancia_chat (formato «chat:<id>») y la
 *   lista del panel (mensajes_para_constancia_panel).
 * - T2 (describe de abajo): las cinco funciones de dinero con un mensaje, con los medios de hoy y sus permisos.
 * Siembra como postgres (tests/helpers/chat.ts) y llama como la dueña o la auxiliar. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sembrarConversacion, sembrarFoto, sembrarMensaje } from "../helpers/chat";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { pedir, sql, type PedidoPrueba } from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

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
