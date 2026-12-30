/**
 * Chat · La bandeja del panel (diseño 5.3; contrato 5.9, «Del panel», y D22): bandeja.ts, que es puro, y la
 * página /panel/mensajes. La página se revisa como árbol: sin renderer, los componentes hijos no corren
 * (`buscar` y `texto` del arnés). La sesión, la lectura, Link y Paginacion son dobles.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversacionPanel, FilaBandeja } from "@/lib/chat/tipos";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import { buscar, esperar, montar, pulsar, reiniciar, texto } from "./_arnes-react";

const m = vi.hoisted(() => ({
  requiereRol: vi.fn(),
  leerBandeja: vi.fn(),
  leerConversacionPanel: vi.fn(),
  obtenerConfigCheckout: vi.fn(),
  Conversacion: vi.fn((_p: unknown) => null),
  Paginacion: vi.fn((_p: unknown) => null),
  Link: vi.fn((_p: unknown) => null),
}));
vi.mock("@/lib/auth/roles", () => ({ requiereRol: m.requiereRol }));
vi.mock("@/lib/chat/leer", () => ({ leerBandeja: m.leerBandeja, leerConversacionPanel: m.leerConversacionPanel }));
vi.mock("@/components/ui/Paginacion", () => ({ default: m.Paginacion }));
vi.mock("next/link", () => ({ default: m.Link }));

import PaginaMensajes from "@/app/panel/mensajes/page";
import {
  cuandoFila,
  FILTROS_BANDEJA,
  filtroDe,
  hrefBandeja,
  nombreFila,
  POR_PAGINA_BANDEJA,
  textoResuelta,
  textoFotos,
  textoUltimo,
  textoVacio,
} from "@/lib/chat/bandeja";

type Nodo = { type?: unknown; props?: Record<string, unknown> };
const AHORA = Date.parse("2026-12-24T18:00:00Z");
const hace = (horas: number) => new Date(AHORA - horas * 3_600_000).toISOString();
const fila = (extra: Partial<FilaBandeja> = {}): FilaBandeja => ({
  id: "c1",
  nombre: "Ana López",
  invitada: false,
  pedido_numero: "SK-01023",
  extracto: "Hola, ¿ya salió mi pedido?",
  fotos: 0,
  ultimo_autor: "clienta",
  ultimo_mensaje_en: hace(3),
  esperando_desde: hace(3),
  sin_leer: true,
  estado: "abierta",
  ...extra,
});
const pagina = (sp: Record<string, string | undefined> = {}) =>
  PaginaMensajes({ searchParams: Promise.resolve(sp) }) as Promise<unknown>;
const enlaces = (arbol: unknown) => buscar(arbol, (n) => n.type === m.Link);
const enlace = (arbol: unknown, href: string) => enlaces(arbol).find((n) => n.props?.href === href) as Nodo;

beforeEach(() => {
  vi.clearAllMocks();
  m.requiereRol.mockResolvedValue({ activo: true, rol: "auxiliar", nombre: "Luz" });
  m.leerBandeja.mockResolvedValue({ total: 0, filas: [] });
});

describe("bandeja.ts (P4·T5)", () => {
  it("los filtros: tres pestañas en orden, 25 por página y cualquier otro valor es «todas»", () => {
    expect(FILTROS_BANDEJA.map((f) => f.etiqueta)).toEqual(["Sin contestar", "Todas", "Resueltas"]);
    expect(POR_PAGINA_BANDEJA).toBe(25);
    expect(filtroDe("sin_contestar")).toBe("sin_contestar");
    expect(filtroDe("resueltas")).toBe("resueltas");
    for (const v of ["todas", undefined, "otra", ["resueltas"], 3]) expect(filtroDe(v)).toBe("todas");
  });

  it("hrefBandeja: el filtro solo si no es «todas» y la búsqueda si trae algo", () => {
    expect(hrefBandeja("todas", null)).toBe("/panel/mensajes");
    expect(hrefBandeja("sin_contestar", null)).toBe("/panel/mensajes?filtro=sin_contestar");
    expect(hrefBandeja("resueltas", "SK-01023")).toBe("/panel/mensajes?filtro=resueltas&q=SK-01023");
    expect(hrefBandeja("todas", "ana lópez")).toBe("/panel/mensajes?q=ana+l%C3%B3pez");
  });

  it("nombreFila: la cuenta con su nombre; la invitada con la marca; sin nombre, «Clienta» o «Invitada»", () => {
    expect(nombreFila(fila())).toBe("Ana López");
    expect(nombreFila(fila({ nombre: null }))).toBe("Clienta");
    expect(nombreFila(fila({ nombre: "Ana", invitada: true }))).toBe("Ana · invitada");
    expect(nombreFila(fila({ nombre: null, invitada: true }))).toBe("Invitada");
  });

  it("textoUltimo y textoFotos: el principio del mensaje; si es solo de fotos, «Foto» o «N fotos»", () => {
    expect(textoUltimo(fila())).toEqual({ texto: "Hola, ¿ya salió mi pedido?", soloFotos: false });
    expect(textoUltimo(fila({ extracto: "", fotos: 1 }))).toEqual({ texto: "Foto", soloFotos: true });
    expect(textoUltimo(fila({ extracto: "", fotos: 3 }))).toEqual({ texto: "3 fotos", soloFotos: true });
    expect(textoUltimo(fila({ extracto: "Mira", fotos: 2 }))).toEqual({ texto: "Mira", soloFotos: false });
    expect(textoFotos(1)).toBe("Foto");
    expect(textoFotos(2)).toBe("2 fotos");
  });

  it("cuandoFila: «espera hace 3 h» si está sin contestar; si no, la hora del último mensaje", () => {
    expect(cuandoFila(fila(), AHORA)).toBe("espera hace 3 h");
    expect(cuandoFila(fila({ esperando_desde: hace(0.5) }), AHORA)).toBe("espera hace 30 min");
    expect(cuandoFila(fila({ esperando_desde: null, ultimo_mensaje_en: hace(30) }), AHORA)).toBe(fechaHoraPanel(hace(30)));
  });

  it("textoVacio: los dos del diseño, el de «Resueltas» y el de una búsqueda sin resultados", () => {
    expect(textoVacio("sin_contestar", null)).toBe("No hay mensajes sin contestar.");
    expect(textoVacio("todas", null)).toBe("Todavía no hay mensajes.");
    expect(textoVacio("resueltas", null)).toBe("No hay conversaciones resueltas.");
    expect(textoVacio("todas", "ana")).toBe("Ninguna conversación coincide con tu búsqueda.");
  });
});

describe("la página /panel/mensajes (P4·T5)", () => {
  it("es de la administradora y la auxiliar, y lee con el filtro, la búsqueda limpia y la página de la base", async () => {
    await pagina({ filtro: "sin_contestar", q: "  ana  ", pagina: "2" });
    expect(m.requiereRol).toHaveBeenCalledWith(["administradora", "auxiliar"]);
    expect(m.leerBandeja).toHaveBeenLastCalledWith("sin_contestar", "ana", 3);
    await pagina();
    expect(m.leerBandeja).toHaveBeenLastCalledWith("todas", null, 1);
    await pagina({ filtro: "otra", q: "   ", pagina: "-4" });
    expect(m.leerBandeja).toHaveBeenLastCalledWith("todas", null, 1);
    await pagina({ pagina: "99999999999" });
    expect(m.leerBandeja).toHaveBeenLastCalledWith("todas", null, 100_001);
  });

  it("las pestañas: en orden, la activa con aria-current y cada una conserva la búsqueda", async () => {
    const arbol = await pagina({ filtro: "resueltas", q: "ana" });
    const tabs = enlaces(arbol).filter((n) => ["Sin contestar", "Todas", "Resueltas"].includes(texto(n)));
    expect(tabs.map((n) => [texto(n), n.props?.href, n.props?.["aria-current"]])).toEqual([
      ["Sin contestar", "/panel/mensajes?filtro=sin_contestar&q=ana", undefined],
      ["Todas", "/panel/mensajes?q=ana", undefined],
      ["Resueltas", "/panel/mensajes?filtro=resueltas&q=ana", "page"],
    ]);
  });

  it("el buscador: formulario GET con role=search, su etiqueta, el campo q y el filtro escondido", async () => {
    const arbol = await pagina({ filtro: "sin_contestar", q: "ana" });
    const [form] = buscar(arbol, (n) => n.type === "form") as Nodo[];
    expect(form.props).toMatchObject({ role: "search", method: "get", action: "/panel/mensajes" });
    const campos = buscar(form, (n) => n.type === "input") as Nodo[];
    expect(campos.map((c) => c.props)).toEqual([
      expect.objectContaining({ type: "hidden", name: "filtro", value: "sin_contestar" }),
      expect.objectContaining({ id: "buscar-mensajes", type: "search", name: "q", defaultValue: "ana" }),
    ]);
    const [etiqueta] = buscar(form, (n) => n.type === "label") as Nodo[];
    expect(etiqueta.props?.htmlFor).toBe("buscar-mensajes");
    expect(texto(etiqueta)).toBe("Buscar por nombre, correo o número de pedido");
    // Sin filtro, sin el campo escondido.
    const sinFiltro = await pagina();
    expect(buscar(sinFiltro, (n) => n.type === "input" && n.props?.type === "hidden")).toEqual([]);
  });

  it("cada renglón enlaza entero a su conversación, con nombre, pedido, cuándo y el último mensaje", async () => {
    m.leerBandeja.mockResolvedValue({
      total: 2,
      filas: [
        fila(),
        fila({
          id: "c2",
          nombre: null,
          invitada: true,
          pedido_numero: "SK-01030",
          extracto: "",
          fotos: 2,
          ultimo_autor: "tienda",
          ultimo_mensaje_en: hace(30),
          esperando_desde: null,
          sin_leer: false,
        }),
      ],
    });
    const arbol = await pagina();
    const uno = enlace(arbol, "/panel/mensajes/c1");
    expect(uno.props?.prefetch).toBe(false);
    expect(String(uno.props?.className)).toContain("font-semibold");
    for (const t of ["Ana López", "SK-01023", "espera hace", "Hola, ¿ya salió mi pedido?", " · sin leer"]) {
      expect(texto(uno), t).toContain(t);
    }
    const dos = enlace(arbol, "/panel/mensajes/c2");
    expect(String(dos.props?.className)).not.toContain("font-semibold");
    for (const t of ["Invitada", "SK-01030", fechaHoraPanel(hace(30)), "2 fotos"]) expect(texto(dos), t).toContain(t);
    expect(texto(dos)).not.toContain("sin leer");
    expect(buscar(dos, (n) => n.props?.["aria-hidden"] === "true")).toHaveLength(1);
    expect(buscar(uno, (n) => n.props?.["aria-hidden"] === "true")).toHaveLength(0);
  });

  it("vacía dice por qué; con la lectura caída avisa con role=alert y sin paginación", async () => {
    expect(texto(await pagina({ filtro: "sin_contestar" }))).toContain("No hay mensajes sin contestar.");
    expect(texto(await pagina())).toContain("Todavía no hay mensajes.");
    m.leerBandeja.mockResolvedValue(null);
    const arbol = await pagina();
    const [alerta] = buscar(arbol, (n) => n.props?.role === "alert") as Nodo[];
    expect(texto(alerta)).toBe("No se pudieron leer los mensajes. Recarga la página.");
    expect(buscar(arbol, (n) => n.type === m.Paginacion)).toEqual([]);
  });

  it("la paginación: 25 por página, la página de la dirección y los filtros que conserva", async () => {
    m.leerBandeja.mockResolvedValue({ total: 60, filas: [fila()] });
    const arbol = await pagina({ filtro: "resueltas", q: "ana", pagina: "2" });
    const [p] = buscar(arbol, (n) => n.type === m.Paginacion) as Nodo[];
    expect(p.props).toEqual({
      pagina: 2,
      total: 60,
      porPagina: 25,
      basePath: "/panel/mensajes",
      parametros: { filtro: "resueltas", q: "ana" },
    });
  });
});

// P4·T6 · La conversación del panel (diseño 5.4). Los vi.mock se izan: el arnés de hooks para «Marcar como
// resuelta», la acción, el diálogo, la configuración, Conversacion (de P3) y notFound.
vi.mock("react", async (o) => ({ ...(await o<typeof import("react")>()), ...(await import("./_arnes-react")).hooks }));
const chat = vi.hoisted(() => ({
  resolverConversacionAction: vi.fn(
    async (_id: string) => ({ ok: true, datos: null }) as { ok: boolean; codigo?: string; error?: string },
  ),
}));
vi.mock("@/lib/datos/acciones-chat-panel", () => chat);
vi.mock("@/app/panel/_componentes/confirmacion", () => ({ pedirConfirmacion: vi.fn(async () => true) }));
vi.mock("@/lib/datos/config-publica", () => ({ obtenerConfigCheckout: m.obtenerConfigCheckout }));
vi.mock("@/components/chat/Conversacion", () => ({ Conversacion: m.Conversacion }));
vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));

const { default: PaginaConversacion } = await import("@/app/panel/mensajes/[id]/page");
const { Resolver } = await import("@/app/panel/mensajes/[id]/_componentes/resolver");
const { MensajesAccion } = await import("@/app/panel/_componentes/accion-panel");
const { vistaDePanel } = await import("@/lib/chat/vista");

describe("la conversación del panel y «Marcar como resuelta» (P4·T6)", () => {
  const CONV = "11111111-1111-4111-8111-111111111111";
  const P1 = "33333333-3333-4333-8333-333333333333";
  const P2 = "44444444-4444-4444-8444-444444444444";
  const CLIENTA = "77777777-7777-4777-8777-777777777777";
  const conversacion = (
    extra: Partial<ConversacionPanel["conversacion"]> = {},
    clienta: Partial<ConversacionPanel["clienta"]> = {},
  ): ConversacionPanel => ({
    conversacion: {
      id: CONV,
      estado: "abierta",
      resuelta_en: null,
      resuelta_por_nombre: null,
      creada_en: "2026-12-20T16:00:00Z",
      ultimo_mensaje_en: "2026-12-24T16:05:00Z",
      ultimo_autor: "clienta",
      esperando_desde: "2026-12-24T16:05:00Z",
      sin_leer: true,
      tienda_leyo_hasta: 0,
      fotos_usadas: 0,
      ...extra,
    },
    clienta: {
      nombre: "Ana López",
      email: "ana@saskesita.test",
      telefono: "744 123 4567",
      cliente_id: CLIENTA,
      invitada: false,
      ...clienta,
    },
    pedidos: [
      { id: P1, numero: "SK-01023", estado: "pagado", creado_en: "2026-12-20T16:00:00Z" },
      { id: P2, numero: "SK-01030", estado: "enviado", creado_en: "2026-12-10T16:00:00Z" },
    ],
    mensajes: [
      {
        id: 1,
        autor: "clienta",
        personal_nombre: null,
        texto: "Hola",
        creado_en: "2026-12-24T16:05:00Z",
        pedido_id: null,
        pedido_numero: null,
        fotos: [],
      },
    ],
    hay_anteriores: false,
  });
  const abrir = (sp: { pedido?: string } = {}) =>
    PaginaConversacion({ params: Promise.resolve({ id: CONV }), searchParams: Promise.resolve(sp) }) as Promise<unknown>;
  const propsConversacion = (arbol: unknown) =>
    (buscar(arbol, (n) => n.type === m.Conversacion)[0] as Nodo).props as Record<string, unknown>;
  const hayResolver = (arbol: unknown) => buscar(arbol, (n) => n.type === Resolver).length > 0;
  const recarga = vi.fn();

  beforeEach(() => {
    reiniciar();
    recarga.mockClear();
    chat.resolverConversacionAction.mockClear();
    vi.stubGlobal("window", { location: { reload: recarga, pathname: "/panel/mensajes" } });
    m.requiereRol.mockResolvedValue({ activo: true, rol: "administradora", nombre: "Luz" });
    m.leerConversacionPanel.mockResolvedValue(conversacion());
    m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: true });
  });
  afterEach(async () => {
    await esperar();
    vi.unstubAllGlobals();
  });

  it("es de la administradora y la auxiliar; si no se puede leer, notFound", async () => {
    m.leerConversacionPanel.mockResolvedValue(null);
    await expect(abrir()).rejects.toThrow("NOT_FOUND");
    expect(m.requiereRol).toHaveBeenCalledWith(["administradora", "auxiliar"]);
    expect(m.leerConversacionPanel).toHaveBeenCalledWith(CONV);
  });

  it("le pasa a Conversacion la clave del panel, la vista, sus pedidos y el ?pedido= solo si es suyo (D19)", async () => {
    expect(propsConversacion(await abrir({ pedido: P2 }))).toEqual({
      clave: { lado: "panel", conversacionId: CONV },
      inicial: vistaDePanel(conversacion()),
      pedidos: [
        { valor: P1, etiqueta: "SK-01023" },
        { valor: P2, etiqueta: "SK-01030" },
      ],
      pedidoInicial: P2,
      apagada: false,
    });
    expect(propsConversacion(await abrir({ pedido: "55555555-5555-4555-8555-555555555555" })).pedidoInicial).toBeNull();
    expect(propsConversacion(await abrir()).pedidoInicial).toBeNull();
  });

  it("con la tienda apagada, Conversacion va con apagada y «Marcar como resuelta» sigue", async () => {
    m.obtenerConfigCheckout.mockResolvedValue({ pedidoConfiableActivo: false });
    const arbol = await abrir();
    expect(propsConversacion(arbol).apagada).toBe(true);
    expect(hayResolver(arbol)).toBe(true);
  });

  it("al lado: sus datos, «Con cuenta», sus pedidos con enlace y «Ver ficha» solo para la administradora", async () => {
    let arbol = await abrir();
    for (const t of ["Ana López", "ana@saskesita.test", "744 123 4567", "Con cuenta", "Sus pedidos"]) {
      expect(texto(arbol), t).toContain(t);
    }
    expect(enlace(arbol, `/panel/pedidos/${P1}`)).toBeDefined();
    expect(texto(enlace(arbol, `/panel/pedidos/${P2}`))).toBe("SK-01030");
    expect(texto(enlace(arbol, `/panel/clientes/${CLIENTA}`))).toBe("Ver ficha");
    // Revisión de la rama, A2: «← Volver a Mensajes» es un <a> (navegación dura), no un Link, para que el layout
    // vuelva a contar «Mensajes, N sin leer».
    const volver = buscar(arbol, (n) => n.type === "a" && n.props?.href === "/panel/mensajes");
    expect(volver).toHaveLength(1);
    expect(texto(volver[0])).toBe("← Volver a Mensajes");
    expect(enlace(arbol, "/panel/mensajes")).toBeUndefined();

    m.requiereRol.mockResolvedValue({ activo: true, rol: "auxiliar", nombre: "Mar" });
    arbol = await abrir();
    expect(enlace(arbol, `/panel/clientes/${CLIENTA}`)).toBeUndefined();
    expect(texto(arbol)).toContain("ana@saskesita.test");

    m.requiereRol.mockResolvedValue({ activo: true, rol: "administradora", nombre: "Luz" });
    m.leerConversacionPanel.mockResolvedValue(conversacion({}, { nombre: null, cliente_id: null, invitada: true }));
    arbol = await abrir();
    expect(texto(arbol)).toContain("Invitada");
    expect(texto(arbol)).not.toContain("Con cuenta");
    expect(buscar(arbol, (n) => n.type === m.Link && texto(n) === "Ver ficha")).toEqual([]);
  });

  it("una resuelta dice cuándo y quién, sin el botón", async () => {
    m.leerConversacionPanel.mockResolvedValue(
      conversacion({ estado: "resuelta", resuelta_en: "2026-12-24T16:15:00Z", resuelta_por_nombre: "Luz", esperando_desde: null }),
    );
    const arbol = await abrir();
    expect(texto(arbol)).toContain("Resuelta el 24/12 a las 10:15 por Luz");
    expect(hayResolver(arbol)).toBe(false);
  });

  it("textoResuelta: en hora del Centro; sin nombre, sin «por»", () => {
    expect(textoResuelta({ resuelta_en: "2026-12-24T16:15:00Z", resuelta_por_nombre: "Luz" })).toBe(
      "Resuelta el 24/12 a las 10:15 por Luz",
    );
    expect(textoResuelta({ resuelta_en: "2026-01-05T08:05:00Z", resuelta_por_nombre: null })).toBe(
      "Resuelta el 05/01 a las 02:05",
    );
    expect(textoResuelta({ resuelta_en: null, resuelta_por_nombre: null })).toBe("Resuelta");
  });

  it("«Marcar como resuelta» corre la acción y recarga (G23)", async () => {
    const a = montar(Resolver, { conversacionId: CONV });
    pulsar(a, "Marcar como resuelta");
    await esperar();
    expect(chat.resolverConversacionAction).toHaveBeenCalledWith(CONV);
    expect(recarga).toHaveBeenCalledTimes(1);
  });

  it("si falla, dice por qué y no recarga", async () => {
    chat.resolverConversacionAction.mockResolvedValueOnce({
      ok: false,
      codigo: "CHAT_NO_EXISTE",
      error: "Esa conversación ya no existe. Recarga la página.",
    });
    pulsar(montar(Resolver, { conversacionId: CONV }), "Marcar como resuelta");
    await esperar();
    const a = montar(Resolver, { conversacionId: CONV });
    const [mensajes] = buscar(a, (n) => n.type === MensajesAccion) as Nodo[];
    expect(mensajes.props?.error).toBe("Esa conversación ya no existe. Recarga la página.");
    expect(recarga).not.toHaveBeenCalled();
  });
});
