/**
 * `vistaDeClienta` y `canalClienta` (contrato 5.9). P4·T4 agrega al final el `describe` de `vistaDePanel`
 * y `canalPanel`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  leer: vi.fn(),
  enviar: vi.fn(),
  preparar: vi.fn(),
  confirmar: vi.fn(),
  marcar: vi.fn(),
}));
vi.mock("@/lib/datos/acciones-chat", () => ({
  leerMensajesAction: m.leer,
  enviarMensajeAction: m.enviar,
  prepararFotoAction: m.preparar,
  confirmarFotoAction: m.confirmar,
  marcarLeidaAction: m.marcar,
}));
// P4·T4: canal.ts también importa las acciones del panel, que traen server-only (no instalado en Vitest).
vi.mock("@/lib/datos/acciones-chat-panel", () => ({
  leerConversacionPanelAction: vi.fn(),
  enviarMensajePanelAction: vi.fn(),
  marcarLeidaPanelAction: vi.fn(),
  prepararFotoPanelAction: vi.fn(),
  confirmarFotoPanelAction: vi.fn(),
}));

import { canalClienta, canalDe } from "@/lib/chat/canal";
import type { ConversacionPanel, PaginaClienta } from "@/lib/chat/tipos";
import { vistaDeClienta } from "@/lib/chat/vista";
import { mensajeDeError } from "@/lib/errores/codigos";

const CONV = "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b";
const FOTO = "3f2a1c4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b";
const PAGINA: PaginaClienta = {
  conversacion: { id: CONV, estado: "abierta", sin_leer: 1, fotos_usadas: 4, clienta_escribio: true },
  mensajes: [
    { id: 1, autor: "clienta", firma: null, texto: "Hola", creado_en: "2026-12-28T18:00:00Z", pedido_numero: "SK-01023", fotos: [FOTO] },
    { id: 2, autor: "tienda", firma: "Saskesita", texto: "¡Hola!", creado_en: "2026-12-28T18:05:00Z", pedido_numero: null, fotos: [] },
  ],
  hay_anteriores: true,
};

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
});

describe("vistaDeClienta", () => {
  it("en la cuenta (sin número): «Tú» y «Saskesita», y la etiqueta del pedido enlaza a /cuenta/pedidos", () => {
    expect(vistaDeClienta(PAGINA, null)).toEqual({
      conversacionId: CONV,
      hayAnteriores: true,
      fotosUsadas: 4,
      mensajes: [
        {
          id: 1,
          mio: true,
          firma: "Tú",
          texto: "Hola",
          creadoEn: "2026-12-28T18:00:00Z",
          pedido: { numero: "SK-01023", href: "/cuenta/pedidos/SK-01023" },
          fotos: [FOTO],
        },
        {
          id: 2,
          mio: false,
          firma: "Saskesita",
          texto: "¡Hola!",
          creadoEn: "2026-12-28T18:05:00Z",
          pedido: null,
          fotos: [],
        },
      ],
    });
  });

  it("en el enlace (con número): la etiqueta va sin enlace", () => {
    expect(vistaDeClienta(PAGINA, "SK-01023").mensajes[0].pedido).toEqual({ numero: "SK-01023", href: null });
  });

  it("el número del pedido va codificado en el enlace", () => {
    const p = { ...PAGINA, mensajes: [{ ...PAGINA.mensajes[0], pedido_numero: "SK 1/2" }] };
    expect(vistaDeClienta(p, null).mensajes[0].pedido?.href).toBe("/cuenta/pedidos/SK%201%2F2");
  });

  it("la tienda siempre firma «Saskesita», aunque la base mandara otra cosa", () => {
    const p = { ...PAGINA, mensajes: [{ ...PAGINA.mensajes[1], firma: null }] };
    expect(vistaDeClienta(p, null).mensajes[0].firma).toBe("Saskesita");
  });

  it("sin conversación: sin id, sin mensajes y 0 fotos usadas", () => {
    expect(vistaDeClienta({ conversacion: null, mensajes: [], hay_anteriores: false }, null)).toEqual({
      conversacionId: null,
      mensajes: [],
      hayAnteriores: false,
      fotosUsadas: 0,
    });
  });
});

describe("canalClienta", () => {
  it("urlFoto: la del pedido con número (codificado) y la de la cuenta sin él", () => {
    expect(canalClienta("SK-01023").urlFoto(FOTO)).toBe(`/pedido/SK-01023/mensajes/foto/${FOTO}`);
    expect(canalClienta("SK 1/2").urlFoto(FOTO)).toBe(`/pedido/SK%201%2F2/mensajes/foto/${FOTO}`);
    expect(canalClienta(null).urlFoto(FOTO)).toBe(`/cuenta/mensajes/foto/${FOTO}`);
  });

  it("canalDe con lado clienta es canalClienta con su número", () => {
    expect(canalDe({ lado: "clienta", numero: null }).urlFoto(FOTO)).toBe(`/cuenta/mensajes/foto/${FOTO}`);
  });

  it("leer: llama la acción con su número y convierte con vistaDeClienta", async () => {
    m.leer.mockResolvedValue({ ok: true, pagina: PAGINA });
    expect(await canalClienta("SK-01023").leer({ desdeId: 2 })).toEqual({
      ok: true,
      datos: vistaDeClienta(PAGINA, "SK-01023"),
    });
    expect(m.leer).toHaveBeenCalledWith({ numero: "SK-01023", desdeId: 2 });
  });

  it("enviar, prepararFoto y confirmarFoto pasan sus datos y sus errores", async () => {
    const c = canalClienta(null);
    m.enviar.mockResolvedValue({ ok: true, mensajeId: 9 });
    expect(await c.enviar({ pedido: "SK-01023", texto: "Hola", fotos: [FOTO], vistoHasta: 2 })).toEqual({
      ok: true,
      datos: { mensajeId: 9 },
    });
    expect(m.enviar).toHaveBeenCalledWith({ numero: null, pedido: "SK-01023", texto: "Hola", fotos: [FOTO], vistoHasta: 2 });
    m.preparar.mockResolvedValue({ ok: true, ruta: `${CONV}/${FOTO}.jpg`, token: "t" });
    expect(await c.prepararFoto({ mime: "image/jpeg", tamano: 10 })).toEqual({
      ok: true,
      datos: { ruta: `${CONV}/${FOTO}.jpg`, token: "t" },
    });
    m.confirmar.mockResolvedValue({ ok: false, codigo: "CHAT_FOTO_INVALIDA", error: "x" });
    expect(await c.confirmarFoto(`${CONV}/${FOTO}.jpg`)).toEqual({ ok: false, codigo: "CHAT_FOTO_INVALIDA", error: "x" });
    expect(m.confirmar).toHaveBeenCalledWith({ numero: null, ruta: `${CONV}/${FOTO}.jpg` });
  });

  it("marcarLeida nunca falla a la vista", async () => {
    m.marcar.mockRejectedValue(new Error("red caída"));
    await expect(canalClienta("SK-01023").marcarLeida(2)).resolves.toBeUndefined();
    expect(m.marcar).toHaveBeenCalledWith({ numero: "SK-01023", hastaId: 2 });
  });

  it("marcarLeida que falla (ok: false o excepción) se reintenta tras la siguiente lectura buena, hasta el mayor", async () => {
    const c = canalClienta("SK-01023");
    const tanda = () => new Promise((r) => setTimeout(r, 0));
    m.marcar.mockRejectedValueOnce(new Error("red caída")).mockResolvedValueOnce({ ok: false, codigo: "X", error: "x" });
    await c.marcarLeida(3);
    await c.marcarLeida(5);
    // Una lectura que falla no reintenta.
    m.leer.mockResolvedValueOnce({ ok: false, codigo: "ERROR_DESCONOCIDO", error: "x" });
    await c.leer({ desdeId: 5 });
    await tanda();
    expect(m.marcar).toHaveBeenCalledTimes(2);
    // La siguiente buena reintenta con el mayor pendiente; al dar ok, se limpia.
    m.leer.mockResolvedValue({ ok: true, pagina: PAGINA });
    m.marcar.mockResolvedValue({ ok: true });
    await c.leer({ desdeId: 5 });
    await tanda();
    expect(m.marcar).toHaveBeenCalledTimes(3);
    expect(m.marcar).toHaveBeenLastCalledWith({ numero: "SK-01023", hastaId: 5 });
    await c.leer({ desdeId: 5 });
    await tanda();
    expect(m.marcar).toHaveBeenCalledTimes(3);
  });

  it("una marca buena limpia lo pendiente: la lectura no vuelve a marcar", async () => {
    const c = canalClienta(null);
    m.marcar.mockResolvedValueOnce({ ok: false, codigo: "X", error: "x" }).mockResolvedValue({ ok: true });
    await c.marcarLeida(4);
    await c.marcarLeida(6);
    m.leer.mockResolvedValue({ ok: true, pagina: PAGINA });
    await c.leer({});
    await new Promise((r) => setTimeout(r, 0));
    expect(m.marcar).toHaveBeenCalledTimes(2);
  });
});

/**
 * P4·T4 · El panel (diseño 5.4; contrato 5.9, D18 y D19): vistaDePanel, canalPanel y la rama "panel" de
 * canalDe. Las acciones son dobles (doMock): las del panel y las de la clienta, que canal.ts también importa.
 */
