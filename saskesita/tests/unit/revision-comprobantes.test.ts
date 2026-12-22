/**
 * 3i · Funciones puras de «Comprobantes» (semáforo, concepto, intento, PDF,
 * guarda de reactivación, plazo tras rechazo y WhatsApp) y la pestaña por URL.
 */
import { describe, expect, it } from "vitest";
import {
  avisoDelRechazo,
  esPdf,
  etiquetaConcepto,
  fechaHoraPanel,
  intentoDe,
  motivoNoReactivable,
  plazoTrasRechazo,
  semaforoRonda,
  textoResumenMasivo,
  whatsappDe,
} from "@/lib/comprobantes/revision";
import { pestanaDe } from "@/lib/datos/comprobantes-admin";

const AHORA = Date.parse("2026-11-28T18:00:00Z");
const hace = (horas: number) => new Date(AHORA - horas * 3_600_000).toISOString();

describe("semaforoRonda", () => {
  it("hasta 24 h es normal", () => {
    expect(semaforoRonda(hace(23.9), AHORA)).toBe("normal");
  });
  it("de 24 a 48 h es ámbar", () => {
    expect(semaforoRonda(hace(24.1), AHORA)).toBe("ambar");
    expect(semaforoRonda(hace(48), AHORA)).toBe("ambar");
  });
  it("más de 48 h es rojo", () => {
    expect(semaforoRonda(hace(48.1), AHORA)).toBe("rojo");
  });
});

describe("textos de la tarjeta", () => {
  it("nombra cada concepto como lo lee la dueña", () => {
    expect(etiquetaConcepto("completo")).toBe("Pago de pedido");
    expect(etiquetaConcepto("anticipo")).toBe("Anticipo de preventa");
    expect(etiquetaConcepto("saldo")).toBe("Saldo de preventa");
    expect(etiquetaConcepto("envio_extra")).toBe("Envío de lo de existencia");
  });
  it("el intento cuenta las rondas rechazadas; con 3 o más ya no hay intentos (B3 T12, V10)", () => {
    expect(intentoDe(0)).toBe("Intento 1 de 3");
    expect(intentoDe(2)).toBe("Intento 3 de 3");
    expect(intentoDe(3)).toBe("Sin intentos");
    expect(intentoDe(5)).toBe("Sin intentos");
  });
  it("reconoce un PDF por su MIME o, en legado, por la extensión", () => {
    expect(esPdf({ mime: "application/pdf", archivo_url: "x" })).toBe(true);
    expect(esPdf({ mime: null, archivo_url: "uid/COMP.PDF" })).toBe(true);
    expect(esPdf({ mime: "image/png", archivo_url: "a.png" })).toBe(false);
    expect(esPdf({ mime: null, archivo_url: null })).toBe(false);
  });
});

describe("motivoNoReactivable", () => {
  // La ventana de tardio_dias la dice la vista (v_pagos_tardios.fuera_de_ventana); aquí no se mide.
  const base = { cancelado_origen: "plazo", concepto: "completo" as const, fuera_de_ventana: false };
  it("un cancelado por plazo dentro de la ventana se puede reactivar", () => {
    expect(motivoNoReactivable(base)).toBeNull();
  });
  it("si la clienta canceló, se registra y se compensa", () => {
    expect(motivoNoReactivable({ ...base, cancelado_origen: "clienta" })).toBe(
      "La clienta canceló: registra el pago y compénsalo.",
    );
  });
  it("el saldo de una preventa y el envío extra nunca reactivan", () => {
    expect(motivoNoReactivable({ ...base, concepto: "saldo" })).toBe(
      "El saldo de una preventa no reactiva el pedido.",
    );
    expect(motivoNoReactivable({ ...base, concepto: "envio_extra" })).toBe(
      "El envío de lo de existencia no reactiva el pedido.",
    );
  });
  it("fuera de la ventana o con otro origen ya no se reactiva", () => {
    expect(motivoNoReactivable({ ...base, fuera_de_ventana: true })).toBe(
      "Ya pasó el plazo para reactivarlo desde la cancelación.",
    );
    expect(motivoNoReactivable({ ...base, cancelado_origen: "proveedor" })).toBe(
      "Solo se reactiva un pedido cancelado por plazo.",
    );
  });
});

