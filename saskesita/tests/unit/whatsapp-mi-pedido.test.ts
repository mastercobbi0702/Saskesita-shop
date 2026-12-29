/**
 * Diseño 13.1 y 13.2 (y 17.7): con el chat, «Mi pedido» ya no manda a WhatsApp. Ningún enlace wa.me, incluido
 * CancelarCompra; lo único que sigue nombrando WhatsApp es la entrega de contra entrega (LoQueSigue.tsx:331,
 * T&C 5.3). Con ctx.chat nulo (la lectura del chat falló o la tienda está apagada), todo sigue como hoy.
 * No ve el pie (lo pone el layout) ni el ticket (PortalImpresion lo monta en <body> después de hidratar).
 * Sin jsdom: HTML estático de VistaMiPedido, con los módulos de cliente y de servidor simulados.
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
  pedirCodigoConfirmacionAction: vi.fn(),
  elegirCompensacionAction: vi.fn(),
  reclamarCreditoAction: vi.fn(),
  solicitarCodigoCancelacionAction: vi.fn(),
  cancelarCompraAction: vi.fn(),
  solicitarDevolucionAction: vi.fn(),
  confirmarRecibidoAction: vi.fn(),
  pedirEnvioExistenciaAction: vi.fn(),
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
import type { PaginaClienta } from "@/lib/chat/tipos";
import type { ConfigCheckout } from "@/lib/datos/config-publica";
import type { CancelarMiPedido, MiPedido, PagoMiPedido, RondaPrevia } from "@/lib/mi-pedido/tipos";

const VENCIO = "2020-01-01T18:00:00Z";
const TARDIO = "2099-01-08T18:00:00Z";

const config: ConfigCheckout = {
  tarifas: { estafeta: 200, fedex: 250, correos: 100 }, umbralEnvioGratis: 3000, mostrarAgotados: true, datosBancarios: null,
  contacto: { whatsapp: "+52 744 000 1234" }, proveedor: null, tiemposEntrega: null, tarifasDesde4: {},
  horario: "de lunes a viernes, de 10:00 a 18:00", mercadoPagoActivo: false, pedidoConfiableActivo: true,
  plazosPublicos: null, terminosVersionVigente: "1.0", preventaNoLiquidada: "saldo_a_favor",
  penaTope: "todo_lo_adelantado", legado: "saldo_a_favor",
} as ConfigCheckout;

const pagoBase: PagoMiPedido = {
  concepto: "completo", tipo: "transferencia_manual", monto: 1050, vence_en: "2099-01-01T18:00:00Z",
  puede_subir: true, motivo_no_subir: null, puede_reemplazar: false, intentos_restantes: 3,
  ronda: [], rondas_previas: [],
};

const base = {
  numero: "SK-01023", estado: "pendiente_pago", paso: "esperando_pago", tipo: "contado",
  metodo_pago: "transferencia_manual", creado_en: "2026-11-28T18:00:00Z", linea: [],
  renglones: [{
    id: "r1", producto_nombre: "Figura Sakura", variante_desc: null, cantidad: 1, precio_unitario: 850,
    es_preventa: false, anticipo_monto: 0, saldo_monto: 0, llegada_prometida: null, llegada_registrada_en: null,
    cancelado_en: null, cancelacion_causa: null, detalles_empaque: null,
  }],
  totales: { subtotal: 850, descuento: 0, envio: 200, total: 1050, saldo_aplicado: 0, pagado: 0, por_pagar_ahora: 1050 },
  pago: pagoBase,
  datos_bancarios: null,
  envio: { destinatario: "QA", calle: null, colonia: "Centro", ciudad: "Acapulco", cp: "39300",
           punto_entrega: null, paqueteria: "estafeta", guia: null, guia_existencia: null },
  cancelacion: null, compensaciones: [],
  cancelar: { puede_cancelar: false, solo_preventa: false, cancelar_hasta: null, devolucion: null },
  mixto_atrasado: null, terminos: { version: "1.0", aceptados_en: "2026-11-28T18:00:00Z" },
  contacto: { correo_enmascarado: "qa***@ejemplo.test", telefono_ultimos4: "0001", horario: null },
  por_sesion: false,
} as MiPedido;

const pagina: PaginaClienta = {
  conversacion: { id: "c1", estado: "abierta", sin_leer: 0, fotos_usadas: 0, clienta_escribio: false },
  mensajes: [],
  hay_anteriores: false,
};

const rechazos: RondaPrevia[] = [1, 2, 3].map((ronda) => ({
  ronda, estado: "rechazado", motivo_rechazo: "No se lee el monto.", revisado_en: "2026-12-01T18:00:00Z", faltante: null,
}));
/** Tres rechazos: la base ya no deja subir (LIMITE_COMPROBANTES). */
const sinIntentos = (extra: Partial<PagoMiPedido> = {}): PagoMiPedido => ({
  ...pagoBase, puede_subir: false, motivo_no_subir: "LIMITE_COMPROBANTES", intentos_restantes: 0,
  rondas_previas: rechazos, ...extra,
});
/** Lo de existencia ya salió: no se cancela en línea (CancelarCompra explica por qué y a dónde escribir). */
const sinBoton: CancelarMiPedido = {
  puede_cancelar: false, solo_preventa: false, cancelar_hasta: null, devolucion: null, existencia_enviada: true,
};

