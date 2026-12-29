/**
 * Contrato de las acciones del chat del panel y de las lecturas del panel de leer.ts (diseño 5.3, 5.4, 7.4 y 8;
 * contrato 5.8). Sin base: la sesión, el service role, el depósito y la revisión de la foto son dobles.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  crearClienteAdmin: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  revisarFotoSubida: vi.fn(),
  capturarError: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("@/lib/chat/fotos-servidor", () => ({ revisarFotoSubida: m.revisarFotoSubida }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));
// leer.ts también trae lo de la clienta (P3·T3): la cookie y la sesión no se usan aquí.
vi.mock("@/lib/acceso/cookie", () => ({ leerTokenPedido: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ obtenerUsuario: vi.fn() }));

import {
  abrirConversacionAction,
  confirmarFotoPanelAction,
  enviarMensajePanelAction,
  leerConversacionPanelAction,
  marcarLeidaPanelAction,
  mensajesParaConstanciaAction,
  prepararFotoPanelAction,
  resolverConversacionAction,
} from "@/lib/datos/acciones-chat-panel";
import { leerBandeja, leerConversacionPanel, mensajesDePedidoPanel, mensajesParaConstancia } from "@/lib/chat/leer";
import type { ConversacionPanel, MensajeConstancia } from "@/lib/chat/tipos";
import { mensajeDeError } from "@/lib/errores/codigos";
import { clienteFalso, servicioFalso } from "../helpers/panel-falso";

const CONV = "11111111-1111-4111-8111-111111111111";
const OTRA = "22222222-2222-4222-8222-222222222222";
const PEDIDO = "33333333-3333-4333-8333-333333333333";
const CLIENTA = "44444444-4444-4444-8444-444444444444";
const FOTO = "55555555-5555-4555-8555-555555555555";
const RUTA = `${CONV}/${FOTO}.jpg`;
const SHA = "ab".repeat(32);

const CONVERSACION: ConversacionPanel = {
  conversacion: {
    id: CONV,
    estado: "abierta",
    resuelta_en: null,
    resuelta_por_nombre: null,
    creada_en: "2026-12-24T16:00:00Z",
    ultimo_mensaje_en: "2026-12-24T16:05:00Z",
    ultimo_autor: "clienta",
    esperando_desde: "2026-12-24T16:05:00Z",
    sin_leer: true,
    tienda_leyo_hasta: 0,
    fotos_usadas: 0,
  },
  clienta: { nombre: "Ana", email: "ana@saskesita.test", telefono: null, cliente_id: CLIENTA, invitada: false },
  pedidos: [],
  mensajes: [],
  hay_anteriores: false,
};

/** La sesión de la prueba: responde las RPC por nombre (es_personal = true por omisión). */
function sesion(rpcs: Parameters<typeof clienteFalso>[0] = {}) {
  const sb = clienteFalso(rpcs);
  m.createClient.mockResolvedValue(sb);
  return sb;
}
const llamadas = (sb: ReturnType<typeof clienteFalso>, nombre: string) =>
  sb.rpc.mock.calls.filter(([n]) => n === nombre).map(([, args]) => args);

beforeEach(() => {
  vi.clearAllMocks();
  m.exigirMismoOrigen.mockResolvedValue(undefined);
});