describe("plazoTrasRechazo", () => {
  it("da al menos 48 h desde ahora y conserva un plazo más largo", () => {
    expect(plazoTrasRechazo(hace(1), AHORA).getTime()).toBe(AHORA + 48 * 3_600_000);
    const lejos = new Date(AHORA + 60 * 3_600_000).toISOString();
    expect(plazoTrasRechazo(lejos, AHORA).toISOString()).toBe(lejos);
    expect(plazoTrasRechazo(null, AHORA).getTime()).toBe(AHORA + 48 * 3_600_000);
  });
});

describe("avisoDelRechazo", () => {
  const vence = hace(1);
  const nuevoPlazo = /^Tendrá hasta el .+ para subir otro\.$/;

  it("un cobro normal dice el plazo nuevo; un tardío, lo que la clienta todavía puede hacer (B3 T10, V3)", () => {
    expect(avisoDelRechazo({ concepto: "completo", vence_en: vence }, false, AHORA)).toMatch(nuevoPlazo);
    expect(avisoDelRechazo({ concepto: "completo", vence_en: vence }, true, AHORA)).toBe(
      "La clienta recibe el motivo. Si sigue en su plazo de 7 días y le quedan intentos, puede subir otro.",
    );
  });

  it("el envío de lo de existencia avisa que se cierra sin aviso si la preventa ya llegó (0036 §G)", () => {
    const t = avisoDelRechazo({ concepto: "envio_extra", vence_en: vence }, false, AHORA);
    expect(t).toMatch(/^Si la preventa todavía no llega, tendrá hasta el .+ para subir otro\. /);
    expect(t).toMatch(/Si ya llegó, este cargo se cierra y la clienta no recibe aviso\.$/);
    // En un tardío el pedido ya está cancelado: el cargo siempre se cierra.
    expect(avisoDelRechazo({ concepto: "envio_extra", vence_en: vence }, true, AHORA)).toBe(
      "Este cargo se cierra y la clienta no recibe aviso.",
    );
  });
});

describe("textoResumenMasivo", () => {
  it("dice cuántos pagos se ampliaron", () => {
    expect(textoResumenMasivo(4)).toBe("Se ampliaron 4 pagos.");
    expect(textoResumenMasivo(1)).toBe("Se amplió 1 pago.");
    expect(textoResumenMasivo({ ampliados: 0 })).toBe("Se ampliaron 0 pagos.");
  });

  it("si el RPC devuelve los omitidos, dice por qué se saltaron", () => {
    const t = textoResumenMasivo({ ampliados: 3, omitidos: 2 });
    expect(t).toContain("Se ampliaron 3 pagos.");
    expect(t).toContain("Se omitieron 2");
    expect(t).toContain("comprobante en revisión");
    expect(t).toContain("tope");
  });
});

describe("whatsappDe", () => {
  it("antepone 52 a un número de 10 dígitos y respeta el marcador del seed", () => {
    expect(whatsappDe("744 123 4567")).toBe("https://wa.me/527441234567");
    expect(whatsappDe("+52 744 123 4567")).toBe("https://wa.me/527441234567");
    expect(whatsappDe("7440000000")).toBeNull();
    expect(whatsappDe(null)).toBeNull();
  });
});

describe("pestanaDe", () => {
  it("una pestaña desconocida cae en Por revisar", () => {
    expect(pestanaDe("tardios")).toBe("tardios");
    expect(pestanaDe("esperando")).toBe("esperando");
    expect(pestanaDe("<script>")).toBe("por-revisar");
    expect(pestanaDe(undefined)).toBe("por-revisar");
  });
});

describe("fechaHoraPanel (3i n.º 9)", () => {
  it("trae el año: en el detalle una fecha de diciembre no se confunde con la del año pasado", () => {
    expect(fechaHoraPanel("2026-12-05T18:30:00Z")).toMatch(/2026/);
    expect(fechaHoraPanel("2027-01-05T18:30:00Z")).toMatch(/2027/);
  });
});
