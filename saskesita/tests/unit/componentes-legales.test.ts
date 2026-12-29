/**
 * Fase 3g · componentes legales y ticket (A.5): con la tienda inactiva no se
 * pinta nada nuevo; activa, «Quién te vende» lleva todos los datos y el ticket
 * no muestra la calle.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AvisoSimplificado } from "@/components/legal/AvisoSimplificado";
import { QuienTeVende } from "@/components/legal/QuienTeVende";
import { TicketCompra } from "@/components/tienda/TicketCompra";
import type { ConfigCheckout } from "@/lib/datos/config-publica";
import type { MiPedido } from "@/lib/mi-pedido/tipos";

const proveedor = {
  nombre_comercial: "Saskesita Shop", tipo_persona: "fisica", titular_o_razon_social: "Titular de Prueba",
  rfc: "XAXX010101000",
  domicilio: { calle: "Av. Costera", numero: "10", colonia: "Centro", cp: "39300", municipio: "Acapulco", estado: "Guerrero" },
  telefono: "7440000001", correo: "hola@ejemplo.test",
};
const config = (activo: boolean): ConfigCheckout => ({
  tarifas: { estafeta: 200, fedex: 250, correos: 100 }, umbralEnvioGratis: 3000, mostrarAgotados: true, datosBancarios: null,
  contacto: null, proveedor, tiemposEntrega: null, tarifasDesde4: {},
  horario: "lunes a viernes de 11:00 a 17:00 (hora del Centro)", mercadoPagoActivo: false,
  pedidoConfiableActivo: activo, plazosPublicos: null, terminosVersionVigente: "1.0",
  preventaNoLiquidada: "saldo_a_favor", penaTope: "todo_lo_adelantado", legado: "saldo_a_favor",
});
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const SITIO = process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesitashop.com.mx";

const mi = {
  numero: "SK-01023", estado: "pendiente_pago", paso: "esperando_pago", tipo: "contado",
  metodo_pago: "transferencia_manual", creado_en: "2026-11-28T18:00:00Z", linea: [],
  renglones: [{
    id: "r1", producto_nombre: "Figura Sakura", variante_desc: null, cantidad: 1, precio_unitario: 850,
    es_preventa: false, anticipo_monto: 0, saldo_monto: 0, llegada_prometida: null, llegada_registrada_en: null,
    cancelado_en: null, cancelacion_causa: null, detalles_empaque: "caja con esquina golpeada",
  }],
  totales: { subtotal: 850, descuento: 0, envio: 200, total: 1050, saldo_aplicado: 0, pagado: 0, por_pagar_ahora: 1050 },
  pago: null, datos_bancarios: null,
  envio: { destinatario: "QA", calle: "Calle Secreta 1", colonia: "Centro", ciudad: "Acapulco", cp: "39300",
           punto_entrega: null, paqueteria: "estafeta", guia: null, guia_existencia: null },
  cancelacion: null, compensaciones: [],
  cancelar: { puede_cancelar: false, solo_preventa: false, cancelar_hasta: null, devolucion: null },
  mixto_atrasado: null, terminos: { version: "1.0", aceptados_en: "2026-11-28T18:00:00Z" },
  contacto: { correo_enmascarado: "qa***@ejemplo.test", telefono_ultimos4: "0001", horario: null },
  por_sesion: false,
} as MiPedido;

describe("QuienTeVende", () => {
  it("con la tienda inactiva no pinta nada", () => {
    expect(html(createElement(QuienTeVende, { config: config(false) }))).toBe("");
  });

  it("activa: nombre, comercial, RFC, domicilio, teléfono, correo y horario (legal §4.3)", () => {
    const t = html(createElement(QuienTeVende, { config: config(true) }));
    for (const parte of ["Te vende:", "Titular de Prueba (Saskesita Shop)", "RFC XAXX010101000",
      "Av. Costera 10, Centro, C.P. 39300, Acapulco, Guerrero", "Teléfono y WhatsApp 7440000001",
      "hola@ejemplo.test", "Atención: lunes a viernes de 11:00 a 17:00 (hora del Centro)"]) {
      expect(t).toContain(parte);
    }
  });

  it("con un proveedor a medias (sin domicilio) no revienta el pie: no pinta nada", () => {
    const { domicilio: _, ...sinDomicilio } = proveedor;
    const aMedias = { ...config(true), proveedor: sinDomicilio as unknown as ConfigCheckout["proveedor"] };
    expect(html(createElement(QuienTeVende, { config: aMedias }))).toBe("");
  });
});

describe("AvisoSimplificado", () => {
  /** Texto que lee la clienta: sin etiquetas, con el enlace «Aviso de privacidad.» al final. */
  const texto = (t: string) => t.replace(/<[^>]+>/g, "");

  it("inactiva: nada; activa: una línea por contexto con enlace al aviso", () => {
    expect(html(createElement(AvisoSimplificado, { contexto: "checkout", activo: false }))).toBe("");
    for (const contexto of ["checkout", "comprobante", "clabe", "boletin", "avisame", "mensajes"] as const) {
      const t = html(createElement(AvisoSimplificado, { contexto, activo: true }));
      expect(t, contexto).toContain('href="/legal/aviso-privacidad"');
      expect(t, contexto).toContain("Aviso de privacidad");
    }
  });

  // B6 T3 (E/P-07): texto corto del boletín del documento legal (cap. 6, «Textos cortos»).
  it("boletín con responsable: el texto del documento legal con el nombre comercial", () => {
    const t = html(createElement(AvisoSimplificado, { contexto: "boletin", activo: true, responsable: "Saskesita QA" }));
    expect(texto(t)).toBe(
      "Saskesita QA usa tu correo solo para enviarte su boletín; te das de baja cuando quieras con el enlace de cada boletín, como explica nuestro Aviso de privacidad.",
    );
    expect(t).toContain('href="/legal/aviso-privacidad"');
  });

  it("boletín sin responsable: «Usamos…nuestro»", () => {
    for (const responsable of [undefined, null, "", "  "]) {
      const t = html(createElement(AvisoSimplificado, { contexto: "boletin", activo: true, responsable }));
      expect(texto(t), String(responsable)).toBe(
        "Usamos tu correo solo para enviarte nuestro boletín; te das de baja cuando quieras con el enlace de cada boletín, como explica nuestro Aviso de privacidad.",
      );
    }
  });

  // B6 T3, ajuste del maestro (E/P-10): registro y «Continuar con Google», con el proveedor.
  it("registro: nombre comercial y razón social del proveedor, con enlace al aviso", () => {
    const t = html(
      createElement(AvisoSimplificado, {
        contexto: "registro",
        activo: true,
        responsable: "Saskesita QA",
        razonSocial: "Persona de Prueba QA",
      }),
    );
    expect(texto(t)).toBe(
      "Saskesita QA, de Persona de Prueba QA, usa tu nombre y correo (o los que nos da Google si entras con Google) para crear y administrar tu cuenta, como explica nuestro Aviso de privacidad.",
    );
    expect(t).toContain('href="/legal/aviso-privacidad"');
  });

  it("registro sin proveedor completo o con la tienda apagada: nada", () => {
    const casos = [
      { activo: true },
      { activo: true, responsable: "Saskesita QA" },
      { activo: true, razonSocial: "Persona de Prueba QA" },
      { activo: true, responsable: " ", razonSocial: "Persona de Prueba QA" },
      { activo: false, responsable: "Saskesita QA", razonSocial: "Persona de Prueba QA" },
    ];
    for (const props of casos) {
      expect(html(createElement(AvisoSimplificado, { contexto: "registro", ...props })), JSON.stringify(props)).toBe("");
    }
  });

  // Chat (diseño 18): el aviso junto a la caja de mensajes.
  it("mensajes: el texto del diseño 18 con enlace al aviso; apagada, nada", () => {
    const t = html(createElement(AvisoSimplificado, { contexto: "mensajes", activo: true }));
    expect(texto(t)).toBe(
      "Tus mensajes y fotos solo los ve la tienda; los usamos para atenderte y cada uno se borra 12 meses después de enviarse, como explica nuestro Aviso de privacidad.",
    );
    expect(t).toContain('href="/legal/aviso-privacidad"');
    expect(html(createElement(AvisoSimplificado, { contexto: "mensajes", activo: false }))).toBe("");
  });

  it("los demás contextos no cambian (decisión D4)", () => {
    const esperados = {
      checkout: "Usamos tus datos para procesar tu pedido, como explica nuestro Aviso de privacidad.",
      comprobante:
        "Tu comprobante solo lo ve la tienda y lo usamos para verificar tu pago, como explica nuestro Aviso de privacidad.",
      clabe: "Usamos tu CLABE solo para enviarte tu reembolso, como explica nuestro Aviso de privacidad.",
      avisame: "Usamos tu correo solo para avisarte cuando llegue esta pieza, como explica nuestro Aviso de privacidad.",
    } as const;
    for (const [contexto, esperado] of Object.entries(esperados)) {
      const t = html(
        createElement(AvisoSimplificado, {
          contexto: contexto as keyof typeof esperados,
          activo: true,
          responsable: "Saskesita QA",
        }),
      );
      expect(texto(t), contexto).toBe(esperado);
    }
  });
});