describe("acciones del chat del panel (P4·T2)", () => {
  it("cada acción revisa el origen antes que nada", async () => {
    m.exigirMismoOrigen.mockRejectedValue(new Error("ORIGEN_INVALIDO"));
    const todas = [
      () => leerConversacionPanelAction({ id: CONV }),
      () => enviarMensajePanelAction({ conversacionId: CONV, pedidoId: null, texto: "Hola", fotos: [], vistoHasta: 0 }),
      () => abrirConversacionAction({ clienteId: CLIENTA, pedidoId: null }),
      () => marcarLeidaPanelAction({ conversacionId: CONV, hastaId: 1 }),
      () => resolverConversacionAction(CONV),
      () => prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 10 }),
      () => confirmarFotoPanelAction({ conversacionId: CONV, ruta: RUTA }),
    ];
    for (const accion of todas) await expect(accion()).rejects.toThrow("ORIGEN_INVALIDO");
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(7);
    expect(m.createClient).not.toHaveBeenCalled();
  });

  it("un argumento sin forma da su código de negocio sin llamar a la base (D37)", async () => {
    const casos: [Promise<{ ok: boolean; codigo?: string }>, string][] = [
      [leerConversacionPanelAction({ id: "no-es-uuid" }), "CHAT_NO_EXISTE"],
      [enviarMensajePanelAction({ conversacionId: "x", pedidoId: null, texto: "a", fotos: [], vistoHasta: 0 }), "CHAT_NO_EXISTE"],
      [enviarMensajePanelAction({ conversacionId: CONV, pedidoId: "x", texto: "a", fotos: [], vistoHasta: 0 }), "PEDIDO_INEXISTENTE"],
      [
        enviarMensajePanelAction({ conversacionId: CONV, pedidoId: null, texto: "", fotos: [FOTO, FOTO, FOTO, FOTO], vistoHasta: 0 }),
        "CHAT_FOTOS_MAXIMO",
      ],
      [enviarMensajePanelAction({ conversacionId: CONV, pedidoId: null, texto: "", fotos: ["x"], vistoHasta: 0 }), "CHAT_FOTO_VENCIDA"],
      [abrirConversacionAction({ clienteId: null, pedidoId: null }), "CHAT_NO_EXISTE"],
      [abrirConversacionAction({ clienteId: "x", pedidoId: null }), "PEDIDO_INEXISTENTE"],
      [abrirConversacionAction({ clienteId: null, pedidoId: "x" }), "PEDIDO_INEXISTENTE"],
      [marcarLeidaPanelAction({ conversacionId: "x", hastaId: 1 }), "CHAT_NO_EXISTE"],
      [resolverConversacionAction("x"), "CHAT_NO_EXISTE"],
      [prepararFotoPanelAction({ conversacionId: "x", mime: "image/jpeg", tamano: 10 }), "CHAT_NO_EXISTE"],
      [prepararFotoPanelAction({ conversacionId: CONV, mime: "application/pdf", tamano: 10 }), "CHAT_FOTO_INVALIDA"],
      [prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 0 }), "CHAT_FOTO_INVALIDA"],
      [prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 1.5 }), "CHAT_FOTO_INVALIDA"],
      [prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 5 * 1024 * 1024 + 1 }), "CHAT_FOTO_INVALIDA"],
      [confirmarFotoPanelAction({ conversacionId: "x", ruta: RUTA }), "CHAT_NO_EXISTE"],
      [confirmarFotoPanelAction({ conversacionId: CONV, ruta: "../x.jpg" }), "CHAT_FOTO_VENCIDA"],
      [confirmarFotoPanelAction({ conversacionId: CONV, ruta: `${OTRA}/${FOTO}.jpg` }), "CHAT_FOTO_VENCIDA"],
    ];
    for (const [r, codigo] of casos) expect(await r, codigo).toEqual({ ok: false, codigo, error: mensajeDeError(codigo) });
    expect(m.createClient).not.toHaveBeenCalled();
    expect(m.crearClienteAdmin).not.toHaveBeenCalled();
  });

  it("leerConversacionPanelAction: conversacion_panel con la sesión y solo las páginas válidas (D15)", async () => {
    const sb = sesion({ conversacion_panel: { data: CONVERSACION, error: null } });
    expect(await leerConversacionPanelAction({ id: CONV, desdeId: 7 })).toEqual({ ok: true, datos: CONVERSACION });
    await leerConversacionPanelAction({ id: CONV, antesId: 3 });
    await leerConversacionPanelAction({ id: CONV, desdeId: 0, antesId: -1 });
    await leerConversacionPanelAction({ id: CONV, desdeId: 2.5 });
    expect(llamadas(sb, "conversacion_panel")).toEqual([
      { p_id: CONV, p_desde_id: 7 },
      { p_id: CONV, p_antes_id: 3 },
      { p_id: CONV },
      { p_id: CONV },
    ]);
  });

  it("enviarMensajePanelAction: manda el texto normalizado (el vacío no se rechaza) y regresa el id del mensaje", async () => {
    const sb = sesion({ enviar_mensaje_panel: { data: 41, error: null } });
    expect(
      await enviarMensajePanelAction({
        conversacionId: CONV,
        pedidoId: PEDIDO,
        texto: "  Hola\r\nAna\u0000  ",
        fotos: [FOTO],
        vistoHasta: 12,
      }),
    ).toEqual({ ok: true, datos: { mensajeId: 41 } });
    await enviarMensajePanelAction({ conversacionId: CONV, pedidoId: null, texto: "", fotos: [FOTO], vistoHasta: -3 });
    expect(llamadas(sb, "enviar_mensaje_panel")).toEqual([
      { p_conversacion_id: CONV, p_pedido_id: PEDIDO, p_texto: "Hola\nAna", p_fotos: [FOTO], p_visto_hasta: 12 },
      { p_conversacion_id: CONV, p_pedido_id: null, p_texto: "", p_fotos: [FOTO], p_visto_hasta: 0 },
    ]);
  });

  it("un error de la base llega con su código y su texto", async () => {
    sesion({ enviar_mensaje_panel: { data: null, error: { message: "CHAT_PEDIDO_AJENO" } } });
    expect(
      await enviarMensajePanelAction({ conversacionId: CONV, pedidoId: PEDIDO, texto: "Hola", fotos: [], vistoHasta: 0 }),
    ).toEqual({ ok: false, codigo: "CHAT_PEDIDO_AJENO", error: mensajeDeError("CHAT_PEDIDO_AJENO") });
    sesion({ resolver_conversacion_panel: { data: null, error: { message: "ROL_INSUFICIENTE" } } });
    expect(await resolverConversacionAction(CONV)).toMatchObject({ ok: false, codigo: "ROL_INSUFICIENTE" });
  });

  it("abrirConversacionAction: abrir_conversacion_panel y regresa el id, sin redirigir (D17)", async () => {
    const sb = sesion({ abrir_conversacion_panel: { data: CONV, error: null } });
    expect(await abrirConversacionAction({ clienteId: null, pedidoId: PEDIDO })).toEqual({ ok: true, datos: { id: CONV } });
    expect(await abrirConversacionAction({ clienteId: CLIENTA, pedidoId: null })).toEqual({ ok: true, datos: { id: CONV } });
    expect(llamadas(sb, "abrir_conversacion_panel")).toEqual([
      { p_cliente_id: null, p_pedido_id: PEDIDO },
      { p_cliente_id: CLIENTA, p_pedido_id: null },
    ]);
  });

  it("marcarLeidaPanelAction y resolverConversacionAction regresan datos nulos", async () => {
    const sb = sesion({
      marcar_leida_panel: { data: null, error: null },
      resolver_conversacion_panel: { data: null, error: null },
    });
    expect(await marcarLeidaPanelAction({ conversacionId: CONV, hastaId: 9 })).toEqual({ ok: true, datos: null });
    expect(await marcarLeidaPanelAction({ conversacionId: CONV, hastaId: 1.5 })).toEqual({ ok: true, datos: null });
    expect(await resolverConversacionAction(CONV)).toEqual({ ok: true, datos: null });
    expect(llamadas(sb, "marcar_leida_panel")).toEqual([
      { p_conversacion_id: CONV, p_hasta_id: 9 },
      { p_conversacion_id: CONV, p_hasta_id: 0 },
    ]);
    expect(llamadas(sb, "resolver_conversacion_panel")).toEqual([{ p_conversacion_id: CONV }]);
  });

  describe("prepararFotoPanelAction (diseño 8)", () => {
    it("revisa el rol con la sesión, autoriza con la sesión y firma con el service role la ruta que da la base", async () => {
      const sb = sesion({ autorizar_foto_panel: { data: RUTA, error: null } });
      const servicio = servicioFalso();
      m.crearClienteAdmin.mockReturnValue(servicio.cliente);
      expect(await prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 1000 })).toEqual({
        ok: true,
        datos: { ruta: RUTA, token: "tok" },
      });
      expect(sb.rpc.mock.calls.map(([n]) => n)).toEqual(["es_personal", "autorizar_foto_panel"]);
      expect(llamadas(sb, "es_personal")).toEqual([{ p_roles: ["administradora", "auxiliar"] }]);
      expect(llamadas(sb, "autorizar_foto_panel")).toEqual([
        { p_conversacion_id: CONV, p_mime: "image/jpeg", p_tamano: 1000 },
      ]);
      expect(servicio.cliente.storage.from).toHaveBeenCalledWith("mensajes");
      expect(servicio.bucket.createSignedUploadUrl).toHaveBeenCalledWith(RUTA, { upsert: false });
    });

    it("sin el rol no crea el service role ni autoriza", async () => {
      const sb = sesion({ es_personal: { data: false, error: null } });
      expect(await prepararFotoPanelAction({ conversacionId: CONV, mime: "image/png", tamano: 10 })).toMatchObject({
        ok: false,
        codigo: "ROL_INSUFICIENTE",
      });
      expect(m.crearClienteAdmin).not.toHaveBeenCalled();
      expect(llamadas(sb, "autorizar_foto_panel")).toEqual([]);
    });

    it("sin service role no autoriza (la foto no cuenta)", async () => {
      const sb = sesion();
      m.crearClienteAdmin.mockReturnValue(null);
      expect(await prepararFotoPanelAction({ conversacionId: CONV, mime: "image/webp", tamano: 10 })).toMatchObject({
        ok: false,
        codigo: "ERROR_DESCONOCIDO",
      });
      expect(m.capturarError).toHaveBeenCalledWith("chat.panel.foto.servicio", expect.any(Error), { conversacionId: CONV });
      expect(llamadas(sb, "autorizar_foto_panel")).toEqual([]);
    });

    it("un error de la base no firma; una firma que falla va a Sentry y da ERROR_DESCONOCIDO", async () => {
      sesion({ autorizar_foto_panel: { data: null, error: { message: "CHAT_FOTOS_TOPE" } } });
      const servicio = servicioFalso();
      m.crearClienteAdmin.mockReturnValue(servicio.cliente);
      expect(await prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 10 })).toMatchObject({
        ok: false,
        codigo: "CHAT_FOTOS_TOPE",
      });
      expect(servicio.bucket.createSignedUploadUrl).not.toHaveBeenCalled();

      sesion({ autorizar_foto_panel: { data: RUTA, error: null } });
      m.crearClienteAdmin.mockReturnValue(servicioFalso(undefined, { firma: true }).cliente);
      expect(await prepararFotoPanelAction({ conversacionId: CONV, mime: "image/jpeg", tamano: 10 })).toMatchObject({
        ok: false,
        codigo: "ERROR_DESCONOCIDO",
      });
      expect(m.capturarError).toHaveBeenCalledWith(
        "chat.panel.foto.firma",
        { message: "Storage caído" },
        { conversacionId: CONV },
      );
    });
  });

  describe("confirmarFotoPanelAction (diseño 8)", () => {
    it("revisa los bytes con el service role y registra con la sesión", async () => {
      const sb = sesion({ registrar_foto_panel: { data: FOTO, error: null } });
      const servicio = servicioFalso();
      m.crearClienteAdmin.mockReturnValue(servicio.cliente);
      m.revisarFotoSubida.mockResolvedValue({ ok: true, sha256: SHA, mime: "image/jpeg", tamano: 100 });
      expect(await confirmarFotoPanelAction({ conversacionId: CONV, ruta: RUTA })).toEqual({
        ok: true,
        datos: { fotoId: FOTO },
      });
      expect(m.revisarFotoSubida).toHaveBeenCalledWith(servicio.cliente, RUTA);
      expect(llamadas(sb, "registrar_foto_panel")).toEqual([{ p_conversacion_id: CONV, p_ruta: RUTA, p_sha256: SHA }]);
    });

    it("una foto que no pasa da CHAT_FOTO_INVALIDA sin registrar; sin el rol no baja nada", async () => {
      let sb = sesion();
      m.crearClienteAdmin.mockReturnValue(servicioFalso().cliente);
      m.revisarFotoSubida.mockResolvedValue({ ok: false });
      expect(await confirmarFotoPanelAction({ conversacionId: CONV, ruta: RUTA })).toMatchObject({
        ok: false,
        codigo: "CHAT_FOTO_INVALIDA",
      });
      expect(llamadas(sb, "registrar_foto_panel")).toEqual([]);

      m.revisarFotoSubida.mockClear();
      sb = sesion({ es_personal: { data: false, error: null } });
      expect(await confirmarFotoPanelAction({ conversacionId: CONV, ruta: RUTA })).toMatchObject({
        ok: false,
        codigo: "ROL_INSUFICIENTE",
      });
      expect(m.revisarFotoSubida).not.toHaveBeenCalled();
      expect(llamadas(sb, "registrar_foto_panel")).toEqual([]);
    });

    it("sin service role no baja ni registra la foto", async () => {
      const sb = sesion();
      m.crearClienteAdmin.mockReturnValue(null);
      expect(await confirmarFotoPanelAction({ conversacionId: CONV, ruta: RUTA })).toMatchObject({
        ok: false,
        codigo: "ERROR_DESCONOCIDO",
      });
      expect(m.capturarError).toHaveBeenCalledWith("chat.panel.foto.servicio", expect.any(Error), { conversacionId: CONV });
      expect(m.revisarFotoSubida).not.toHaveBeenCalled();
      expect(llamadas(sb, "registrar_foto_panel")).toEqual([]);
    });
  });

  it("sin after(), updateTag, revalidateTag, redirect ni router.refresh, y cada RPC con su nombre literal (G16, G23, G25)", () => {
    const fuente = readFileSync(join(process.cwd(), "src/lib/datos/acciones-chat-panel.ts"), "utf8");
    expect(fuente).not.toMatch(/\bafter\(|updateTag|revalidateTag|redirect\(|router\.refresh/);
    for (const nombre of [
      "conversacion_panel",
      "enviar_mensaje_panel",
      "abrir_conversacion_panel",
      "marcar_leida_panel",
      "resolver_conversacion_panel",
      "autorizar_foto_panel",
      "registrar_foto_panel",
    ]) {
      expect(fuente, nombre).toContain(`.rpc("${nombre}"`);
    }
  });
});