/** Cada lugar de «Mi pedido» que hoy ofrece WhatsApp (diseño 13.1 y 13.2), con lo que dice con el chat. */
const CASOS: [string, Partial<MiPedido>, string][] = [
  ["pago no aceptado (LoQueSigue :47)", { paso: "pago_no_aceptado" },
    "No pudimos aceptar tu pago. Escríbenos un mensaje y lo resolvemos contigo."],
  ["sin datos bancarios (LoQueSigue :474)", {},
    "Pídenos los datos bancarios con un mensaje para completar tu pago."],
  ["tercer rechazo (LoQueSigue :415)", { pago: sinIntentos() },
    "Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del"],
  ["comprobante en revisión (LoQueSigue :416)", {
    estado: "por_validar", paso: "comprobante_recibido",
    pago: { ...pagoBase, puede_subir: false, ronda: [{ id: null, subido_en: "2026-12-01T18:00:00Z", estado: "en_revision", propio: false }] },
  }, "Avísale a la tienda con un mensaje"],
  ["cancelado sin poder subir (LoQueSigue :406)", {
    estado: "cancelado", paso: "cancelado", pago: sinIntentos({ vence_en: VENCIO }),
    cancelacion: { motivo: null, cancelado_en: "2099-01-01T18:30:00Z", origen: "plazo", tardio_hasta: TARDIO },
  }, "Si ya nos habías transferido, escríbenos un mensaje antes del"],
  ["contra entrega vencida (LoQueSigue :201)", {
    estado: "cancelado", paso: "cancelado", tipo: "contra_entrega", metodo_pago: "contra_entrega",
    pago: { ...pagoBase, tipo: "contra_entrega", puede_subir: false },
    cancelacion: {
      motivo: "Venció el apartado de 72 h de contra entrega", cancelado_en: "2099-01-01T18:30:00Z", origen: "plazo",
      tardio_hasta: TARDIO,
    },
  }, "Si se te pasó, escríbenos un mensaje antes del"],
  ["preventa vencida (LoQueSigue :246)", {
    estado: "cancelado", paso: "cancelado", tipo: "preventa", pago: null,
    preventa_vencida: {
      productos: ["Figura Sakura"], gracia_hasta: "2026-12-10T05:59:59Z", regla: "retener",
      pena_tope: "todo_lo_adelantado", adelantado: 500, minimo: 200,
    },
  }, "Escribir un mensaje"],
  ["no se cancela en línea (CancelarCompra :220)", { estado: "pagado", paso: "pago_verificado", pago: null, cancelar: sinBoton },
    "Para resolverlo, escríbenos un mensaje."],
  ["por_validar sin botón (CancelarCompra :197-210)", {
    estado: "por_validar", paso: "comprobante_recibido", pago: null, cancelar: sinBoton,
  }, "mientras revisamos un comprobante, escríbenos un mensaje."],
];