describe("el panel: vistaDePanel, canalPanel y canalDe (P4·T4)", () => {
  const CONV = "11111111-1111-4111-8111-111111111111";
  const PEDIDO = "33333333-3333-4333-8333-333333333333";
  const F1 = "55555555-5555-4555-8555-555555555555";
  const F2 = "66666666-6666-4666-8666-666666666666";
  const a = {
    leer: vi.fn(),
    enviar: vi.fn(),
    abrir: vi.fn(),
    marcar: vi.fn(),
    resolver: vi.fn(),
    preparar: vi.fn(),
    confirmar: vi.fn(),
  };
  let vista: typeof import("@/lib/chat/vista");
  let canal: typeof import("@/lib/chat/canal");

  const conversacion = (clienta: Partial<ConversacionPanel["clienta"]> = {}): ConversacionPanel => ({
    conversacion: {
      id: CONV,
      estado: "abierta",
      resuelta_en: null,
      resuelta_por_nombre: null,
      creada_en: "2026-12-24T16:00:00Z",
      ultimo_mensaje_en: "2026-12-24T16:20:00Z",
      ultimo_autor: "tienda",
      esperando_desde: null,
      sin_leer: false,
      tienda_leyo_hasta: 1,
      fotos_usadas: 2,
    },
    clienta: { nombre: "Ana López", email: "ana@saskesita.test", telefono: null, cliente_id: null, invitada: false, ...clienta },
    pedidos: [{ id: PEDIDO, numero: "SK-01023", estado: "pagado", creado_en: "2026-12-20T16:00:00Z" }],
    mensajes: [
      {
        id: 1,
        autor: "clienta",
        personal_nombre: null,
        texto: "Hola, ¿ya salió mi pedido?",
        creado_en: "2026-12-24T16:05:00Z",
        pedido_id: PEDIDO,
        pedido_numero: "SK-01023",
        fotos: [F1],
      },
      {
        id: 2,
        autor: "tienda",
        personal_nombre: "Luz",
        texto: "Sí, hoy sale.",
        creado_en: "2026-12-24T16:10:00Z",
        pedido_id: null,
        pedido_numero: null,
        fotos: [],
      },
      {
        id: 3,
        autor: "tienda",
        personal_nombre: null,
        texto: "",
        creado_en: "2026-12-24T16:20:00Z",
        pedido_id: null,
        pedido_numero: null,
        fotos: [F2],
      },
    ],
    hay_anteriores: true,
  });

  beforeAll(async () => {
    vi.resetModules();
    vi.doMock("@/lib/datos/acciones-chat-panel", () => ({
      leerConversacionPanelAction: a.leer,
      enviarMensajePanelAction: a.enviar,
      abrirConversacionAction: a.abrir,
      marcarLeidaPanelAction: a.marcar,
      resolverConversacionAction: a.resolver,
      prepararFotoPanelAction: a.preparar,
      confirmarFotoPanelAction: a.confirmar,
    }));
    vi.doMock("@/lib/datos/acciones-chat", () => ({
      leerMensajesAction: vi.fn(),
      enviarMensajeAction: vi.fn(),
      prepararFotoAction: vi.fn(),
      confirmarFotoAction: vi.fn(),
      marcarLeidaAction: vi.fn(),
    }));
    vista = await import("@/lib/chat/vista");
    canal = await import("@/lib/chat/canal");
  });
  afterAll(() => {
    vi.doUnmock("@/lib/datos/acciones-chat-panel");
    vi.doUnmock("@/lib/datos/acciones-chat");
    vi.resetModules();
  });
  beforeEach(() => {
    for (const f of Object.values(a)) f.mockReset();
  });

  it("vistaDePanel: lo de la tienda es «mío», firma «Saskesita · contestó Luz» y el pedido enlaza al panel", () => {
    expect(vista.vistaDePanel(conversacion())).toEqual({
      conversacionId: CONV,
      mensajes: [
        {
          id: 1,
          mio: false,
          firma: "Ana López",
          texto: "Hola, ¿ya salió mi pedido?",
          creadoEn: "2026-12-24T16:05:00Z",
          pedido: { numero: "SK-01023", href: `/panel/pedidos/${PEDIDO}` },
          fotos: [F1],
        },
        {
          id: 2,
          mio: true,
          firma: "Saskesita · contestó Luz",
          texto: "Sí, hoy sale.",
          creadoEn: "2026-12-24T16:10:00Z",
          pedido: null,
          fotos: [],
        },
        {
          id: 3,
          mio: true,
          firma: "Saskesita",
          texto: "",
          creadoEn: "2026-12-24T16:20:00Z",
          pedido: null,
          fotos: [F2],
        },
      ],
      hayAnteriores: true,
      fotosUsadas: 2,
    });
  });

  it("vistaDePanel: sin nombre, la clienta firma «Invitada» o «Clienta»", () => {
    const firma = (c: ConversacionPanel) => vista.vistaDePanel(c).mensajes[0].firma;
    expect(firma(conversacion({ nombre: null, invitada: true }))).toBe("Invitada");
    expect(firma(conversacion({ nombre: null, invitada: false }))).toBe("Clienta");
  });

  it("canalPanel: cada método llama su acción con la conversación, y leer convierte con vistaDePanel", async () => {
    const c = canal.canalPanel(CONV);
    a.leer.mockResolvedValue({ ok: true, datos: conversacion() });
    expect(await c.leer({ desdeId: 5 })).toEqual({ ok: true, datos: vista.vistaDePanel(conversacion()) });
    expect(a.leer).toHaveBeenCalledWith({ id: CONV, desdeId: 5, antesId: undefined });

    a.enviar.mockResolvedValue({ ok: true, datos: { mensajeId: 9 } });
    expect(await c.enviar({ pedido: PEDIDO, texto: "Hola", fotos: [F1], vistoHasta: 3 })).toEqual({
      ok: true,
      datos: { mensajeId: 9 },
    });
    expect(a.enviar).toHaveBeenCalledWith({
      conversacionId: CONV,
      pedidoId: PEDIDO,
      texto: "Hola",
      fotos: [F1],
      vistoHasta: 3,
    });

    a.preparar.mockResolvedValue({ ok: true, datos: { ruta: `${CONV}/${F1}.jpg`, token: "t" } });
    await c.prepararFoto({ mime: "image/jpeg", tamano: 100 });
    expect(a.preparar).toHaveBeenCalledWith({ conversacionId: CONV, mime: "image/jpeg", tamano: 100 });

    a.confirmar.mockResolvedValue({ ok: true, datos: { fotoId: F1 } });
    expect(await c.confirmarFoto(`${CONV}/${F1}.jpg`)).toEqual({ ok: true, datos: { fotoId: F1 } });
    expect(a.confirmar).toHaveBeenCalledWith({ conversacionId: CONV, ruta: `${CONV}/${F1}.jpg` });

    expect(c.urlFoto(F1)).toBe(`/panel/mensajes/foto/${F1}`);
  });

  it("canalPanel: un error de la acción llega tal cual; una acción que rechaza llega como ERROR_DESCONOCIDO", async () => {
    const c = canal.canalPanel(CONV);
    a.leer.mockResolvedValue({ ok: false, codigo: "CHAT_NO_EXISTE", error: "Esa conversación ya no existe. Recarga la página." });
    expect(await c.leer({})).toEqual({
      ok: false,
      codigo: "CHAT_NO_EXISTE",
      error: "Esa conversación ya no existe. Recarga la página.",
    });
    a.enviar.mockRejectedValue(new Error("red caída"));
    expect(await c.enviar({ pedido: null, texto: "Hola", fotos: [], vistoHasta: 0 })).toEqual({
      ok: false,
      codigo: "ERROR_DESCONOCIDO",
      error: mensajeDeError(null),
    });
  });

  it("canalPanel: marcarLeida nunca falla a la vista", async () => {
    const c = canal.canalPanel(CONV);
    a.marcar.mockResolvedValue({ ok: true, datos: null });
    await expect(c.marcarLeida(7)).resolves.toBeUndefined();
    expect(a.marcar).toHaveBeenCalledWith({ conversacionId: CONV, hastaId: 7 });
    a.marcar.mockResolvedValue({ ok: false, codigo: "ROL_INSUFICIENTE", error: "x" });
    await expect(c.marcarLeida(8)).resolves.toBeUndefined();
    a.marcar.mockRejectedValue(new Error("red caída"));
    await expect(c.marcarLeida(9)).resolves.toBeUndefined();
  });

  it("canalPanel: una marca de leído que falla se reintenta tras la siguiente lectura buena, con la mayor", async () => {
    const c = canal.canalPanel(CONV);
    const tanda = () => new Promise((r) => setTimeout(r, 0));
    a.marcar
      .mockRejectedValueOnce(new Error("red caída"))
      .mockResolvedValueOnce({ ok: false, codigo: "ROL_INSUFICIENTE", error: "x" });
    await c.marcarLeida(3);
    await c.marcarLeida(5);
    // Una lectura que falla no reintenta.
    a.leer.mockResolvedValueOnce({ ok: false, codigo: "ERROR_DESCONOCIDO", error: "x" });
    await c.leer({});
    await tanda();
    expect(a.marcar).toHaveBeenCalledTimes(2);
    // La siguiente buena reintenta con la mayor; con ok se limpia, y la que sigue ya no marca.
    a.leer.mockResolvedValue({ ok: true, datos: conversacion() });
    a.marcar.mockResolvedValue({ ok: true, datos: null });
    await c.leer({});
    await tanda();
    expect(a.marcar).toHaveBeenCalledTimes(3);
    expect(a.marcar).toHaveBeenLastCalledWith({ conversacionId: CONV, hastaId: 5 });
    await c.leer({});
    await tanda();
    expect(a.marcar).toHaveBeenCalledTimes(3);
  });

  it("canalDe: la clave del panel usa las acciones del panel; la de la clienta sigue igual", async () => {
    a.leer.mockResolvedValue({ ok: true, datos: conversacion() });
    await canal.canalDe({ lado: "panel", conversacionId: CONV }).leer({});
    expect(a.leer).toHaveBeenCalledWith({ id: CONV, desdeId: undefined, antesId: undefined });
    expect(canal.canalDe({ lado: "panel", conversacionId: CONV }).urlFoto(F2)).toBe(`/panel/mensajes/foto/${F2}`);
    expect(canal.canalDe({ lado: "clienta", numero: null }).urlFoto(F2)).toBe(`/cuenta/mensajes/foto/${F2}`);
  });
});