describe("lecturas del panel en leer.ts (P4·T2)", () => {
  const FILA = {
    id: CONV,
    nombre: "Ana",
    invitada: false,
    pedido_numero: null,
    extracto: "Hola",
    fotos: 0,
    ultimo_autor: "clienta",
    ultimo_mensaje_en: "2026-12-24T16:05:00Z",
    esperando_desde: "2026-12-24T16:05:00Z",
    sin_leer: true,
    estado: "abierta",
  };

  it("leerBandeja: bandeja_mensajes_panel con el filtro, la página y la búsqueda si la hay", async () => {
    const sb = sesion({ bandeja_mensajes_panel: { data: { total: 1, filas: [FILA] }, error: null } });
    expect(await leerBandeja("sin_contestar", "ana", 2)).toEqual({ total: 1, filas: [FILA] });
    await leerBandeja("todas", null, 1);
    expect(llamadas(sb, "bandeja_mensajes_panel")).toEqual([
      { p_filtro: "sin_contestar", p_pagina: 2, p_q: "ana" },
      { p_filtro: "todas", p_pagina: 1 },
    ]);
  });

  it("leerBandeja: un error da null y va a Sentry", async () => {
    sesion({ bandeja_mensajes_panel: { data: null, error: { message: "timeout" } } });
    expect(await leerBandeja("todas", null, 1)).toBeNull();
    expect(m.capturarError).toHaveBeenCalledWith("chat.panel.bandeja_mensajes_panel", { message: "timeout" }, {});
  });

  it("leerConversacionPanel: solo p_id; CHAT_NO_EXISTE da null sin Sentry; otro error, null con Sentry", async () => {
    expect(await leerConversacionPanel("no-es-uuid")).toBeNull();
    expect(m.createClient).not.toHaveBeenCalled();

    const sb = sesion({ conversacion_panel: { data: CONVERSACION, error: null } });
    expect(await leerConversacionPanel(CONV)).toEqual(CONVERSACION);
    expect(llamadas(sb, "conversacion_panel")).toEqual([{ p_id: CONV }]);
    expect(llamadas(sb, "marcar_leida_panel")).toEqual([]);

    sesion({ conversacion_panel: { data: null, error: { message: "CHAT_NO_EXISTE" } } });
    expect(await leerConversacionPanel(CONV)).toBeNull();
    expect(m.capturarError).not.toHaveBeenCalled();

    sesion({ conversacion_panel: { data: null, error: { message: "timeout" } } });
    expect(await leerConversacionPanel(CONV)).toBeNull();
    expect(m.capturarError).toHaveBeenCalledWith("chat.panel.conversacion_panel", { message: "timeout" }, {});
  });

  it("mensajesDePedidoPanel: los 5 más recientes; un error da null y va a Sentry", async () => {
    const datos = { conversacion_id: CONV, mensajes: [] };
    const sb = sesion({ mensajes_de_pedido_panel: { data: datos, error: null } });
    expect(await mensajesDePedidoPanel(PEDIDO)).toEqual(datos);
    expect(llamadas(sb, "mensajes_de_pedido_panel")).toEqual([{ p_pedido_id: PEDIDO, p_limite: 5 }]);

    sesion({ mensajes_de_pedido_panel: { data: null, error: { message: "timeout" } } });
    expect(await mensajesDePedidoPanel(PEDIDO)).toBeNull();
    expect(m.capturarError).toHaveBeenCalledWith("chat.panel.mensajes_de_pedido_panel", { message: "timeout" }, {});
  });
});