const vista = (mi: Partial<MiPedido>, conChat: boolean) =>
  renderToStaticMarkup(
    createElement(VistaMiPedido, {
      mi: { ...base, ...mi } as MiPedido,
      config,
      contexto: "enlace",
      haySesion: false,
      chat: conChat ? pagina : null,
    }),
  );
const texto = (h: string) => h.replace(/<[^>]+>/g, "");

describe("«Mi pedido» con el chat: sin WhatsApp (diseño 13.2)", () => {
  it.each(CASOS)("%s: dice «un mensaje», sin wa.me ni «WhatsApp»", (_, mi, frase) => {
    const h = vista(mi, true);
    expect(texto(h)).toContain(frase);
    expect(h).not.toContain("wa.me");
    expect(h).not.toContain("WhatsApp");
  });

  it("los enlaces al chat van a #mensajes de este pedido, en la misma pestaña", () => {
    const h = vista({ pago: sinIntentos() }, true);
    expect(h).toContain('<a href="/pedido/SK-01023#mensajes" class="underline">Escribir un mensaje</a>');
    const revision = vista(CASOS[3][1], true);
    expect(revision).toContain('href="/pedido/SK-01023?escribir=comprobante#mensajes"');
    const cancelar = vista(CASOS[7][1], true);
    expect(cancelar).toContain('href="/pedido/SK-01023?escribir=cancelar#mensajes"');
    for (const x of [h, revision, cancelar]) expect(x).not.toContain('target="_blank"');
  });

  it("un pedido de cuenta abierto con su enlace: los enlaces van a «Mi cuenta → Mensajes» (contrato 5.9)", () => {
    // ctx.chat de la rama enlace + { enCuenta: true } (VistaMiPedido): «underline» sola lo separa del enlace de la sección («font-semibold underline»).
    const enCuenta = (mi: Partial<MiPedido>) =>
      renderToStaticMarkup(
        createElement(VistaMiPedido, {
          mi: { ...base, ...mi } as MiPedido,
          config,
          contexto: "enlace",
          haySesion: false,
          chat: { enCuenta: true },
        }),
      );
    const h = enCuenta({ pago: sinIntentos() });
    expect(h).toContain('<a href="/cuenta/mensajes?pedido=SK-01023" class="underline">Escribir un mensaje</a>');
    expect(h).not.toContain('href="/pedido/SK-01023#mensajes"');
    expect(h).not.toContain("wa.me");
    const cancelar = enCuenta(CASOS[7][1]);
    expect(cancelar).toContain('href="/cuenta/mensajes?pedido=SK-01023&amp;escribir=cancelar"');
    expect(cancelar).not.toContain("wa.me");
  });

  it("contra entrega por pagar: lo único que sigue nombrando WhatsApp es acordar la entrega (T&C 5.3)", () => {
    const h = vista({
      paso: "pagas_al_recibir", tipo: "contra_entrega", metodo_pago: "contra_entrega",
      pago: { ...pagoBase, tipo: "contra_entrega", puede_subir: false },
    }, true);
    const t = texto(h);
    expect(t).toContain("Te escribimos por WhatsApp para acordar la entrega.");
    expect(t.match(/WhatsApp/g)).toHaveLength(1);
    expect(h).not.toContain("wa.me");
  });
});

describe("«Mi pedido» sin el chat (la lectura falló o la tienda está apagada): WhatsApp, como hoy", () => {
  it.each(CASOS)("%s: sigue con WhatsApp y no habla de mensajes", (_, mi) => {
    const h = vista(mi, false);
    expect(h).toContain("WhatsApp");
    expect(texto(h)).not.toContain("un mensaje");
    expect(h).not.toContain("#mensajes");
  });

  it("los enlaces siguen siendo los de wa.me, en otra pestaña", () => {
    const h = vista({ pago: sinIntentos() }, false);
    expect(h).toContain('href="https://wa.me/527440001234?text=');
    expect(h).toContain('target="_blank"');
    expect(texto(h)).toContain("Escribir por WhatsApp");
  });
});
