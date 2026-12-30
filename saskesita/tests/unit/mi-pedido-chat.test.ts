/**
 * «Mi pedido» con el chat (diseño 4.1, 4.2 y 13.2; contrato 5.9): la sección #mensajes y el aviso «… · Leer»
 * solo en el enlace, el enlace «Escríbenos sobre este pedido» en la cuenta, y nada con la tienda apagada.
 * Sin jsdom: HTML estático, con los módulos de cliente y de servidor simulados.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("@/lib/datos/acciones-mi-pedido", () => ({
  prepararSubidaAction: vi.fn(),
  confirmarSubidaAction: vi.fn(),
  rotarEnlaceAction: vi.fn(),
  olvidarDispositivoAction: vi.fn(),
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/datos/acciones-pedido", () => ({ iniciarPagoMercadoPagoAction: vi.fn() }));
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

import { VistaMiPedido } from "@/components/pedido/VistaMiPedido";
import type { ChatDeMiPedido, PaginaClienta } from "@/lib/chat/tipos";
import type { ConfigCheckout } from "@/lib/datos/config-publica";
import type { MiPedido } from "@/lib/mi-pedido/tipos";

const config: ConfigCheckout = {
  tarifas: { estafeta: 200, fedex: 250, correos: 100 }, umbralEnvioGratis: 3000, mostrarAgotados: true, datosBancarios: null,
  contacto: { whatsapp: "+52 744 000 1234" }, proveedor: null, tiemposEntrega: null, tarifasDesde4: {},
  horario: "de lunes a viernes, de 10:00 a 18:00", mercadoPagoActivo: false, pedidoConfiableActivo: true,
  plazosPublicos: null, terminosVersionVigente: "1.0", preventaNoLiquidada: "saldo_a_favor",
  penaTope: "todo_lo_adelantado", legado: "saldo_a_favor",
} as ConfigCheckout;

const mi = {
  numero: "SK-01023", estado: "pendiente_pago", paso: "esperando_pago", tipo: "contado",
  metodo_pago: "transferencia_manual", creado_en: "2026-11-28T18:00:00Z", linea: [],
  renglones: [{
    id: "r1", producto_nombre: "Figura Sakura", variante_desc: null, cantidad: 1, precio_unitario: 850,
    es_preventa: false, anticipo_monto: 0, saldo_monto: 0, llegada_prometida: null, llegada_registrada_en: null,
    cancelado_en: null, cancelacion_causa: null, detalles_empaque: null,
  }],
  totales: { subtotal: 850, descuento: 0, envio: 200, total: 1050, saldo_aplicado: 0, pagado: 0, por_pagar_ahora: 1050 },
  pago: {
    concepto: "completo", tipo: "transferencia_manual", monto: 1050, vence_en: "2026-12-05T18:00:00Z",
    puede_subir: true, motivo_no_subir: null, puede_reemplazar: false, intentos_restantes: 3,
    ronda: [], rondas_previas: [],
  },
  datos_bancarios: null,
  envio: { destinatario: "QA", calle: null, colonia: "Centro", ciudad: "Acapulco", cp: "39300",
           punto_entrega: null, paqueteria: "estafeta", guia: null, guia_existencia: null },
  cancelacion: null, compensaciones: [],
  cancelar: { puede_cancelar: false, solo_preventa: false, cancelar_hasta: null, devolucion: null },
  mixto_atrasado: null, terminos: { version: "1.0", aceptados_en: "2026-11-28T18:00:00Z" },
  contacto: { correo_enmascarado: "qa***@ejemplo.test", telefono_ultimos4: "0001", horario: null },
  por_sesion: false,
} as MiPedido;

const pagina = (sinLeer: number, escribio = true): PaginaClienta => ({
  conversacion: { id: "c1", estado: "abierta", sin_leer: sinLeer, fotos_usadas: 0, clienta_escribio: escribio },
  mensajes: [
    { id: 1, autor: "clienta", firma: null, texto: "Hola", creado_en: "2026-12-28T18:00:00Z", pedido_numero: null, fotos: [] },
    { id: 2, autor: "tienda", firma: "Saskesita", texto: "¡Hola!", creado_en: "2026-12-28T18:05:00Z", pedido_numero: null, fotos: [] },
  ],
  hay_anteriores: false,
});

const html = (o: {
  contexto?: "enlace" | "cuenta";
  chat?: ChatDeMiPedido | null;
  borrador?: string | null;
  activo?: boolean;
}) =>
  renderToStaticMarkup(
    createElement(VistaMiPedido, {
      mi,
      config: { ...config, pedidoConfiableActivo: o.activo ?? true },
      contexto: o.contexto ?? "enlace",
      haySesion: o.contexto === "cuenta",
      chat: o.chat,
      borrador: o.borrador,
    }),
  );
const texto = (t: string) => t.replace(/<[^>]+>/g, "");

describe("«Mi pedido» por enlace con el chat", () => {
  it("la sección id=mensajes «Mensajes con la tienda», después de «Lo que sigue» y antes de «Artículos»", () => {
    const h = html({ chat: pagina(0) });
    expect(h).toContain('id="mensajes"');
    const t = texto(h);
    expect(t).toContain("Mensajes con la tienda");
    expect(t).toContain("Contestamos de lunes a viernes, de 10:00 a 18:00");
    expect(t).toContain("Tu mensaje");
    expect(t.indexOf("Lo que sigue")).toBeLessThan(t.indexOf("Mensajes con la tienda"));
    expect(t.indexOf("Mensajes con la tienda")).toBeLessThan(t.indexOf("Artículos"));
  });

  it("el borrador empieza la caja", () => {
    expect(html({ chat: pagina(0), borrador: "Ya subí mi comprobante." })).toContain(">Ya subí mi comprobante.</textarea>");
  });

  it("con algo sin leer, arriba «Saskesita te contestó · Leer» a #mensajes; si la tienda escribió primero, «te escribió»", () => {
    const h = html({ chat: pagina(1) });
    expect(texto(h)).toContain("Saskesita te contestó · Leer");
    expect(h).toContain('<a href="#mensajes"');
    expect(texto(h).indexOf("Saskesita te contestó")).toBeLessThan(texto(h).indexOf("Pedido #SK-01023"));
    expect(texto(html({ chat: pagina(1, false) }))).toContain("Saskesita te escribió · Leer");
    expect(texto(html({ chat: pagina(0) }))).not.toContain("· Leer");
  });

  it("pedido de una cuenta: «Este pedido es de una cuenta» con el enlace a Mi cuenta → Mensajes, sin caja", () => {
    const h = html({ chat: { enCuenta: true } });
    expect(texto(h)).toContain("Este pedido es de una cuenta. Escríbenos desde Mi cuenta → Mensajes");
    expect(h).toContain('href="/cuenta/mensajes?pedido=SK-01023"');
    expect(h).not.toContain("<textarea");
    expect(texto(h)).not.toContain("· Leer");
  });

  it("si la lectura falló (chat nulo) o la tienda está apagada: ni sección ni aviso", () => {
    for (const h of [html({ chat: null }), html({ chat: pagina(1), activo: false })]) {
      expect(h).not.toContain('id="mensajes"');
      expect(texto(h)).not.toContain("Mensajes con la tienda");
      expect(texto(h)).not.toContain("· Leer");
    }
  });
});

describe("«Mi pedido» en la cuenta con el chat", () => {
  it("«Escríbenos sobre este pedido» a /cuenta/mensajes?pedido=…, sin sección ni aviso", () => {
    const h = html({ contexto: "cuenta", chat: null });
    expect(h).toMatch(/<a href="\/cuenta\/mensajes\?pedido=SK-01023"[^>]*>Escríbenos sobre este pedido<\/a>/);
    expect(h).not.toContain('id="mensajes"');
  });

  it("con la tienda apagada, sin el enlace", () => {
    expect(texto(html({ contexto: "cuenta", activo: false }))).not.toContain("Escríbenos sobre este pedido");
  });
});