// P6·T6 · La lista de «¿Cuál mensaje?» (diseño 17.6): `mensajesParaConstancia` (leer.ts, para el primer render del
// detalle del pedido) y `mensajesParaConstanciaAction` (para «Elegir su mensaje» de «Me escribió a tiempo»). Las dos
// con la sesión. Sin la 0054 la lectura da [] y va a Sentry (16.3).
describe("la lista de mensajes para la constancia (P6·T6)", () => {
  const LISTA: MensajeConstancia[] = [
    {
      id: 42,
      conversacion_id: CONV,
      creado_en: "2026-12-28T18:30:00Z",
      texto: "Quiero cancelar mi pedido",
      sobre_este_pedido: true,
      fotos: 0,
    },
  ];

  it("mensajesParaConstancia pide 20 con la sesión y regresa la lista", async () => {
    const sb = sesion({ mensajes_para_constancia_panel: { data: LISTA, error: null } });
    expect(await mensajesParaConstancia(PEDIDO)).toEqual(LISTA);
    expect(llamadas(sb, "mensajes_para_constancia_panel")).toEqual([{ p_pedido_id: PEDIDO, p_limite: 20 }]);
    expect(m.crearClienteAdmin).not.toHaveBeenCalled();
  });

  it("mensajesParaConstancia: un error (también sin la 0054) da [] y va a Sentry; algo que no es arreglo da []", async () => {
    const caida = { message: "Could not find the function public.mensajes_para_constancia_panel" };
    sesion({ mensajes_para_constancia_panel: { data: null, error: caida } });
    expect(await mensajesParaConstancia(PEDIDO)).toEqual([]);
    expect(m.capturarError).toHaveBeenCalledWith("chat.panel.mensajes_para_constancia_panel", caida, {});

    sesion({ mensajes_para_constancia_panel: { data: null, error: null } });
    expect(await mensajesParaConstancia(PEDIDO)).toEqual([]);
  });

  it("mensajesParaConstanciaAction revisa el origen antes que nada", async () => {
    m.exigirMismoOrigen.mockRejectedValue(new Error("ORIGEN_INVALIDO"));
    await expect(mensajesParaConstanciaAction(PEDIDO)).rejects.toThrow("ORIGEN_INVALIDO");
    expect(m.createClient).not.toHaveBeenCalled();
  });

  it("mensajesParaConstanciaAction: un id sin forma de uuid da PEDIDO_INEXISTENTE sin llamar a la base", async () => {
    expect(await mensajesParaConstanciaAction("no-es-uuid")).toEqual({
      ok: false,
      codigo: "PEDIDO_INEXISTENTE",
      error: mensajeDeError("PEDIDO_INEXISTENTE"),
    });
    expect(m.createClient).not.toHaveBeenCalled();
  });

  it("mensajesParaConstanciaAction regresa los mensajes; sin datos, []", async () => {
    const sb = sesion({ mensajes_para_constancia_panel: { data: LISTA, error: null } });
    expect(await mensajesParaConstanciaAction(PEDIDO)).toEqual({ ok: true, datos: { mensajes: LISTA } });
    expect(llamadas(sb, "mensajes_para_constancia_panel")).toEqual([{ p_pedido_id: PEDIDO, p_limite: 20 }]);

    sesion({ mensajes_para_constancia_panel: { data: null, error: null } });
    expect(await mensajesParaConstanciaAction(PEDIDO)).toEqual({ ok: true, datos: { mensajes: [] } });
  });

  it("mensajesParaConstanciaAction: el error de la base llega con su código (ROL_INSUFICIENTE)", async () => {
    sesion({ mensajes_para_constancia_panel: { data: null, error: { message: "ROL_INSUFICIENTE" } } });
    expect(await mensajesParaConstanciaAction(PEDIDO)).toEqual({
      ok: false,
      codigo: "ROL_INSUFICIENTE",
      error: mensajeDeError("ROL_INSUFICIENTE"),
    });
  });
});