describe("TicketCompra", () => {
  it("no muestra la calle; sí colonia, CP, ciudad, empaque, términos y «No es comprobante fiscal»", () => {
    const t = html(createElement(TicketCompra, { mi, config: config(true) }));
    expect(t).not.toContain("Calle Secreta 1");
    expect(t).toContain("Centro, Acapulco, CP 39300");
    expect(t).toContain("caja con esquina golpeada");
    expect(t).toContain("Términos aceptados: versión 1.0");
    expect(t).toContain("No es comprobante fiscal");
    expect(t).toContain("Por ahora la tienda no emite factura (CFDI).");
    expect(t).toContain("Te vende:");
  });

  // B2 T10 (A/H14; T&C 3.8 y docs/legal §4.6): como el correo de pedido recibido,
  // fecha de publicación y enlace a la versión aceptada; además, la fecha de
  // aceptación. La URL va como texto porque el ticket se imprime.
  it("términos: versión, fecha de publicación, enlace a esa versión y fecha de aceptación", () => {
    const conPublicacion = {
      ...mi,
      terminos: { version: "1.0", publicado_en: "2026-11-20T18:00:00Z", aceptados_en: "2026-11-28T18:00:00Z" },
    } as MiPedido;
    const t = html(createElement(TicketCompra, { mi: conPublicacion, config: config(true) }));
    const enlace = `${SITIO}/legal/terminos?v=1.0`;
    expect(t).toContain("Términos aceptados: versión 1.0 del 20 de noviembre de 2026");
    expect(t).toContain(`href="${enlace}"`);
    expect(t).toContain(`>${enlace}</a>`);
    expect(t).toContain(`(<a href="${enlace}">${enlace}</a>), aceptados el 28 de noviembre de 2026`);
  });

  it("términos sin fecha de publicación: versión, enlace y fecha de aceptación", () => {
    const t = html(createElement(TicketCompra, { mi, config: config(true) }));
    const enlace = `${SITIO}/legal/terminos?v=1.0`;
    expect(t).toContain(`Términos aceptados: versión 1.0 (<a href="${enlace}">${enlace}</a>), aceptados el 28 de noviembre de 2026`);
    expect(t).not.toContain("versión 1.0 del");
  });

  it("con la tienda inactiva el ticket sale sin los textos legales nuevos", () => {
    const t = html(createElement(TicketCompra, { mi, config: config(false) }));
    expect(t).not.toContain("Te vende:");
    expect(t).not.toContain("CFDI");
    expect(t).toContain("No es comprobante fiscal");
  });
});
