/**
 * Fase 3g · pantalla «Mi pedido» (spec §4): «Por pagar ahora» solo mientras
 * falta pagar (F12) y la guía de lo de existencia no inventa su paquetería (F14).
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
import type { ConfigCheckout } from "@/lib/datos/config-publica";
import type { MiPedido, PagoMiPedido } from "@/lib/mi-pedido/tipos";

const config: ConfigCheckout = {
  tarifas: { estafeta: 200, fedex: 250, correos: 100 }, umbralEnvioGratis: 3000, mostrarAgotados: true, datosBancarios: null,
  contacto: null, proveedor: null, tiemposEntrega: null, tarifasDesde4: {}, horario: null,
  mercadoPagoActivo: false, pedidoConfiableActivo: true, plazosPublicos: null, terminosVersionVigente: "1.0",
  preventaNoLiquidada: "saldo_a_favor", penaTope: "todo_lo_adelantado", legado: "saldo_a_favor",
};

const pago = (extra: Partial<PagoMiPedido> = {}): PagoMiPedido => ({
  concepto: "completo", tipo: "transferencia_manual", monto: 1050, vence_en: "2026-12-05T18:00:00Z",
  puede_subir: true, motivo_no_subir: null, puede_reemplazar: false, intentos_restantes: 3,
  ronda: [], rondas_previas: [], ...extra,
});

const base = {
  numero: "SK-01023", estado: "pendiente_pago", paso: "esperando_pago", tipo: "contado",
  metodo_pago: "transferencia_manual", creado_en: "2026-11-28T18:00:00Z", linea: [],
  renglones: [{
    id: "r1", producto_nombre: "Figura Sakura", variante_desc: null, cantidad: 1, precio_unitario: 850,
    es_preventa: false, anticipo_monto: 0, saldo_monto: 0, llegada_prometida: null, llegada_registrada_en: null,
    cancelado_en: null, cancelacion_causa: null, detalles_empaque: null,
  }],
  totales: { subtotal: 850, descuento: 0, envio: 200, total: 1050, saldo_aplicado: 0, pagado: 0, por_pagar_ahora: 1050 },
  pago: pago(), datos_bancarios: null,
  envio: { destinatario: "QA", calle: null, colonia: "Centro", ciudad: "Acapulco", cp: "39300",
           punto_entrega: null, paqueteria: "estafeta", guia: null, guia_existencia: null },
  cancelacion: null, compensaciones: [],
  cancelar: { puede_cancelar: false, solo_preventa: false, cancelar_hasta: null, devolucion: null },
  mixto_atrasado: null, terminos: { version: "1.0", aceptados_en: "2026-11-28T18:00:00Z" },
  contacto: { correo_enmascarado: "qa***@ejemplo.test", telefono_ultimos4: "0001", horario: null },
  por_sesion: false,
} as MiPedido;

const html = (mi: MiPedido) =>
  renderToStaticMarkup(createElement(VistaMiPedido, { mi, config, contexto: "enlace", haySesion: false }));

describe("«Por pagar ahora» (F12)", () => {
  it("se muestra mientras falta pagar", () => {
    expect(html(base)).toContain("Por pagar ahora");
  });

  it("se muestra con Mercado Pago sin pagar y con el tope de comprobantes alcanzado (todavía falta pagar)", () => {
    const mp = { ...base, pago: pago({ tipo: "mercadopago", puede_subir: false, motivo_no_subir: "PAGO_NO_ACEPTA_COMPROBANTE" }) } as MiPedido;
    expect(html(mp)).toContain("Por pagar ahora");
    const tope = { ...base, pago: pago({ puede_subir: false, motivo_no_subir: "LIMITE_COMPROBANTES" }) } as MiPedido;
    expect(html(tope)).toContain("Por pagar ahora");
  });

  it("se oculta con el comprobante en revisión: la clienta ya pagó", () => {
    const enRevision = {
      ...base, estado: "por_validar", paso: "comprobante_recibido",
      pago: pago({ puede_subir: true, ronda: [{ id: null, subido_en: "2026-11-29T10:00:00Z", estado: "en_revision", propio: true }] }),
    } as MiPedido;
    expect(html(enRevision)).not.toContain("Por pagar ahora");
  });

  it("se oculta en contra entrega: se paga al recibir", () => {
    const contraEntrega = {
      ...base, paso: "pagas_al_recibir", metodo_pago: "contra_entrega",
      pago: pago({ tipo: "contra_entrega", puede_subir: false, motivo_no_subir: "PAGO_NO_ACEPTA_COMPROBANTE" }),
    } as MiPedido;
    expect(html(contraEntrega)).not.toContain("Por pagar ahora");
  });

  // B3-bis T22: con el último rechazo de «monto incompleto», el resumen pide lo mismo que
  // «Lo que sigue» (solo lo que falta), no el total otra vez.
  it("con el último comprobante rechazado por monto incompleto, es solo lo que falta", () => {
    const conFaltante = {
      ...base,
      pago: pago({
        rondas_previas: [
          { ronda: 1, estado: "rechazado", motivo_rechazo: "Llegaron $950.", revisado_en: "2026-11-29T10:00:00Z", faltante: 100 },
        ],
      }),
    } as MiPedido;
    const t = html(conFaltante);
    expect(t).toMatch(/Por pagar ahora<\/dt><dd[^>]*>\$100\.00<\/dd>/);
    expect(t).not.toMatch(/Por pagar ahora<\/dt><dd[^>]*>\$1,050\.00<\/dd>/);
  });
});

describe("«Pagar ahora» de Mercado Pago (3h, C-005)", () => {
  const mp = (extra: Partial<MiPedido> = {}) =>
    ({ ...base, metodo_pago: "mercadopago", pago: pago({ tipo: "mercadopago", puede_subir: false, motivo_no_subir: "PAGO_NO_ACEPTA_COMPROBANTE" }), ...extra }) as MiPedido;

  it("va dentro del único «Completa tu pago» mientras el pedido espera el pago inicial", () => {
    const t = html(mp());
    expect(t.split("Completa tu pago").length - 1).toBe(1);
    expect(t).toContain("Pagar ahora");
  });

  it("no aparece con transferencia ni con un pedido que ya no espera el pago", () => {
    expect(html(base)).not.toContain("Pagar ahora");
    expect(html(mp({ estado: "cancelado", paso: "cancelado" }))).not.toContain("Pagar ahora");
  });
});

describe("guías de envío (F14)", () => {
  const enviado = (guia: string | null, guiaExistencia: string | null) =>
    ({ ...base, estado: "enviado", paso: "enviado", pago: null,
       envio: { ...base.envio, paqueteria: "estafeta", guia, guia_existencia: guiaExistencia } }) as MiPedido;

  it("la guía principal lleva su paquetería y su botón de rastreo", () => {
    const t = html(enviado("G-PRINCIPAL-1", null));
    expect(t).toContain("Rastreo de tu envío");
    expect(t).toContain("Estafeta · Guía");
    expect(t).toContain("G-PRINCIPAL-1");
    expect(t).toContain("Rastrear en Estafeta");
  });

  it("la guía de lo de existencia no se atribuye a la paquetería del pedido: sin nombre ni botón", () => {
    const t = html(enviado(null, "G-EXISTENCIA-2"));
    expect(t).toContain("Rastreo de tus piezas en existencia");
    expect(t).toContain("G-EXISTENCIA-2");
    expect(t).not.toContain("Estafeta · Guía");
    expect(t).not.toContain("Rastrear en");
  });

  it("si la guía de existencia ya es la principal (envío completo con una sola guía) se muestra una vez", () => {
    const t = html(enviado("G-UNICA-3", "G-UNICA-3"));
    expect(t.split("G-UNICA-3").length - 1).toBe(1);
    expect(t).not.toContain("Rastreo de tus piezas en existencia");
  });
});

describe("contra entrega con punto de entrega", () => {
  it("el punto se nombra una sola vez, en «Dirección de envío» (no se repite en «Pagas al recibir»)", () => {
    const mi = {
      ...base, paso: "pagas_al_recibir", metodo_pago: "contra_entrega",
      pago: pago({ tipo: "contra_entrega", puede_subir: false, motivo_no_subir: "PAGO_NO_ACEPTA_COMPROBANTE" }),
      envio: { ...base.envio, punto_entrega: "Zócalo de Acapulco" },
    } as MiPedido;
    const t = html(mi);
    expect(t).toContain("Pagas al recibir");
    expect(t.split("Zócalo de Acapulco").length - 1).toBe(1);
  });
});

// B3-bis T23 (d): con dinero de menos, el resumen cuadra. Total = Pagado + Recibido, por
// confirmar + Por pagar ahora (+ Saldo posterior mientras la preventa aún no llega), y cada
// renglón dice algo cierto: con el saldo ya por liquidar, no es «posterior».
describe("el resumen cuadra con dinero de menos (B3-bis T23)", () => {
  const cifra = (h: string, k: string) => {
    const m = new RegExp(`<dt[^>]*>${k}</dt><dd[^>]*>\\$([\\d,.]+)</dd>`).exec(h);
    return m ? Number(m[1].replace(/,/g, "")) : 0;
  };
  const saldoPosterior = (h: string) => {
    const m = /<span>Saldo posterior<\/span><b>\$([\d,.]+)<\/b>/.exec(h);
    return m ? Number(m[1].replace(/,/g, "")) : 0;
  };
  const suma = (h: string) =>
    cifra(h, "Pagado") + cifra(h, "Recibido, por confirmar") + cifra(h, "Por pagar ahora") + saldoPosterior(h);
  /** Ronda 1 de «monto incompleto» (faltan $100) y ronda 2 rechazada por otro motivo. */
  const rondas = [
    { ronda: 1, estado: "rechazado", motivo_rechazo: "Llegaron $950.", revisado_en: "2026-11-29T10:00:00Z", faltante: 100 },
    { ronda: 2, estado: "rechazado", motivo_rechazo: "No se lee.", revisado_en: "2026-11-30T10:00:00Z", faltante: null },
  ] as PagoMiPedido["rondas_previas"];
  const renglonPreventa = {
    ...base.renglones[0], es_preventa: true, precio_unitario: 1000, anticipo_monto: 500, saldo_monto: 500,
  };

  it("contado: Total = Pagado + Recibido, por confirmar ($950) + Por pagar ahora ($100)", () => {
    const h = html({ ...base, pago: pago({ rondas_previas: rondas }) } as MiPedido);
    expect(cifra(h, "Recibido, por confirmar")).toBe(950);
    expect(cifra(h, "Por pagar ahora")).toBe(100);
    expect(cifra(h, "Total")).toBe(1050);
    expect(suma(h)).toBe(cifra(h, "Total"));
  });

  it("anticipo de preventa: la suma cuadra con el saldo posterior", () => {
    const mi = {
      ...base, tipo: "preventa", renglones: [renglonPreventa],
      totales: { ...base.totales, subtotal: 1000, total: 1200, por_pagar_ahora: 700 },
      pago: pago({ concepto: "anticipo", monto: 700, rondas_previas: rondas }),
    } as MiPedido;
    const h = html(mi);
    expect(cifra(h, "Recibido, por confirmar")).toBe(600);
    expect(cifra(h, "Por pagar ahora")).toBe(100);
    expect(saldoPosterior(h)).toBe(500);
    expect(suma(h)).toBe(1200);
  });

  it("saldo de preventa ya por liquidar: «Liquida $100», sin «Saldo posterior», y la suma cuadra", () => {
    const mi = {
      ...base, estado: "preventa_anticipo", paso: "liquidar", tipo: "preventa", renglones: [renglonPreventa],
      totales: { ...base.totales, subtotal: 1000, total: 1200, pagado: 700, por_pagar_ahora: 500 },
      pago: pago({ concepto: "saldo", monto: 500, rondas_previas: rondas }),
    } as MiPedido;
    const h = html(mi);
    expect(h).toContain("¡Llegó! Liquida $100.00");
    expect(h).not.toContain("Saldo posterior");
    expect(cifra(h, "Recibido, por confirmar")).toBe(400);
    expect(suma(h)).toBe(1200);
  });

  it("saldo de preventa sin faltante: tampoco lo llama «posterior», y la suma cuadra", () => {
    const mi = {
      ...base, estado: "preventa_anticipo", paso: "liquidar", tipo: "preventa", renglones: [renglonPreventa],
      totales: { ...base.totales, subtotal: 1000, total: 1200, pagado: 700, por_pagar_ahora: 500 },
      pago: pago({ concepto: "saldo", monto: 500 }),
    } as MiPedido;
    const h = html(mi);
    expect(h).not.toContain("Saldo posterior");
    expect(suma(h)).toBe(1200);
  });

  it("sin faltante no hay renglón «Recibido, por confirmar»", () => {
    const h = html(base);
    expect(h).not.toContain("Recibido, por confirmar");
    expect(suma(h)).toBe(1050);
  });
});
