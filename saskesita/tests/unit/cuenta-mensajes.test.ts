/**
 * «Mi cuenta → Mensajes» (diseño 4.1 y 4.4; contrato 5.9): el renglón del menú solo con la tienda
 * encendida, y la página apagada o encendida, con el pedido revisado y el borrador.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  ruta: "/cuenta/mensajes",
  config: vi.fn(),
  leerChatClienta: vi.fn(),
  leerMiPedido: vi.fn(),
}));

vi.mock("next/navigation", () => ({ usePathname: () => m.ruta }));
vi.mock("@/lib/datos/config-publica", () => ({ obtenerConfigCheckout: m.config }));
vi.mock("@/lib/chat/leer", () => ({ leerChatClienta: m.leerChatClienta }));
vi.mock("@/lib/mi-pedido/leer", () => ({ leerMiPedido: m.leerMiPedido }));
vi.mock("@/lib/datos/acciones-chat", () => ({
  leerMensajesAction: vi.fn(),
  enviarMensajeAction: vi.fn(),
  prepararFotoAction: vi.fn(),
  confirmarFotoAction: vi.fn(),
  marcarLeidaAction: vi.fn(),
}));
// P4·T4: canal.ts también importa las acciones del panel, que traen server-only (no instalado en Vitest).
vi.mock("@/lib/datos/acciones-chat-panel", () => ({
  leerConversacionPanelAction: vi.fn(),
  enviarMensajePanelAction: vi.fn(),
  marcarLeidaPanelAction: vi.fn(),
  prepararFotoPanelAction: vi.fn(),
  confirmarFotoPanelAction: vi.fn(),
}));

import { NavLateral } from "@/app/(tienda)/cuenta/_componentes/nav-lateral";
import MensajesPage from "@/app/(tienda)/cuenta/mensajes/page";

const texto = (t: string) => t.replace(/<[^>]+>/g, "");
const encendida = {
  pedidoConfiableActivo: true,
  horario: "de lunes a viernes, de 10:00 a 18:00",
  contacto: { whatsapp: "+52 744 000 1234" },
};
const pagina = async (sp: { pedido?: string; escribir?: string } = {}) =>
  renderToStaticMarkup(await MensajesPage({ searchParams: Promise.resolve(sp) }));

beforeEach(() => {
  m.config.mockReset();
  m.leerChatClienta.mockReset();
  m.leerMiPedido.mockReset();
  m.config.mockResolvedValue(encendida);
  m.leerChatClienta.mockResolvedValue({ conversacion: null, mensajes: [], hay_anteriores: false });
  m.leerMiPedido.mockResolvedValue({ mi: null, haySesion: true });
});

describe("NavLateral", () => {
  it("sin conMensajes: los cuatro de hoy, sin «Mensajes»", () => {
    const h = renderToStaticMarkup(createElement(NavLateral));
    expect(h).not.toContain('href="/cuenta/mensajes"');
    expect(texto(h)).toBe("Mis pedidosMis preventas y saldoMis puntosMis datos");
  });

  it("con conMensajes: «Mensajes» segundo, y marcado en su ruta", () => {
    const h = renderToStaticMarkup(createElement(NavLateral, { conMensajes: true }));
    expect(texto(h)).toBe("Mis pedidosMensajesMis preventas y saldoMis puntosMis datos");
    // El orden de los atributos lo decide `Link`: se busca la etiqueta y luego el atributo.
    const enlace = h.match(/<a[^>]*href="\/cuenta\/mensajes"[^>]*>/)?.[0];
    expect(enlace).toContain('aria-current="page"');
  });
});

describe("/cuenta/mensajes", () => {
  it("tienda apagada: «Muy pronto…» con el enlace de WhatsApp, sin conversación ni lectura", async () => {
    m.config.mockResolvedValue({ ...encendida, pedidoConfiableActivo: false });
    const h = await pagina();
    expect(texto(h)).toContain("Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.");
    expect(h).toContain('href="https://wa.me/527440001234');
    expect(h).not.toContain("<textarea");
    expect(m.leerChatClienta).not.toHaveBeenCalled();
  });

  it("encendida: el título, «Contestamos {horario}» y la conversación de la cuenta (sin número)", async () => {
    const h = await pagina();
    const t = texto(h);
    expect(t).toContain("Mensajes con Saskesita");
    expect(t).toContain("Contestamos de lunes a viernes, de 10:00 a 18:00");
    expect(t).toContain("Todavía no hay mensajes. ¿En qué te ayudamos?");
    expect(h).toContain('aria-labelledby="mensajes-titulo"');
    expect(m.leerChatClienta).toHaveBeenCalledWith(null);
  });

  it("si la lectura falla, la conversación vacía (D40)", async () => {
    m.leerChatClienta.mockResolvedValue(null);
    expect(texto(await pagina())).toContain("Todavía no hay mensajes. ¿En qué te ayudamos?");
  });

  it("?pedido= de su cuenta: el chip «Sobre el pedido … · Quitar»; ajeno, nada", async () => {
    m.leerMiPedido.mockResolvedValue({ mi: { numero: "SK-01023" }, haySesion: true });
    expect(texto(await pagina({ pedido: "SK-01023" }))).toContain("Sobre el pedido SK-01023 · Quitar");
    expect(m.leerMiPedido).toHaveBeenCalledWith("SK-01023", { soloSesion: true });
    m.leerMiPedido.mockResolvedValue({ mi: null, haySesion: true });
    expect(texto(await pagina({ pedido: "SK-09999" }))).not.toContain("Sobre el pedido");
  });

  it("?escribir=: el borrador con el número revisado, sin él, o nada si la clave no existe", async () => {
    m.leerMiPedido.mockResolvedValue({ mi: { numero: "SK-01023" }, haySesion: true });
    expect(await pagina({ pedido: "SK-01023", escribir: "cancelar" })).toContain(
      ">Quiero cancelar mi pedido SK-01023.</textarea>",
    );
    expect(await pagina({ escribir: "cancelar" })).toContain(">Quiero cancelar mi pedido.</textarea>");
    expect(await pagina({ escribir: "<b>hola</b>" })).toMatch(/<textarea[^>]*><\/textarea>/);
  });
});
